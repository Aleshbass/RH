'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { ConfirmDrawer, Field, FormDrawer, downloadCsv, inputClass, selectClass } from '@/components/clinic/formKit'
import { errorText, msToDateInput, numberOrUndefined, paidDayToMs } from '@/components/clinic/hmo/hmoApi'
import { formatNaira } from '@/components/clinic/ui'
import { playSound } from '@/lib/sounds'
import { PROFILE_TYPES, routesApi, typeLabel, type PaymentMethod, type ProfileType, type Rebate, type RouteProfile } from './routesApi'

export const rebateText = (rebate: Rebate | null) =>
  !rebate ? 'No rebate' : rebate.kind === 'percent' ? `${rebate.value}% of what patients pay` : `${formatNaira(rebate.value)} for each patient who pays`

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'bank_transfer', label: 'Transfer' },
  { value: 'cash', label: 'Cash' },
  { value: 'other', label: 'Other' },
]

const blank = { name: '', type: 'pharmacy' as ProfileType, area: '', contactName: '', phone: '', email: '', notes: '', kind: 'none' as 'none' | Rebate['kind'], value: '', active: true, applyToExisting: false }

/** Add or edit a route: who they are, how to reach them, and the rebate. */
export function RouteFormDrawer({ route, patients = 0, open, onClose }: { route: RouteProfile | null; patients?: number; open: boolean; onClose: () => void }) {
  const save = useMutation(routesApi.save)
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setForm(
      route
        ? {
            name: route.name,
            type: route.general ? 'other' : (route.type as ProfileType),
            area: route.area ?? '',
            contactName: route.contactName ?? '',
            phone: route.phone ?? '',
            email: route.email ?? '',
            notes: route.notes ?? '',
            kind: route.rebate?.kind ?? 'none',
            value: route.rebate ? String(route.rebate.value) : '',
            active: route.active,
            // First terms on a profile made at the front desk: usually meant for everyone it sent
            applyToExisting: !route.rebate,
          }
        : blank
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, route?._id])
  const set = (patch: Partial<typeof blank>) => setForm((f) => ({ ...f, ...patch }))
  const value = numberOrUndefined(form.value) ?? 0
  const rebate: Rebate | undefined = form.kind === 'none' ? undefined : { kind: form.kind, value }
  const termsChanged = Boolean(route) && ((route?.rebate?.kind ?? 'none') !== form.kind || (form.kind !== 'none' && route?.rebate?.value !== value))
  const general = Boolean(route?.general)

  const submit = async () => {
    setBusy(true)
    try {
      await save({
        routeId: route?._id,
        name: form.name,
        type: general ? undefined : form.type,
        area: form.area || undefined,
        contactName: form.contactName || undefined,
        phone: form.phone || undefined,
        email: form.email || undefined,
        notes: form.notes || undefined,
        rebate,
        active: form.active,
        applyToExisting: (termsChanged && patients > 0 && form.applyToExisting) || undefined,
      })
      playSound('success')
      toast.success(route ? 'Referral route saved' : `${form.name.trim()} added`)
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the referral route.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={route ? `Edit ${route.name}` : 'Add a referral route'}
      description="A pharmacy, doctor or health centre that sends you patients."
      submitLabel={route ? 'Save' : 'Add'}
      onSubmit={() => void submit()}
      busy={busy}
      disabled={!form.name.trim() || (form.kind !== 'none' && value <= 0)}
    >
      <Field label="Name">
        <Input value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. John Doe Pharmacy" className={inputClass} disabled={general} />
      </Field>
      {!general && (
        <Field label="What it is">
          <select value={form.type} onChange={(e) => set({ type: e.target.value as ProfileType })} className={selectClass} aria-label="What it is">
            {PROFILE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!general && (
        <Field label="Rebate">
          <ChoiceChips
            label="Rebate"
            value={form.kind}
            options={[
              { value: 'none', label: 'No rebate' },
              { value: 'percent', label: 'A percentage' },
              { value: 'fixed', label: 'A set amount' },
            ]}
            onChange={(kind) => set({ kind })}
          />
        </Field>
      )}
      {form.kind !== 'none' && (
        <Field
          label={form.kind === 'percent' ? 'Percent' : 'Naira for each patient'}
          hint={form.kind === 'percent' ? 'Of everything their patients pay you. Refunds come off by themselves.' : 'Counted once the patient has paid you something.'}
        >
          <Input inputMode="decimal" value={form.value} onChange={(e) => set({ value: e.target.value })} placeholder={form.kind === 'percent' ? '10' : '5000'} className={inputClass} />
        </Field>
      )}
      {termsChanged && patients > 0 && (
        <label className="flex items-start gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.applyToExisting} onChange={(e) => set({ applyToExisting: e.target.checked })} className="mt-0.5 h-4 w-4 accent-pt-ink" />
          <span>
            Use this for the {patients} patient{patients === 1 ? '' : 's'} they’ve already sent
            <span className="block text-xs text-pt-muted">Leave it off to use it for new patients only.</span>
          </span>
        </label>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Contact person (optional)">
          <Input value={form.contactName} onChange={(e) => set({ contactName: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Phone (optional)">
          <Input type="tel" value={form.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="0803 123 4567" className={inputClass} />
        </Field>
        <Field label="Email (optional)">
          <Input type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Area (optional)">
          <Input value={form.area} onChange={(e) => set({ area: e.target.value })} placeholder="e.g. Yaba" className={inputClass} />
        </Field>
      </div>
      <Field label="Notes (optional)">
        <Textarea value={form.notes} onChange={(e) => set({ notes: e.target.value })} rows={2} placeholder="e.g. account number, what was agreed" className="border-pt-line bg-pt-surface text-sm" />
      </Field>
      {route && (
        <label className="flex items-center gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} className="h-4 w-4 accent-pt-ink" />
          Show it when adding patients
        </label>
      )}
    </FormDrawer>
  )
}

const Figure = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div>
    <p className="text-xs text-pt-muted">{label}</p>
    <p className={strong ? 'text-base font-semibold tabular-nums text-pt-amber-fg' : 'text-base font-semibold tabular-nums text-pt-ink'}>{value}</p>
  </div>
)

/** One route opened: its rebate so far, the patients it sent and what it's been paid. */
export function RouteDetailDrawer({
  routeId,
  onClose,
  onEdit,
  patientHref,
  act,
}: {
  routeId: Id<'referralRoutes'> | null
  onClose: () => void
  onEdit: (route: RouteProfile, patients: number) => void
  patientHref: (patientId: string) => string
  act: (name: string, fn: () => void) => void
}) {
  const route = useQuery(routesApi.detail, routeId ? { routeId } : 'skip')
  const pay = useMutation(routesApi.recordPayment)
  const remove = useMutation(routesApi.removePayment)
  const [paying, setPaying] = useState(false)
  const [removing, setRemoving] = useState<Id<'referralRoutePayments'> | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ amount: '', method: 'bank_transfer' as PaymentMethod, date: '', note: '' })

  const startPaying = () => {
    setForm({ amount: route && route.rebateBalanceNaira > 0 ? String(route.rebateBalanceNaira) : '', method: 'bank_transfer', date: msToDateInput(Date.now()), note: '' })
    setPaying(true)
  }
  const run = async (action: () => Promise<unknown>, done: string, after: () => void) => {
    setBusy(true)
    try {
      await action()
      playSound('success')
      toast.success(done)
      after()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'That didn’t work. Please try again.'))
    } finally {
      setBusy(false)
    }
  }
  const amount = numberOrUndefined(form.amount) ?? 0
  const hasMoney = Boolean(route && (route.rebate || route.rebateEarnedNaira > 0 || route.payments.length > 0))

  return (
    <>
      <FormDrawer
        open={Boolean(routeId) && !paying && !removing}
        onClose={onClose}
        wide
        title={route?.name ?? 'Referral route'}
        description={route ? [route.general ? 'General' : typeLabel(route.type), route.area, !route.general && rebateText(route.rebate)].filter(Boolean).join(' · ') : undefined}
        submitLabel={hasMoney ? 'Record a payment' : undefined}
        onSubmit={hasMoney ? () => act('Record a rebate payment', startPaying) : undefined}
      >
        {!route ? (
          <Skeleton className="h-48 rounded-xl" />
        ) : (
          <>
            {(route.contactName || route.phone || route.email || route.notes) && (
              <div className="space-y-0.5 text-sm text-pt-ink">
                {route.contactName && <p>{route.contactName}</p>}
                {route.phone && (
                  <a href={`tel:${route.phone.replace(/[^\d+]/g, '')}`} className="block underline-offset-2 hover:underline">
                    {route.phone}
                  </a>
                )}
                {route.email && (
                  <a href={`mailto:${route.email}`} className="block break-all underline-offset-2 hover:underline">
                    {route.email}
                  </a>
                )}
                {route.notes && <p className="whitespace-pre-line text-pt-muted">{route.notes}</p>}
              </div>
            )}
            {hasMoney && (
              <div className="grid grid-cols-2 gap-3 rounded-2xl bg-pt-sunken p-4 sm:grid-cols-3">
                <Figure label="Rebate so far" value={formatNaira(route.rebateEarnedNaira)} />
                <Figure label="You’ve paid" value={formatNaira(route.rebatePaidNaira)} />
                <Figure
                  label={route.rebateBalanceNaira < 0 ? 'Paid ahead' : 'Still to pay'}
                  value={formatNaira(Math.abs(route.rebateBalanceNaira))}
                  strong={route.rebateBalanceNaira > 0}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" className="h-9" onClick={() => act('Edit referral route', () => onEdit(route, route.patients.length))}>
                Edit
              </Button>
              {route.patients.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-9"
                  onClick={() =>
                    downloadCsv(
                      `${route.name} referrals`,
                      ['Patient', 'Referred on', 'Paid (NGN)', 'Rebate (NGN)'],
                      route.patients.map((p) => [p.name, format(p.referredAt, 'yyyy-MM-dd'), p.paidNaira, p.rebateNaira])
                    )
                  }
                >
                  Download
                </Button>
              )}
            </div>
            <section>
              <h3 className="mb-1 text-sm font-semibold text-pt-ink">Patients they sent ({route.patients.length})</h3>
              {route.patients.length === 0 ? (
                <p className="text-sm text-pt-muted">None yet. Choose this route when you add a patient, or from a patient’s record.</p>
              ) : (
                <ul className="divide-y divide-pt-line">
                  {route.patients.map((p) => (
                    <li key={p.patientId} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <Link href={patientHref(p.patientId)} className="block truncate text-sm font-medium text-pt-ink underline-offset-2 hover:underline">
                          {p.name}
                        </Link>
                        <p className="text-xs text-pt-muted">{format(p.referredAt, 'd MMM yyyy')}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm tabular-nums text-pt-ink">{formatNaira(p.paidNaira)} paid</p>
                        {p.rebateNaira > 0 && <p className="text-xs tabular-nums text-pt-muted">{formatNaira(p.rebateNaira)} rebate</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {route.payments.length > 0 && (
              <section>
                <h3 className="mb-1 text-sm font-semibold text-pt-ink">Rebates you’ve paid</h3>
                <ul className="divide-y divide-pt-line">
                  {route.payments.map((p) => (
                    <li key={p._id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-medium tabular-nums text-pt-ink">{formatNaira(p.amountNaira)}</p>
                        <p className="truncate text-xs text-pt-muted">
                          {[format(p.paidAt, 'd MMM yyyy'), METHODS.find((m) => m.value === p.method)?.label, p.note].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <Button size="sm" variant="ghost" className="h-9 text-pt-muted" onClick={() => act('Remove a rebate payment', () => setRemoving(p._id))}>
                        Remove
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </FormDrawer>

      <FormDrawer
        open={Boolean(routeId) && paying}
        onClose={() => setPaying(false)}
        title="Record a rebate payment"
        description={`For money you’ve already sent to ${route?.name ?? 'them'}. Rehabify doesn’t send it.`}
        submitLabel="Record payment"
        busy={busy}
        disabled={amount <= 0}
        onSubmit={() =>
          routeId &&
          void run(
            () => pay({ routeId, amountNaira: amount, method: form.method, paidAt: paidDayToMs(form.date), note: form.note || undefined }),
            'Payment recorded',
            () => setPaying(false)
          )
        }
      >
        <Field label="Amount (₦)" hint={route && route.rebateBalanceNaira > 0 ? `${formatNaira(route.rebateBalanceNaira)} still to pay.` : undefined}>
          <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={inputClass} />
        </Field>
        <Field label="How you paid">
          <ChoiceChips label="How you paid" value={form.method} options={METHODS} onChange={(method) => setForm({ ...form, method })} />
        </Field>
        <Field label="Paid on">
          <Input type="date" value={form.date} max={msToDateInput(Date.now())} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Note (optional)">
          <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. December" className={inputClass} />
        </Field>
      </FormDrawer>

      <ConfirmDrawer
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title="Remove this payment?"
        description="Use this if it was recorded by mistake. The amount goes back to still to pay."
        confirmLabel="Remove"
        destructive
        busy={busy}
        onConfirm={() => removing && void run(() => remove({ paymentId: removing }), 'Payment removed', () => setRemoving(null))}
      />
    </>
  )
}

