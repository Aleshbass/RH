'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Input } from '@/components/ui/input'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { Field, FormDrawer, inputClass, selectClass } from '@/components/clinic/formKit'
import { formatNaira } from '@/components/clinic/ui'
import { VoucherField, useVoucher } from '@/components/clinic/billing/VoucherField'
import { dateInputToMs, errorText, msToDateInput, numberOrUndefined, paidDayToMs } from '@/components/clinic/hmo/hmoApi'
import { playSound } from '@/lib/sounds'
import { clinicPatientsRef, packagesApi, practicePatientsRef, type PackageItem, type Voucher } from './packagesApi'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'

/** Add or edit a package the practice sells. */
export function PackageFormDrawer({ open, onClose, item }: { open: boolean; onClose: () => void; item: PackageItem | null }) {
  const save = useMutation(packagesApi.savePackage)
  const blank = () => ({
    name: item?.name ?? '',
    sessions: item ? String(item.sessions) : '',
    price: item ? String(item.priceNaira) : '',
    validDays: item?.validDays ? String(item.validDays) : '',
    active: item?.active ?? true,
  })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setForm(blank())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?._id])

  const sessions = numberOrUndefined(form.sessions) ?? 0
  const price = numberOrUndefined(form.price) ?? 0

  const submit = async () => {
    setBusy(true)
    try {
      await save({
        packageId: item?._id,
        name: form.name,
        sessions,
        priceNaira: price,
        validDays: numberOrUndefined(form.validDays),
        active: form.active,
      })
      playSound('success')
      toast.success(item ? 'Package saved' : 'Package added')
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the package.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={item ? `Edit ${item.name}` : 'Add a package'}
      description="Sessions paid upfront. Each visit the patient attends uses one."
      submitLabel={item ? 'Save' : 'Add package'}
      onSubmit={submit}
      busy={busy}
      disabled={!form.name.trim() || !(sessions > 1) || !(price > 0)}
    >
      <Field label="Name">
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. 10-session package" className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Sessions">
          <Input inputMode="numeric" value={form.sessions} onChange={(e) => setForm({ ...form, sessions: e.target.value })} placeholder="10" className={inputClass} />
        </Field>
        <Field label="Price (₦)">
          <Input inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="150000" className={inputClass} />
        </Field>
        <Field label="Use within (days)" hint="Empty: no limit.">
          <Input inputMode="numeric" value={form.validDays} onChange={(e) => setForm({ ...form, validDays: e.target.value })} placeholder="90" className={inputClass} />
        </Field>
      </div>
      {sessions > 1 && price > 0 && (
        <p className="text-xs text-pt-muted">{formatNaira(price / sessions)} a session.</p>
      )}
      {item && (
        <label className="flex items-center gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-pt-ink" />
          Still sold
        </label>
      )}
    </FormDrawer>
  )
}

