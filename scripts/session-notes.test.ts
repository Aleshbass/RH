/**
 * Checks for session notes: one per visit from the schedule, and deleting by the author
 * (no Convex deployment, no network: the real handlers run against an in-memory database):
 *   npx tsx scripts/session-notes.test.ts
 * - physioCare.addClinicalNote refuses a second note on a visit that already has the physio's note,
 *   but not when that note was deleted, and not from the patient's page (no visit sent)
 * - physioCare.deleteClinicalNote: author only, soft (kept), the visit untouched, discharge
 *   summaries refused; restoreClinicalNote brings it back
 * - deleted notes are unreadable (noteAccess.canReadNote) and don't count for payouts
 *   (payoutStage.firstSessionNoteAt)
 */
import assert from 'node:assert/strict'
import { addClinicalNote, deleteClinicalNote, restoreClinicalNote, updateClinicalNote } from '../convex/physioCare'
import { canReadNote } from '../convex/helpers/noteAccess'
import { firstSessionNoteAt } from '../convex/helpers/payoutStage'
import { isLiveNote } from '../convex/helpers/liveNotes'

type Doc = Record<string, unknown> & { _id: string; _creationTime: number }
type Pred = (doc: Doc) => boolean

/** Just enough of Convex's database for these handlers: indexes and filters are applied as plain equality/range checks. */
function fakeDb(seed: Record<string, Omit<Doc, '_creationTime'>[]>) {
  const tables = new Map<string, Doc[]>()
  let clock = 1_000
  for (const [table, rows] of Object.entries(seed)) tables.set(table, rows.map((r) => ({ _creationTime: clock++, ...r }) as Doc))
  const rowsOf = (table: string) => tables.get(table) ?? (tables.set(table, []), tables.get(table)!)
  const find = (id: string) => {
    for (const rows of tables.values()) {
      const doc = rows.find((r) => r._id === id)
      if (doc) return doc
    }
    return null
  }
  const filterBuilder = {
    field: (name: string) => ({ field: name }),
    eq: (a: unknown, b: unknown) => ({ op: 'eq', a, b }),
    and: (...parts: unknown[]) => ({ op: 'and', parts }),
  }
  const evaluate = (expr: any, doc: Doc): any => {
    if (expr && typeof expr === 'object' && 'field' in expr) return doc[expr.field]
    if (expr && typeof expr === 'object' && expr.op === 'eq') return evaluate(expr.a, doc) === evaluate(expr.b, doc)
    if (expr && typeof expr === 'object' && expr.op === 'and') return expr.parts.every((p: unknown) => evaluate(p, doc))
    return expr
  }
  const query = (table: string) => {
    const preds: Pred[] = []
    let desc = false
    const chain = {
      withIndex(_name: string, range?: (q: any) => unknown) {
        const q: any = {
          eq: (field: string, value: unknown) => (preds.push((d) => d[field] === value), q),
          gte: (field: string, value: number) => (preds.push((d) => (d[field] as number) >= value), q),
          lte: (field: string, value: number) => (preds.push((d) => (d[field] as number) <= value), q),
          gt: (field: string, value: number) => (preds.push((d) => (d[field] as number) > value), q),
          lt: (field: string, value: number) => (preds.push((d) => (d[field] as number) < value), q),
        }
        range?.(q)
        return chain
      },
      filter(fn: (q: typeof filterBuilder) => unknown) {
        const expr = fn(filterBuilder)
        preds.push((d) => Boolean(evaluate(expr, d)))
        return chain
      },
      order(direction: 'asc' | 'desc') {
        desc = direction === 'desc'
        return chain
      },
      results() {
        const rows = rowsOf(table).filter((d) => preds.every((p) => p(d)))
        return desc ? [...rows].reverse() : rows
      },
      async collect() {
        return chain.results()
      },
      async take(n: number) {
        return chain.results().slice(0, n)
      },
      async first() {
        return chain.results()[0] ?? null
      },
      async unique() {
        const rows = chain.results()
        if (rows.length > 1) throw new Error(`unique() found ${rows.length} rows in ${table}`)
        return rows[0] ?? null
      },
      async *[Symbol.asyncIterator]() {
        for (const row of chain.results()) yield row
      },
    }
    return chain
  }
  let nextId = 1
  const db = {
    query,
    get: async (id: string) => find(id),
    insert: async (table: string, doc: Record<string, unknown>) => {
      const _id = `${table}:${nextId++}`
      rowsOf(table).push({ ...doc, _id, _creationTime: clock++ })
      return _id
    },
    patch: async (id: string, fields: Record<string, unknown>) => {
      const doc = find(id)
      if (!doc) throw new Error(`patch: no ${id}`)
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) delete doc[key]
        else doc[key] = value
      }
    },
    delete: async (id: string) => {
      for (const rows of tables.values()) {
        const i = rows.findIndex((r) => r._id === id)
        if (i >= 0) rows.splice(i, 1)
      }
    },
    system: { get: async () => ({ contentType: 'audio/webm', size: 1 }) },
  }
  return { db, rowsOf, find }
}

