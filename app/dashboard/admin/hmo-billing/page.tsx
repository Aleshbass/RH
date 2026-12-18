'use client'

/**
 * Admin › Finance › HMO billing (Rehabify Care, build prompt P11): what each HMO used in a month
 * (members activated, checks finished, physiotherapist cases), its pilot's member places, and a
 * read-only invoice draft. Kept apart from payouts and clinic fees. RH IDs only, never names.
 */
import { useMemo, useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { Download, Landmark } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'

type Row = {
  orgId: string
  name: string
  orgNumber: string
  status: string
  isDemo: boolean
  isTest: boolean
  pricingModel: string | null
  notes: string | null
  counts: { member_activated: number; assessment_completed: number; clinician_case_opened: number }
  pilotCap: number | null
  seatsUsed: number
  activatedAllTime: number
  lines: { kind: string; units: number }[]
}

const billingRef = makeFunctionReference<'query', { month: string }, Row[]>('careAnalytics:adminHmoBilling')

const LINE: Record<string, string> = {
  member_activated: 'Members activated',
  assessment_completed: 'Checks finished',
  clinician_case_opened: 'Physiotherapist cases',
}
const MODEL: Record<string, string> = { per_member_per_month: 'Per member, per month', per_assessment: 'Per check', per_case: 'Per case' }

function months(n: number) {
  const out: { id: string; label: string }[] = []
  const d = new Date()
  for (let i = 0; i < n; i++) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1))
    out.push({ id: m.toISOString().slice(0, 7), label: m.toLocaleDateString('en-NG', { month: 'long', year: 'numeric', timeZone: 'UTC' }) })
  }
  return out
}

export default function AdminHmoBillingPage() {
  const options = useMemo(() => months(12), [])
  const [month, setMonth] = useState(options[0].id)
  const rows = useQuery(billingRef, { month })

  const exportCsv = () => {
    if (!rows) return
    const lines = ['Organisation,Number,Status,Members activated,Checks finished,Physiotherapist cases,Pilot places used,Pilot cap']
    for (const r of rows) {
      if (r.isDemo) continue
      lines.push(
        [r.name, r.orgNumber, r.status, r.counts.member_activated, r.counts.assessment_completed, r.counts.clinician_case_opened, r.seatsUsed, r.pilotCap ?? '']
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      )
    }
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `hmo-billing-${month}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Finance"
        title="HMO billing"
        description="What each HMO used this month, for its invoice. Read-only drafts: the rates are in each HMO's agreement. Kept apart from payouts and clinic fees."
        actions={
          <div className="flex items-center gap-2">
            <select value={month} onChange={(e) => setMonth(e.target.value)} className="h-10 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-white/[0.04]" aria-label="Month">
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            <Button variant="outline" className="gap-1.5" onClick={exportCsv} disabled={!rows?.length}>
              <Download className="h-4 w-4" /> CSV
            </Button>
          </div>
        }
      />
      {rows === undefined ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : rows.length === 0 ? (
        <Panel>
          <EmptyState icon={<Landmark />} title="No HMOs yet" description="Approved HMO partners appear here with their usage." />
        </Panel>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((r) => (
            <Panel
              key={r.orgId}
              title={
                <span className="inline-flex flex-wrap items-center gap-2">
                  {r.name}
                  {r.isDemo && <StatusBadge tone="neutral">Demo</StatusBadge>}
                  {r.isTest && <StatusBadge tone="amber">Test</StatusBadge>}
                </span>
              }
              description={`${r.orgNumber} · ${r.pricingModel ? MODEL[r.pricingModel] ?? r.pricingModel : 'pricing not set'}`}
            >
              <div className="space-y-4 px-5 pb-5 sm:px-6">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-neutral-500">
                      <th className="pb-2 font-medium">Invoice draft</th>
                      <th className="pb-2 text-right font-medium">Units</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                    {r.lines.map((l) => (
                      <tr key={l.kind}>
                        <td className="py-2">{LINE[l.kind] ?? l.kind}</td>
                        <td className="py-2 text-right font-semibold tabular-nums">{l.units.toLocaleString('en-NG')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-neutral-500">
                  <span>
                    Pilot places: {r.seatsUsed.toLocaleString('en-NG')}
                    {r.pilotCap !== null ? ` of ${r.pilotCap.toLocaleString('en-NG')}` : ' (no cap)'}
                  </span>
                  <span>Activated so far: {r.activatedAllTime.toLocaleString('en-NG')}</span>
                </div>
                {r.notes && <p className="text-xs text-neutral-500">Notes: {r.notes}</p>}
              </div>
            </Panel>
          ))}
        </div>
      )}
    </AdminPage>
  )
}
