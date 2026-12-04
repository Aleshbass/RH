'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Download, FileText } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'
import { RetentionPanel } from '@/components/admin/RetentionPanel'

type Kind = 'access' | 'correction' | 'deletion' | 'objection' | 'other'
type Row = {
  _id: Id<'dataRequests'>
  kind: Kind
  personUserId?: Id<'users'>
  name: string
  contact: string
  channel?: string
  details: string
  receivedAt: number
  dueAt: number
  status: 'open' | 'done' | 'refused'
  outcome?: string
  personRole: string | null
  personDeleted: boolean
  overdue: boolean
  daysLeft: number
}
type Person = { _id: Id<'users'>; name: string; role: string | null; email: string | null; number: string | null }

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Row[]>('dataRequests:list')
const findRef = makeFunctionReference<'query', { term: string }, Person[]>('dataRequests:findPerson')
const logRef = makeFunctionReference<
  'mutation',
  { kind: Kind; personUserId?: Id<'users'>; name: string; contact: string; channel?: string; details: string },
  { id: Id<'dataRequests'> }
>('dataRequests:logRequest')
const closeRef = makeFunctionReference<'mutation', { id: Id<'dataRequests'>; status: 'done' | 'refused'; outcome: string }, { success: boolean }>(
  'dataRequests:closeRequest'
)
const exportRef = makeFunctionReference<'mutation', { requestId: Id<'dataRequests'> }, unknown>('dataRequests:exportPersonData')
const eraseRef = makeFunctionReference<'mutation', { requestId: Id<'dataRequests'>; confirm: 'DELETE' }, { success: boolean }>('dataRequests:erasePatient')

const KINDS: { value: Kind; label: string }[] = [
  { value: 'access', label: 'See their data' },
  { value: 'correction', label: 'Correct their data' },
  { value: 'deletion', label: 'Delete their data' },
  { value: 'objection', label: 'Object to a use' },
  { value: 'other', label: 'Other' },
]
const kindLabel = (k: Kind) => KINDS.find((x) => x.value === k)?.label ?? k

/**
 * Data requests (NDPA): log each one as it arrives (30 days to answer), download a patient's data
 * for an access request, erase it for a deletion request, and close with what was done.
 */
