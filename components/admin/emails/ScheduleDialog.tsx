'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog, fieldClass } from '@/components/admin/ui'
import { Label } from '@/components/ui/label'
import {
  REPEATS,
  REPEAT_LABEL,
  SEND_ZONES,
  lateInLagos,
  nextSendAt,
  planProblem,
  quickTimes,
  sendTimeText,
  zoneLabel,
  type Repeat,
  type SendPlan,
} from '@/lib/email/schedule'
import { zonedDateKey } from '@/convex/helpers/lagosTime'
import { cn } from '@/lib/utils'

export const errorText = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message.replace(/^.*ConvexError: /, '').split('\n')[0] : fallback

const labelClass = 'text-sm font-medium text-rh-ink dark:text-white'

/** "Mon, 4 Jan 2027 at 9:00 AM, Lagos time · Every week until 1 Mar" */
export function planText(plan: SendPlan, sendAt: number) {
  const repeat = plan.repeat ? ` · ${REPEAT_LABEL[plan.repeat]}${plan.until ? ` until ${plan.until.split('-').reverse().join('/')}` : ''}` : ''
  return `${sendTimeText(sendAt, plan.timeZone)}, ${zoneLabel(plan.timeZone)} time${repeat}`
}

/** Pick when an email goes out: a one-tap time or any date and time, in a time zone, once or repeating. */
export function ScheduleDialog({
  open,
  onOpenChange,
  audienceText,
  isGroup,
  plan: saved,
  onSchedule,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** "Physiotherapists" or "3 people" */
  audienceText: string
  isGroup: boolean
  /** The time it has, or had before */
  plan?: SendPlan
  onSchedule: (plan: SendPlan) => Promise<void>
}) {
  return open ? <ScheduleForm onOpenChange={onOpenChange} audienceText={audienceText} isGroup={isGroup} saved={saved} onSchedule={onSchedule} /> : null
}

function ScheduleForm({ onOpenChange, audienceText, isGroup, saved, onSchedule }: { onOpenChange: (open: boolean) => void; audienceText: string; isGroup: boolean; saved?: SendPlan; onSchedule: (plan: SendPlan) => Promise<void> }) {
  const [now] = useState(() => Date.now())
  const [plan, setPlan] = useState<SendPlan>(() => {
    const timeZone = saved?.timeZone ?? SEND_ZONES[0].timeZone
    if (saved && !planProblem(saved, now)) return saved
    // A repeating email already under way starts from its next date; a one-off that has passed, from tomorrow
    const next = saved ? nextSendAt(saved, now) : null
    if (saved && next !== null) return { ...saved, date: zonedDateKey(next, timeZone) }
    const tomorrow = quickTimes(now, timeZone).find((q) => q.label.startsWith('Tomorrow'))
    return { date: tomorrow?.date ?? '', time: saved?.time ?? '09:00', timeZone, ...(saved?.repeat ? { repeat: saved.repeat } : {}) }
  })
  const change = (patch: Partial<SendPlan>) => setPlan((p) => ({ ...p, ...patch }))

  const problem = planProblem(plan, now)
  const at = problem ? null : nextSendAt(plan, now)
  const zones = SEND_ZONES.some((z) => z.timeZone === plan.timeZone) ? SEND_ZONES : [...SEND_ZONES, { timeZone: plan.timeZone, label: zoneLabel(plan.timeZone) }]

  return (
    <ConfirmDialog
      open
      onOpenChange={onOpenChange}
      title="Schedule this email"
      description={`To ${audienceText}. ${isGroup ? 'People who join the group before then are included. ' : ''}Anyone who unsubscribes before then is left out.`}
      confirmLabel="Schedule"
      confirmDisabled={at === null}
      onConfirm={async () => {
        try {
          await onSchedule(plan)
        } catch (error) {
          toast.error(errorText(error, 'Could not schedule the email'))
          throw error // Keeps the dialog open
        }
      }}
    >
      <div className="space-y-4 text-left">
        <div className="flex flex-wrap gap-2">
          {quickTimes(now, plan.timeZone).map((q) => {
            const active = q.date === plan.date && q.time === plan.time
            return (
              <button
                key={q.label}
                type="button"
                aria-pressed={active}
                onClick={() => change({ date: q.date, time: q.time })}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium',
                  active ? 'border-rh-ink bg-rh-ink text-white dark:border-white dark:bg-white dark:text-rh-ink' : 'border-black/10 text-rh-ink dark:border-white/15 dark:text-white'
                )}
              >
                {q.label}
              </button>
            )
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="sc-date" className={labelClass}>Date</Label>
            <input id="sc-date" type="date" value={plan.date} onChange={(e) => change({ date: e.target.value })} className={fieldClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sc-time" className={labelClass}>Time</Label>
            <input id="sc-time" type="time" value={plan.time} onChange={(e) => change({ time: e.target.value })} className={fieldClass} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sc-zone" className={labelClass}>Time zone</Label>
            <select id="sc-zone" value={plan.timeZone} onChange={(e) => change({ timeZone: e.target.value })} className={fieldClass}>
              {zones.map((z) => (
                <option key={z.timeZone} value={z.timeZone}>{z.label}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="sc-repeat" className={labelClass}>Repeat</Label>
            <select
              id="sc-repeat"
              value={plan.repeat ?? ''}
              onChange={(e) => change({ repeat: (e.target.value || undefined) as Repeat | undefined, until: e.target.value ? plan.until : undefined })}
              className={fieldClass}
            >
              <option value="">Just once</option>
              {REPEATS.map((r) => (
                <option key={r} value={r}>{REPEAT_LABEL[r]}</option>
              ))}
            </select>
          </div>
          {plan.repeat && (
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="sc-until" className={labelClass}>Stop after <span className="font-normal text-neutral-400">(optional)</span></Label>
              <input id="sc-until" type="date" min={plan.date} value={plan.until ?? ''} onChange={(e) => change({ until: e.target.value || undefined })} className={fieldClass} />
            </div>
          )}
        </div>
        <div aria-live="polite" className="rounded-xl bg-rh-canvas p-3 text-sm dark:bg-white/[0.04]">
          {at === null ? (
            <p className="text-neutral-600 dark:text-neutral-300">{problem}</p>
          ) : (
            <>
              <p className="font-medium text-rh-ink dark:text-white">{planText(plan, at)}</p>
              {plan.timeZone !== SEND_ZONES[0].timeZone && <p className="mt-0.5 text-xs text-neutral-500">{sendTimeText(at, SEND_ZONES[0].timeZone)} in Lagos</p>}
              {lateInLagos(at) && <p className="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">That&apos;s night-time in Lagos. Fewer people will see it.</p>}
            </>
          )}
        </div>
      </div>
    </ConfirmDialog>
  )
}
