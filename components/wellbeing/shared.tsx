'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { format } from 'date-fns'
import { StatusBadge } from '@/components/admin/ui'
import { cn } from '@/lib/utils'
import type { LibraryStatus, Mode, ProfileStatus, Rule } from './refs'

/** Shared bits for Admin › Joy Wellbeing: labels, formatting and small form pieces. */

export const errorText = (e: unknown) => {
  const data = (e as { data?: unknown })?.data
  return typeof data === 'string' ? data : 'Something went wrong. Please try again.'
}

export const day = (ms: number) => format(ms, 'd MMM yyyy')
export const dayTime = (ms: number) => format(ms, 'd MMM yyyy, HH:mm')
export const usd = (n: number) => `US$${n.toFixed(2)}`
export const usdRate = (n: number) => `US$${n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`

export const dialogClass = 'max-h-[90vh] overflow-y-auto rounded-2xl dark:border-white/10 dark:bg-rh-ink-2'
export const labelClass = 'mb-1 block text-xs font-semibold text-neutral-600 dark:text-neutral-300'
export const hintClass = 'mt-1 text-xs text-neutral-500 dark:text-neutral-400'
export const sectionLabelClass = 'text-[11px] font-semibold uppercase tracking-wider text-neutral-500'

// ── Labels (allowed values: convex/wellbeing.ts, convex/wellbeingAdmin.ts) ────

export const MODE_INFO: Record<Mode, { label: string; tone: 'neutral' | 'amber' | 'green'; line: string }> = {
  off: { label: 'Off', tone: 'neutral', line: 'Nothing is sent and Joy doesn’t offer wellbeing to anyone.' },
  test: { label: 'Test', tone: 'amber', line: 'Only the test numbers in Settings get it, with the real rules and limits.' },
  live: { label: 'Live', tone: 'green', line: 'Every direct Rehabify user who opts in on WhatsApp gets it. Clinic and independent physio patients never do.' },
}

export const STATUS_INFO: Record<ProfileStatus, { label: string; tone: 'neutral' | 'teal' | 'green' | 'amber' | 'red' }> = {
  invited: { label: 'Invited', tone: 'neutral' },
  onboarding: { label: 'Answering questions', tone: 'teal' },
  active: { label: 'Opted in', tone: 'green' },
  paused: { label: 'Paused', tone: 'amber' },
  paused_care: { label: 'Paused by care', tone: 'neutral' },
  opted_out: { label: 'Opted out', tone: 'red' },
}

export const REASON_LABEL: Record<string, string> = {
  user: 'They paused it',
  admin: 'Paused by an admin',
  ignored: 'No replies for a while',
  clinic_record: 'A clinic looks after them',
  clinic_link: 'A clinic looks after them',
  independent_link: 'An independent physio looks after them',
  independent_record: 'An independent physio looks after them',
  care_link: 'A clinic or physio looks after them',
  not_patient: 'Not a patient account',
  deleted: 'Account deleted',
  whatsapp_stop: 'Sent STOP on WhatsApp',
}

export const AUDIENCE_LABEL: Record<string, string> = {
  direct_patient: 'Rehabify Care patient',
  prospect: 'Not booked yet',
  clinic: 'Clinic patient',
  independent: 'Independent physio patient',
}

