'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { ShieldCheck } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Overview = {
  messages: { _id: Id<'fraudFlags'>; kind: string; physio: string; physioId: Id<'users'> | null; patient: string; patientId: Id<'users'> | null; excerpt: string; at: number }[]
  paidDirectly: {
    _id: string
    physio: string
    physioId: Id<'users'>
    patient: string
    patientId: Id<'users'>
    amountNaira: number | null
    method: string | null
    visitAt: number
    kind: string
  }[]
  duplicates: { phoneEnding: string; accounts: { id: Id<'users'>; name: string; number: string | null; joinedAt: number }[] }[]
  failedPayments: { userId: Id<'users'>; name: string; count: number }[]
  scanned: { patients: number; failedPayments: number }
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const overviewRef = makeFunctionReference<'query', Record<string, never>, Overview>('fraudFlags:getOverview')
const decideRef = makeFunctionReference<'mutation', { flagId: Id<'fraudFlags'>; outcome: 'dismissed' | 'actioned'; note?: string }, { success: boolean }>(
  'fraudFlags:decideFlag'
)

const userHref = (id: string) => `/dashboard/admin/users/${id}`

/**
 * Fraud & abuse: signs worth a person's look. Nothing here blocks anyone by itself; suspend or
 * talk to people from their record.
 */
export default function AdminFraudPage() {
  const data = useQuery(overviewRef, {})
  const decide = useMutation(decideRef)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const close = async (id: Id<'fraudFlags'>, outcome: 'dismissed' | 'actioned') => {
    setBusy(id)
    try {
      await decide({ flagId: id, outcome, note: notes[id] })
      toast.success(outcome === 'dismissed' ? 'Dismissed' : 'Marked as dealt with')
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t do that.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Platform"
        title="Fraud & abuse"
        description="Signs worth a look: payment moved off Rehabify, duplicate accounts and repeated failed payments. Nothing is blocked automatically."
      />
      {data === undefined ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <Panel title="Asked to pay outside Rehabify" description="A physio’s chat message to a Rehabify patient about paying them directly. Flagged as it was sent.">
            {data.messages.length === 0 ? (
              <EmptyState icon={<ShieldCheck />} title="Nothing flagged" description="Messages like “pay into my account” to Rehabify patients appear here." />
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.messages.map((m) => (
                  <li key={m._id} className="space-y-2 px-5 py-3 text-sm sm:px-6">
                    <p>
                      {m.physioId ? <Link className="font-semibold underline-offset-2 hover:underline" href={userHref(m.physioId)}>{m.physio}</Link> : <span className="font-semibold">{m.physio}</span>} to{' '}
                      {m.patientId ? <Link className="underline-offset-2 hover:underline" href={userHref(m.patientId)}>{m.patient}</Link> : m.patient}
                      <span className="ml-2 text-xs text-neutral-500">{format(m.at, 'd MMM, HH:mm')}</span>
                    </p>
                    <p className="rounded-xl bg-neutral-50 px-3 py-2 text-neutral-700 dark:bg-white/[0.04] dark:text-neutral-200">“{m.excerpt}”</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input className="h-8 max-w-xs text-xs" placeholder="Note (optional)" value={notes[m._id] ?? ''} onChange={(e) => setNotes({ ...notes, [m._id]: e.target.value })} />
                      <Button size="sm" className="h-8" disabled={busy === m._id} onClick={() => void close(m._id, 'actioned')}>
                        Dealt with
                      </Button>
                      <Button size="sm" variant="ghost" className="h-8" disabled={busy === m._id} onClick={() => void close(m._id, 'dismissed')}>
                        Nothing wrong
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Said they paid directly" description="After a Rehabify visit, the patient said they paid the physio or clinic themselves (last 90 days).">
            {data.paidDirectly.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-neutral-500 sm:px-6">None.</p>
            ) : (
              <ul className="divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
                {data.paidDirectly.map((p) => (
                  <li key={p._id} className="flex flex-wrap items-center gap-2 px-5 py-2.5 sm:px-6">
                    <Link className="font-semibold hover:underline" href={userHref(p.patientId)}>{p.patient}</Link>
                    <span className="text-neutral-500">paid</span>
                    <Link className="hover:underline" href={userHref(p.physioId)}>{p.physio}</Link>
                    {p.amountNaira !== null && <StatusBadge tone="amber">₦{p.amountNaira.toLocaleString('en-NG')}{p.method ? ` · ${p.method.replace('_', ' ')}` : ''}</StatusBadge>}
                    <span className="ml-auto text-xs text-neutral-500">visit {format(p.visitAt, 'd MMM')}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Possible duplicate accounts" description={`Several patient accounts on one phone number (${data.scanned.patients.toLocaleString()} accounts checked). Merge or close the extra ones.`}>
            {data.duplicates.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-neutral-500 sm:px-6">None found.</p>
            ) : (
              <ul className="divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
                {data.duplicates.map((d) => (
                  <li key={d.phoneEnding + d.accounts[0].id} className="px-5 py-2.5 sm:px-6">
                    <span className="text-neutral-500">Phone ending {d.phoneEnding}: </span>
                    {d.accounts.map((a, i) => (
                      <span key={a.id}>
                        {i > 0 && ', '}
                        <Link className="font-medium hover:underline" href={userHref(a.id)}>
                          {a.name}
                        </Link>
                        {a.number && <span className="text-neutral-500"> ({a.number})</span>}
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Repeated failed payments" description="Three or more failed payments by one person in the last 7 days.">
            {data.failedPayments.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-neutral-500 sm:px-6">None.</p>
            ) : (
              <ul className="divide-y divide-black/[0.05] text-sm dark:divide-white/[0.06]">
                {data.failedPayments.map((f) => (
                  <li key={f.userId} className="flex items-center justify-between px-5 py-2.5 sm:px-6">
                    <Link className="font-medium hover:underline" href={userHref(f.userId)}>{f.name}</Link>
                    <StatusBadge tone="red">{f.count} failed</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </AdminPage>
  )
}
