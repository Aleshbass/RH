'use client'

/**
 * Session tags (physio feedback and Mary, 22 Dec 2026): "3/10" by a patient's name on the
 * calendars, and a card in the visit drawer, so the clinicians caring for a patient and the
 * practice can see how many paid sessions are used, what this visit is, and when to sell the next
 * package, without asking each other. Data: convex/sessionTags.ts. Sessions only, never amounts.
 *
 * Wrap a calendar in <SessionTagsProvider> with its visits' ids, then put <SessionTag> by a name.
 * <SessionPackageCard> works inside or outside a provider (it asks for its one visit itself).
 */

import { Component, createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { ArrowRight, CheckCircle2, Clock, TriangleAlert } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'

/** When session tags went live: the "New" tag shows for 72 hours from here (components/common/NewTag.tsx). */
export const SESSION_TAGS_SINCE = '2026-12-22T15:00:00Z'

export type SessionTagData = {
  appointmentId: string
  source: 'package' | 'prepaid'
  state: 'used' | 'planned' | 'over'
  n: number | null
  total: number
  leftAfter: number
  name: string
  packageNumber: number
  packageCount: number
  soldAt: number
  expiresAt: number | null
  unpaid: boolean
  overBooked: number
}

// By name: the generated api type is at TypeScript's depth limit
const forAppointmentsRef = makeFunctionReference<'query', { appointmentIds: Id<'appointments'>[] }, SessionTagData[]>('sessionTags:forAppointments')

/** Renders nothing if the query fails (e.g. the backend isn't deployed yet), so a calendar never breaks over a tag. */
class Silent extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

const MAX_TAGGED = 300

const TagsContext = createContext<ReadonlyMap<string, SessionTagData> | null>(null)

function Source({ ids, onChange }: { ids: Id<'appointments'>[]; onChange: (rows: SessionTagData[]) => void }) {
  const rows = useQuery(forAppointmentsRef, ids.length ? { appointmentIds: ids } : 'skip')
  useEffect(() => {
    if (rows) onChange(rows)
  }, [rows, onChange])
  return null
}

/** Tags for up to 300 visits, the first 300 given (put the ones on screen first). */
export function SessionTagsProvider({ appointmentIds, children }: { appointmentIds: readonly string[]; children: ReactNode }) {
  // The same visits in any order are the same subscription: no new query on every render
  const key = useMemo(() => [...new Set(appointmentIds)].slice(0, MAX_TAGGED).sort().join(','), [appointmentIds])
  const ids = useMemo(() => (key ? (key.split(',') as Id<'appointments'>[]) : []), [key])
  const [rows, setRows] = useState<SessionTagData[]>([])
  const map = useMemo(() => new Map(rows.map((row) => [row.appointmentId, row])), [rows])
  return (
    <TagsContext.Provider value={map}>
      <Silent>
        <Source ids={ids} onChange={setRows} />
      </Silent>
      {children}
    </TagsContext.Provider>
  )
}

export function useSessionTag(appointmentId: string | null | undefined) {
  const map = useContext(TagsContext)
  return appointmentId && map ? (map.get(appointmentId) ?? null) : null
}

// ─── How a tag reads ───

type Tone = 'ok' | 'last' | 'unpaid' | 'over'

function toneOf(tag: SessionTagData): Tone {
  if (tag.state === 'over') return 'over'
  if (tag.unpaid) return 'unpaid'
  if (tag.leftAfter === 0) return 'last'
  return 'ok'
}

const PILL_TONE: Record<Tone, string> = {
  ok: 'bg-pt-green-bg text-pt-green-fg',
  last: 'bg-pt-amber-bg text-pt-amber-fg',
  unpaid: 'bg-pt-amber-bg text-pt-amber-fg',
  over: 'bg-pt-rose-bg text-pt-rose-fg',
}

const FILL_TONE: Record<Tone, string> = {
  ok: 'bg-pt-green-fg',
  last: 'bg-pt-amber-fg',
  unpaid: 'bg-pt-amber-fg',
  over: 'bg-pt-rose-fg',
}

const shortDate = (ms: number) => new Date(ms).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })

