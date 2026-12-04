'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNowStrict } from 'date-fns'
import { toast } from 'sonner'
import { ArrowRight, Inbox } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, FilterChips, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type DeskRow = {
  kind: string
  kindLabel: string
  refId: string
  title: string
  detail: string
  createdAt: number
  link: string
  assigneeId: Id<'users'> | null
  assigneeName: string | null
  mine: boolean
  note: string | null
  dueAt: number
  overdue: boolean
}
type Desk = { me: Id<'users'>; admins: { id: Id<'users'>; name: string }[]; items: DeskRow[] }
type Problem = {
  _id: Id<'sessionConcerns'>
  status: 'open' | 'resolved'
  message: string
  patientName: string
  physioName: string
  visitAt: number | null
  createdAt: number
  resolution: string | null
  resolvedAt: number | null
  payouts: { status: string; amountKobo: number; held: boolean }[]
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const deskRef = makeFunctionReference<'query', Record<string, never>, Desk>('supportDesk:getDesk')
const assignRef = makeFunctionReference<
  'mutation',
  { kind: string; refId: string; assigneeId?: Id<'users'> | null; dueAt?: number | null; note?: string },
  { success: boolean }
>('supportDesk:assign')
const problemsRef = makeFunctionReference<'query', Record<string, never>, Problem[]>('supportDesk:listVisitProblems')
const resolveRef = makeFunctionReference<
  'mutation',
  { concernId: Id<'sessionConcerns'>; outcome: 'release' | 'keep_held'; note: string },
  { success: boolean }
>('supportDesk:resolveVisitProblem')

type Filter = 'all' | 'mine' | 'unassigned' | 'overdue'

/**
 * Support desk: everything waiting for a person, from every queue, in one list (overdue first),
 * with who's on it, when it's due and a note. The work is done on each queue's page ("Open").
 * Below, patients' reports of problems with a visit, closed here.
 */
export default function SupportDeskPage() {
  const desk = useQuery(deskRef, {})
  const problems = useQuery(problemsRef, {})
  const assign = useMutation(assignRef)
  const resolve = useMutation(resolveRef)
  const [filter, setFilter] = useState<Filter>('all')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const items = useMemo(() => {
    const all = desk?.items ?? []
    if (filter === 'mine') return all.filter((i) => i.mine)
    if (filter === 'unassigned') return all.filter((i) => !i.assigneeId)
    if (filter === 'overdue') return all.filter((i) => i.overdue)
    return all
  }, [desk, filter])

  const run = async (key: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    try {
      await fn()
      if (done) toast.success(done)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t do that.')
    } finally {
      setBusy(null)
    }
  }

  const counts = {
    all: desk?.items.length ?? 0,
    mine: desk?.items.filter((i) => i.mine).length ?? 0,
    unassigned: desk?.items.filter((i) => !i.assigneeId).length ?? 0,
    overdue: desk?.items.filter((i) => i.overdue).length ?? 0,
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Patients & Care"
        title="Support desk"
        description="Everything waiting for a person, from every queue. Take an item, set when it's due, and open it to deal with it."
      />
      <FilterChips<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: `All (${counts.all})` },
          { value: 'overdue', label: `Overdue (${counts.overdue})` },
          { value: 'unassigned', label: `Nobody on it (${counts.unassigned})` },
          { value: 'mine', label: `Mine (${counts.mine})` },
        ]}
      />
      <Panel>
        {desk === undefined ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-16 rounded-xl" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={<Inbox />} title="Nothing waiting" description="New items from every queue appear here." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {items.map((item) => {
              const key = `${item.kind}:${item.refId}`
              return (
                <li key={key} className="space-y-2 px-5 py-3 sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={item.overdue ? 'red' : 'neutral'}>{item.kindLabel}</StatusBadge>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{item.title}</span>
                    <span className={item.overdue ? 'text-xs font-medium text-[#be123c]' : 'text-xs text-neutral-500'}>
                      {item.overdue ? `Overdue ${formatDistanceToNowStrict(item.dueAt)}` : `Due ${format(item.dueAt, 'd MMM, HH:mm')}`}
                    </span>
                  </div>
                  {item.detail && <p className="line-clamp-2 text-sm text-neutral-600 dark:text-neutral-300">{item.detail}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Who's on it"
                      className="h-8 rounded-lg border border-black/10 bg-white px-2 text-xs dark:border-white/10 dark:bg-white/[0.04]"
                      value={item.assigneeId ?? ''}
                      disabled={busy === key}
                      onChange={(e) =>
                        void run(key, () => assign({ kind: item.kind, refId: item.refId, assigneeId: (e.target.value || null) as Id<'users'> | null }), 'Saved')
                      }
                    >
                      <option value="">Nobody on it</option>
                      {desk.admins.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id === desk.me ? 'Me' : a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="datetime-local"
                      aria-label="Due"
                      className="h-8 rounded-lg border border-black/10 bg-white px-2 text-xs dark:border-white/10 dark:bg-white/[0.04]"
                      defaultValue={format(item.dueAt, "yyyy-MM-dd'T'HH:mm")}
                      onBlur={(e) => {
                        const ms = e.target.value ? new Date(e.target.value).getTime() : null
                        if (ms !== item.dueAt) void run(key, () => assign({ kind: item.kind, refId: item.refId, dueAt: ms }))
                      }}
                    />
                    <Input
                      className="h-8 max-w-xs text-xs"
                      placeholder={item.note ?? 'Note for the team'}
                      value={notes[key] ?? ''}
                      onChange={(e) => setNotes({ ...notes, [key]: e.target.value })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void run(key, () => assign({ kind: item.kind, refId: item.refId, note: notes[key] ?? '' }), 'Note saved')
                      }}
                    />
                    {item.note && !notes[key] && <span className="text-xs text-neutral-500">“{item.note}”</span>}
                    <Button asChild size="sm" variant="outline" className="ml-auto h-8">
                      <Link href={item.link}>
                        Open <ArrowRight className="ml-1 h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      <div id="visit-problems" className="scroll-mt-20">
        <Panel title="Visit problems" description="Patients' reports about a paid visit. The physio's payout is held until you close the report.">
          {problems === undefined ? (
            <Skeleton className="m-5 h-16 rounded-xl" />
          ) : problems.length === 0 ? (
            <p className="px-5 pb-5 text-sm text-neutral-500 sm:px-6">No reports.</p>
          ) : (
            <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {problems.map((p) => (
                <li key={p._id} className="space-y-2 px-5 py-3 text-sm sm:px-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{p.patientName}</span>
                    <span className="text-neutral-500">
                      about {p.physioName}
                      {p.visitAt ? ` · visit ${format(p.visitAt, 'd MMM')}` : ''} · reported {format(p.createdAt, 'd MMM')}
                    </span>
                    {p.status === 'resolved' ? <StatusBadge tone="green">Closed</StatusBadge> : <StatusBadge tone="amber">Open</StatusBadge>}
                    {p.payouts.map((po, i) => (
                      <StatusBadge key={i} tone={po.held ? 'amber' : 'neutral'}>
                        ₦{(po.amountKobo / 100).toLocaleString('en-NG')} {po.held ? 'held' : po.status}
                      </StatusBadge>
                    ))}
                  </div>
                  <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">{p.message}</p>
                  {p.status === 'resolved' ? (
                    p.resolution && <p className="text-xs text-neutral-500">{p.resolution}</p>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="h-8 max-w-sm text-xs"
                        placeholder="What was decided (the patient sees it)"
                        value={notes[p._id] ?? ''}
                        onChange={(e) => setNotes({ ...notes, [p._id]: e.target.value })}
                      />
                      <Button
                        size="sm"
                        className="h-8"
                        disabled={busy === p._id || (notes[p._id] ?? '').trim().length < 3}
                        onClick={() => void run(p._id, () => resolve({ concernId: p._id, outcome: 'release', note: notes[p._id] ?? '' }), 'Closed, payout released')}
                      >
                        Close and pay the physio
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8"
                        disabled={busy === p._id || (notes[p._id] ?? '').trim().length < 3}
                        onClick={() => void run(p._id, () => resolve({ concernId: p._id, outcome: 'keep_held', note: notes[p._id] ?? '' }), 'Closed, payout stays on hold')}
                      >
                        Close, keep payout held
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AdminPage>
  )
}
