'use client'

import { useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Filter, Loader2, Pencil, Plus, Trash2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ConfirmDialog, EmptyState, Panel, inputClass, primaryButtonClass, tableWrapClass } from '@/components/admin/ui'
import { wellbeingRefs, type SegmentRow, type SegmentRules } from './refs'
import {
  ACTIVITY_LABEL,
  ACTIVITY_LEVELS,
  AUDIENCES,
  AUDIENCE_LABEL,
  ChipPicker,
  DAY_PATTERNS,
  DAY_PATTERN_LABEL,
  Field,
  GOALS,
  GOAL_LABEL,
  LoadingRows,
  SUPPORT_LABEL,
  SUPPORT_TYPES,
  WORK_SETTINGS,
  WORK_SETTING_LABEL,
  day,
  dialogClass,
  errorText,
  parseList,
  useDebounced,
} from './shared'

type Draft = {
  id?: string
  name: string
  audience: string[]
  cities: string
  states: string
  countries: string
  dayPattern: string[]
  workSetting: string[]
  activityLevel: string[]
  goals: string[]
  supportTypes: string[]
}

const EMPTY: Draft = { name: '', audience: [], cities: '', states: '', countries: '', dayPattern: [], workSetting: [], activityLevel: [], goals: [], supportTypes: [] }

function draftFrom(row: SegmentRow): Draft {
  const r: SegmentRules = row.rules ?? {}
  return {
    id: row.id,
    name: row.name,
    audience: r.audience ?? [],
    cities: (r.cities ?? []).join(', '),
    states: (r.states ?? []).join(', '),
    countries: (r.countries ?? []).join(', '),
    dayPattern: r.dayPattern ?? [],
    workSetting: r.workSetting ?? [],
    activityLevel: r.activityLevel ?? [],
    goals: r.goals ?? [],
    supportTypes: r.supportTypes ?? [],
  }
}

/** Only the rules that are set (an empty rule matches everyone). */
function rulesFrom(d: Draft): SegmentRules {
  const rules: SegmentRules = {}
  const set = (key: keyof SegmentRules, list: string[]) => {
    if (list.length) rules[key] = list
  }
  set('audience', d.audience)
  set('cities', parseList(d.cities))
  set('states', parseList(d.states))
  set('countries', parseList(d.countries).map((c) => c.toUpperCase().slice(0, 2)))
  set('dayPattern', d.dayPattern)
  set('workSetting', d.workSetting)
  set('activityLevel', d.activityLevel)
  set('goals', d.goals)
  set('supportTypes', d.supportTypes)
  return rules
}

/** One line per rule that is set, in plain words. */
export function describeRules(r: SegmentRules | null | undefined): string {
  if (!r) return 'Everyone opted in'
  const parts: string[] = []
  const names = (list: string[] | undefined, labels?: Record<string, string>) => (list ?? []).map((x) => labels?.[x] ?? x).join(', ')
  if (r.audience?.length) parts.push(`Who: ${names(r.audience, AUDIENCE_LABEL)}`)
  if (r.cities?.length) parts.push(`Cities: ${names(r.cities)}`)
  if (r.states?.length) parts.push(`States: ${names(r.states)}`)
  if (r.countries?.length) parts.push(`Countries: ${names(r.countries)}`)
  if (r.dayPattern?.length) parts.push(`Day: ${names(r.dayPattern, DAY_PATTERN_LABEL)}`)
  if (r.workSetting?.length) parts.push(`Work: ${names(r.workSetting, WORK_SETTING_LABEL)}`)
  if (r.activityLevel?.length) parts.push(`Activity: ${names(r.activityLevel, ACTIVITY_LABEL)}`)
  if (r.goals?.length) parts.push(`Goals: ${names(r.goals, GOAL_LABEL)}`)
  if (r.supportTypes?.length) parts.push(`Wants: ${names(r.supportTypes, SUPPORT_LABEL)}`)
  return parts.length ? parts.join(' · ') : 'Everyone opted in'
}