/** One line for a tooltip or a screen reader. */
export function describeSessionTag(tag: SessionTagData) {
  if (tag.state === 'over') return `Not paid for: the ${tag.total} sessions of “${tag.name}” are used up`
  const which = tag.state === 'used' ? `Session ${tag.n} of ${tag.total}` : `Session ${tag.n} of ${tag.total} once attended`
  const left = tag.leftAfter === 0 ? 'the last paid session' : `${tag.leftAfter} left after this`
  return `${which} · ${tag.source === 'prepaid' ? 'Rehabify Care paid sessions' : tag.name} · ${left}${tag.unpaid ? ' · package not paid yet' : ''}`
}

/** A small progress ring: how far through the paid sessions this visit is. */
function Ring({ value, total, className }: { value: number; total: number; className?: string }) {
  const r = 4.25
  const c = 2 * Math.PI * r
  const fraction = total > 0 ? Math.min(1, Math.max(0, value / total)) : 1
  return (
    <svg viewBox="0 0 12 12" className={cn('-rotate-90', className)} aria-hidden>
      <circle cx="6" cy="6" r={r} fill="none" stroke="currentColor" strokeOpacity={0.22} strokeWidth="2.2" />
      <circle cx="6" cy="6" r={r} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeDasharray={`${fraction * c} ${c}`} />
    </svg>
  )
}

export function SessionTagPill({ tag, compact, className }: { tag: SessionTagData; compact?: boolean; className?: string }) {
  const tone = toneOf(tag)
  const text = describeSessionTag(tag)
  return (
    <span
      title={text}
      aria-label={text}
      role="img"
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full font-semibold tabular-nums leading-none',
        compact ? 'px-1 py-[2px] text-[10px]' : 'px-1.5 py-[3px] text-[11px]',
        PILL_TONE[tone],
        className
      )}
    >
      {tag.state === 'over' ? (
        <TriangleAlert className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      ) : (
        <Ring value={tag.n ?? 0} total={tag.total} className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
      )}
      {tag.state === 'over' ? 'Not paid' : `${tag.n}/${tag.total}`}
      {tone === 'unpaid' && <span className="h-1 w-1 rounded-full bg-current" aria-hidden />}
    </span>
  )
}

/** The tag for one visit on a calendar (inside a SessionTagsProvider); nothing when it has none. */
export function SessionTag({ appointmentId, compact, className }: { appointmentId: string; compact?: boolean; className?: string }) {
  const tag = useSessionTag(appointmentId)
  return tag ? <SessionTagPill tag={tag} compact={compact} className={className} /> : null
}

// ─── The visit drawer's card ───

function Segments({ tag, tone }: { tag: SessionTagData; tone: Tone }) {
  // Sessions before this visit are filled; this visit is the dark one
  const done = (tag.n ?? tag.total) - 1
  if (tag.total > 24) {
    return (
      <div className="relative mt-3 h-2 overflow-hidden rounded-full bg-pt-sunken" aria-hidden>
        <div className={cn('absolute inset-y-0 left-0 rounded-full', FILL_TONE[tone])} style={{ width: `${(done / tag.total) * 100}%` }} />
        <div className="absolute inset-y-0 rounded-full bg-pt-ink" style={{ left: `${(done / tag.total) * 100}%`, width: `${100 / tag.total}%` }} />
      </div>
    )
  }
  return (
    <div className="mt-3 flex gap-1" aria-hidden>
      {Array.from({ length: tag.total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-2 flex-1 rounded-full transition-colors',
            i < done ? FILL_TONE[tone] : i === done ? 'bg-pt-ink ring-2 ring-pt-ink/15' : 'bg-pt-sunken'
          )}
        />
      ))}
    </div>
  )
}

function Nudge({ tone, children, action }: { tone: 'amber' | 'rose'; children: ReactNode; action?: ReactNode }) {
  return (
    <div
      className={cn(
        'mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-[13px]',
        tone === 'rose' ? 'bg-pt-rose-bg text-pt-rose-fg' : 'bg-pt-amber-bg text-pt-amber-fg'
      )}
    >
      <span className="flex min-w-0 items-start gap-2">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>{children}</span>
      </span>
      {action}
    </div>
  )
}