export default function AdminDataRequestsPage() {
  const rows = useQuery(listRef, {})
  const logRequest = useMutation(logRef)
  const close = useMutation(closeRef)
  const exportData = useMutation(exportRef)
  const erase = useMutation(eraseRef)
  const [form, setForm] = useState({ kind: 'access' as Kind, name: '', contact: '', channel: 'email', details: '', personUserId: '' })
  const [search, setSearch] = useState('')
  const people = useQuery(findRef, search.trim().length >= 4 ? { term: search } : 'skip')
  const [outcomes, setOutcomes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await fn()
      toast.success(done)
      return true
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t do that.')
      return false
    } finally {
      setBusy(null)
    }
  }

  const download = async (r: Row) => {
    setBusy(r._id)
    try {
      const data = await exportData({ requestId: r._id })
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `rehabify-data-${r.name.replace(/\s+/g, '-').toLowerCase()}-${format(Date.now(), 'yyyy-MM-dd')}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Downloaded. Send it to them securely (not in a group chat).')
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t prepare their data.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader eyebrow="Platform" title="Data requests" description="People asking to see, correct or delete their data, or object to a use (NDPA). Answer within 30 days." />

      <Panel title="Log a request" description="As soon as it arrives, whichever way it came.">
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2 sm:px-6">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })} className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            {['email', 'whatsapp', 'phone', 'in app', 'letter'].map((c) => (
              <option key={c} value={c}>
                By {c}
              </option>
            ))}
          </select>
          <Input placeholder="Their name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input placeholder="Email or phone it came from" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
          <div className="space-y-1 sm:col-span-2">
            <Input placeholder="Find their account: email, phone or Rehabify ID" value={search} onChange={(e) => setSearch(e.target.value)} />
            {(people ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {people!.map((p) => (
                  <button
                    key={p._id}
                    type="button"
                    onClick={() => setForm({ ...form, personUserId: p._id, name: form.name || p.name, contact: form.contact || p.email || '' })}
                    className={`rounded-full border px-3 py-1 text-xs ${form.personUserId === p._id ? 'border-rh-ink bg-rh-ink text-white' : 'border-black/10'}`}
                  >
                    {p.name} · {p.role ?? 'account'}
                    {p.number ? ` · ${p.number}` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
          <textarea
            placeholder="What they asked for, in their words"
            value={form.details}
            onChange={(e) => setForm({ ...form, details: e.target.value })}
            rows={3}
            className="rounded-xl border border-black/10 bg-white p-3 text-sm sm:col-span-2 dark:border-white/10 dark:bg-white/[0.04]"
          />
          <div className="sm:col-span-2">
            <Button
              disabled={busy === 'log' || !form.name.trim() || !form.contact.trim()}
              onClick={() =>
                void run(
                  'log',
                  () =>
                    logRequest({
                      kind: form.kind,
                      name: form.name,
                      contact: form.contact,
                      channel: form.channel,
                      details: form.details,
                      personUserId: (form.personUserId || undefined) as Id<'users'> | undefined,
                    }).then(() => {
                      setForm({ kind: 'access', name: '', contact: '', channel: 'email', details: '', personUserId: '' })
                      setSearch('')
                    }),
                  'Logged: due in 30 days'
                )
              }
            >
              Log request
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="Requests">
        {rows === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : rows.length === 0 ? (
          <EmptyState icon={<FileText />} title="No requests yet" description="Logged requests and their deadlines appear here." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {rows.map((r) => (
              <li key={r._id} className="space-y-2 px-5 py-3 text-sm sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.name}</span>
                  <StatusBadge>{kindLabel(r.kind)}</StatusBadge>
                  <span className="text-xs text-neutral-500">
                    {r.contact}
                    {r.channel ? ` · by ${r.channel}` : ''} · received {format(r.receivedAt, 'd MMM')}
                  </span>
                  {r.status === 'open' ? (
                    <StatusBadge tone={r.overdue ? 'red' : r.daysLeft <= 7 ? 'amber' : 'neutral'}>
                      {r.overdue ? `Overdue by ${-r.daysLeft} days` : `${r.daysLeft} days left`}
                    </StatusBadge>
                  ) : (
                    <StatusBadge tone={r.status === 'done' ? 'green' : 'neutral'}>{r.status === 'done' ? 'Done' : 'Refused'}</StatusBadge>
                  )}
                  {!r.personUserId && r.status === 'open' && <StatusBadge tone="amber">No account linked</StatusBadge>}
                </div>
                {r.details && <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">{r.details}</p>}
                {r.status !== 'open' ? (
                  r.outcome && <p className="text-xs text-neutral-500">{r.outcome}</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {r.personUserId && r.personRole === 'patient' && !r.personDeleted && (
                      <Button size="sm" variant="outline" className="h-8" disabled={busy === r._id} onClick={() => void download(r)}>
                        <Download className="mr-1.5 h-3.5 w-3.5" /> Their data
                      </Button>
                    )}
                    {r.kind === 'deletion' && r.personUserId && r.personRole === 'patient' && !r.personDeleted && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-[#be123c]"
                        disabled={busy === r._id}
                        onClick={() => {
                          if (window.prompt(`Type DELETE to erase ${r.name}'s personal data. This can't be undone.`) !== 'DELETE') return
                          void run(r._id, () => erase({ requestId: r._id, confirm: 'DELETE' }), 'Erased, and the request closed')
                        }}
                      >
                        Erase their data
                      </Button>
                    )}
                    <Input className="h-8 max-w-sm text-xs" placeholder="What was done" value={outcomes[r._id] ?? ''} onChange={(e) => setOutcomes({ ...outcomes, [r._id]: e.target.value })} />
                    <Button size="sm" className="h-8" disabled={busy === r._id || (outcomes[r._id] ?? '').trim().length < 3} onClick={() => void run(r._id, () => close({ id: r._id, status: 'done', outcome: outcomes[r._id] ?? '' }), 'Closed')}>
                      Done
                    </Button>
                    <Button size="sm" variant="ghost" className="h-8" disabled={busy === r._id || (outcomes[r._id] ?? '').trim().length < 3} onClick={() => void run(r._id, () => close({ id: r._id, status: 'refused', outcome: outcomes[r._id] ?? '' }), 'Closed as refused')}>
                      Refuse
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <RetentionPanel />
    </AdminPage>
  )
}