/** A context signed in as the given Clerk user (or nobody). */
function ctxFor(db: ReturnType<typeof fakeDb>['db'], clerkId: string | null) {
  return {
    db,
    auth: { getUserIdentity: async () => (clerkId ? { subject: clerkId } : null) },
    storage: { getUrl: async () => null },
    scheduler: { runAfter: async () => null, runAt: async () => null },
  } as any
}

const DAY = 24 * 60 * 60 * 1000
const visitStart = Date.now() - 2 * 60 * 60 * 1000

function world() {
  const store = fakeDb({
    users: [
      { _id: 'users:physio', clerkId: 'clerk_physio', role: 'physiotherapist', firstName: 'Ada' },
      { _id: 'users:other', clerkId: 'clerk_other', role: 'physiotherapist', firstName: 'Bola' },
      { _id: 'users:patient', clerkId: 'clerk_patient', role: 'patient', firstName: 'Chi' },
    ],
    accountApprovalStatus: [
      { _id: 'accountApprovalStatus:1', userId: 'users:physio', status: 'approved' },
      { _id: 'accountApprovalStatus:2', userId: 'users:other', status: 'approved' },
    ],
    patientPhysiotherapistRelationships: [
      { _id: 'rel:1', patientId: 'users:patient', physiotherapistId: 'users:physio', status: 'active', startDate: visitStart - 30 * DAY },
    ],
    appointments: [
      { _id: 'appointments:visit', patientId: 'users:patient', physiotherapistId: 'users:physio', startTime: visitStart, endTime: visitStart + 3_600_000, status: 'completed' },
    ],
    sessionLogs: [],
  })
  return store
}

let passed = 0
async function test(name: string, fn: () => Promise<void>) {
  await fn()
  passed++
  console.log(`ok - ${name}`)
}

const note = {
  patientId: 'users:patient',
  noteType: 'treatment_note' as const,
  treatmentAdministered: 'Manual therapy, squats',
  appointmentId: 'appointments:visit',
}

