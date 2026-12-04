'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Plus, ShieldCheck, Trash2 } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ConfirmDrawer, rowClass } from '@/components/clinic/formKit'
import { EmptyState, Panel, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { playSound } from '@/lib/sounds'
import { AuthorisationDrawer, BillVisitDrawer, CoverDrawer, HmoListDrawer, type BillVisitStart } from './HmoForms'
import { CLAIM_STATUS, errorText, hmoApi, priceListRef, type Authorisation, type Cover } from './hmoApi'

/**
 * A patient's HMO cover on their clinic record: enrollee ID and plan, the PA codes the HMO gave
 * (with visits left), and the visits billed to the HMO.
 */
export function PatientHmoPanel({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const { requireFullAccess } = useClinicAccess()
  const data = useQuery(hmoApi.getPatientHmo, { patientId })
  const priceList = useQuery(priceListRef, {}) ?? []
  const removeCode = useMutation(hmoApi.removeAuthorisation)
  const [coverEdit, setCoverEdit] = useState<Cover | 'new' | null>(null)
  const [codeFor, setCodeFor] = useState<Cover | null>(null)
  const [hmosOpen, setHmosOpen] = useState(false)
  const [billing, setBilling] = useState<BillVisitStart | null>(null)
  const [removing, setRemoving] = useState<Authorisation | null>(null)
  const [busy, setBusy] = useState(false)

  if (data === undefined) return <Skeleton className="h-48 rounded-3xl bg-pt-sunken" />
  if (data === null) return null

  const activeCovers = data.covers.filter((c) => c.active)
  const openCover = (cover: Cover | 'new') => requireFullAccess('HMO cover', () => setCoverEdit(cover), { allowBillingReadOnly: true })

  const confirmRemove = async () => {
    if (!removing) return
    setBusy(true)
    try {
      await removeCode({ authorisationId: removing._id })
      playSound('reject')
      toast.success('PA code removed')
      setRemoving(null)
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not remove the code.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      <Panel
        title="HMO cover"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-9" onClick={() => openCover('new')}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add cover
            </Button>
            {data.canBill && activeCovers.length > 0 && (
              <Button
                size="sm"
                className={`${primaryButtonClass} h-9`}
                onClick={() => requireFullAccess('Bill to HMO', () => setBilling({ patientId, patientName }), { allowBillingReadOnly: true })}
              >
                Bill a visit
              </Button>
            )}
          </div>
        }
      >
        {data.covers.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="No HMO cover saved"
            description="If they come through an HMO, add their enrollee ID and plan from their HMO card."
          />
        ) : (
          <ul className="divide-y divide-pt-line">
            {data.covers.map((cover) => {
              const codes = data.authorisations.filter((a) => a.coverId === cover._id)
              return (
                <li key={cover._id} className="px-5 py-4 sm:px-6">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-pt-ink">{cover.hmoName}</p>
                        {!cover.active ? (
                          <StatusBadge>Ended</StatusBadge>
                        ) : cover.expired ? (
                          <StatusBadge tone="amber">Cover date passed</StatusBadge>
                        ) : (
                          <StatusBadge tone="green">Active</StatusBadge>
                        )}
                      </div>
                      <p className="text-sm text-pt-ink">Enrollee ID {cover.enrolleeId}</p>
                      <p className="text-xs text-pt-muted">
                        {[
                          cover.plan && `${cover.plan} plan`,
                          cover.employer,
                          cover.principalName && `Dependant of ${cover.principalName}`,
                          `${cover.effectiveCopayPercent}% co-pay`,
                          cover.validUntil && `until ${format(cover.validUntil, 'd MMM yyyy')}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Button size="sm" variant="ghost" className="h-8 shrink-0" onClick={() => openCover(cover)}>
                      Edit
                    </Button>
                  </div>

                  {/* PA codes */}
                  <div className="mt-3 rounded-2xl bg-pt-sunken p-3">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-pt-faint">PA codes</p>
                      {cover.active && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => requireFullAccess('Add PA code', () => setCodeFor(cover), { allowBillingReadOnly: true })}
                        >
                          <Plus className="mr-1 h-3.5 w-3.5" />
                          Add code
                        </Button>
                      )}
                    </div>
                    {codes.length === 0 ? (
                      <p className="text-xs text-pt-muted">None yet. Ask {cover.hmoName} for a PA code before treatment starts.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {codes.map((code) => (
                          <li key={code._id} className="flex items-center gap-2 text-sm">
                            <span className="font-medium text-pt-ink">{code.code}</span>
                            <span className="min-w-0 flex-1 truncate text-xs text-pt-muted">
                              {[
                                code.sessionsApproved !== null
                                  ? `${code.sessionsUsed} of ${code.sessionsApproved} visits used`
                                  : `${code.sessionsUsed} visit${code.sessionsUsed === 1 ? '' : 's'} billed`,
                                code.validUntil && `until ${format(code.validUntil, 'd MMM')}`,
                                code.diagnosis,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            {code.expired ? (
                              <StatusBadge>Expired</StatusBadge>
                            ) : code.sessionsLeft === 0 ? (
                              <StatusBadge tone="amber">All used</StatusBadge>
                            ) : code.sessionsLeft !== null && code.sessionsLeft <= 1 ? (
                              <StatusBadge tone="amber">{code.sessionsLeft} left</StatusBadge>
                            ) : null}
                            {code.sessionsUsed === 0 && (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-pt-muted"
                                aria-label={`Remove ${code.code}`}
                                onClick={() => requireFullAccess('Remove PA code', () => setRemoving(code), { allowBillingReadOnly: true })}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Panel>

      {data.lines.length > 0 && (
        <Panel title="Visits billed to HMOs">
          <ul className="divide-y divide-pt-line">
            {data.lines.map((line) => {
              const status = line.claimStatus ? CLAIM_STATUS[line.claimStatus] : null
              return (
                <li key={line._id} className={rowClass}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-pt-ink">
                      {format(line.serviceDate, 'd MMM yyyy')} · {line.serviceName}
                    </p>
                    <p className="truncate text-xs text-pt-muted">
                      {line.hmoName}
                      {line.copayNaira > 0 ? ` · co-pay ${formatNaira(line.copayNaira)}` : ''}
                      {line.claimNumber ? ` · ${line.claimNumber}` : ' · not in a claim yet'}
                    </p>
                  </div>
                  {line.rejected ? <StatusBadge tone="red">Refused</StatusBadge> : status && <StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
                  <p className="shrink-0 text-sm font-medium tabular-nums text-pt-ink">{formatNaira(line.claimNaira)}</p>
                </li>
              )
            })}
          </ul>
        </Panel>
      )}

      <CoverDrawer
        open={coverEdit !== null}
        onClose={() => setCoverEdit(null)}
        patientId={patientId}
        cover={coverEdit === 'new' ? null : coverEdit}
        onAddHmo={
          data.canBill
            ? () => {
                setCoverEdit(null)
                setHmosOpen(true)
              }
            : undefined
        }
      />
      <AuthorisationDrawer open={codeFor !== null} onClose={() => setCodeFor(null)} cover={codeFor} />
      <HmoListDrawer open={hmosOpen} onClose={() => setHmosOpen(false)} priceList={priceList} />
      <BillVisitDrawer start={billing} onClose={() => setBilling(null)} priceList={priceList} />
      <ConfirmDrawer
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        busy={busy}
        destructive
        title={`Remove PA code ${removing?.code ?? ''}?`}
        description="Only for a code saved by mistake. No visit is billed under it."
        confirmLabel="Remove"
      />
    </div>
  )
}
