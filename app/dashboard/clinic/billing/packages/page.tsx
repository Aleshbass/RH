'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { format } from 'date-fns'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Package, Percent, Plus } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { rowClass } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatTile, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { PackageFormDrawer, SellPackageDrawer, VoucherFormDrawer } from '@/components/clinic/packages/PackageForms'
import { packagesApi, type PackageItem, type Voucher } from '@/components/clinic/packages/packagesApi'

/**
 * Billing › Packages & vouchers: the packages the clinic sells, who is using one now (and how many
 * sessions they have left), and the discount codes the front desk can use.
 */
export default function ClinicPackagesPage() {
  const { canUse, requireFullAccess } = useClinicAccess()
  const allowed = canUse('billing')
  const overview = useQuery(packagesApi.getPackagesOverview, allowed ? {} : 'skip')
  const packages = useQuery(packagesApi.listPackages, allowed ? {} : 'skip')
  const vouchers = useQuery(packagesApi.listVouchers, allowed ? {} : 'skip')
  const [editPackage, setEditPackage] = useState<PackageItem | 'new' | null>(null)
  const [editVoucher, setEditVoucher] = useState<Voucher | 'new' | null>(null)
  const [selling, setSelling] = useState(false)
  const act = (name: string, fn: () => void) => requireFullAccess(name, fn, { allowBillingReadOnly: true })

  if (!allowed) {
    return (
      <PageShell title="Packages & vouchers">
        <Panel>
          <EmptyState icon={<Package className="h-8 w-8" />} title="Your role doesn't include Billing" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }
  if (!overview || packages === undefined || vouchers === undefined) {
    return (
      <PageShell title="Packages & vouchers">
        <BillingTabs />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </PageShell>
    )
  }

  return (
    <PageShell
      title="Packages & vouchers"
      description="Sessions paid upfront, and discount codes for your front desk."
      info="When a patient with a package attends a visit (marked attended by the clinic or their clinician), one session is used automatically. Visits billed to an HMO don't use one. You can count or give back a session by hand on the patient's record (Payments tab)."
      actions={
        <Button size="sm" className={primaryButtonClass} onClick={() => act('Sell a package', () => setSelling(true))}>
          <Plus className="mr-1.5 h-4 w-4" />
          Sell a package
        </Button>
      }
    >
      <BillingTabs />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Patients on a package" value={overview.stats.activeCount} hint={`${overview.stats.sessionsLeft} sessions still to use`} />
        <StatTile
          label="Packages sold this month"
          value={formatNaira(overview.stats.soldThisMonthNaira)}
          hint={`${overview.stats.soldThisMonthCount} package${overview.stats.soldThisMonthCount === 1 ? '' : 's'}`}
          tone="green"
        />
        <StatTile label="Vouchers you can use" value={vouchers.filter((v) => v.usable).length} hint={`${vouchers.reduce((s, v) => s + v.uses, 0)} uses so far`} />
      </div>

      <Panel
        title="Packages you sell"
        actions={
          <Button size="sm" variant="outline" onClick={() => act('Add a package', () => setEditPackage('new'))}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add package
          </Button>
        }
      >
        {packages.length === 0 ? (
          <EmptyState
            icon={<Package className="h-8 w-8" />}
            title="No packages yet"
            description="Add the packages you sell, like 5 or 10 sessions at a price. You can also sell a one-off package."
          />
        ) : (
          <ul className="divide-y divide-pt-line">
            {packages.map((item) => (
              <li key={item._id}>
                <button type="button" onClick={() => act('Edit package', () => setEditPackage(item))} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-pt-ink">{item.name}</p>
                    <p className="truncate text-xs text-pt-muted">
                      {item.sessions} sessions · {formatNaira(item.priceNaira / item.sessions)} each
                      {item.validDays ? ` · use within ${item.validDays} days` : ''}
                    </p>
                  </div>
                  {!item.active && <StatusBadge>Not sold</StatusBadge>}
                  <p className="shrink-0 text-sm font-semibold tabular-nums text-pt-ink">{formatNaira(item.priceNaira)}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Patients on a package" description="Ending soonest first.">
        {overview.active.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">No patient has a package in use.</p>
        ) : (
          <ul className="divide-y divide-pt-line">
            {overview.active.map((row) => (
              <li key={row._id} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <Link href={`/dashboard/clinic/patients/${row.patientId}?tab=payments`} className="truncate text-sm font-medium text-pt-ink hover:underline">
                    {row.patientName}
                  </Link>
                  <p className="truncate text-xs text-pt-muted">
                    {row.name} · bought {format(row.soldAt, 'd MMM')}
                    {row.expiresAt ? ` · ends ${format(row.expiresAt, 'd MMM yyyy')}` : ''}
                  </p>
                </div>
                {row.status === 'expired' ? (
                  <StatusBadge>Ended</StatusBadge>
                ) : row.sessionsLeft <= 1 ? (
                  <StatusBadge tone="amber">{row.sessionsLeft} left</StatusBadge>
                ) : null}
                <p className="shrink-0 text-sm tabular-nums text-pt-ink">
                  {row.sessionsLeft} of {row.sessionsTotal} left
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title="Vouchers"
        description="Codes the front desk types in when asking for a payment, recording one, or selling a package."
        actions={
          <Button size="sm" variant="outline" onClick={() => act('Add a voucher', () => setEditVoucher('new'))}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add voucher
          </Button>
        }
      >
        {vouchers.length === 0 ? (
          <EmptyState icon={<Percent className="h-8 w-8" />} title="No vouchers yet" description="Add a code like JAN10 for 10% off, for promotions or loyal patients." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {vouchers.map((voucher) => (
              <li key={voucher._id}>
                <button type="button" onClick={() => act('Edit voucher', () => setEditVoucher(voucher))} className={`${rowClass} w-full text-left hover:bg-pt-hover`}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-sm font-semibold text-pt-ink">{voucher.code}</p>
                    <p className="truncate text-xs text-pt-muted">
                      {voucher.kind === 'percent' ? `${voucher.value}% off` : `${formatNaira(voucher.value)} off`} · used {voucher.uses}
                      {voucher.maxUses ? ` of ${voucher.maxUses}` : ''}
                      {voucher.expiresAt ? ` · ends ${format(voucher.expiresAt, 'd MMM yyyy')}` : ''}
                      {voucher.note ? ` · ${voucher.note}` : ''}
                    </p>
                  </div>
                  {voucher.usable ? <StatusBadge tone="green">Active</StatusBadge> : <StatusBadge>Not usable</StatusBadge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <PackageFormDrawer open={editPackage !== null} onClose={() => setEditPackage(null)} item={editPackage === 'new' ? null : editPackage} />
      <VoucherFormDrawer open={editVoucher !== null} onClose={() => setEditVoucher(null)} voucher={editVoucher === 'new' ? null : editVoucher} />
      <SellPackageDrawer open={selling} onClose={() => setSelling(false)} />
    </PageShell>
  )
}
