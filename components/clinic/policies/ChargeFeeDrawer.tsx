'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Input } from '@/components/ui/input'
import { Field, FormDrawer, inputClass } from '@/components/clinic/formKit'
import { errorText, numberOrUndefined } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { policiesApi } from './policiesApi'

export type FeeTarget = { appointmentId: Id<'appointments'>; kind: 'no_show' | 'late_cancel'; patientName: string; start: number }

/** Ask for a missed-visit fee: a payment request to the patient, the amount from the clinic's rule. */
export function ChargeFeeDrawer({ target, onClose }: { target: FeeTarget | null; onClose: () => void }) {
  const policy = useQuery(policiesApi.getPolicy, target ? {} : 'skip')
  const charge = useMutation(policiesApi.chargeVisitFee)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [last, setLast] = useState<FeeTarget | null>(null)
  if (target !== last) {
    setLast(target)
    setAmount('')
  }
  const suggested = target ? (target.kind === 'no_show' ? policy?.noShowFeeNaira : policy?.lateCancelFeeNaira) : null
  const value = amount || (suggested ? String(suggested) : '')

  const submit = async () => {
    if (!target) return
    setBusy(true)
    try {
      await charge({ appointmentId: target.appointmentId, kind: target.kind, amountNaira: numberOrUndefined(value) ?? 0 })
      playSound('send')
      toast.success('Fee asked for', { description: `${target.patientName} was sent a payment request. It's in Billing › Invoices.` })
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not ask for the fee.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={target !== null}
      onClose={onClose}
      title={target?.kind === 'no_show' ? 'Missed visit fee' : 'Late cancellation fee'}
      description={target ? `${target.patientName} · ${format(target.start, 'EEE d MMM, HH:mm')}` : undefined}
      submitLabel="Ask for the fee"
      onSubmit={submit}
      busy={busy}
      disabled={!(numberOrUndefined(value) ?? 0)}
    >
      <Field label="Fee (₦)" hint={suggested ? 'From your rule in Clinic settings › Missed visits.' : 'Set a usual fee in Clinic settings › Missed visits.'}>
        <Input inputMode="decimal" value={value} onChange={(e) => setAmount(e.target.value)} className={inputClass} />
      </Field>
      <p className="text-xs text-pt-muted">They get a payment request by email and in the app. You can also send the link on WhatsApp from Billing.</p>
    </FormDrawer>
  )
}
