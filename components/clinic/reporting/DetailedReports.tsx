'use client'

import { useMemo, useState } from 'react'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns'
import { Download } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { downloadCsv } from '@/components/clinic/formKit'
import { Panel, StatTile, formatNaira } from '@/components/clinic/ui'

type Report = {
  truncated: boolean
  totals: { booked: number; attended: number; noShows: number; cancelled: number; newPatients: number; valueNaira: number; unpricedVisits: number }
  clinicians: {
    clinicianId: string
    name: string
    booked: number
    attended: number
    noShows: number
    cancelled: number
    attendanceRate: number | null
    patientsSeen: number
    newPatients: number
    valueNaira: number
  }[]
  services: { name: string; attended: number; valueNaira: number }[]
  sources: { name: string; patients: number; attendedVisits: number }[]
}

const reportRef = makeFunctionReference<'query', { from: number; to: number }, Report | null>('clinicReports:getDetailedReport')

type Period = 'this' | 'last' | 'three' | 'six'
const PERIODS: { value: Period; label: string }[] = [
  { value: 'this', label: 'This month' },
  { value: 'last', label: 'Last month' },
  { value: 'three', label: 'Last 3 months' },
  { value: 'six', label: 'Last 6 months' },
]

function rangeOf(period: Period) {
  const now = new Date()
  if (period === 'this') return { from: startOfMonth(now).getTime(), to: endOfMonth(now).getTime() }
  if (period === 'last') {
    const last = subMonths(now, 1)
    return { from: startOfMonth(last).getTime(), to: endOfMonth(last).getTime() }
  }
  return { from: startOfMonth(subMonths(now, period === 'three' ? 2 : 5)).getTime(), to: endOfMonth(now).getTime() }
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="border-b border-pt-line text-xs text-pt-muted">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-2.5 font-medium ${i > 0 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-pt-line text-pt-ink">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j > 0 ? 'text-right tabular-nums' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Reports › By clinician, service and source: for a period, with a spreadsheet for each.
 */
export function DetailedReports() {
  const [period, setPeriod] = useState<Period>('this')
  const range = useMemo(() => rangeOf(period), [period])
  const report = useQuery(reportRef, range)
  const label = PERIODS.find((p) => p.value === period)!.label
  const fileTag = `${format(range.from, 'yyyy-MM-dd')} to ${format(range.to, 'yyyy-MM-dd')}`

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-pt-ink">By clinician, service and source</h2>
        <ChoiceChips label="Period" value={period} options={PERIODS} onChange={setPeriod} />
      </div>

      {report === undefined ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : report === null ? null : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="Visits attended" value={report.totals.attended} hint={`${report.totals.booked} booked`} />
            <StatTile
              label="Missed"
              value={report.totals.noShows}
              hint={report.totals.attended + report.totals.noShows > 0 ? `${Math.round((report.totals.noShows / (report.totals.attended + report.totals.noShows)) * 100)}% no-show rate` : undefined}
            />
            <StatTile label="New patients" value={report.totals.newPatients} />
            <StatTile label="Visits worth" value={formatNaira(report.totals.valueNaira)} tone="green" hint={report.totals.unpricedVisits ? `${report.totals.unpricedVisits} visits had no price` : undefined} />
          </div>
          {report.truncated && <p className="text-xs text-pt-amber-fg">This period has a lot of visits; only the first 4,000 are counted. Pick a shorter period.</p>}

          <Panel
            title="By clinician"
            actions={
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadCsv(
                    `Clinicians ${fileTag}`,
                    ['Clinician', 'Booked', 'Attended', 'No-shows', 'Cancelled', 'Attendance %', 'Patients seen', 'New patients', 'Visits worth (NGN)'],
                    report.clinicians.map((c) => [c.name, c.booked, c.attended, c.noShows, c.cancelled, c.attendanceRate ?? '', c.patientsSeen, c.newPatients, c.valueNaira])
                  )
                }
              >
                <Download className="mr-1.5 h-4 w-4" />
                Spreadsheet
              </Button>
            }
            bodyClassName="p-0"
          >
            {report.clinicians.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No visits in {label.toLowerCase()}.</p>
            ) : (
              <Table
                head={['Clinician', 'Attended', 'No-shows', 'Attendance', 'New patients', 'Worth']}
                rows={report.clinicians.map((c) => [c.name, c.attended, c.noShows, c.attendanceRate === null ? '—' : `${c.attendanceRate}%`, c.newPatients, formatNaira(c.valueNaira)])}
              />
            )}
          </Panel>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel
              title="Where new patients came from"
              description="From the new patient form, or how they were added."
              actions={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadCsv(`Referral sources ${fileTag}`, ['Source', 'New patients', 'Visits attended'], report.sources.map((s) => [s.name, s.patients, s.attendedVisits]))}
                >
                  <Download className="h-4 w-4" />
                </Button>
              }
              bodyClassName="p-0"
            >
              {report.sources.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No new patients in {label.toLowerCase()}.</p>
              ) : (
                <Table head={['Source', 'Patients', 'Visits']} rows={report.sources.map((s) => [s.name, s.patients, s.attendedVisits])} />
              )}
            </Panel>
            <Panel
              title="By service"
              actions={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadCsv(`Services ${fileTag}`, ['Service', 'Visits attended', 'Worth (NGN)'], report.services.map((s) => [s.name, s.attended, s.valueNaira]))}
                >
                  <Download className="h-4 w-4" />
                </Button>
              }
              bodyClassName="p-0"
            >
              {report.services.length === 0 ? (
                <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No attended visits in {label.toLowerCase()}.</p>
              ) : (
                <Table head={['Service', 'Visits', 'Worth']} rows={report.services.map((s) => [s.name, s.attended, formatNaira(s.valueNaira)])} />
              )}
            </Panel>
          </div>
        </>
      )}
    </section>
  )
}
