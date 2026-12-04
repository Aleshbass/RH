'use client'

import { useState } from 'react'
import { useParams } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Download, FileText, Printer, Trash2 } from '@/components/icons'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ConfirmDrawer, downloadCsv } from '@/components/clinic/formKit'
import { EmptyState, PageShell, Panel, StatusBadge, formatNaira, primaryButtonClass } from '@/components/clinic/ui'
import { ReportPrintPortal } from '@/components/reports/ReportPrintPortal'
import { ClaimPaymentDrawer } from '@/components/clinic/hmo/ClaimPaymentDrawer'
import { CLAIM_STATUS, errorText, hmoApi, type ClaimDetail } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'

const naira = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`

/**
 * One HMO claim: every visit in it as the HMO asks for them (enrollee ID, PA code, diagnosis,
 * service, amount), to print, download as a spreadsheet, send, and mark paid.
 */
export function HmoClaimView({ base }: { base: string }) {
  const { batchId } = useParams<{ batchId: string }>()
  const { canUse, requireFullAccess } = useClinicAccess()
  const claim = useQuery(hmoApi.getClaim, canUse('billing') ? { batchId: batchId as Id<'hmoClaimBatches'> } : 'skip')
  const setStatus = useMutation(hmoApi.setClaimStatus)
  const removeLine = useMutation(hmoApi.removeLineFromClaim)
  const [paying, setPaying] = useState(false)
  const [confirm, setConfirm] = useState<'submit' | { lineId: Id<'hmoClaimLines'>; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const back = { href: `${base}/billing/hmo`, label: 'HMO claims' }

  if (!canUse('billing')) {
    return (
      <PageShell title="HMO claim" back={back}>
        <Panel>
          <EmptyState icon={<FileText className="h-8 w-8" />} title="Your role doesn't include Billing" description="Ask the clinic owner for access." />
        </Panel>
      </PageShell>
    )
  }
  if (claim === undefined) {
    return (
      <PageShell title="HMO claim" back={back}>
        <Skeleton className="h-96 rounded-xl" />
      </PageShell>
    )
  }
  if (claim === null) {
    return (
      <PageShell title="HMO claim" back={back}>
        <Panel>
          <EmptyState icon={<FileText className="h-8 w-8" />} title="Claim not found" description="It may have been deleted." />
        </Panel>
      </PageShell>
    )
  }

  const status = CLAIM_STATUS[claim.status]
  const download = () =>
    downloadCsv(
      `${claim.claimNumber} ${claim.hmo.name} ${claim.periodLabel}`,
      ['Date', 'Patient', 'Enrollee ID', 'Plan', 'Principal', 'Employer', 'PA code', 'Diagnosis', 'Service', 'Amount (NGN)', 'Co-pay (NGN)', 'Claimed (NGN)', 'Approved (NGN)', 'Refused', 'Reason'],
      claim.lines.map((l) => [
        format(l.serviceDate, 'yyyy-MM-dd'),
        l.patientName,
        l.enrolleeId,
        l.plan,
        l.principalName,
        l.employer,
        l.paCode,
        l.diagnosis,
        l.serviceName,
        l.amountNaira,
        l.copayNaira,
        l.claimNaira,
        l.approvedNaira,
        l.rejected ? 'Yes' : '',
        l.rejectionReason,
      ])
    )

  const runConfirm = async () => {
    if (!confirm) return
    setBusy(true)
    try {
      if (confirm === 'submit') {
        await setStatus({ batchId: claim._id, status: 'submitted' })
        toast.success('Claim marked as sent')
      } else {
        await removeLine({ lineId: confirm.lineId })
        toast.success('Visit taken out of the claim')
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

  return (
    <PageShell
      title={`${claim.hmo.name} · ${claim.periodLabel}`}
      description={`${claim.claimNumber} · ${claim.lines.length} visit${claim.lines.length === 1 ? '' : 's'}`}
      back={back}
      actions={
        <>
          <Button size="sm" variant="outline" onClick={download}>
            <Download className="mr-1.5 h-4 w-4" />
            Spreadsheet
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="mr-1.5 h-4 w-4" />
            Print or PDF
          </Button>
          {claim.status === 'draft' ? (
            <Button size="sm" className={primaryButtonClass} onClick={() => requireFullAccess('Mark as sent', () => setConfirm('submit'), { allowBillingReadOnly: true })}>
              Mark as sent
            </Button>
          ) : claim.status !== 'paid' && claim.status !== 'rejected' ? (
            <Button size="sm" className={primaryButtonClass} onClick={() => requireFullAccess('Record payment', () => setPaying(true), { allowBillingReadOnly: true })}>
              Record a payment
            </Button>
          ) : null}
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-pt-muted">
        <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
        <span>Claimed {formatNaira(claim.claimedNaira)}</span>
        {claim.approvedNaira !== null && <span>· approved {formatNaira(claim.approvedNaira)}</span>}
        {claim.paidNaira > 0 && <span>· paid {formatNaira(claim.paidNaira)}</span>}
        {claim.submittedAt && <span>· sent {format(claim.submittedAt, 'd MMM yyyy')}</span>}
        {claim.paymentReference && <span>· ref {claim.paymentReference}</span>}
      </div>
      {claim.hmo.claimsPortal && (
        <p className="text-sm text-pt-muted">
          Send to: <span className="font-medium text-pt-ink">{claim.hmo.claimsPortal}</span>
        </p>
      )}

      <Panel bodyClassName="p-0">
        <div className="overflow-x-auto">
          <ClaimTable claim={claim} onRemove={claim.status === 'draft' ? (lineId, label) => setConfirm({ lineId, label }) : undefined} />
        </div>
      </Panel>

      <ReportPrintPortal>
        <ClaimDocument claim={claim} />
      </ReportPrintPortal>

      <ClaimPaymentDrawer
        claim={paying ? { _id: claim._id, claimNumber: claim.claimNumber, hmoName: claim.hmo.name, claimedNaira: claim.claimedNaira, approvedNaira: claim.approvedNaira, paidNaira: claim.paidNaira } : null}
        onClose={() => setPaying(false)}
      />
      <ConfirmDrawer
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={runConfirm}
        busy={busy}
        destructive={confirm !== 'submit'}
        title={confirm === 'submit' ? `Mark ${claim.claimNumber} as sent?` : 'Take this visit out of the claim?'}
        description={
          confirm === 'submit'
            ? `Do this once you've sent it to ${claim.hmo.name}. Its visits can't be changed after that.`
            : confirm
              ? `${confirm.label}. It goes back under “Billed, not claimed”.`
              : undefined
        }
        confirmLabel={confirm === 'submit' ? 'Mark as sent' : 'Take it out'}
      />
    </PageShell>
  )
}

function ClaimTable({ claim, onRemove }: { claim: ClaimDetail; onRemove?: (lineId: Id<'hmoClaimLines'>, label: string) => void }) {
  return (
    <table className="w-full min-w-[760px] text-left text-sm">
      <thead className="border-b border-pt-line text-xs text-pt-muted">
        <tr>
          <th className="px-4 py-2.5 font-medium">Date</th>
          <th className="px-4 py-2.5 font-medium">Patient</th>
          <th className="px-4 py-2.5 font-medium">Enrollee ID</th>
          <th className="px-4 py-2.5 font-medium">PA code</th>
          <th className="px-4 py-2.5 font-medium">Service</th>
          <th className="px-4 py-2.5 text-right font-medium">Claimed</th>
          {onRemove && <th className="w-10 px-2 py-2.5" />}
        </tr>
      </thead>
      <tbody className="divide-y divide-pt-line">
        {claim.lines.map((line) => (
          <tr key={line._id} className={line.rejected ? 'text-pt-faint' : 'text-pt-ink'}>
            <td className="whitespace-nowrap px-4 py-2.5">{format(line.serviceDate, 'd MMM')}</td>
            <td className="px-4 py-2.5">
              {line.patientName}
              {line.diagnosis && <span className="block text-xs text-pt-muted">{line.diagnosis}</span>}
            </td>
            <td className="px-4 py-2.5">{line.enrolleeId}</td>
            <td className="px-4 py-2.5">{line.paCode ?? '—'}</td>
            <td className="px-4 py-2.5">
              {line.serviceName}
              {line.rejected && <span className="block text-xs text-pt-rose-fg">Refused{line.rejectionReason ? `: ${line.rejectionReason}` : ''}</span>}
            </td>
            <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
              {formatNaira(line.claimNaira)}
              {line.approvedNaira !== null && line.approvedNaira !== line.claimNaira && !line.rejected && (
                <span className="block text-xs text-pt-muted">approved {formatNaira(line.approvedNaira)}</span>
              )}
            </td>
            {onRemove && (
              <td className="px-2 py-2.5">
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-pt-muted"
                  aria-label={`Take ${line.patientName}'s visit out`}
                  onClick={() => onRemove(line._id, `${line.patientName} · ${format(line.serviceDate, 'd MMM')}`)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t border-pt-line font-semibold text-pt-ink">
        <tr>
          <td className="px-4 py-3" colSpan={5}>
            Total
          </td>
          <td className="px-4 py-3 text-right tabular-nums">{formatNaira(claim.claimedNaira)}</td>
          {onRemove && <td />}
        </tr>
      </tfoot>
    </table>
  )
}