export const SUPPORT_LABEL: Record<string, string> = {
  weather: 'Weather',
  heat: 'Heat alerts',
  movement: 'Movement',
  hydration: 'Water',
  sleep: 'Sleep',
  checkins: 'Check-ins',
  programmes: 'Programmes',
}
export const DAY_PATTERN_LABEL: Record<string, string> = {
  sitting: 'Sitting',
  standing: 'Standing',
  walking: 'Walking',
  manual: 'Manual work',
  mixed: 'Mixed',
}
export const WORK_SETTING_LABEL: Record<string, string> = {
  indoors: 'Indoors',
  outdoors: 'Outdoors',
  commuting: 'Commuting',
  mixed: 'Mixed',
}
export const ACTIVITY_LABEL: Record<string, string> = {
  low: 'Low',
  some: 'Some',
  active: 'Active',
  very_active: 'Very active',
}
export const FREQUENCY_LABEL: Record<string, string> = {
  daily: 'Daily',
  '3_week': '3 a week',
  weekly: 'Weekly',
}
export const GOAL_LABEL: Record<string, string> = {
  more_active: 'Move more',
  less_stiffness: 'Less stiffness',
  better_sleep: 'Better sleep',
  less_stress: 'Less stress',
  stronger: 'Get stronger',
  weight: 'Weight',
  posture: 'Posture',
  stay_well: 'Stay well',
}
export const TOPIC_LABEL: Record<string, string> = {
  movement: 'Movement',
  sitting: 'Sitting',
  posture: 'Posture',
  hydration: 'Water',
  sleep: 'Sleep',
  heat: 'Heat',
  weather: 'Weather',
  stress: 'Stress',
  checkin: 'Check-in',
  general: 'General',
}
export const SEND_KIND_LABEL: Record<string, string> = {
  tip: 'Tip',
  checkin: 'Check-in',
  weather: 'Weather',
  alert: 'Alert',
  programme_day: 'Programme day',
  campaign: 'Campaign',
  invite: 'Invite',
  reengage: 'Come back',
}
export const SEND_STATUS_INFO: Record<string, { label: string; tone: 'neutral' | 'teal' | 'green' | 'amber' | 'red' }> = {
  queued: { label: 'Waiting', tone: 'amber' },
  handed: { label: 'With Joy', tone: 'teal' },
  sent: { label: 'Sent', tone: 'neutral' },
  delivered: { label: 'Delivered', tone: 'teal' },
  read: { label: 'Read', tone: 'green' },
  failed: { label: 'Failed', tone: 'red' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}
export const ENROLMENT_LABEL: Record<string, string> = {
  active: 'On it',
  paused: 'Paused',
  stopped: 'Stopped',
  completed: 'Finished',
  referred: 'Sent to a physio',
}
export const RULE_INFO: Record<Rule, { label: string; line: string; tone: 'neutral' | 'amber' | 'red' | 'green' }> = {
  pass: { label: 'Fine', line: 'Any programme is open to them.', tone: 'green' },
  restrict: { label: 'Restrict', line: 'Programmes carrying any of these tags are blocked; the rest stay open.', tone: 'amber' },
  refer: { label: 'See a physio', line: 'No programme. Joy offers a physio consultation instead.', tone: 'amber' },
  urgent: { label: 'Urgent', line: 'Joy sends the emergency wording and the care team is told straight away.', tone: 'red' },
}

export const TOPICS = Object.keys(TOPIC_LABEL)
export const SUPPORT_TYPES = Object.keys(SUPPORT_LABEL)
export const DAY_PATTERNS = Object.keys(DAY_PATTERN_LABEL)
export const WORK_SETTINGS = Object.keys(WORK_SETTING_LABEL)
export const ACTIVITY_LEVELS = Object.keys(ACTIVITY_LABEL)
export const GOALS = Object.keys(GOAL_LABEL)
export const AUDIENCES = ['direct_patient', 'prospect']

export const labelFor = (map: Record<string, string>, value: string | null | undefined) => (value ? map[value] ?? value : '—')

/** Live (signed off at this version), Draft, or Retired, with who signed it off. */
export function LibraryBadge({ status, live }: { status: LibraryStatus; live: boolean }) {
  if (status === 'retired') return <StatusBadge>Retired</StatusBadge>
  if (live) return <StatusBadge tone="green">Live</StatusBadge>
  return <StatusBadge tone="amber">Draft</StatusBadge>
}

/** "a, b, c" → ['a', 'b', 'c'] (lower case, a–z, 0–9 and _ only, as the server keeps them). */
export function parseTags(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((t) => t.trim().toLowerCase())
        .filter((t) => /^[a-z0-9_]{1,30}$/.test(t))
    ),
  ]
}

/** Free-text list (cities, states): split on commas or new lines, keep the words as typed. */
export function parseList(text: string): string[] {
  return [...new Set(text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean))]
}

/** A short id from a label: "Not great" → "not_great". */
export function slugKey(text: string, max: number) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
}

/** `value`, but only after it stops changing for `ms` (live counts while typing). */
export function useDebounced<T>(value: T, ms = 400): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return settled
}

export function Field({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className={labelClass}>{label}</label>
      {children}
      {hint && <p className={hintClass}>{hint}</p>}
    </div>
  )
}

/** Toggle chips for picking any number of values from a fixed list. */
export function ChipPicker({
  options,
  labels,
  value,
  onChange,
  max,
}: {
  options: string[]
  labels: Record<string, string>
  value: string[]
  onChange: (next: string[]) => void
  max?: number
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => {
        const on = value.includes(option)
        const full = !on && max !== undefined && value.length >= max
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            disabled={full}
            onClick={() => onChange(on ? value.filter((v) => v !== option) : [...value, option])}
            className={cn(
              'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime disabled:cursor-not-allowed disabled:opacity-40',
              on
                ? 'border-rh-lime bg-rh-lime text-rh-ink'
                : 'border-black/10 bg-white text-neutral-600 hover:text-rh-ink dark:border-white/10 dark:bg-rh-ink-3 dark:text-neutral-300 dark:hover:text-white'
            )}
          >
            {labels[option] ?? option}
          </button>
        )
      })}
    </div>
  )
}

/** Characters used out of the limit, red when over. */
export function Counter({ value, max }: { value: string; max: number }) {
  return (
    <span className={cn('text-xs tabular-nums', value.length > max ? 'font-semibold text-[#be123c]' : 'text-neutral-500')}>
      {value.length}/{max}
    </span>
  )
}

/** Loading rows inside a Panel. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-5">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-xl bg-black/[0.04] dark:bg-white/[0.04]" />
      ))}
    </div>
  )
}
