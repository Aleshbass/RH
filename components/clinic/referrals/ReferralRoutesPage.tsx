'use client'

/**
 * Billing › Referral routes (clinic feedback, 30 Dec 2026): who sends the practice its patients,
 * what those patients have paid, and the rebates owed. Shared by clinics and independent physios.
 */

import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from 'convex/react'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Handshake, Plus } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { downloadCsv, rowClass } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatTile, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { RouteDetailDrawer, RouteFormDrawer, rebateText } from './RouteDrawers'
import { REFERRAL_ROUTES_SINCE, routesApi, typeLabel, type RouteProfile } from './routesApi'

type Period = 'month' | 'quarter' | 'all'
const PERIODS: { value: Period; label: string }[] = [
  { value: 'month', label: 'This month' },
  { value: 'quarter', label: 'Last 3 months' },
  { value: 'all', label: 'All time' },
]
const plural = (n: number) => `${n} patient${n === 1 ? '' : 's'}`

export function ReferralRoutesPage({ tabs, patientHref }: { tabs: ReactNode; patientHref: (patientId: string) => string }) {
  const { canUse, requireFullAccess } = useClinicAccess()
  const allowed = canUse('billing')
  const [period, setPeriod] = useState<Period>('all')
  const from = useMemo(() => {
    const now = new Date()
    return period === 'all' ? undefined : new Date(now.getFullYear(), now.getMonth() - (period === 'quarter' ? 2 : 0), 1).getTime()
  }, [period])
  const overview = useQuery(routesApi.overview, allowed ? { from } : 'skip')
  const [openId, setOpenId] = useState<Id<'referralRoutes'> | null>(null)
  const [editing, setEditing] = useState<{ route: RouteProfile | null; patients: number } | null>(null)
  const act = (name: string, fn: () => void) => void requireFullAccess(name, fn, { allowBillingReadOnly: true })

  if (!allowed) {
    return (
      <PageShell title="Referral routes">
        <Panel>
          <EmptyState icon={<Handshake className="h-8 w-8" />} title="Your role doesn't include Billing" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }

  return (
    <PageShell
      title={
        <span className="inline-flex items-center gap-2">
          Referral routes <NewTag since={REFERRAL_ROUTES_SINCE} />
        </span>
      }
      description="Who sends you patients, and the rebates you owe them."
      info="Choose the route when you add a patient, or from their record. Rebates come from what those patients have paid you on invoices, less refunds. HMO claims aren’t counted."
      actions={
        <Button size="sm" className={primaryButtonClass} onClick={() => act('Add a referral route', () => setEditing({ route: null, patients: 0 }))}>
          <Plus className="mr-1.5 h-4 w-4" />
          Add a route
        </Button>
      }
    >
      {tabs}
      <ChoiceChips label="Period" value={period} options={PERIODS} onChange={setPeriod} />
      {!overview ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatTile label="Patients referred" value={overview.totals.patients} hint={PERIODS.find((p) => p.value === period)?.label} />
            <StatTile label="Paid by those patients" value={formatNaira(overview.totals.paidNaira)} hint="All they’ve paid so far" />
            <StatTile
              label="Rebates to pay"
              value={formatNaira(overview.totals.rebateOwedNaira)}
              hint={`All time. ${formatNaira(overview.totals.rebatePaidNaira)} paid so far`}
              tone={overview.totals.rebateOwedNaira > 0 ? 'attention' : 'default'}
            />
          </div>
          <Panel
            title="Your routes"
            actions={
              overview.routes.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    downloadCsv(
                      `Referral routes ${PERIODS.find((p) => p.value === period)?.label.toLowerCase()}`,
                      ['Route', 'Type', 'Area', 'Contact', 'Phone', 'Patients', 'Paid by patients (NGN)', 'Rebate', 'Rebate all time (NGN)', 'Rebate paid (NGN)', 'Rebate to pay (NGN)'],
                      overview.routes.map((r) => [r.name, typeLabel(r.type), r.area, r.contactName, r.phone, r.patients, r.paidNaira, rebateText(r.rebate), r.rebateEarnedNaira, r.rebatePaidNaira, r.rebateOwedNaira])
                    )
                  }
                >
                  Download
                </Button>
              )
            }
          >
            {overview.routes.length === 0 ? (
              <EmptyState
                icon={<Handshake className="h-8 w-8" />}
                title="No referral routes yet"
                description="Add the pharmacies, doctors and health centres that send you patients. Then choose one each time you add a patient."
              />
            ) : (
              <ul className="divide-y divide-pt-line">
                {overview.routes.map((r) => (
                  <li key={r._id}>
                    <button type="button" onClick={() => setOpenId(r._id)} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-pt-ink">
                          <span className="min-w-0 break-words">{r.name}</span>
                          {!r.active && <StatusBadge>Hidden</StatusBadge>}
                          {r.rebateOwedNaira > 0 && <StatusBadge tone="amber">{formatNaira(r.rebateOwedNaira)} to pay</StatusBadge>}
                        </p>
                        <p className="mt-0.5 text-xs text-pt-muted">{r.general ? 'General' : [typeLabel(r.type), r.area, r.rebate && rebateText(r.rebate)].filter(Boolean).join(' · ')}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-pt-ink">{plural(r.patients)}</p>
                        <p className="text-xs tabular-nums text-pt-muted">{formatNaira(r.paidNaira)} paid</p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
      <RouteDetailDrawer
        routeId={editing ? null : openId}
        onClose={() => setOpenId(null)}
        onEdit={(route, patients) => setEditing({ route, patients })}
        patientHref={patientHref}
        act={act}
      />
      <RouteFormDrawer open={Boolean(editing)} route={editing?.route ?? null} patients={editing?.patients} onClose={() => setEditing(null)} />
    </PageShell>
  )
}
