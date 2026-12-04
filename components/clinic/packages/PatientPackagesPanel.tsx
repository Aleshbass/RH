'use client'

import { useState } from 'react'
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
import { packagesApi } from './packagesApi'

const STATUS = {
  active: { label: 'In use', tone: 'green' },
  used_up: { label: 'All used', tone: 'neutral' },
  expired: { label: 'Ended', tone: 'neutral' },
  cancelled: { label: 'Stopped', tone: 'neutral' },
} as const

/** A patient's packages on their record: sessions left, the visits each one paid for. */
export function PatientPackagesPanel({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(packagesApi.getPatientPackages, { patientId })
  const setUse = useMutation(packagesApi.setVisitPackageUse)
  const cancel = useMutation(packagesApi.cancelPatientPackage)
  const [selling, setSelling] = useState(false)
  const [confirm, setConfirm] = useState<{ kind: 'return'; appointmentId: Id<'appointments'>; label: string } | { kind: 'stop'; id: Id<'patientPackages'>; name: string } | null>(null)
  const [busy, setBusy] = useState(false)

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
            <Button size="sm" variant="outline" className="h-9" onClick={() => requireFullAccess('Sell a package', () => setSelling(true), { allowBillingReadOnly: true })}>
              <Plus className="mr-1.5 h-4 w-4" />
              Sell a package
            </Button>
          )
        }
      >
        {data.packages.length === 0 ? (
          <EmptyState icon={<Package />} title="No packages" description="Sessions paid upfront. Each visit they attend uses one." />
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
                        {pkg.paid === false && <StatusBadge tone="amber">Not paid yet</StatusBadge>}
                      </div>
                      <p className="text-xs text-pt-muted">
                        {formatNaira(pkg.priceNaira)} · bought {format(pkg.soldAt, 'd MMM yyyy')}
                        {pkg.expiresAt ? ` · ends ${format(pkg.expiresAt, 'd MMM yyyy')}` : ''}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-pt-ink">
                      {pkg.sessionsLeft} of {pkg.sessionsTotal} left
                    </p>
                    {data.canSell && pkg.status === 'active' && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-8 w-8 shrink-0 p-0" aria-label="Package actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            className="text-pt-rose-fg focus:text-pt-rose-fg"
                            onClick={() => requireFullAccess('Stop package', () => setConfirm({ kind: 'stop', id: pkg._id, name: pkg.name }), { allowBillingReadOnly: true })}
                          >
                            Stop this package
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  {/* Sessions used, as a row of dots, then the visits */}
                  <div className="mt-2 flex flex-wrap gap-1" aria-hidden>
                    {Array.from({ length: pkg.sessionsTotal }, (_, i) => (
                      <span key={i} className={`h-2 w-5 rounded-full ${i < pkg.sessionsUsed ? 'bg-pt-primary' : 'bg-pt-sunken'}`} />
                    ))}
                  </div>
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