/** The claim on paper (or saved as a PDF from the print window), in plain black and white. */
function ClaimDocument({ claim }: { claim: ClaimDetail }) {
  const copay = claim.lines.reduce((s, l) => s + l.copayNaira, 0)
  const amount = claim.lines.reduce((s, l) => s + l.amountNaira, 0)
  return (
    <div style={{ fontFamily: 'Arial, Helvetica, sans-serif', color: '#111', fontSize: 11 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{claim.clinic.name}</div>
          {claim.clinic.address && <div>{claim.clinic.address}</div>}
          {[claim.clinic.phone, claim.clinic.email].filter(Boolean).join(' · ') && <div>{[claim.clinic.phone, claim.clinic.email].filter(Boolean).join(' · ')}</div>}
          {claim.clinic.registrationNumber && <div>Reg. no. {claim.clinic.registrationNumber}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>HMO claim</div>
          <div>{claim.claimNumber}</div>
          <div>Period: {claim.periodLabel}</div>
          <div>Date: {format(claim.submittedAt ?? Date.now(), 'd MMMM yyyy')}</div>
        </div>
      </div>
      <div style={{ marginBottom: 12 }}>
        <strong>To:</strong> {claim.hmo.name}
        {claim.hmo.contactName ? `, attn. ${claim.hmo.contactName}` : ''}
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            {['#', 'Date', 'Patient', 'Enrollee ID', 'PA code', 'Diagnosis', 'Service', 'Amount', 'Co-pay', 'Claimed'].map((h) => (
              <th key={h} style={{ border: '1px solid #999', padding: '4px 5px', textAlign: ['Amount', 'Co-pay', 'Claimed'].includes(h) ? 'right' : 'left', background: '#f0f0f0' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {claim.lines.map((l, i) => (
            <tr key={l._id}>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>{i + 1}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px', whiteSpace: 'nowrap' }}>{format(l.serviceDate, 'dd/MM/yyyy')}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>
                {l.patientName}
                {l.principalName ? ` (dep. of ${l.principalName})` : ''}
              </td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>{l.enrolleeId}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>{l.paCode ?? ''}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>{l.diagnosis ?? ''}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px' }}>{l.serviceName}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px', textAlign: 'right' }}>{naira(l.amountNaira)}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px', textAlign: 'right' }}>{naira(l.copayNaira)}</td>
              <td style={{ border: '1px solid #ccc', padding: '3px 5px', textAlign: 'right' }}>{naira(l.claimNaira)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={7} style={{ border: '1px solid #999', padding: '4px 5px', fontWeight: 700 }}>
              Total ({claim.lines.length} visit{claim.lines.length === 1 ? '' : 's'})
            </td>
            <td style={{ border: '1px solid #999', padding: '4px 5px', textAlign: 'right', fontWeight: 700 }}>{naira(amount)}</td>
            <td style={{ border: '1px solid #999', padding: '4px 5px', textAlign: 'right', fontWeight: 700 }}>{naira(copay)}</td>
            <td style={{ border: '1px solid #999', padding: '4px 5px', textAlign: 'right', fontWeight: 700 }}>{naira(claim.claimedNaira)}</td>
          </tr>
        </tfoot>
      </table>
      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'space-between' }}>
        <div>
          Prepared by: ______________________
          <br />
          <br />
          Signature &amp; stamp: ______________________
        </div>
        <div style={{ textAlign: 'right', color: '#555' }}>{claim.clinic.clinicNumber ? `Rehabify clinic ID ${claim.clinic.clinicNumber}` : ''}</div>
      </div>
    </div>
  )
}