async function main() {
  await test('a visit takes one note from the schedule; a second is refused', async () => {
    const { db, rowsOf } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    await (addClinicalNote as any)._handler(ctx, note)
    assert.equal(rowsOf('sessionLogs').length, 1)
    await assert.rejects(() => (addClinicalNote as any)._handler(ctx, { ...note, treatmentAdministered: 'Again' }), /already has your note/)
    assert.equal(rowsOf('sessionLogs').length, 1)
  })

  await test('a note sent again after a lost answer (same phone id) is still saved once, not refused', async () => {
    const { db, rowsOf } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    const first = await (addClinicalNote as any)._handler(ctx, { ...note, clientId: 'phone-abc-123' })
    const again = await (addClinicalNote as any)._handler(ctx, { ...note, clientId: 'phone-abc-123' })
    assert.equal(again.noteId, first.noteId)
    assert.equal(rowsOf('sessionLogs').length, 1)
  })

  await test('notes from the patient page (no visit sent) are never refused', async () => {
    const { db, rowsOf } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    await (addClinicalNote as any)._handler(ctx, note)
    const { appointmentId: _visit, ...fromPatientPage } = note
    await (addClinicalNote as any)._handler(ctx, { ...fromPatientPage, noteType: 'initial_assessment' })
    assert.equal(rowsOf('sessionLogs').length, 2)
  })

  await test('only the author deletes; delete is soft and leaves the visit as it was', async () => {
    const { db, rowsOf, find } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    const { noteId } = await (addClinicalNote as any)._handler(ctx, note)
    await assert.rejects(() => (deleteClinicalNote as any)._handler(ctxFor(db, 'clerk_other'), { noteId }), /Only the physiotherapist who wrote/)
    await assert.rejects(() => (deleteClinicalNote as any)._handler(ctxFor(db, null), { noteId }), /Only physiotherapists/)
    await (deleteClinicalNote as any)._handler(ctx, { noteId })
    const saved = find(noteId)!
    assert.equal(rowsOf('sessionLogs').length, 1, 'kept in the table')
    assert.equal(typeof saved.deletedAt, 'number')
    assert.equal(saved.deletedBy, 'users:physio')
    assert.equal(isLiveNote(saved as any), false)
    assert.equal(find('appointments:visit')!.status, 'completed', 'the visit stays done')
    // Deleting again is harmless
    await (deleteClinicalNote as any)._handler(ctx, { noteId })
  })

  await test('after deleting the duplicate, the visit takes a note again; edits to a deleted note are refused', async () => {
    const { db } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    const { noteId } = await (addClinicalNote as any)._handler(ctx, note)
    await (deleteClinicalNote as any)._handler(ctx, { noteId })
    await (addClinicalNote as any)._handler(ctx, { ...note, treatmentAdministered: 'Rewritten' })
    await assert.rejects(() => (updateClinicalNote as any)._handler(ctx, { noteId, treatmentAdministered: 'x' }), /deleted/)
  })

  await test('restore brings the note back, author only', async () => {
    const { db, find } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    const { noteId } = await (addClinicalNote as any)._handler(ctx, note)
    await (deleteClinicalNote as any)._handler(ctx, { noteId })
    await assert.rejects(() => (restoreClinicalNote as any)._handler(ctxFor(db, 'clerk_other'), { noteId }), /Only the physiotherapist/)
    await (restoreClinicalNote as any)._handler(ctx, { noteId })
    const saved = find(noteId)!
    assert.equal(saved.deletedAt, undefined)
    assert.equal(saved.deletedBy, undefined)
    assert.equal(isLiveNote(saved as any), true)
  })

  await test('discharge summaries and follow-up calls can’t be deleted', async () => {
    const { db } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    for (const noteType of ['discharge_summary', 'follow_up_outreach']) {
      const noteId = await db.insert('sessionLogs', {
        appointmentId: 'appointments:visit',
        patientId: 'users:patient',
        physiotherapistId: 'users:physio',
        sessionDate: visitStart,
        noteType,
        treatmentAdministered: 'Summary',
      })
      await assert.rejects(() => (deleteClinicalNote as any)._handler(ctx, { noteId }), /can't be deleted/)
    }
  })

  await test('a discharge summary on the visit doesn’t block its session note', async () => {
    const { db, rowsOf } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    await db.insert('sessionLogs', {
      appointmentId: 'appointments:visit',
      patientId: 'users:patient',
      physiotherapistId: 'users:physio',
      sessionDate: visitStart,
      noteType: 'discharge_summary',
    })
    await (addClinicalNote as any)._handler(ctx, note)
    assert.equal(rowsOf('sessionLogs').length, 2)
  })

  await test('deleted notes are unreadable to anyone', async () => {
    const reader = { user: { _id: 'users:physio' }, clinicId: 'clinics:1', staffIds: new Set(['users:other']) } as any
    const base = { _id: 'n', _creationTime: 1, physiotherapistId: 'users:physio', clinicId: 'clinics:1' } as any
    assert.equal(canReadNote(reader, base), true)
    assert.equal(canReadNote(reader, { ...base, deletedAt: 5 }), false)
    assert.equal(canReadNote(reader, { ...base, physiotherapistId: 'users:other', deletedAt: 5 }), false)
  })

  await test('payout timing ignores a deleted note and uses the one left', async () => {
    const { db } = world()
    const ctx = ctxFor(db, 'clerk_physio')
    const first = await db.insert('sessionLogs', {
      appointmentId: 'appointments:visit',
      patientId: 'users:patient',
      physiotherapistId: 'users:physio',
      sessionDate: visitStart + 60_000,
      noteType: 'treatment_note',
    })
    const second = await db.insert('sessionLogs', {
      appointmentId: 'appointments:visit',
      patientId: 'users:patient',
      physiotherapistId: 'users:physio',
      sessionDate: visitStart + 120_000,
      noteType: 'treatment_note',
    })
    const visit = { _id: 'appointments:visit', patientId: 'users:patient', physiotherapistId: 'users:physio', startTime: visitStart } as any
    const firstAt = (await db.get(first))!._creationTime
    const secondAt = (await db.get(second))!._creationTime
    assert.equal(await firstSessionNoteAt(ctx, visit), firstAt)
    await db.patch(first, { deletedAt: Date.now(), deletedBy: 'users:physio' })
    assert.equal(await firstSessionNoteAt(ctx, visit), secondAt)
    await db.patch(second, { deletedAt: Date.now(), deletedBy: 'users:physio' })
    assert.equal(await firstSessionNoteAt(ctx, visit), null, 'no note left: payout waits for one')
  })

  console.log(`\n${passed} passed`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