function CardBody({ tag, renewHref }: { tag: SessionTagData; renewHref?: string | null }) {
  const tone = toneOf(tag)
  const over = tag.state === 'over'
  const prepaid = tag.source === 'prepaid'
  const done = tag.state === 'used'
  const sell =
    renewHref && !prepaid ? (
      <Link
        href={renewHref}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-pt-surface px-2.5 py-1.5 text-xs font-semibold text-pt-ink shadow-sm transition hover:bg-pt-hover"
      >
        Add a package <ArrowRight className="h-3 w-3" />
      </Link>
    ) : null

  return (
    <section className="rounded-2xl border border-pt-line bg-pt-surface p-4" aria-label="Paid sessions">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn('relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full', PILL_TONE[tone])}>
            {over ? (
              <TriangleAlert className="h-4 w-4" />
            ) : (
              <>
                <Ring value={tag.n ?? 0} total={tag.total} className="absolute inset-0 h-11 w-11" />
                <span className="text-[13px] font-bold tabular-nums">{tag.n}</span>
              </>
            )}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-pt-ink">
              {over ? 'Not paid for yet' : `Session ${tag.n} of ${tag.total}`}
              <NewTag since={SESSION_TAGS_SINCE} />
            </p>
            <p className="truncate text-xs text-pt-muted">
              {prepaid ? 'Rehabify Care paid sessions' : tag.name}
              {tag.packageCount > 1 && ` · ${prepaid ? 'payment' : 'package'} ${tag.packageNumber} of ${tag.packageCount}`}
              {` · from ${shortDate(tag.soldAt)}`}
            </p>
          </div>
        </div>
        {!over &&
          (tag.unpaid ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pt-amber-bg px-2 py-1 text-[11px] font-semibold text-pt-amber-fg">
              <Clock className="h-3 w-3" /> Awaiting payment
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-pt-green-bg px-2 py-1 text-[11px] font-semibold text-pt-green-fg">
              <CheckCircle2 className="h-3 w-3" /> Paid
            </span>
          ))}
      </div>

      {!over && <Segments tag={tag} tone={tone} />}
      {!over && (
        <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-pt-muted">
          <span>
            {done ? `${tag.n} of ${tag.total} completed · ` : `${(tag.n ?? 1) - 1} of ${tag.total} before this visit · `}
            {tag.leftAfter === 0
              ? done
                ? 'this was the last paid session'
                : 'this is the last paid session'
              : `${tag.leftAfter} left after this visit`}
            {!done && ' · counted when you mark it attended'}
          </span>
          {tag.expiresAt && <span>Use by {shortDate(tag.expiresAt)}</span>}
          <span className="inline-flex items-center gap-1 text-pt-faint">
            <span className="h-2 w-2 rounded-full bg-pt-ink" aria-hidden /> this visit
          </span>
        </p>
      )}

      {over ? (
        <Nudge tone="rose" action={sell}>
          The {tag.total} paid sessions of “{tag.name}” are used up. Add the next package or ask for payment before this visit.
        </Nudge>
      ) : tag.leftAfter === 0 ? (
        <Nudge tone="amber" action={sell}>
          {prepaid ? 'Last of their paid sessions. Rehabify’s care team arranges more with them.' : 'Last paid session. Add the next package so their care carries on.'}
        </Nudge>
      ) : tag.unpaid ? (
        <Nudge tone="amber">The package’s payment request hasn’t been paid yet.</Nudge>
      ) : null}
      {tag.overBooked > 0 && !over && (
        <p className="mt-2 text-xs font-medium text-pt-rose-fg">
          {tag.overBooked} more booked visit{tag.overBooked === 1 ? ' isn’t' : 's aren’t'} paid for yet.
        </p>
      )}
    </section>
  )
}

function CardFetch({ appointmentId, renewHref }: { appointmentId: string; renewHref?: string | null }) {
  const fromCalendar = useSessionTag(appointmentId)
  const rows = useQuery(forAppointmentsRef, fromCalendar ? 'skip' : { appointmentIds: [appointmentId as Id<'appointments'>] })
  const tag = fromCalendar ?? rows?.[0] ?? null
  return tag ? <CardBody tag={tag} renewHref={renewHref} /> : null
}

/** "Session 3 of 10" with its progress and what to do next, for a visit's drawer; nothing when the visit isn't on paid sessions. */
export function SessionPackageCard({ appointmentId, renewHref }: { appointmentId: string; renewHref?: string | null }) {
  return (
    <Silent>
      <CardFetch appointmentId={appointmentId} renewHref={renewHref} />
    </Silent>
  )
}
