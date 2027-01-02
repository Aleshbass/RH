import assert from 'node:assert/strict'
import { makeFunctionReference } from 'convex/server'
import { test } from 'vitest'
import { newTest, seedUser } from './setup'
import { BODY_CASES, caseKey, isFreeCase } from '../../lib/learn/bodyCases'
import { firstDayFor } from '../../lib/learn/home'
import { nextPatient, patientForNotes } from '../../lib/learn/next'

const access = { team: false, cases: ['leg', 'spine'] as const, everyPatient: false, known: {} as Record<string, string> }

test('notes point to the patient they are about', () => {
  assert.equal(patientForNotes('Lateral ankle sprains', 'The ATFL is hurt first.'), 'ankle-sprain')
  assert.equal(patientForNotes('Lecture 4', 'Supraspinatus tears. The rotator cuff holds the joint.'), 'cuff-pain')
  assert.equal(patientForNotes('Cervical radiculopathy', 'Spurling test. Arm pain from the neck.'), 'neck-radiculopathy')
  assert.equal(patientForNotes('ACL rehab', 'Lachman test, knee swelling'), 'acl-tear')
  // One word in passing, or nothing to do with a body part
  assert.equal(patientForNotes('Research methods', 'Random samples. One study was on ankles.'), null)
  assert.equal(patientForNotes('Gait', 'Stance and swing'), null)
  // Every patient named here exists
  for (const title of ['Achilles', 'DVT', 'Sciatica', 'Cauda equina', 'Lower back pain', 'Frozen shoulder', 'Bankart', 'Tennis elbow', 'Carpal tunnel', 'Scaphoid', 'Headaches', 'Myelopathy'])
    assert.ok(BODY_CASES.some((c) => c.id === patientForNotes(title, '')), title)
})

test('the next patient is one they can open and have not solved', () => {
  assert.equal(nextPatient(access, 'ankle-sprain')?.id, 'ankle-sprain')
  // Comes with a plan: the free one in the same area instead
  assert.equal(isFreeCase('acl-tear'), false)
  assert.equal(nextPatient(access, 'acl-tear')?.id, 'ankle-sprain')
  assert.equal(nextPatient({ ...access, everyPatient: true }, 'acl-tear')?.id, 'acl-tear')
  // Solved already: someone new. Tried and missed: still worth another go
  const solved = { ...access, known: { [caseKey('ankle-sprain')]: 'familiar' } }
  assert.notEqual(nextPatient(solved, 'ankle-sprain')?.id, 'ankle-sprain')
  assert.equal(nextPatient({ ...access, known: { [caseKey('ankle-sprain')]: 'learning' } }, 'ankle-sprain')?.id, 'ankle-sprain')
  // Never the one just finished, and nobody from an area that isn't open
  assert.equal(nextPatient({ ...access, cases: ['leg'] }, null, 'ankle-sprain'), null)
  assert.equal(nextPatient({ ...access, cases: [] }, 'ankle-sprain'), null)
})

test('day one offers three things, never the one already on top', () => {
  for (const kind of ['student', 'physio', 'other', null] as const)
    for (const [lead, top] of [['notes', 'notes'], ['patients', 'patient'], ['course', 'courses'], ['msk', 'courses']] as const) {
      const three = firstDayFor(kind, lead)
      assert.equal(new Set(three).size, 3)
      assert.ok(!three.includes(top))
    }
  // A clinician isn't asked for lecture notes
  assert.ok(!firstDayFor('physio', 'patients').includes('notes'))
})

test('Home knows when something has been done', async () => {
  const t = newTest()
  const userId = await seedUser(t, 'ada')
  const as = t.withIdentity({ subject: 'ada' })
  const home = makeFunctionReference<'query', Record<string, never>, { started: boolean } | null>('learnStudy:studyHome')
  assert.equal((await as.query(home, {}))?.started, false)
  await t.run(async (ctx) => {
    await ctx.db.insert('learnStudyDays', { userId: userId, day: '2027-01-10', newCards: 1, reviews: 0 })
  })
  assert.equal((await as.query(home, {}))?.started, true)
})