/** Add or edit a voucher (discount code). */
export function VoucherFormDrawer({ open, onClose, voucher }: { open: boolean; onClose: () => void; voucher: Voucher | null }) {
  const save = useMutation(packagesApi.saveVoucher)
  const blank = () => ({
    code: voucher?.code ?? '',
    kind: (voucher?.kind ?? 'percent') as 'percent' | 'amount',
    value: voucher ? String(voucher.value) : '',
    maxUses: voucher?.maxUses ? String(voucher.maxUses) : '',
    expires: msToDateInput(voucher?.expiresAt),
    note: voucher?.note ?? '',
    active: voucher?.active ?? true,
  })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setForm(blank())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, voucher?._id])

  const submit = async () => {
    setBusy(true)
    try {
      const expires = dateInputToMs(form.expires)
      await save({
        voucherId: voucher?._id,
        code: form.code,
        kind: form.kind,
        value: numberOrUndefined(form.value) ?? 0,
        maxUses: numberOrUndefined(form.maxUses),
        // To the end of that day
        expiresAt: expires ? expires + 12 * 60 * 60 * 1000 - 1 : undefined,
        note: form.note || undefined,
        active: form.active,
      })
      playSound('success')
      toast.success(voucher ? 'Voucher saved' : `Voucher ${form.code.toUpperCase()} added`)
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the voucher.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={voucher ? `Edit ${voucher.code}` : 'Add a voucher'}
      description="A code your front desk types in when taking a payment or selling a package."
      submitLabel={voucher ? 'Save' : 'Add voucher'}
      onSubmit={submit}
      busy={busy}
      disabled={!form.code.trim() || !(numberOrUndefined(form.value) ?? 0)}
    >
      <Field label="Code" hint="Letters and numbers, e.g. JAN10.">
        <Input
          value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/\s+/g, '') })}
          className={inputClass}
        />
      </Field>
      <Field label="Takes off">
        <ChoiceChips
          label="Takes off"
          value={form.kind}
          options={[
            { value: 'percent', label: 'A percentage' },
            { value: 'amount', label: 'An amount' },
          ]}
          onChange={(kind) => setForm({ ...form, kind })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={form.kind === 'percent' ? 'Percent off' : 'Naira off'}>
          <Input inputMode="decimal" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={form.kind === 'percent' ? '10' : '5000'} className={inputClass} />
        </Field>
        <Field label="Uses (optional)" hint="Empty: no limit.">
          <Input inputMode="numeric" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Ends (optional)">
          <Input type="date" value={form.expires} onChange={(e) => setForm({ ...form, expires: e.target.value })} className={inputClass} />
        </Field>
      </div>
      <Field label="Note (optional)">
        <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="e.g. New Year promo" className={inputClass} />
      </Field>
      {voucher && (
        <label className="flex items-center gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-pt-ink" />
          Can still be used
        </label>
      )}
    </FormDrawer>
  )
}

type PayMode = 'request' | 'cash' | 'bank_transfer' | 'pos'
const PAY_OPTIONS: { value: PayMode; label: string }[] = [
  { value: 'request', label: 'Ask them to pay' },
  { value: 'bank_transfer', label: 'Paid by transfer' },
  { value: 'cash', label: 'Paid cash' },
  { value: 'pos', label: 'Paid by POS' },
]
const CUSTOM = '__custom__'

/**
 * Sell a package: choose it (or a one-off), take a voucher off, and ask for the money or record
 * it as paid. The sessions are ready to use straight away.
 */
