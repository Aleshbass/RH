'use client'

/**
 * An independent physio records money a patient already paid them (cash, transfer, POS) without
 * sending an invoice first (convex/billing.ts recordPaymentReceived). Used on the patient's
 * Payments tab and on Billing (with a patient picker). The patient gets a receipt.
 */
import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Loader2, Wallet } from '@/components/icons'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { programError } from '@/components/exercise-programs/errors'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { primaryButtonClass, secondaryButtonClass } from '@/components/physio/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Method = 'cash' | 'bank_transfer' | 'pos' | 'other'
// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const recordRef = makeFunctionReference<
  'mutation',
  { patientId: Id<'users'>; amountNaira: number; description?: string; method: Method; paidAt?: number },
  { invoiceId: Id<'invoices'>; invoiceNumber: string }
>('billing:recordPaymentReceived')
const patientsRef = makeFunctionReference<'query', Record<string, never>, { _id: Id<'users'>; firstName?: string; lastName?: string }[]>(
  'practice:listPracticePatients'
)

const METHODS: { value: Method; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'pos', label: 'POS' },
  { value: 'other', label: 'Other' },
]
const field = 'h-10 w-full rounded-xl border border-pt-line-strong bg-pt-surface px-3 text-sm text-pt-ink'

export function RecordPaymentReceived({ patientId, patientName, className }: { patientId?: Id<'users'>; patientName?: string; className?: string }) {
  const record = useMutation(recordRef)
  const [open, setOpen] = useState(false)
  const patients = useQuery(patientsRef, open && !patientId ? {} : 'skip')
  const today = format(new Date(), 'yyyy-MM-dd')
  const [form, setForm] = useState({ patient: '', amount: '', what: '', method: 'cash' as Method, date: today })
  const [busy, setBusy] = useState(false)
  const who = patientId ?? (form.patient as Id<'users'>)

  const save = async () => {
    const amount = Number(form.amount.replace(/[^\d.]/g, ''))
    if (!who) return toast.error('Choose the patient')
    if (!amount || amount <= 0) return toast.error('Enter the amount you received')
    setBusy(true)
    try {
      // Noon in Lagos on the chosen day (today: now)
      const paidAt = form.date === today ? Date.now() : new Date(`${form.date}T12:00:00+01:00`).getTime()
      const res = await record({ patientId: who, amountNaira: amount, description: form.what.trim() || undefined, method: form.method, paidAt })
      playSound('paid')
      toast.success(`Payment recorded (${res.invoiceNumber})`, { description: 'Your patient gets a receipt.' })
      setOpen(false)
      setForm({ patient: '', amount: '', what: '', method: 'cash', date: today })
    } catch (error) {
      playSound('error')
      toast.error(programError(error, 'Couldn’t record that payment. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button size="sm" variant="outline" className={cn('gap-1.5', className)} onClick={() => setOpen(true)}>
        <Wallet className="h-4 w-4" /> Record a payment
      </Button>
      <AlertDialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <AlertDialogContent className="rounded-2xl border-pt-line bg-pt-surface text-pt-ink">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-pt-ink">Record a payment you received</AlertDialogTitle>
            <AlertDialogDescription className="text-pt-muted">
              Money {patientName ? `${patientName} has` : 'a patient has'} already paid you, in cash, by transfer or POS. It’s saved as paid and they get a receipt.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {!patientId && (
              <label className="space-y-1 text-sm sm:col-span-2">
                <span className="font-medium">Patient</span>
                <select className={field} value={form.patient} onChange={(e) => setForm({ ...form, patient: e.target.value })}>
                  <option value="">{patients === undefined ? 'Loading…' : 'Choose a patient'}</option>
                  {(patients ?? []).map((p) => (
                    <option key={p._id} value={p._id}>
                      {`${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || 'Patient'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="space-y-1 text-sm">
              <span className="font-medium">Amount (₦)</span>
              <input className={field} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="e.g. 15000" />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">How they paid</span>
              <select className={field} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as Method })}>
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">What for</span>
              <input className={field} value={form.what} onChange={(e) => setForm({ ...form, what: e.target.value })} placeholder="Physiotherapy session" maxLength={200} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="font-medium">Paid on</span>
              <input type="date" className={field} value={form.date} max={today} onChange={(e) => setForm({ ...form, date: e.target.value || today })} />
            </label>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy} className={cn(secondaryButtonClass, 'h-11 sm:h-10')}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              className={cn(primaryButtonClass, 'h-11 sm:h-10')}
              onClick={(event) => {
                event.preventDefault()
                void save()
              }}
            >
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save payment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
