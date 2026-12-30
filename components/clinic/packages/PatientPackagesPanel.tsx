'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MoreHorizontal, Package, Plus } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ConfirmDrawer } from '@/components/clinic/formKit'
import { EmptyState, Panel, StatusBadge, formatNaira } from '@/components/clinic/ui'
import { errorText } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { SellPackageDrawer } from './PackageForms'
import { CorrectPackageDrawer } from './PackageStart'
import { MoneyBadge } from './SessionBalance'
import { SessionBar } from './SessionBar'
import { packagesApi } from './packagesApi'
import { cn } from '@/lib/utils'

const STATUS = {
  active: { label: 'In use', tone: 'green' },
  used_up: { label: 'All used', tone: 'neutral' },
  expired: { label: 'Ended', tone: 'neutral' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
} as const

function Figure({ label, value, tone }: { label: string; value: string | number; tone?: 'amber' }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-pt-muted">{label}</dt>
      <dd className={cn('mt-0.5 break-words text-lg font-semibold tabular-nums tracking-tight', tone === 'amber' ? 'text-pt-amber-fg' : 'text-pt-ink')}>{value}</dd>
    </div>
  )
}

/** A patient's packages on their record: sessions completed and remaining, the money, and the visits each one paid for. */
export function PatientPackagesPanel({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const { requireFullAccess, isSoloPractice } = useClinicAccess()
  const invoicesHref = isSoloPractice ? '/dashboard/physiotherapist/billing' : '/dashboard/clinic/billing'
  const data = useQuery(packagesApi.getPatientPackages, { patientId })
  const setUse = useMutation(packagesApi.setVisitPackageUse)
  const cancel = useMutation(packagesApi.cancelPatientPackage)
  const [selling, setSelling] = useState(false)
  const [confirm, setConfirm] = useState<{ kind: 'return'; appointmentId: Id<'appointments'>; label: string } | { kind: 'stop'; id: Id<'patientPackages'>; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [correcting, setCorrecting] = useState<Id<'patientPackages'> | null>(null)

  if (data === undefined) return <Skeleton className="h-32 rounded-3xl bg-pt-sunken" />
  if (data === null) return null

  const run = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      if (confirm.kind === 'return') {
        await setUse({ appointmentId: confirm.appointmentId, use: false })
        toast.success('Session given back to the package')
      } else {
        await cancel({ patientPackageId: confirm.id })
        toast.success('Package stopped')
      }
      playSound('success')
      setConfirm(null)
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not change the package.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Panel
        title="Packages"
        actions={
          data.canSell && (
            <Button size="sm" variant="outline" className="h-9" onClick={() => requireFullAccess('Add a package', () => setSelling(true), { allowBillingReadOnly: true })}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add a package
            </Button>
          )
        }
      >
        {data.packages.length === 0 ? (
          <EmptyState icon={<Package />} title="No packages" description="Record a package they bought, like 10 sessions. Each visit they attend uses one." />
        ) : (
          <ul className="divide-y divide-pt-line">
            {data.packages.map((pkg) => {
              const status = STATUS[pkg.status]
              return (
                <li key={pkg._id} className="px-5 py-4 sm:px-6">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-pt-ink">{pkg.name}</p>
                        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                        {pkg.money ? <MoneyBadge money={pkg.money} /> : pkg.paid === false && <StatusBadge tone="amber">Not paid yet</StatusBadge>}
                      </div>
                      <p className="text-xs text-pt-muted">
                        {pkg.priceNaira !== null ? `${formatNaira(pkg.priceNaira)} · ` : ''}bought {format(pkg.soldAt, 'd MMM yyyy')}
                        {pkg.expiresAt ? ` · ends ${format(pkg.expiresAt, 'd MMM yyyy')}` : ''}
                      </p>
                    </div>
                    {data.canSell && pkg.status !== 'cancelled' && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-10 w-10 shrink-0 p-0" aria-label="Package actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => requireFullAccess('Correct sessions used', () => setCorrecting(pkg._id), { allowBillingReadOnly: true })}>
                            Correct sessions used
                          </DropdownMenuItem>
                          {pkg.status === 'active' && <DropdownMenuItem
                            className="text-pt-rose-fg focus:text-pt-rose-fg"
                            onClick={() => requireFullAccess('Stop package', () => setConfirm({ kind: 'stop', id: pkg._id, name: pkg.name }), { allowBillingReadOnly: true })}
                          >
                            Stop this package
                          </DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  {/* Sessions and money side by side, never mixed: they can have had 3 and still owe for 10 */}
                  <dl className={cn('mt-3 grid grid-cols-2 gap-x-4 gap-y-3', pkg.money && 'sm:grid-cols-4')}>
                    <Figure label="Completed" value={`${pkg.sessionsUsed} of ${pkg.sessionsTotal}`} />
                    <Figure label="Remaining" value={pkg.sessionsLeft} tone={pkg.status === 'active' && pkg.sessionsLeft <= 1 ? 'amber' : undefined} />
                    {pkg.money && <Figure label="Paid" value={formatNaira(pkg.money.paidNaira)} />}
                    {pkg.money && <Figure label="Outstanding" value={formatNaira(pkg.money.outstandingNaira)} tone={pkg.money.outstandingNaira > 0 ? 'amber' : undefined} />}
                  </dl>
                  <SessionBar used={pkg.sessionsUsed} total={pkg.sessionsTotal} className="mt-3 max-w-xl" />
                  {pkg.money && pkg.sessionsUsed > 0 && (
                    <p className="mt-2 text-xs text-pt-muted">
                      The {pkg.sessionsUsed} completed {pkg.sessionsUsed === 1 ? 'session is' : 'sessions are'} worth {formatNaira(pkg.money.deliveredNaira)}.
                    </p>
                  )}
                  {pkg.money && pkg.money.outstandingNaira > 0 && (
                    <p className="mt-1 text-xs text-pt-muted">
                      When they pay, mark {pkg.money.invoiceNumber} as paid in{' '}
                      <Link href={invoicesHref} className="font-medium text-pt-ink underline underline-offset-2">
                        Invoices
                      </Link>
                      .
                    </p>
                  )}
                  {pkg.usedBefore > 0 && (
                    <p className="mt-2 text-xs text-pt-muted">
                      {pkg.usedBefore} completed session{pkg.usedBefore === 1 ? ' has' : 's have'} no visit on Rehabify.
                    </p>
                  )}
                  {pkg.uses.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {pkg.uses.map((use) => (
                        <li key={use._id} className="flex items-center gap-2 text-xs text-pt-muted">
                          <span className="min-w-0 flex-1 truncate">
                            {format(use.at, 'EEE d MMM yyyy')}
                            {use.service ? ` · ${use.service}` : ''}
                            {use.how === 'manual' ? ' · counted by hand' : ''}
                          </span>
                          {data.canSell && (
                            <button
                              type="button"
                              className="shrink-0 font-medium text-pt-ink underline-offset-2 hover:underline"
                              onClick={() =>
                                requireFullAccess(
                                  'Give session back',
                                  () => setConfirm({ kind: 'return', appointmentId: use.appointmentId, label: format(use.at, 'EEE d MMM') }),
                                  { allowBillingReadOnly: true }
                                )
                              }
                            >
                              Give back
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </Panel>
      <CorrectPackageDrawer pkg={data.packages.find((p) => p._id === correcting) ?? null} patientId={patientId} onClose={() => setCorrecting(null)} />
      <SellPackageDrawer open={selling} onClose={() => setSelling(false)} patient={{ _id: patientId, name: patientName }} />
      <ConfirmDrawer
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={run}
        busy={busy}
        destructive={confirm?.kind === 'stop'}
        title={confirm?.kind === 'stop' ? `Stop ${confirm.name}?` : 'Give this session back?'}
        description={
          confirm?.kind === 'stop'
            ? 'No more visits use it. Sessions already used stay on record. Refund any money from Invoices.'
            : confirm
              ? `The visit on ${confirm.label} no longer uses a session, and it won't be counted again automatically.`
              : undefined
        }
        confirmLabel={confirm?.kind === 'stop' ? 'Stop package' : 'Give it back'}
      />
    </>
  )
}