/** Segments: saved groups of people, as rules over their answers, with live counts. */
export function SegmentsTab() {
  const segments = useQuery(wellbeingRefs.listSegments, {})
  const remove = useMutation(wellbeingRefs.deleteSegment)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<SegmentRow | null>(null)

  return (
    <>
      <Panel
        title="Segments"
        description="Groups of people for campaigns, from what they told Joy. Counts are people opted in right now."
        actions={
          <Button className={primaryButtonClass} size="sm" onClick={() => setDraft({ ...EMPTY })}>
            <Plus className="mr-1.5 h-4 w-4" />
            New segment
          </Button>
        }
      >
        {segments === undefined ? (
          <LoadingRows />
        ) : segments.length === 0 ? (
          <EmptyState icon={<Filter />} title="No segments yet" description="Make one to send a campaign to part of your audience, for example people who sit all day in Lagos." />
        ) : (
          <div className={tableWrapClass}>
            <table className="w-full min-w-[680px] text-sm">
              <thead>
                <tr className="border-b text-left">
                  <th className="px-5 py-2">Segment</th>
                  <th className="px-3 py-2">Rules</th>
                  <th className="px-3 py-2 text-right">People now</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {segments.map((s) => (
                  <tr key={s.id} className="border-b align-top last:border-0">
                    <td className="px-5 py-2.5">
                      <span className="block font-medium text-rh-ink dark:text-white">{s.name}</span>
                      <span className="block text-xs text-neutral-500">Changed {day(s.updatedAt)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-neutral-600 dark:text-neutral-300">{describeRules(s.rules)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-rh-ink dark:text-white">{s.count}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <button
                        type="button"
                        title="Edit"
                        className="rounded-lg p-2 text-neutral-500 hover:bg-rh-canvas hover:text-rh-ink dark:hover:bg-white/10 dark:hover:text-white"
                        onClick={() => setDraft(draftFrom(s))}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        title="Delete"
                        className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-400/10"
                        onClick={() => setDeleting(s)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {draft && <SegmentEditor draft={draft} onChange={setDraft} onClose={() => setDraft(null)} />}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete “${deleting?.name ?? ''}”?`}
        description="Campaigns can’t use it any more. A running campaign that uses it has to be paused or finished first."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          try {
            await remove({ id: deleting.id })
            toast.success('Segment deleted')
          } catch (e) {
            toast.error(errorText(e))
            throw e
          }
        }}
      />
    </>
  )
}

function SegmentEditor({ draft, onChange, onClose }: { draft: Draft; onChange: (d: Draft) => void; onClose: () => void }) {
  const save = useMutation(wellbeingRefs.saveSegment)
  const [saving, setSaving] = useState(false)
  const rules = rulesFrom(draft)
  // Count again once typing stops (the key keeps the args stable between renders)
  const settledKey = useDebounced(JSON.stringify(rules))
  const settledRules = useMemo(() => JSON.parse(settledKey) as SegmentRules, [settledKey])
  const live = useQuery(wellbeingRefs.countSegment, { rules: settledRules })
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => onChange({ ...draft, [key]: value })

  const submit = async () => {
    setSaving(true)
    try {
      await save({ ...(draft.id ? { id: draft.id } : {}), name: draft.name, rules })
      toast.success(draft.id ? 'Segment saved' : 'Segment added')
      onClose()
    } catch (e) {
      toast.error(errorText(e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !saving && !o && onClose()}>
      <DialogContent className={`${dialogClass} sm:max-w-2xl`}>
        <DialogHeader>
          <DialogTitle className="dark:text-white">{draft.id ? 'Edit segment' : 'New segment'}</DialogTitle>
          <DialogDescription>Leave a rule empty to include everyone. Within a rule, any of the picks counts.</DialogDescription>
        </DialogHeader>

        <div className="sticky top-0 z-10 -mx-1 rounded-xl bg-rh-honeydew px-4 py-2.5 text-sm text-rh-ink dark:bg-white/[0.06] dark:text-white">
          {live === undefined ? (
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Counting…
            </span>
          ) : (
            <span>
              <strong className="tabular-nums">{live.count}</strong> of {live.active} people opted in match right now
            </span>
          )}
        </div>

        <div className="space-y-4">
          <Field label="Name">
            <Input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Desk workers in Lagos" maxLength={80} className={inputClass} />
          </Field>
          <Field label="Who">
            <ChipPicker options={AUDIENCES} labels={AUDIENCE_LABEL} value={draft.audience} onChange={(v) => set('audience', v)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Cities" hint="Separate with commas">
              <Input value={draft.cities} onChange={(e) => set('cities', e.target.value)} placeholder="Lagos, Abuja" className={inputClass} />
            </Field>
            <Field label="States" hint="Separate with commas">
              <Input value={draft.states} onChange={(e) => set('states', e.target.value)} placeholder="Lagos, FCT" className={inputClass} />
            </Field>
            <Field label="Countries" hint="2-letter codes, e.g. NG, GH">
              <Input value={draft.countries} onChange={(e) => set('countries', e.target.value)} placeholder="NG" className={inputClass} />
            </Field>
          </div>
          <Field label="Their day">
            <ChipPicker options={DAY_PATTERNS} labels={DAY_PATTERN_LABEL} value={draft.dayPattern} onChange={(v) => set('dayPattern', v)} />
          </Field>
          <Field label="Work setting">
            <ChipPicker options={WORK_SETTINGS} labels={WORK_SETTING_LABEL} value={draft.workSetting} onChange={(v) => set('workSetting', v)} />
          </Field>
          <Field label="Activity level">
            <ChipPicker options={ACTIVITY_LEVELS} labels={ACTIVITY_LABEL} value={draft.activityLevel} onChange={(v) => set('activityLevel', v)} />
          </Field>
          <Field label="Goals" hint="People with any of these goals">
            <ChipPicker options={GOALS} labels={GOAL_LABEL} value={draft.goals} onChange={(v) => set('goals', v)} />
          </Field>
          <Field label="What they asked for" hint="People who chose any of these">
            <ChipPicker options={SUPPORT_TYPES} labels={SUPPORT_LABEL} value={draft.supportTypes} onChange={(v) => set('supportTypes', v)} />
          </Field>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" className="rounded-xl" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" className={primaryButtonClass} onClick={() => void submit()} disabled={saving || !draft.name.trim()}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
