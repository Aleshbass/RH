'use client'

import { useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { Download } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, FilterChips, PageHeader, Panel, StatTile } from '@/components/admin/ui'
import { downloadCsv } from '@/components/clinic/formKit'

type Growth = {
  days: number
  funnel: { step: string; count: number }[]
  repeatVisitRate: number | null
  attendedPatients: number
  cohorts: { month: string; size: number; activePercent: number[] }[]
  takeRate: { paidNaira: number; platformFeeNaira: number; gatewayFeesNaira: number; percent: number | null; bookings: number }
  cities: { city: string; physios: number; patients: number; patientsPerPhysio: number | null }[]
  capped: boolean
}

// Plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const growthRef = makeFunctionReference<'query', { days?: number }, Growth>('adminMetrics:getGrowthMetrics')

const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })
type Window = '30' | '90' | '180' | '365'

/**
 * Growth & retention: the patient funnel, how many come back, cohorts by month joined, Rehabify's
 * take on Care bookings, and physios against patients by city (convex/adminMetrics.ts).
 * Single-series charts: one green, values in text, the numbers also in a table or tooltip.
 */
export default function AdminGrowthPage() {
  const [windowDays, setWindowDays] = useState<Window>('90')
  const data = useQuery(growthRef, { days: Number(windowDays) })
  const top = data ? Math.max(1, data.funnel[0]?.count ?? 1) : 1

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Overview"
        title="Growth & retention"
        description="Where patients drop off, who comes back, what Rehabify keeps, and where more physios are needed."
      />
      <FilterChips<Window>
        value={windowDays}
        onChange={setWindowDays}
        options={[
          { value: '30', label: '30 days' },
          { value: '90', label: '90 days' },
          { value: '180', label: '6 months' },
          { value: '365', label: '12 months' },
        ]}
      />
      {data === undefined ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatTile label="Repeat-visit rate" value={data.repeatVisitRate === null ? '–' : `${data.repeatVisitRate}%`} hint={`of ${data.attendedPatients.toLocaleString()} patients seen`} />
            <StatTile label="Take rate (Care)" value={data.takeRate.percent === null ? '–' : `${data.takeRate.percent}%`} hint="platform fee ÷ what patients paid" />
            <StatTile label="Paid for Care" value={naira(data.takeRate.paidNaira)} hint={`${data.takeRate.bookings.toLocaleString()} bookings`} />
            <StatTile label="Platform fees" value={naira(data.takeRate.platformFeeNaira)} hint={`card fees ${naira(data.takeRate.gatewayFeesNaira)}`} />
          </div>

          <Panel title="Patient funnel" description={`Patients who joined in the last ${data.days} days, and how far they got.`}>
            <ol className="space-y-2 px-5 pb-5 sm:px-6" aria-label="Patient funnel">
              {data.funnel.map((s, i) => {
                const pct = Math.round((s.count / top) * 100)
                const fromPrev = i > 0 && data.funnel[i - 1].count ? Math.round((s.count / data.funnel[i - 1].count) * 100) : null
                return (
                  <li key={s.step} className="grid grid-cols-[10rem_1fr_6rem] items-center gap-3 text-sm" title={`${s.step}: ${s.count.toLocaleString()} (${pct}% of joined)`}>
                    <span className="text-neutral-700 dark:text-neutral-300">{s.step}</span>
                    <span className="h-6 rounded-[4px] bg-neutral-100 dark:bg-white/[0.06]">
                      <span className="block h-6 rounded-[4px] bg-[#00cd0f]" style={{ width: `${Math.max(pct, s.count ? 1 : 0)}%` }} />
                    </span>
                    <span className="text-right tabular-nums">
                      <span className="font-semibold text-rh-ink dark:text-white">{s.count.toLocaleString()}</span>
                      {fromPrev !== null && <span className="ml-1 text-xs text-neutral-500">{fromPrev}%</span>}
                    </span>
                  </li>
                )
              })}
            </ol>
          </Panel>

          <Panel title="Cohorts" description="Patients by month joined, and the share with an attended visit in each month after.">
            <div className="overflow-x-auto px-5 pb-5 sm:px-6">
              <table className="w-full min-w-[32rem] border-separate border-spacing-[2px] text-sm">
                <thead>
                  <tr className="text-xs text-neutral-500">
                    <th className="text-left font-medium">Joined</th>
                    <th className="text-right font-medium">Patients</th>
                    {[0, 1, 2, 3, 4, 5].map((m) => (
                      <th key={m} className="font-medium">{m === 0 ? 'Same month' : `+${m}`}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.cohorts.map((c) => (
                    <tr key={c.month}>
                      <td className="pr-2">{monthLabel(c.month)}</td>
                      <td className="pr-2 text-right tabular-nums">{c.size.toLocaleString()}</td>
                      {[0, 1, 2, 3, 4, 5].map((m) => {
                        const v = c.activePercent[m]
                        return (
                          <td
                            key={m}
                            className="h-8 rounded-[4px] text-center tabular-nums text-rh-ink"
                            style={v === undefined ? undefined : { backgroundColor: `rgba(0, 205, 15, ${0.08 + (Math.min(v, 60) / 60) * 0.72})` }}
                            title={v === undefined ? undefined : `${monthLabel(c.month)} joiners, month +${m}: ${v}% had a visit`}
                          >
                            {v === undefined ? '' : `${v}%`}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            title="Physios and patients by city"
            description="Listed independent and network physios, against patients seen in the window. A high number per physio means more physios are needed there."
            actions={
              <Button
                size="sm"
                variant="outline"
                className="h-9"
                onClick={() =>
                  downloadCsv(
                    `rehabify-supply-demand-${new Date().toISOString().slice(0, 10)}.csv`,
                    ['City', 'Physios listed', 'Patients seen', 'Patients per physio'],
                    data.cities.map((c) => [c.city, c.physios, c.patients, c.patientsPerPhysio ?? ''])
                  )
                }
              >
                <Download className="mr-1.5 h-4 w-4" /> CSV
              </Button>
            }
          >
            <div className="overflow-x-auto px-5 pb-5 sm:px-6">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-neutral-500">
                    <th className="py-1 text-left font-medium">City</th>
                    <th className="py-1 text-right font-medium">Physios</th>
                    <th className="py-1 text-right font-medium">Patients</th>
                    <th className="py-1 text-right font-medium">Per physio</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                  {data.cities.map((c) => (
                    <tr key={c.city}>
                      <td className="py-1.5">{c.city}</td>
                      <td className="py-1.5 text-right tabular-nums">{c.physios}</td>
                      <td className="py-1.5 text-right tabular-nums">{c.patients}</td>
                      <td className={`py-1.5 text-right tabular-nums ${c.physios === 0 && c.patients > 0 ? 'font-semibold text-[#be123c]' : ''}`}>
                        {c.patientsPerPhysio ?? (c.patients > 0 ? 'No physio' : '–')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          {data.capped && <p className="text-xs text-neutral-500">Counts are from the most recent 8,000 patients and 12,000 visits.</p>}
        </>
      )}
    </AdminPage>
  )
}
