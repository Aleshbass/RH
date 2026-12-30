'use client'

/**
 * How a session package stands, in the clinic's words: "3 of 10 completed, 7 remaining", with the
 * money (received, outstanding) beside it and never mixed in. The strip sits at the top of a
 * patient's record and in a visit's drawer; the full list is PatientPackagesPanel.
 */

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { ArrowRight, Package, Plus } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { StatusBadge, formatNaira } from '@/components/clinic/ui'
import { cn } from '@/lib/utils'
import { SellPackageDrawer } from './PackageForms'
import { SessionBar } from './SessionBar'
import { packagesApi, type PackageMoney } from './packagesApi'

/** When package balances went live: the "New" tag shows for 72 hours from here. */
export const PACKAGE_BALANCE_SINCE = '2026-12-30T05:00:00Z'

/** Paid, part paid or outstanding, in one badge. */
export function MoneyBadge({ money }: { money: PackageMoney | null | undefined }) {
  if (!money) return null
  if (money.state === 'void') return <StatusBadge>Invoice cancelled</StatusBadge>
  if (money.outstandingNaira > 0) return <StatusBadge tone="amber">{formatNaira(money.outstandingNaira)} outstanding</StatusBadge>
  if (money.state === 'paid') return <StatusBadge tone="green">Paid {formatNaira(money.paidNaira)}</StatusBadge>
  return null
}

/**
 * The patient's package at a glance. With none, whoever handles billing can add one here; others
 * see nothing.
 */
export function PackageStrip({
  patientId,
  patientName,
  href,
  offerAdd = true,
  className,
}: {
  patientId: Id<'users'>
  patientName: string
  /** The packages list on their record; left out when that's already on screen */
  href?: string
  /** With no package yet, show a line to add one (whoever handles billing) */
  offerAdd?: boolean
  className?: string
}) {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(packagesApi.getPatientPackages, { patientId })
  const [adding, setAdding] = useState(false)
  if (!data) return null

  const active = data.packages.filter((p) => p.status === 'active')
  // The one the next visit uses: ending soonest, then the oldest. Else the last one they finished.
  const current =
    [...active].sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.soldAt - b.soldAt)[0] ??
    data.packages.find((p) => p.status === 'used_up')
  if (!current && (!data.canSell || !offerAdd)) return null

  const add = () => requireFullAccess('Add a package', () => setAdding(true), { allowBillingReadOnly: true })
  const drawer = <SellPackageDrawer open={adding} onClose={() => setAdding(false)} patient={{ _id: patientId, name: patientName }} />

  if (!current) {
    return (
      <>
        <section className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-pt-line bg-pt-surface px-4 py-3', className)} aria-label="Session package">
          <Package className="h-4 w-4 shrink-0 text-pt-muted" aria-hidden />
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-sm text-pt-muted">
            No session package yet
            <NewTag since={PACKAGE_BALANCE_SINCE} />
          </p>
          <Button size="sm" variant="outline" className="h-10 rounded-xl" onClick={add}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add a package
          </Button>
        </section>
        {drawer}
      </>
    )
  }

  const done = current.sessionsLeft === 0
  return (
    <>
      <section className={cn('rounded-2xl border border-pt-line bg-pt-surface p-4', className)} aria-label="Session package">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-pt-muted">
              <span className="truncate">{current.name}</span>
              {active.length > 1 && <span>and {active.length - 1} more</span>}
              <NewTag since={PACKAGE_BALANCE_SINCE} />
            </p>
            <p className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight text-pt-ink">
              {current.sessionsUsed} of {current.sessionsTotal} completed
              <span className={cn('ml-2 text-base font-medium', current.sessionsLeft <= 1 ? 'text-pt-amber-fg' : 'text-pt-muted')}>
                {current.sessionsLeft} remaining
              </span>
            </p>
          </div>
          <MoneyBadge money={current.money} />
        </div>
        <SessionBar used={current.sessionsUsed} total={current.sessionsTotal} className="mt-3" />
        {(href || (done && data.canSell)) && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            {href ? (
              <Link href={href} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-pt-ink underline-offset-2 hover:underline">
                Visits and payments
                <ArrowRight className="h-3 w-3" />
              </Link>
            ) : (
              <span />
            )}
            {done && data.canSell && (
              <Button size="sm" variant="outline" className="h-10 rounded-xl" onClick={add}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add the next package
              </Button>
            )}
          </div>
        )}
      </section>
      {drawer}
    </>
  )
}
