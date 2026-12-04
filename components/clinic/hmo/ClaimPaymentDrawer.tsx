'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Input } from '@/components/ui/input'
import { Field, FormDrawer, inputClass } from '@/components/clinic/formKit'
import { formatNaira } from '@/components/clinic/ui'
import { playSound } from '@/lib/sounds'
import { errorText, hmoApi, msToDateInput, numberOrUndefined, paidDayToMs } from './hmoApi'

type Adjust = { approved: string; rejected: boolean; reason: string }

/**
 * What an HMO paid on a claim. HMOs often cut or refuse some visits when they vet a claim: each
 * visit can be given the amount approved, or marked refused with the reason.
 */
export function ClaimPaymentDrawer({
  claim,
  onClose,
}: {
  claim: { _id: Id<'hmoClaimBatches'>; claimNumber: string; hmoName: string; claimedNaira: number; approvedNaira: number | null; paidNaira: number } | null
  onClose: () => void
}) {
  const detail = useQuery(hmoApi.getClaim, claim ? { batchId: claim._id } : 'skip')
  const record = useMutation(hmoApi.recordClaimPayment)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(msToDateInput(Date.now()))
  const [reference, setReference] = useState('')
  const [showLines, setShowLines] = useState(false)
  const [adjust, setAdjust] = useState<Record<string, Adjust>>({})
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<typeof claim>(null)
  if (claim !== last) {
    setLast(claim)
    if (claim) {
      const owed = Math.max(0, (claim.approvedNaira ?? claim.claimedNaira) - claim.paidNaira)
      setAmount(owed ? String(owed) : '')
      setDate(msToDateInput(Date.now()))
      setReference('')
      setShowLines(false)
      setAdjust({})
    }
  }

  const lines = detail?.lines ?? []
  const approvedTotal = lines.reduce((sum, line) => {
    const a = adjust[line._id]
    if (a?.rejected) return sum
    const typed = a ? numberOrUndefined(a.approved) : undefined
    return sum + (typed ?? line.approvedNaira ?? (line.rejected ? 0 : line.claimNaira))
  }, 0)

  const submit = async () => {
    if (!claim) return
    const paidNaira = numberOrUndefined(amount)
    if (!paidNaira || paidNaira <= 0) return toast.error('Enter the amount the HMO paid')
    const lineAdjustments = Object.entries(adjust)
      .filter(([, a]) => a.rejected || a.approved.trim() !== '')
      .map(([lineId, a]) => ({
        lineId: lineId as Id<'hmoClaimLines'>,
        approvedNaira: a.rejected ? undefined : numberOrUndefined(a.approved),
        rejected: a.rejected || undefined,
        reason: a.rejected ? a.reason || undefined : undefined,
      }))
    setBusy(true)
    try {
      const result = await record({
        batchId: claim._id,
        paidNaira,
        paidAt: paidDayToMs(date),
        reference: reference || undefined,
        lineAdjustments: lineAdjustments.length ? lineAdjustments : undefined,
      })
      playSound('paid')
      toast.success(result.status === 'paid' ? `${claim.claimNumber} is paid` : `Payment recorded. ${claim.claimNumber} is part paid.`)
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not record the payment. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  const setLine = (id: string, patch: Partial<Adjust>) =>
    setAdjust((prev) => ({ ...prev, [id]: { ...(prev[id] ?? { approved: '', rejected: false, reason: '' }), ...patch } }))

  return (
    <FormDrawer
      open={claim !== null}
      onClose={onClose}
      title={`Payment from ${claim?.hmoName ?? 'HMO'}`}
      description={
        claim
          ? `${claim.claimNumber} · claimed ${formatNaira(claim.claimedNaira)}${claim.paidNaira > 0 ? ` · ${formatNaira(claim.paidNaira)} paid so far` : ''}`
          : undefined
      }
      submitLabel="Record payment"
      onSubmit={submit}
      busy={busy}
      wide={showLines}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount paid (₦)">
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Paid on">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Reference (optional)" hint="The bank transfer or remittance reference.">
        <Input value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} />
      </Field>

      <button type="button" onClick={() => setShowLines((v) => !v)} className="text-left text-sm font-medium text-pt-ink underline-offset-2 hover:underline">
        {showLines ? 'Hide visits' : 'The HMO cut or refused some visits'}
      </button>
      {showLines && (
        <div className="space-y-2">
          <p className="text-xs text-pt-muted">
            Enter what the HMO approved for a visit, or mark it refused. Visits you leave are taken as approved in full.
          </p>
          <ul className="divide-y divide-pt-line rounded-2xl border border-pt-line">
            {lines.map((line) => {
              const a = adjust[line._id]
              return (
                <li key={line._id} className="space-y-2 px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-pt-ink">{line.patientName}</p>
                      <p className="truncate text-xs text-pt-muted">
                        {format(line.serviceDate, 'd MMM')} · {line.serviceName} · claimed {formatNaira(line.claimNaira)}
                      </p>
                    </div>
                    <Input
                      aria-label="Approved"
                      inputMode="decimal"
                      placeholder={String(line.approvedNaira ?? line.claimNaira)}
                      value={a?.approved ?? ''}
                      disabled={a?.rejected}
                      onChange={(e) => setLine(line._id, { approved: e.target.value })}
                      className="h-9 w-28 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-pt-muted">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-pt-ink"
                      checked={a?.rejected ?? line.rejected}
                      onChange={(e) => setLine(line._id, { rejected: e.target.checked })}
                    />
                    Refused
                  </label>
                  {a?.rejected && (
                    <Input
                      placeholder="Why (e.g. no PA code)"
                      value={a.reason}
                      onChange={(e) => setLine(line._id, { reason: e.target.value })}
                      className="h-9 text-sm"
                    />
                  )}
                </li>
              )
            })}
          </ul>
          <p className="text-right text-sm text-pt-muted">
            Approved: <span className="font-semibold tabular-nums text-pt-ink">{formatNaira(approvedTotal)}</span>
          </p>
        </div>
      )}
    </FormDrawer>
  )
}
