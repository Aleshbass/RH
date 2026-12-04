'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNowStrict } from 'date-fns'
import { toast } from 'sonner'
import { ShieldCheck } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Kind = 'data_breach' | 'clinical' | 'security' | 'other'
type Severity = 'low' | 'medium' | 'high' | 'critical'
type Row = {
  _id: Id<'incidents'>
  kind: Kind
  title: string
  description: string
  severity: Severity
  status: 'open' | 'investigating' | 'closed'
  awareAt: number
  reporterName: string | null
  reporterRole: string
  patientName: string | null
  peopleAffected?: number
  regulatorNotifiedAt?: number
  peopleNotifiedAt?: number
  outcome?: string
  actionsView: { at: number; by: string; text: string }[]
  regulatorDueAt: number | null
  regulatorOverdue: boolean
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Row[]>('incidents:list')
const logRef = makeFunctionReference<
  'mutation',
  { kind: Kind; title: string; description: string; severity: Severity; peopleAffected?: number },
  { id: Id<'incidents'> }
>('incidents:logIncident')
const updateRef = makeFunctionReference<
  'mutation',
  { id: Id<'incidents'>; status?: 'open' | 'investigating' | 'closed'; action?: string; regulatorNotified?: boolean; peopleNotified?: boolean; outcome?: string },
  { success: boolean }
>('incidents:updateIncident')

const KIND_LABEL: Record<Kind, string> = { data_breach: 'Data breach', clinical: 'Clinical', security: 'Security', other: 'Other' }
const sevTone = (s: Severity) => (s === 'critical' || s === 'high' ? 'red' : s === 'medium' ? 'amber' : 'neutral')

/**
 * Incident register: personal-data breaches (tell the regulator within 72 hours of becoming
 * aware, and the people affected without delay when the risk is high), security incidents, and
 * clinical incidents physios report. Every step is recorded.
 */
export default function AdminIncidentsPage() {
  const rows = useQuery(listRef, {})
  const log = useMutation(logRef)
  const update = useMutation(updateRef)
  const [form, setForm] = useState({ kind: 'data_breach' as Kind, title: '', description: '', severity: 'medium' as Severity, people: '' })
  const [notes, setNotes] = useState<Record<string, string>>({})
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

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Platform"
        title="Incidents"
        description="Data breaches, security incidents and clinical incidents. For a breach, the NDPC must be told within 72 hours of becoming aware."
      />

      <Panel title="Log an incident">
        <div className="grid gap-3 px-5 pb-5 sm:grid-cols-3 sm:px-6">
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Kind })} className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            {(Object.keys(KIND_LABEL) as Kind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
          <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Severity })} className="h-9 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
            {(['low', 'medium', 'high', 'critical'] as Severity[]).map((s) => (
              <option key={s} value={s}>
                {s[0].toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
          <Input type="number" min={0} placeholder="People affected (if known)" value={form.people} onChange={(e) => setForm({ ...form, people: e.target.value })} />
          <Input className="sm:col-span-3" placeholder="Short title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <textarea
            className="rounded-xl border border-black/10 bg-white p-3 text-sm sm:col-span-3 dark:border-white/10 dark:bg-white/[0.04]"
            rows={3}
            placeholder="What happened, what data or people it involves, and what's been done so far"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="sm:col-span-3">
            <Button
              disabled={busy === 'log' || form.title.trim().length < 3}
              onClick={async () => {
                const ok = await run(
                  'log',
                  () => log({ kind: form.kind, title: form.title, description: form.description, severity: form.severity, peopleAffected: form.people ? Number(form.people) : undefined }),
                  'Logged, and admins alerted'
                )
                if (ok) setForm({ kind: 'data_breach', title: '', description: '', severity: 'medium', people: '' })
              }}
            >
              Log incident
            </Button>
          </div>
        </div>
      </Panel>

      <Panel title="Register">
        {rows === undefined ? (
          <Skeleton className="m-5 h-24 rounded-xl" />
        ) : rows.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="No incidents" description="Incidents admins log and physios report appear here." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {rows.map((r) => (
              <li key={r._id} className="space-y-2 px-5 py-4 text-sm sm:px-6">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge>{KIND_LABEL[r.kind]}</StatusBadge>
                  <StatusBadge tone={sevTone(r.severity)}>{r.severity}</StatusBadge>
                  <span className="font-semibold">{r.title}</span>
                  <span className="text-xs text-neutral-500">
                    {r.reporterName ?? 'Someone'} ({r.reporterRole.replace('_', ' ')}) · aware {format(r.awareAt, 'd MMM yyyy, HH:mm')}
                    {r.patientName ? ` · patient ${r.patientName}` : ''}
                    {r.peopleAffected !== undefined ? ` · ${r.peopleAffected} affected` : ''}
                  </span>
                  <StatusBadge tone={r.status === 'closed' ? 'green' : 'amber'}>{r.status}</StatusBadge>
                </div>
                <p className="whitespace-pre-line text-neutral-700 dark:text-neutral-300">{r.description}</p>
                {r.kind === 'data_breach' && r.status !== 'closed' && (
                  <div className="flex flex-wrap items-center gap-4 rounded-xl bg-neutral-50 px-3 py-2 dark:bg-white/[0.04]">
                    <label className="flex items-center gap-2">
                      <Switch
                        checked={Boolean(r.regulatorNotifiedAt)}
                        disabled={busy === r._id}
                        onCheckedChange={(v) => void run(r._id, () => update({ id: r._id, regulatorNotified: v }), v ? 'Recorded: regulator told' : 'Cleared')}
                      />
                      NDPC told
                      {r.regulatorNotifiedAt ? (
                        <span className="text-xs text-neutral-500">{format(r.regulatorNotifiedAt, 'd MMM, HH:mm')}</span>
                      ) : r.regulatorDueAt ? (
                        <span className={r.regulatorOverdue ? 'text-xs font-semibold text-[#be123c]' : 'text-xs text-neutral-500'}>
                          {r.regulatorOverdue ? `Overdue by ${formatDistanceToNowStrict(r.regulatorDueAt)}` : `Due in ${formatDistanceToNowStrict(r.regulatorDueAt)}`}
                        </span>
                      ) : null}
                    </label>
                    <label className="flex items-center gap-2">
                      <Switch
                        checked={Boolean(r.peopleNotifiedAt)}
                        disabled={busy === r._id}
                        onCheckedChange={(v) => void run(r._id, () => update({ id: r._id, peopleNotified: v }), v ? 'Recorded: people told' : 'Cleared')}
                      />
                      People affected told
                    </label>
                  </div>
                )}
                {r.actionsView.length > 0 && (
                  <ul className="space-y-0.5 text-xs text-neutral-600 dark:text-neutral-300">
                    {r.actionsView.map((a, i) => (
                      <li key={i}>
                        {format(a.at, 'd MMM HH:mm')} · {a.by}: {a.text}
                      </li>
                    ))}
                  </ul>
                )}
                {r.status === 'closed' ? (
                  r.outcome && <p className="text-xs text-neutral-500">Outcome: {r.outcome}</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input className="h-8 max-w-md text-xs" placeholder="Action taken, or the outcome to close" value={notes[r._id] ?? ''} onChange={(e) => setNotes({ ...notes, [r._id]: e.target.value })} />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8"
                      disabled={busy === r._id || !(notes[r._id] ?? '').trim()}
                      onClick={async () => {
                        if (await run(r._id, () => update({ id: r._id, action: notes[r._id], status: r.status === 'open' ? 'investigating' : undefined }), 'Action added')) setNotes({ ...notes, [r._id]: '' })
                      }}
                    >
                      Add action
                    </Button>
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={busy === r._id || (notes[r._id] ?? '').trim().length < 3}
                      onClick={() => void run(r._id, () => update({ id: r._id, status: 'closed', outcome: notes[r._id] }), 'Closed')}
                    >
                      Close with this outcome
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  )
}
