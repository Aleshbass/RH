'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Archive, ArchiveRestore, ChevronDown, ChevronUp, Dumbbell, Loader2, Plus, ShieldCheck, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog, EmptyState, Panel, StatusBadge, fieldClass, inputClass, primaryButtonClass, tableWrapClass } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import { wellbeingRefs, type ProgrammeKind, type ProgrammeRow } from './refs'
import { Counter, Field, LibraryBadge, LoadingRows, day, dialogClass, errorText, labelClass, parseTags } from './shared'

const SUMMARY_MAX = 300
const NOTE_MAX = 200
const MAX_DAYS = 90

type DayDraft = { contentId: string; note: string }
type Draft = {
  id?: string
  title: string
  kind: ProgrammeKind
  summary: string
  screeningFormId: string
  tags: string
  contraindications: string
  startsOn: string
  days: DayDraft[]
}

const pad = (n: number) => String(n).padStart(2, '0')
const dateInput = (ms: number | null) => {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const draftFrom = (p: ProgrammeRow): Draft => ({
  id: p.id,
  title: p.title,
  kind: p.kind,
  summary: p.summary,
  screeningFormId: p.screeningFormId ?? '',
  tags: p.tags.join(', '),
  contraindications: p.contraindications.join(', '),
  startsOn: dateInput(p.startsAt),
  days: p.days.map((d) => ({ contentId: d.contentId, note: d.note ?? '' })),
})

const NEW_DRAFT: Draft = { title: '', kind: 'programme', summary: '', screeningFormId: '', tags: '', contraindications: '', startsOn: '', days: [] }

/** Programmes and challenges: day by day, each day one signed-off library item, behind screening questions. */
export function ProgrammesTab() {
  const programmes = useQuery(wellbeingRefs.listProgrammes, {})
  const [editing, setEditing] = useState<{ draft: Draft; key: number } | null>(null)

  return (
    <>
      <Panel
        title="Programmes and challenges"
        description="People join on WhatsApp after answering the linked screening questions. A challenge has a fixed start date; a programme starts when they join."
        actions={
          <Button size="sm" className={primaryButtonClass} onClick={() => setEditing({ draft: { ...NEW_DRAFT }, key: Date.now() })}>
            <Plus className="mr-1.5 h-4 w-4" />
            New programme
          </Button>
        }
      >
        {programmes === undefined ? (
          <LoadingRows />
        ) : programmes.length === 0 ? (
          <EmptyState
            icon={<Dumbbell />}
            title="No programmes yet"
            description="Sign off the library items and screening questions first, then build the days here."
          />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Programme</th>
                  <th className="px-3 py-2">Days</th>
                  <th className="px-3 py-2">People</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Signed off by</th>
                </tr>
              </thead>
              <tbody>
                {programmes.map((p) => (
                  <tr key={p.id} className="cursor-pointer border-b align-top last:border-0" onClick={() => setEditing({ draft: draftFrom(p), key: Date.now() })}>
                    <td className="px-5 py-2.5">
                      <span className="flex flex-wrap items-center gap-1.5 font-medium text-rh-ink dark:text-white">
                        {p.title}
                        <StatusBadge>{p.kind === 'challenge' ? 'Challenge' : 'Programme'}</StatusBadge>
                      </span>
                      <span className="mt-0.5 line-clamp-1 block max-w-md text-xs text-neutral-500">{p.summary}</span>
                      {p.kind === 'challenge' && p.startsAt && <span className="block text-xs text-neutral-500">Starts {day(p.startsAt)}</span>}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {p.days.length}
                      {p.days.some((d) => !d.live) && <span className="block text-xs text-[#b4690e]">{p.days.filter((d) => !d.live).length} not Live</span>}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">
                      <span className="block">
                        On it <strong className="tabular-nums text-rh-ink dark:text-white">{p.enrolled.active}</strong>
                      </span>
                      <span className="block">
                        Finished <strong className="tabular-nums text-rh-ink dark:text-white">{p.enrolled.completed}</strong>
                      </span>
                      <span className="block">
                        Stopped <strong className="tabular-nums text-rh-ink dark:text-white">{p.enrolled.stopped}</strong>
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <LibraryBadge status={p.status} live={p.live} />
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">{p.signedOffByName ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <ProgrammeEditor key={editing.key} initial={editing.draft} programmes={programmes ?? []} onClose={() => setEditing(null)} />}
    </>
  )
}

function ProgrammeEditor({ initial, programmes, onClose }: { initial: Draft; programmes: ProgrammeRow[]; onClose: () => void }) {
  const save = useMutation(wellbeingRefs.saveProgramme)
  const signOff = useMutation(wellbeingRefs.signOffProgramme)
  const setRetired = useMutation(wellbeingRefs.setProgrammeRetired)
  const content = useQuery(wellbeingRefs.listContent, {})
  const forms = useQuery(wellbeingRefs.listScreeningForms, {})
  const [d, setD] = useState<Draft>(initial)
  const [savedJson, setSavedJson] = useState(JSON.stringify(initial))
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<'sign' | 'withdraw' | 'retire' | null>(null)
  const [signError, setSignError] = useState<string | null>(null)
  const row = d.id ? programmes.find((p) => p.id === d.id) ?? null : null
  const dirty = JSON.stringify(d) !== savedJson
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((cur) => ({ ...cur, [key]: value }))
  const setDay = (i: number, patch: Partial<DayDraft>) => setD((cur) => ({ ...cur, days: cur.days.map((x, j) => (j === i ? { ...x, ...patch } : x)) }))
  const move = (i: number, by: -1 | 1) =>
    setD((cur) => {
      const days = [...cur.days]
      const j = i + by
      if (j < 0 || j >= days.length) return cur
      ;[days[i], days[j]] = [days[j], days[i]]
      return { ...cur, days }
    })

  const items = (content ?? []).filter((c) => c.status !== 'retired' || d.days.some((x) => x.contentId === c.id))
  const contentById = new Map((content ?? []).map((c) => [c.id, c] as const))
  const form = forms?.find((f) => f.id === d.screeningFormId)
  const canSave =
    d.title.trim() &&
    d.summary.trim() &&
    d.summary.length <= SUMMARY_MAX &&
    d.screeningFormId &&
    d.days.length > 0 &&
    d.days.length <= MAX_DAYS &&
    d.days.every((x) => x.contentId && x.note.length <= NOTE_MAX) &&
    (d.kind === 'programme' || d.startsOn)

  const submit = async () => {
    setBusy('save')
    try {
      const startsAt = d.kind === 'challenge' && d.startsOn ? new Date(`${d.startsOn}T00:00`).getTime() : undefined
      const { id } = await save({
        ...(d.id ? { id: d.id } : {}),
        title: d.title,
        kind: d.kind,
        summary: d.summary,
        days: d.days.map((x, i) => ({ day: i + 1, contentId: x.contentId, ...(x.note.trim() ? { note: x.note.trim() } : {}) })),
        screeningFormId: d.screeningFormId,
        tags: parseTags(d.tags),
        contraindications: parseTags(d.contraindications),
        ...(startsAt ? { startsAt } : {}),
      })
      const next: Draft = {
        ...d,
        id,
        tags: parseTags(d.tags).join(', '),
        contraindications: parseTags(d.contraindications).join(', '),
        startsOn: d.kind === 'challenge' ? d.startsOn : '',
        days: d.days.map((x) => ({ contentId: x.contentId, note: x.note.trim() })),
      }
      setD(next)
      setSavedJson(JSON.stringify(next))
      setSignError(null)
      toast.success(row?.live ? 'Saved. It’s a draft again: people on it get no new days until it’s signed off.' : 'Saved')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  const act = async () => {
    if (!d.id || !confirm) return
    try {
      if (confirm === 'retire') {
        await setRetired({ id: d.id, retired: true })
        toast.success('Retired')
        return
      }
      await signOff({ id: d.id, signed: confirm === 'sign' })
      setSignError(null)
      toast.success(confirm === 'sign' ? 'Signed off. People can join it now.' : 'Sign-off withdrawn')
    } catch (e) {
      const message = errorText(e)
      if (confirm === 'sign') setSignError(message)
      toast.error(message)
      throw e
    }
  }

  const restore = async () => {
    if (!d.id) return
    setBusy('restore')
    try {
      await setRetired({ id: d.id, retired: false })
      toast.success('Back as a draft. It needs signing off again.')
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !busy && !o && onClose()}>
      <DialogContent className={`${dialogClass} sm:max-w-3xl`}>
        <DialogHeader>
          <DialogTitle className="dark:text-white">{d.id ? 'Edit programme' : 'New programme'}</DialogTitle>
          <DialogDescription>
            Signing off needs every day’s library item and the screening questions to be signed off first. Any change afterwards needs a new sign-off, and
            people on it get no new days until then.
          </DialogDescription>
        </DialogHeader>

        {row && (
          <div className="space-y-2 rounded-xl bg-rh-canvas p-3 dark:bg-white/[0.04]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm">
                <div className="flex flex-wrap items-center gap-1.5">
                  <LibraryBadge status={row.status} live={row.live} />
                  <span className="text-xs text-neutral-500">
                    Version {row.version} · {row.enrolled.total} joined in all
                  </span>
                </div>
                <p className="mt-1 text-xs text-neutral-500">
                  {row.live && row.signedOffByName
                    ? `Signed off by ${row.signedOffByName}`
                    : row.status === 'retired'
                      ? 'Retired: nobody new can join.'
                      : 'Not signed off at this version, so nobody can join yet.'}
                </p>
                {dirty && <p className="mt-1 text-xs font-medium text-[#b4690e] dark:text-amber-300">You have unsaved changes. Save first.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {row.status === 'retired' ? (
                  <Button size="sm" variant="outline" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => void restore()}>
                    <ArchiveRestore className="mr-1.5 h-3.5 w-3.5" />
                    Restore
                  </Button>
                ) : (
                  <>
                    {row.live ? (
                      <Button size="sm" variant="outline" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => setConfirm('withdraw')}>
                        Withdraw sign-off
                      </Button>
                    ) : (
                      <Button size="sm" className={primaryButtonClass} disabled={busy !== null || dirty} onClick={() => setConfirm('sign')}>
                        <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                        Sign off
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="rounded-xl" disabled={busy !== null || dirty} onClick={() => setConfirm('retire')}>
                      <Archive className="mr-1.5 h-3.5 w-3.5" />
                      Retire
                    </Button>
                  </>
                )}
              </div>
            </div>
            {signError && <p className="rounded-lg bg-rh-blush px-3 py-2 text-xs font-medium text-[#be123c] dark:bg-white/[0.06] dark:text-rose-300">Can’t sign off yet: {signError}</p>}
          </div>
        )}

        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
            <Field label="Title" hint="People see this on WhatsApp.">
              <Input value={d.title} onChange={(e) => set('title', e.target.value)} maxLength={80} placeholder="e.g. 7 days of desk breaks" className={inputClass} />
            </Field>
            <div>
              <p className={labelClass}>Kind</p>
              <div className="flex gap-2">
                {(['programme', 'challenge'] as ProgrammeKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set('kind', k)}
                    className={cn(
                      'flex-1 rounded-xl border px-3 py-2 text-sm transition',
                      d.kind === k ? 'border-rh-ink bg-rh-lime font-semibold text-rh-ink' : 'border-black/10 hover:bg-black/[0.03] dark:border-white/10 dark:hover:bg-white/[0.05]'
                    )}
                  >
                    {k === 'challenge' ? 'Challenge' : 'Programme'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <Field
            label={
              <span className="flex items-center justify-between">
                Summary <Counter value={d.summary} max={SUMMARY_MAX} />
              </span>
            }
            hint="Joy uses this to describe it before they join."
          >
            <Textarea rows={2} value={d.summary} onChange={(e) => set('summary', e.target.value)} className={inputClass} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Screening questions"
              hint={form && !form.live ? 'Not signed off yet: sign them off before this programme.' : 'Everyone answers these before joining.'}
            >
              <select className={fieldClass} value={d.screeningFormId} onChange={(e) => set('screeningFormId', e.target.value)}>
                <option value="">Pick a set</option>
                {(forms ?? [])
                  .filter((f) => f.status !== 'retired' || f.id === d.screeningFormId)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.live ? '' : ' (draft)'}
                    </option>
                  ))}
              </select>
            </Field>
            {d.kind === 'challenge' && (
              <Field label="Challenge starts on" hint="People can join from a week before.">
                <input type="date" className={fieldClass} value={d.startsOn} onChange={(e) => set('startsOn', e.target.value)} />
              </Field>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Suits (tags)" hint="Who it’s for, e.g. sitting, low.">
              <Input value={d.tags} onChange={(e) => set('tags', e.target.value)} placeholder="sitting, low" className={inputClass} />
            </Field>
            <Field label="Not for (screening tags)" hint="Screening answers with these tags block joining.">
              <Input value={d.contraindications} onChange={(e) => set('contraindications', e.target.value)} placeholder="knee, back" className={inputClass} />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className={labelClass}>Days ({d.days.length})</p>
              {d.days.length < MAX_DAYS && (
                <Button size="sm" variant="ghost" className="rounded-xl" onClick={() => set('days', [...d.days, { contentId: '', note: '' }])}>
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add day
                </Button>
              )}
            </div>
            {d.days.length === 0 && <p className="text-xs text-neutral-500">Add a day for each message, in order. Each day sends one library item.</p>}
            <ol className="space-y-2">
              {d.days.map((x, i) => {
                const item = contentById.get(x.contentId)
                return (
                  <li key={i} className="rounded-xl border border-black/10 p-2.5 dark:border-white/10">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-12 shrink-0 text-xs font-semibold text-neutral-500">Day {i + 1}</span>
                      <select className={cn(fieldClass, 'h-9 min-w-[12rem] flex-1')} value={x.contentId} onChange={(e) => setDay(i, { contentId: e.target.value })} aria-label={`Day ${i + 1} item`}>
                        <option value="">Pick a library item</option>
                        {items.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                            {c.live ? '' : c.status === 'retired' ? ' (retired)' : ' (draft)'}
                          </option>
                        ))}
                      </select>
                      {item && (item.live ? <StatusBadge tone="green">Live</StatusBadge> : <StatusBadge tone="amber">Not Live</StatusBadge>)}
                      <div className="ml-auto flex items-center">
                        <button type="button" title="Move up" disabled={i === 0} className="rounded-lg p-1.5 text-neutral-500 hover:bg-rh-canvas disabled:opacity-30 dark:hover:bg-white/10" onClick={() => move(i, -1)}>
                          <ChevronUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          title="Move down"
                          disabled={i === d.days.length - 1}
                          className="rounded-lg p-1.5 text-neutral-500 hover:bg-rh-canvas disabled:opacity-30 dark:hover:bg-white/10"
                          onClick={() => move(i, 1)}
                        >
                          <ChevronDown className="h-4 w-4" />
                        </button>
                        <button type="button" title="Remove day" className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-400/10" onClick={() => set('days', d.days.filter((_, j) => j !== i))}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <Input
                      value={x.note}
                      onChange={(e) => setDay(i, { note: e.target.value })}
                      maxLength={NOTE_MAX}
                      placeholder="Extra line for this day (optional, sent under the message)"
                      className={cn(inputClass, 'mt-2 h-8 text-xs')}
                    />
                  </li>
                )
              })}
            </ol>
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" className="rounded-xl" onClick={onClose} disabled={busy !== null}>
            {dirty ? 'Cancel' : 'Close'}
          </Button>
          <Button type="button" className={primaryButtonClass} onClick={() => void submit()} disabled={busy !== null || !dirty || !canSave}>
            {busy === 'save' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>

        <ConfirmDialog
          open={confirm !== null}
          onOpenChange={(open) => !open && setConfirm(null)}
          title={confirm === 'sign' ? `Sign off “${d.title}”?` : confirm === 'withdraw' ? `Withdraw sign-off for “${d.title}”?` : `Retire “${d.title}”?`}
          description={
            confirm === 'sign'
              ? 'You confirm, as a clinician, that this programme is safe for the people its screening lets in. Your name and the date are recorded.'
              : confirm === 'withdraw'
                ? 'Nobody can join, and people on it get no new days, until it’s signed off again.'
                : 'Nobody can join, and people on it get no new days. You can restore it later as a draft.'
          }
          confirmLabel={confirm === 'sign' ? 'Sign off' : confirm === 'withdraw' ? 'Withdraw' : 'Retire'}
          onConfirm={act}
        />
      </DialogContent>
    </Dialog>
  )
}