export function SellPackageDrawer({
  open,
  onClose,
  patient,
}: {
  open: boolean
  onClose: () => void
  /** Opened from a patient's record: they're already chosen */
  patient?: { _id: Id<'users'>; name: string } | null
}) {
  const packages = useQuery(packagesApi.listPackages, open ? {} : 'skip')
  // A clinic's patients, or an independent physio's own
  const { isSoloPractice } = useClinicAccess()
  const clinicPatients = useQuery(clinicPatientsRef, open && !patient && !isSoloPractice ? {} : 'skip')
  const ownPatients = useQuery(practicePatientsRef, open && !patient && isSoloPractice ? {} : 'skip')
  const patients = isSoloPractice ? ownPatients : clinicPatients
  const sell = useMutation(packagesApi.sellPackage)
  const sellable = useMemo(() => (packages ?? []).filter((p) => p.active), [packages])
  const [form, setForm] = useState({
    patientId: '',
    packageId: '',
    customName: '',
    customSessions: '',
    customPrice: '',
    customDays: '',
    voucher: '',
    pay: 'request' as PayMode,
    paidOn: msToDateInput(Date.now()),
  })
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setForm((f) => ({
      ...f,
      patientId: patient?._id ?? '',
      packageId: '',
      customName: '',
      customSessions: '',
      customPrice: '',
      customDays: '',
      voucher: '',
      pay: 'request',
      paidOn: msToDateInput(Date.now()),
    }))
  }, [open, patient?._id])
  useEffect(() => {
    if (open && !form.packageId && sellable.length > 0) setForm((f) => ({ ...f, packageId: sellable[0]._id }))
    if (open && !form.packageId && packages !== undefined && sellable.length === 0) setForm((f) => ({ ...f, packageId: CUSTOM }))
  }, [open, sellable, packages, form.packageId])

  const chosen = sellable.find((p) => p._id === form.packageId)
  const custom = form.packageId === CUSTOM
  const price = custom ? numberOrUndefined(form.customPrice) ?? 0 : chosen?.priceNaira ?? 0
  const voucher = useVoucher(form.voucher, price)
  const pays = Math.max(0, price - voucher.discountNaira)

  const submit = async () => {
    const patientId = (patient?._id ?? form.patientId) as Id<'users'>
    if (!patientId) return toast.error('Choose the patient')
    if (form.voucher.trim() && !voucher.result?.ok) return toast.error('Check the voucher code')
    setBusy(true)
    try {
      const result = await sell({
        patientId,
        packageId: custom ? undefined : (form.packageId as Id<'clinicPackages'>),
        custom: custom
          ? {
              name: form.customName,
              sessions: numberOrUndefined(form.customSessions) ?? 0,
              priceNaira: price,
              validDays: numberOrUndefined(form.customDays),
            }
          : undefined,
        voucherCode: form.voucher.trim() || undefined,
        payment: form.pay === 'request' ? { mode: 'request' } : { mode: 'record', method: form.pay, paidAt: paidDayToMs(form.paidOn) },
      })
      playSound('paid')
      toast.success('Package sold', {
        description:
          form.pay === 'request'
            ? `Invoice ${result.invoiceNumber} was sent to the patient. Send the link from Invoices if they want it on WhatsApp.`
            : `Recorded as paid (${result.invoiceNumber}). Their sessions are ready to use.`,
      })
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not sell the package.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title="Sell a package"
      description={patient ? patient.name : 'Sessions paid upfront. Each visit they attend uses one.'}
      submitLabel={form.pay === 'request' ? `Ask for ${formatNaira(pays)}` : `Record ${formatNaira(pays)} paid`}
      onSubmit={submit}
      busy={busy}
      disabled={!(price > 0) || (!patient && !form.patientId)}
    >
      {!patient && (
        <Field label="Patient">
          <select value={form.patientId} onChange={(e) => setForm({ ...form, patientId: e.target.value })} className={selectClass}>
            <option value="">{patients === undefined ? 'Loading…' : 'Choose a patient'}</option>
            {(patients ?? []).map((p) => (
              <option key={p._id} value={p._id}>
                {`${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || p.email || 'Patient'}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Package">
        <select value={form.packageId} onChange={(e) => setForm({ ...form, packageId: e.target.value })} className={selectClass}>
          {sellable.map((p) => (
            <option key={p._id} value={p._id}>
              {p.name} · {p.sessions} sessions · {formatNaira(p.priceNaira)}
            </option>
          ))}
          <option value={CUSTOM}>A one-off package…</option>
        </select>
      </Field>
      {custom && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name">
            <Input value={form.customName} onChange={(e) => setForm({ ...form, customName: e.target.value })} placeholder="e.g. 6 sessions" className={inputClass} />
          </Field>
          <Field label="Sessions">
            <Input inputMode="numeric" value={form.customSessions} onChange={(e) => setForm({ ...form, customSessions: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Price (₦)">
            <Input inputMode="decimal" value={form.customPrice} onChange={(e) => setForm({ ...form, customPrice: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Use within (days, optional)">
            <Input inputMode="numeric" value={form.customDays} onChange={(e) => setForm({ ...form, customDays: e.target.value })} className={inputClass} />
          </Field>
        </div>
      )}
      {chosen?.validDays && !custom && <p className="text-xs text-pt-muted">To be used within {chosen.validDays} days.</p>}
      <VoucherField id="package-voucher" value={form.voucher} onChange={(value) => setForm({ ...form, voucher: value })} amountNaira={price} />
      <Field label="Payment">
        <ChoiceChips label="Payment" value={form.pay} options={PAY_OPTIONS} onChange={(pay) => setForm({ ...form, pay })} />
      </Field>
      {form.pay !== 'request' && (
        <Field label="Paid on">
          <Input type="date" value={form.paidOn} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} className={inputClass} />
        </Field>
      )}
    </FormDrawer>
  )
}
