'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Building2, FileText, Loader2, MoreHorizontal, Plus, ShieldCheck } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { ConfirmDrawer, Field, FormDrawer, inputClass, rowClass } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatTile, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { BillVisitDrawer, HmoListDrawer, type BillVisitStart } from '@/components/clinic/hmo/HmoForms'
import { ClaimPaymentDrawer } from '@/components/clinic/hmo/ClaimPaymentDrawer'
import {
  CLAIM_STATUS,
  errorText,
  hmoApi,
  priceListRef,
  type ClaimRow,
  type UnclaimedLine,
} from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'

/**
 * Billing › HMO claims. Visits of patients with HMO cover are billed to their HMO at the agreed
 * price (co-pay apart), collected into one claim per HMO, sent, and paid. What's still owed is
 * always on top.
 */
export default function ClinicHmoClaimsPage() {
  const { canUse, requireFullAccess } = useClinicAccess()
  const overview = useQuery(hmoApi.getHmoClaimsOverview, canUse('billing') ? {} : 'skip')
  const priceList = useQuery(priceListRef, {}) ?? []
  const [hmosOpen, setHmosOpen] = useState(false)
  const [billing, setBilling] = useState<BillVisitStart | null>(null)
  const [claimFor, setClaimFor] = useState<{ hmoId: Id<'clinicHmos'>; hmoName: string; lines: UnclaimedLine[] } | null>(null)
  const [paymentFor, setPaymentFor] = useState<ClaimRow | null>(null)
  const [confirm, setConfirm] = useState<
    | { kind: 'submit' | 'queried' | 'rejected' | 'draft' | 'delete' | 'clearPayments'; claim: ClaimRow }
    | { kind: 'unbill'; line: UnclaimedLine }
    | null
  >(null)
  const [busy, setBusy] = useState(false)
  const setStatus = useMutation(hmoApi.setClaimStatus)
  const deleteDraft = useMutation(hmoApi.deleteDraftClaim)
  const clearPayments = useMutation(hmoApi.clearClaimPayments)
  const removeLine = useMutation(hmoApi.removeClaimLine)

  const unclaimedByHmo = useMemo(() => {
    const groups = new Map<string, { hmoId: Id<'clinicHmos'>; hmoName: string; lines: UnclaimedLine[] }>()
    for (const line of overview?.unbatched ?? []) {
      const group = groups.get(line.hmoId) ?? { hmoId: line.hmoId, hmoName: line.hmoName, lines: [] }
      group.lines.push(line)
      groups.set(line.hmoId, group)
    }
    return [...groups.values()]
  }, [overview])

  if (!canUse('billing')) {
    return (
      <PageShell title="HMO claims">
        <Panel>
          <EmptyState icon={<ShieldCheck className="h-8 w-8" />} title="Your role doesn't include Billing" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }

  // null: signed out or no longer on the team (the portal sends them on); show the loading state meanwhile
  if (!overview) {
    return (
      <PageShell title="HMO claims">
        <BillingTabs />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-80 rounded-xl" />
      </PageShell>
    )
  }

  const runConfirm = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      if (confirm.kind === 'unbill') {
        const result = await removeLine({ lineId: confirm.line._id })
        toast.success('Taken off the HMO bill', {
          description: result.copayInvoiceKept ? 'Its co-pay invoice is still on Invoices: cancel it there if it was a mistake.' : undefined,
        })
      } else if (confirm.kind === 'delete') {
        await deleteDraft({ batchId: confirm.claim._id })
        toast.success('Claim deleted. Its visits are back under “Billed, not claimed”.')
      } else if (confirm.kind === 'clearPayments') {
        await clearPayments({ batchId: confirm.claim._id })
        toast.success('Payments cleared. The claim is back to sent.')
      } else {
        await setStatus({ batchId: confirm.claim._id, status: confirm.kind === 'submit' ? 'submitted' : confirm.kind })
        toast.success(
          confirm.kind === 'submit'
            ? 'Claim marked as sent'
            : confirm.kind === 'queried'
              ? 'Claim marked as queried'
              : confirm.kind === 'rejected'
                ? 'Claim marked as rejected'
                : 'Claim is back to not sent'
        )
      }
      playSound('success')
      setConfirm(null)
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not update the claim. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const noHmos = overview.hmoCount === 0

  return (
    <PageShell
      title="HMO claims"
      description="Bill visits to patients' HMOs, send one claim per HMO, and track what they pay."
      info="Add each HMO with the prices you agreed. On a patient's record (HMO tab) save their enrollee ID and PA codes. Attended visits of covered patients then show here to bill; billed visits go into a claim you send to the HMO and mark paid when the money arrives."
      actions={
        <>
          <Button size="sm" variant="outline" onClick={() => requireFullAccess('Edit HMOs', () => setHmosOpen(true), { allowBillingReadOnly: true })}>
            <Building2 className="mr-1.5 h-4 w-4" />
            Your HMOs
          </Button>
        </>
      }
    >
      <BillingTabs />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile
          label="Owed by HMOs"
          value={formatNaira(overview.stats.owedNaira)}
          hint={overview.stats.notClaimedNaira > 0 ? `${formatNaira(overview.stats.notClaimedNaira)} not in a claim yet` : 'Billed and claimed'}
          tone={overview.stats.owedNaira > 0 ? 'attention' : 'default'}
        />
        <StatTile
          label="Waiting on sent claims"
          value={formatNaira(overview.stats.awaitingNaira)}
          hint={`${overview.stats.awaitingCount} claim${overview.stats.awaitingCount === 1 ? '' : 's'} sent`}
        />
        <StatTile label="Paid by HMOs this month" value={formatNaira(overview.stats.paidThisMonthNaira)} tone="green" />
      </div>

      {noHmos ? (
        <Panel>
          <EmptyState
            icon={<ShieldCheck className="h-8 w-8" />}
            title="Add the HMOs you work with"
            description="Each HMO with the prices you agreed and the usual co-pay. Then add patients' cover on their record, and their visits show here to bill."
            action={
              <Button className={primaryButtonClass} onClick={() => requireFullAccess('Edit HMOs', () => setHmosOpen(true), { allowBillingReadOnly: true })}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add an HMO
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          {/* Visits to bill */}
          <Panel
            title="Visits to bill"
            description={
              overview.coveredPatients > 0
                ? `Attended visits in the last 90 days of the ${overview.coveredPatients} patient${overview.coveredPatients === 1 ? '' : 's'} with HMO cover, not billed yet.`
                : 'No patient has HMO cover yet. Add it on their record, in the HMO tab.'
            }
          >
            {overview.toBill.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Nothing to bill. Visits show here once they&apos;re marked attended.</p>
            ) : (
              <ul className="divide-y divide-pt-line">
                {overview.toBill.map((visit) => (
                  <li key={visit.appointmentId} className={rowClass}>
                    <div className="min-w-0 flex-1">
                      <Link href={`/dashboard/clinic/patients/${visit.patientId}?tab=hmo`} className="truncate text-sm font-medium text-pt-ink hover:underline">
                        {visit.patientName}
                      </Link>
                      <p className="truncate text-xs text-pt-muted">
                        {format(visit.startTime, 'EEE d MMM')} · {visit.serviceType} · {visit.hmoName} {visit.enrolleeId}
                      </p>
                    </div>
                    {visit.suggestedPriceNaira !== null && (
                      <p className="hidden shrink-0 text-sm tabular-nums text-pt-muted sm:block">{formatNaira(visit.suggestedPriceNaira)}</p>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      onClick={() =>
                        requireFullAccess(
                          'Bill to HMO',
                          () =>
                            setBilling({
                              patientId: visit.patientId,
                              patientName: visit.patientName,
                              appointmentId: visit.appointmentId,
                              serviceDate: visit.startTime,
                              serviceName: visit.serviceType,
                              coverId: visit.coverId,
                              priceNaira: visit.suggestedPriceNaira,
                            }),
                          { allowBillingReadOnly: true }
                        )
                      }
                    >
                      Bill to HMO
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {/* Billed, not in a claim */}
          <Panel title="Billed, not claimed yet" description="Put them into a claim for each HMO when you're ready to send it (usually once a month).">
            {unclaimedByHmo.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-pt-muted sm:px-6">Every billed visit is in a claim.</p>
            ) : (
              <div className="divide-y divide-pt-line">
                {unclaimedByHmo.map((group) => {
                  const total = group.lines.reduce((s, l) => s + l.claimNaira, 0)
                  return (
                    <div key={group.hmoId}>
                      <div className="flex flex-wrap items-center gap-3 bg-pt-sunken/60 px-5 py-2.5 sm:px-6">
                        <p className="min-w-0 flex-1 text-sm font-semibold text-pt-ink">
                          {group.hmoName}
                          <span className="ml-2 font-normal text-pt-muted">
                            {group.lines.length} visit{group.lines.length === 1 ? '' : 's'} · {formatNaira(total)}
                          </span>
                        </p>
                        <Button
                          size="sm"
                          className={primaryButtonClass}
                          onClick={() => requireFullAccess('Create claim', () => setClaimFor(group), { allowBillingReadOnly: true })}
                        >
                          Create claim
                        </Button>
                      </div>
                      <ul className="divide-y divide-pt-line">
                        {group.lines.map((line) => (
                          <li key={line._id} className={rowClass}>
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm text-pt-ink">{line.patientName}</p>
                              <p className="truncate text-xs text-pt-muted">
                                {format(line.serviceDate, 'd MMM yyyy')} · {line.serviceName} · {line.enrolleeId}
                                {line.copayNaira > 0 ? ` · co-pay ${formatNaira(line.copayNaira)}` : ''}
                              </p>
                            </div>
                            <p className="shrink-0 text-sm font-medium tabular-nums text-pt-ink">{formatNaira(line.claimNaira)}</p>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button size="sm" variant="ghost" className="h-8 w-8 shrink-0 p-0" aria-label="Visit actions">
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  className="text-pt-rose-fg focus:text-pt-rose-fg"
                                  onClick={() => requireFullAccess('Take off HMO bill', () => setConfirm({ kind: 'unbill', line }), { allowBillingReadOnly: true })}
                                >
                                  Take off the HMO bill
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>

          {/* Claims */}
          <Panel title="Claims">
            {overview.claims.length === 0 ? (
              <EmptyState icon={<FileText className="h-8 w-8" />} title="No claims yet" description="Claims you create from billed visits show here." />
            ) : (
              <ul className="divide-y divide-pt-line">
                {overview.claims.map((claim) => {
                  const status = CLAIM_STATUS[claim.status]
                  const owed = Math.max(0, (claim.approvedNaira ?? claim.claimedNaira) - claim.paidNaira)
                  return (
                    <li key={claim._id} className={rowClass}>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Link href={`/dashboard/clinic/billing/hmo/${claim._id}`} className="truncate text-sm font-medium text-pt-ink hover:underline">
                            {claim.hmoName} · {claim.periodLabel}
                          </Link>
                          <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
                          {claim.overdue && <StatusBadge tone="red">Payment late</StatusBadge>}
                        </div>
                        <p className="truncate text-xs text-pt-muted">
                          {claim.claimNumber} · {claim.lineCount} visit{claim.lineCount === 1 ? '' : 's'}
                          {claim.submittedAt ? ` · sent ${format(claim.submittedAt, 'd MMM')}` : ''}
                          {claim.paidNaira > 0 ? ` · paid ${formatNaira(claim.paidNaira)}` : ''}
                          {claim.approvedNaira !== null && claim.approvedNaira !== claim.claimedNaira ? ` · approved ${formatNaira(claim.approvedNaira)}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-pt-ink">{formatNaira(claim.claimedNaira)}</p>
                        {owed > 0 && claim.status !== 'draft' && claim.status !== 'rejected' && (
                          <p className="text-xs tabular-nums text-pt-muted">{formatNaira(owed)} owed</p>
                        )}
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-8 w-8 shrink-0 p-0" aria-label="Claim actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link href={`/dashboard/clinic/billing/hmo/${claim._id}`}>Open, print or download</Link>
                          </DropdownMenuItem>
                          {claim.status === 'draft' && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Mark as sent', () => setConfirm({ kind: 'submit', claim }), { allowBillingReadOnly: true })}>
                              Mark as sent to {claim.hmoName}
                            </DropdownMenuItem>
                          )}
                          {claim.status !== 'draft' && claim.status !== 'paid' && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Record payment', () => setPaymentFor(claim), { allowBillingReadOnly: true })}>
                              Record a payment
                            </DropdownMenuItem>
                          )}
                          {(claim.status === 'submitted' || claim.status === 'part_paid') && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Mark as queried', () => setConfirm({ kind: 'queried', claim }), { allowBillingReadOnly: true })}>
                              The HMO queried it
                            </DropdownMenuItem>
                          )}
                          {claim.status === 'queried' && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Mark as sent', () => setConfirm({ kind: 'submit', claim }), { allowBillingReadOnly: true })}>
                              Sent again after the query
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          {claim.paidNaira > 0 && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Clear payments', () => setConfirm({ kind: 'clearPayments', claim }), { allowBillingReadOnly: true })}>
                              Clear recorded payments
                            </DropdownMenuItem>
                          )}
                          {(claim.status === 'submitted' || claim.status === 'queried') && claim.paidNaira === 0 && (
                            <DropdownMenuItem onClick={() => requireFullAccess('Back to not sent', () => setConfirm({ kind: 'draft', claim }), { allowBillingReadOnly: true })}>
                              Not sent after all
                            </DropdownMenuItem>
                          )}
                          {claim.status !== 'paid' && claim.status !== 'rejected' && claim.status !== 'draft' && (
                            <DropdownMenuItem
                              className="text-pt-rose-fg focus:text-pt-rose-fg"
                              onClick={() => requireFullAccess('Mark as rejected', () => setConfirm({ kind: 'rejected', claim }), { allowBillingReadOnly: true })}
                            >
                              The HMO rejected it
                            </DropdownMenuItem>
                          )}
                          {claim.status === 'draft' && (
                            <DropdownMenuItem
                              className="text-pt-rose-fg focus:text-pt-rose-fg"
                              onClick={() => requireFullAccess('Delete claim', () => setConfirm({ kind: 'delete', claim }), { allowBillingReadOnly: true })}
                            >
                              Delete claim
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  )
                })}
              </ul>
            )}
          </Panel>
        </>
      )}

      <HmoListDrawer open={hmosOpen} onClose={() => setHmosOpen(false)} priceList={priceList} />
      <BillVisitDrawer start={billing} onClose={() => setBilling(null)} priceList={priceList} />
      <CreateClaimDrawer target={claimFor} onClose={() => setClaimFor(null)} />
      <ClaimPaymentDrawer claim={paymentFor} onClose={() => setPaymentFor(null)} />
      <ConfirmDrawer
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        busy={busy}
        onConfirm={runConfirm}
        destructive={confirm?.kind === 'delete' || confirm?.kind === 'rejected' || confirm?.kind === 'unbill'}
        title={
          !confirm
            ? ''
            : confirm.kind === 'unbill'
              ? 'Take this visit off the HMO bill?'
              : confirm.kind === 'submit'
                ? `Mark ${confirm.claim.claimNumber} as sent?`
                : confirm.kind === 'queried'
                  ? `${confirm.claim.hmoName} queried this claim?`
                  : confirm.kind === 'rejected'
                    ? `${confirm.claim.hmoName} rejected this claim?`
                    : confirm.kind === 'draft'
                      ? 'Back to not sent?'
                      : confirm.kind === 'delete'
                        ? `Delete ${confirm.claim.claimNumber}?`
                        : 'Clear the payments on this claim?'
        }
        description={
          !confirm
            ? undefined
            : confirm.kind === 'unbill'
              ? `${confirm.line.patientName} · ${format(confirm.line.serviceDate, 'd MMM')} · ${formatNaira(confirm.line.claimNaira)}. The visit shows under “Visits to bill” again.`
              : confirm.kind === 'submit'
                ? 'Do this once you have sent it through the HMO’s portal or by email. Its visits can’t be changed after that.'
                : confirm.kind === 'queried'
                  ? 'The claim stays open. Answer the HMO’s query, then mark it sent again.'
                  : confirm.kind === 'rejected'
                    ? 'Nothing more is expected on it. The amount drops out of what HMOs owe you.'
                    : confirm.kind === 'draft'
                      ? 'You can change its visits again.'
                      : confirm.kind === 'delete'
                        ? 'Its visits go back under “Billed, not claimed”.'
                        : `${formatNaira(confirm.claim.paidNaira)} recorded on it is cleared, and the claim goes back to sent.`
        }
        confirmLabel={
          !confirm
            ? ''
            : confirm.kind === 'unbill'
              ? 'Take it off'
              : confirm.kind === 'submit'
                ? 'Mark as sent'
                : confirm.kind === 'queried'
                  ? 'Mark as queried'
                  : confirm.kind === 'rejected'
                    ? 'Mark as rejected'
                    : confirm.kind === 'draft'
                      ? 'Back to not sent'
                      : confirm.kind === 'delete'
                        ? 'Delete claim'
                        : 'Clear payments'
        }
      />
    </PageShell>
  )
}

/** Put an HMO's billed visits into one claim, for a period like "November 2026". */
function CreateClaimDrawer({
  target,
  onClose,
}: {
  target: { hmoId: Id<'clinicHmos'>; hmoName: string; lines: UnclaimedLine[] } | null
  onClose: () => void
}) {
  const create = useMutation(hmoApi.createClaim)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [period, setPeriod] = useState('')
  const [busy, setBusy] = useState(false)
  const [lastTarget, setLastTarget] = useState<typeof target>(null)
  if (target !== lastTarget) {
    setLastTarget(target)
    if (target) {
      setPicked(new Set(target.lines.map((l) => l._id)))
      // The month most of the visits are in
      const months = new Map<string, number>()
      for (const line of target.lines) {
        const key = format(line.serviceDate, 'MMMM yyyy')
        months.set(key, (months.get(key) ?? 0) + 1)
      }
      setPeriod([...months.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? format(Date.now(), 'MMMM yyyy'))
    }
  }
  const lines = target?.lines ?? []
  const total = lines.filter((l) => picked.has(l._id)).reduce((s, l) => s + l.claimNaira, 0)

  const submit = async () => {
    if (!target) return
    setBusy(true)
    try {
      await create({ hmoId: target.hmoId, lineIds: [...picked] as Id<'hmoClaimLines'>[], periodLabel: period })
      playSound('success')
      toast.success(`Claim for ${target.hmoName} created`, { description: 'Open it to print or download, then mark it as sent.' })
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not create the claim. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={target !== null}
      onClose={onClose}
      title={`New claim for ${target?.hmoName ?? 'HMO'}`}
      description="Tick the visits to include."
      submitLabel={`Create claim · ${formatNaira(total)}`}
      onSubmit={submit}
      busy={busy}
      disabled={picked.size === 0 || !period.trim()}
    >
      <Field label="Period" hint="Shown on the claim, e.g. the month the visits were in.">
        <Input value={period} onChange={(e) => setPeriod(e.target.value)} className={inputClass} />
      </Field>
      <ul className="divide-y divide-pt-line rounded-2xl border border-pt-line">
        {lines.map((line) => (
          <li key={line._id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5">
              <input
                type="checkbox"
                className="h-4 w-4 accent-pt-ink"
                checked={picked.has(line._id)}
                onChange={(e) =>
                  setPicked((prev) => {
                    const next = new Set(prev)
                    if (e.target.checked) next.add(line._id)
                    else next.delete(line._id)
                    return next
                  })
                }
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-pt-ink">{line.patientName}</span>
                <span className="block truncate text-xs text-pt-muted">
                  {format(line.serviceDate, 'd MMM')} · {line.serviceName}
                </span>
              </span>
              <span className="shrink-0 text-sm tabular-nums text-pt-ink">{formatNaira(line.claimNaira)}</span>
            </label>
          </li>
        ))}
      </ul>
      {busy && <Loader2 className="h-4 w-4 animate-spin text-pt-muted" />}
    </FormDrawer>
  )
}
