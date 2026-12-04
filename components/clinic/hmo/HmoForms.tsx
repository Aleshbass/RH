'use client'

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Plus, Trash2 } from '@/components/icons'
import { ChoiceChips } from '@/components/clinic/attendance/shared'
import { Field, FormDrawer, inputClass, selectClass } from '@/components/clinic/formKit'
import { StatusBadge, formatNaira } from '@/components/clinic/ui'
import { playSound } from '@/lib/sounds'
import {
  dateInputToMs,
  errorText,
  hmoApi,
  msToDateInput,
  numberOrUndefined,
  type Authorisation,
  type CopayChoice,
  type Cover,
  type Hmo,
} from './hmoApi'

// ─────────────────────────────────────────────────────────────────────────────
// The clinic's HMOs
// ─────────────────────────────────────────────────────────────────────────────

/** Add or edit an HMO: contacts, usual co-pay, payment terms and the prices agreed with it. */
export function HmoFormDrawer({
  open,
  onClose,
  hmo,
  priceList,
}: {
  open: boolean
  onClose: () => void
  hmo: Hmo | null
  /** The clinic's own services, to start the HMO's price list from */
  priceList: { name: string; priceNaira: number }[]
}) {
  const save = useMutation(hmoApi.saveHmo)
  const blank = () => ({
    name: hmo?.name ?? '',
    contactName: hmo?.contactName ?? '',
    contactEmail: hmo?.contactEmail ?? '',
    contactPhone: hmo?.contactPhone ?? '',
    claimsPortal: hmo?.claimsPortal ?? '',
    copayPercent: hmo?.copayPercent !== null && hmo?.copayPercent !== undefined ? String(hmo.copayPercent) : '',
    paymentTermsDays: hmo?.paymentTermsDays !== null && hmo?.paymentTermsDays !== undefined ? String(hmo.paymentTermsDays) : '30',
    tariffs: (hmo?.tariffs ?? priceList.map((p) => ({ name: p.name, priceNaira: p.priceNaira }))).map((t) => ({
      name: t.name,
      price: String(t.priceNaira),
    })),
    active: hmo?.active ?? true,
  })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setForm(blank())
    // A fresh form each time the drawer opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hmo?._id])

  const setTariff = (index: number, key: 'name' | 'price', value: string) =>
    setForm((f) => ({ ...f, tariffs: f.tariffs.map((t, i) => (i === index ? { ...t, [key]: value } : t)) }))

  const submit = async () => {
    const tariffs = form.tariffs
      .filter((t) => t.name.trim() || t.price.trim())
      .map((t) => ({ name: t.name.trim(), priceNaira: numberOrUndefined(t.price) ?? NaN }))
    if (tariffs.some((t) => !t.name || !(t.priceNaira > 0))) {
      toast.error('Each service needs a name and a price.')
      return
    }
    setBusy(true)
    try {
      await save({
        hmoId: hmo?._id,
        name: form.name,
        contactName: form.contactName || undefined,
        contactEmail: form.contactEmail || undefined,
        contactPhone: form.contactPhone || undefined,
        claimsPortal: form.claimsPortal || undefined,
        copayPercent: numberOrUndefined(form.copayPercent),
        paymentTermsDays: numberOrUndefined(form.paymentTermsDays),
        tariffs,
        active: form.active,
      })
      playSound('success')
      toast.success(hmo ? 'HMO saved' : `${form.name.trim()} added`)
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the HMO. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={hmo ? `Edit ${hmo.name}` : 'Add an HMO'}
      description="The HMO or insurer, who to contact about claims, and the prices you agreed with them."
      submitLabel={hmo ? 'Save' : 'Add HMO'}
      onSubmit={submit}
      busy={busy}
      disabled={!form.name.trim()}
      wide
    >
      <Field label="Name">
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. AXA Mansard Health" className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Usual co-pay (%)" hint="The patient's share of each visit. Leave empty for none.">
          <Input
            inputMode="decimal"
            value={form.copayPercent}
            onChange={(e) => setForm({ ...form, copayPercent: e.target.value })}
            placeholder="e.g. 10"
            className={inputClass}
          />
        </Field>
        <Field label="Pays within (days)" hint="After you send a claim. Late claims are flagged.">
          <Input
            inputMode="numeric"
            value={form.paymentTermsDays}
            onChange={(e) => setForm({ ...form, paymentTermsDays: e.target.value })}
            placeholder="30"
            className={inputClass}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Claims contact (optional)">
          <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Phone (optional)">
          <Input value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Email (optional)">
          <Input type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Claims portal or email (optional)">
          <Input value={form.claimsPortal} onChange={(e) => setForm({ ...form, claimsPortal: e.target.value })} placeholder="Where claims are sent" className={inputClass} />
        </Field>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-pt-ink">Agreed prices (tariff)</p>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 text-pt-ink"
            onClick={() => setForm((f) => ({ ...f, tariffs: [...f.tariffs, { name: '', price: '' }] }))}
          >
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add service
          </Button>
        </div>
        {form.tariffs.length === 0 ? (
          <p className="rounded-xl bg-pt-sunken px-3 py-2 text-xs text-pt-muted">
            No prices yet. Visits are billed at your own prices (a clinic's Services and prices, or your session rates) until you add the HMO&apos;s.
          </p>
        ) : (
          <ul className="space-y-2">
            {form.tariffs.map((tariff, index) => (
              <li key={index} className="flex items-center gap-2">
                <Input
                  aria-label="Service"
                  value={tariff.name}
                  onChange={(e) => setTariff(index, 'name', e.target.value)}
                  placeholder="Service"
                  className={`${inputClass} flex-1`}
                />
                <div className="relative w-32">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-pt-muted">₦</span>
                  <Input
                    aria-label="Price"
                    inputMode="decimal"
                    value={tariff.price}
                    onChange={(e) => setTariff(index, 'price', e.target.value)}
                    className={`${inputClass} pl-7`}
                  />
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9 shrink-0 text-pt-muted"
                  aria-label={`Remove ${tariff.name || 'service'}`}
                  onClick={() => setForm((f) => ({ ...f, tariffs: f.tariffs.filter((_, i) => i !== index) }))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {hmo && (
        <label className="flex items-center gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-pt-ink" />
          We still work with {hmo.name}
        </label>
      )}
    </FormDrawer>
  )
}

/** The HMOs a clinic works with, with Add and Edit. */
export function HmoListDrawer({
  open,
  onClose,
  priceList,
}: {
  open: boolean
  onClose: () => void
  priceList: { name: string; priceNaira: number }[]
}) {
  const hmos = useQuery(hmoApi.listHmos, open ? {} : 'skip')
  const [editing, setEditing] = useState<Hmo | 'new' | null>(null)
  return (
    <>
      <FormDrawer
        open={open && editing === null}
        onClose={onClose}
        title="Your HMOs"
        description="The HMOs and insurers you bill, and the prices agreed with each."
        extraFooter={
          <Button variant="outline" onClick={() => setEditing('new')}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add an HMO
          </Button>
        }
      >
        {hmos === undefined ? (
          <p className="text-sm text-pt-muted">Loading…</p>
        ) : hmos.length === 0 ? (
          <p className="rounded-xl bg-pt-sunken px-4 py-3 text-sm text-pt-muted">
            No HMOs yet. Add each HMO you bill, with the prices you agreed with them.
          </p>
        ) : (
          <ul className="divide-y divide-pt-line rounded-2xl border border-pt-line">
            {hmos.map((hmo) => (
              <li key={hmo._id}>
                <button
                  type="button"
                  onClick={() => setEditing(hmo)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-pt-hover"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-pt-ink">{hmo.name}</p>
                    <p className="truncate text-xs text-pt-muted">
                      {hmo.tariffs.length} price{hmo.tariffs.length === 1 ? '' : 's'}
                      {hmo.copayPercent ? ` · ${hmo.copayPercent}% co-pay` : ' · no co-pay'}
                      {hmo.paymentTermsDays !== null ? ` · pays in ${hmo.paymentTermsDays} days` : ''}
                    </p>
                  </div>
                  {!hmo.active && <StatusBadge>Not used</StatusBadge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </FormDrawer>
      <HmoFormDrawer open={editing !== null} onClose={() => setEditing(null)} hmo={editing === 'new' ? null : editing} priceList={priceList} />
    </>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// A patient's cover and PA codes
// ─────────────────────────────────────────────────────────────────────────────

export function CoverDrawer({
  open,
  onClose,
  patientId,
  cover,
  onAddHmo,
}: {
  open: boolean
  onClose: () => void
  patientId: Id<'users'>
  cover: Cover | null
  /** Opens the clinic's HMO list when the patient's HMO isn't on it yet */
  onAddHmo?: () => void
}) {
  const hmos = useQuery(hmoApi.listHmos, open ? {} : 'skip')
  const save = useMutation(hmoApi.savePatientCover)
  const blank = () => ({
    hmoId: (cover?.hmoId ?? '') as string,
    enrolleeId: cover?.enrolleeId ?? '',
    plan: cover?.plan ?? '',
    employer: cover?.employer ?? '',
    principalName: cover?.principalName ?? '',
    copayPercent: cover?.copayPercent !== null && cover?.copayPercent !== undefined ? String(cover.copayPercent) : '',
    validUntil: msToDateInput(cover?.validUntil),
    active: cover?.active ?? true,
  })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setForm(blank())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cover?._id])

  const usable = (hmos ?? []).filter((h) => h.active || h._id === cover?.hmoId)
  const chosen = usable.find((h) => h._id === form.hmoId)

  const submit = async () => {
    setBusy(true)
    try {
      await save({
        coverId: cover?._id,
        patientId,
        hmoId: form.hmoId as Id<'clinicHmos'>,
        enrolleeId: form.enrolleeId,
        plan: form.plan || undefined,
        employer: form.employer || undefined,
        principalName: form.principalName || undefined,
        copayPercent: numberOrUndefined(form.copayPercent),
        validUntil: dateInputToMs(form.validUntil),
        active: form.active,
      })
      playSound('success')
      toast.success(cover ? 'Cover saved' : 'HMO cover added')
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the cover. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title={cover ? 'Edit HMO cover' : 'Add HMO cover'}
      description="As it appears on the patient's HMO card."
      submitLabel={cover ? 'Save' : 'Add cover'}
      onSubmit={submit}
      busy={busy}
      disabled={!form.hmoId || !form.enrolleeId.trim()}
    >
      {hmos !== undefined && usable.length === 0 ? (
        <div className="space-y-3 rounded-xl bg-pt-sunken px-4 py-3 text-sm text-pt-muted">
          <p>Add the HMO to your list first, with the prices you agreed with them.</p>
          {onAddHmo && (
            <Button size="sm" variant="outline" onClick={onAddHmo}>
              <Plus className="mr-1.5 h-4 w-4" />
              Add an HMO
            </Button>
          )}
        </div>
      ) : (
        <Field label="HMO">
          <select value={form.hmoId} onChange={(e) => setForm({ ...form, hmoId: e.target.value })} className={selectClass}>
            <option value="">Choose…</option>
            {usable.map((h) => (
              <option key={h._id} value={h._id}>
                {h.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field label="Enrollee ID">
        <Input value={form.enrolleeId} onChange={(e) => setForm({ ...form, enrolleeId: e.target.value })} placeholder="From their HMO card" className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan (optional)">
          <Input value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })} placeholder="e.g. Gold" className={inputClass} />
        </Field>
        <Field label="Cover ends (optional)">
          <Input type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Employer (optional)">
          <Input value={form.employer} onChange={(e) => setForm({ ...form, employer: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Principal, if a dependant (optional)">
          <Input value={form.principalName} onChange={(e) => setForm({ ...form, principalName: e.target.value })} className={inputClass} />
        </Field>
      </div>
      <Field
        label="Co-pay for this patient (%)"
        hint={
          chosen
            ? `Leave empty to use ${chosen.name}'s usual ${chosen.copayPercent ? `${chosen.copayPercent}%` : 'no co-pay'}.`
            : 'Leave empty to use the HMO’s usual co-pay.'
        }
      >
        <Input inputMode="decimal" value={form.copayPercent} onChange={(e) => setForm({ ...form, copayPercent: e.target.value })} className={inputClass} />
      </Field>
      {cover && (
        <label className="flex items-center gap-2 text-sm text-pt-ink">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} className="h-4 w-4 accent-pt-ink" />
          Cover is still active
        </label>
      )}
    </FormDrawer>
  )
}

export function AuthorisationDrawer({ open, onClose, cover }: { open: boolean; onClose: () => void; cover: Cover | null }) {
  const add = useMutation(hmoApi.addAuthorisation)
  const blank = () => ({ code: '', sessions: '', validFrom: msToDateInput(Date.now()), validUntil: '', diagnosis: '', note: '' })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) setForm(blank())
  }, [open])

  const submit = async () => {
    if (!cover) return
    setBusy(true)
    try {
      await add({
        coverId: cover._id,
        code: form.code,
        sessionsApproved: numberOrUndefined(form.sessions),
        validFrom: dateInputToMs(form.validFrom),
        validUntil: dateInputToMs(form.validUntil),
        diagnosis: form.diagnosis || undefined,
        note: form.note || undefined,
      })
      playSound('success')
      toast.success('PA code saved')
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not save the PA code. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title="Add a PA code"
      description={cover ? `The pre-authorisation ${cover.hmoName} gave for this patient's treatment.` : undefined}
      submitLabel="Save code"
      onSubmit={submit}
      busy={busy}
      disabled={!form.code.trim()}
    >
      <Field label="PA code">
        <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className={inputClass} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Visits approved" hint="Empty: no limit given.">
          <Input inputMode="numeric" value={form.sessions} onChange={(e) => setForm({ ...form, sessions: e.target.value })} placeholder="e.g. 6" className={inputClass} />
        </Field>
        <Field label="From">
          <Input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} className={inputClass} />
        </Field>
        <Field label="Until (optional)">
          <Input type="date" value={form.validUntil} onChange={(e) => setForm({ ...form, validUntil: e.target.value })} className={inputClass} />
        </Field>
      </div>
      <Field label="Diagnosis (optional)" hint="Shown on the claim for each visit under this code.">
        <Input value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} placeholder="e.g. Lumbar spondylosis" className={inputClass} />
      </Field>
      <Field label="Note (optional)">
        <Textarea value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} rows={2} />
      </Field>
    </FormDrawer>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Billing a visit to the HMO
// ─────────────────────────────────────────────────────────────────────────────

export type BillVisitStart = {
  patientId: Id<'users'>
  patientName: string
  appointmentId?: Id<'appointments'>
  serviceDate?: number
  serviceName?: string
  coverId?: Id<'hmoCovers'>
  priceNaira?: number | null
}

type CopayMode = 'request' | 'cash' | 'bank_transfer' | 'pos' | 'none'
const COPAY_OPTIONS: { value: CopayMode; label: string }[] = [
  { value: 'request', label: 'Ask them to pay' },
  { value: 'cash', label: 'Paid cash' },
  { value: 'bank_transfer', label: 'Paid by transfer' },
  { value: 'pos', label: 'Paid by POS' },
  { value: 'none', label: 'Not now' },
]

/**
 * Bill one visit to the patient's HMO at the agreed price. The co-pay is worked out from the
 * cover and can be asked for or recorded as paid in the same step.
 */
export function BillVisitDrawer({
  start,
  onClose,
  priceList,
}: {
  start: BillVisitStart | null
  onClose: () => void
  priceList: { name: string; priceNaira: number }[]
}) {
  const open = start !== null
  const patientHmo = useQuery(hmoApi.getPatientHmo, start ? { patientId: start.patientId } : 'skip')
  const hmos = useQuery(hmoApi.listHmos, open ? {} : 'skip')
  const bill = useMutation(hmoApi.billVisitToHmo)
  const [form, setForm] = useState({
    coverId: '',
    authorisationId: '',
    date: '',
    service: '',
    amount: '',
    copay: '',
    copayTouched: false,
    diagnosis: '',
    copayMode: 'request' as CopayMode,
  })
  const [busy, setBusy] = useState(false)

  const covers = useMemo(() => (patientHmo?.covers ?? []).filter((c) => c.active), [patientHmo])
  const cover = covers.find((c) => c._id === form.coverId) ?? null
  const hmo = hmos?.find((h) => h._id === cover?.hmoId) ?? null
  const codes = useMemo<Authorisation[]>(
    () => (patientHmo?.authorisations ?? []).filter((a) => a.coverId === form.coverId && !a.expired && (a.sessionsLeft === null || a.sessionsLeft > 0)),
    [patientHmo, form.coverId]
  )
  const services = useMemo(() => {
    const names = new Map<string, number>()
    for (const t of hmo?.tariffs ?? []) names.set(t.name, t.priceNaira)
    for (const p of priceList) if (!names.has(p.name)) names.set(p.name, p.priceNaira)
    return [...names.entries()].map(([name, priceNaira]) => ({ name, priceNaira }))
  }, [hmo, priceList])

  // Start from what was passed in: the visit's day and service, the newest active cover
  useEffect(() => {
    if (!start) return
    setForm({
      coverId: start.coverId ?? '',
      authorisationId: '',
      date: msToDateInput(start.serviceDate ?? Date.now()),
      service: start.serviceName ?? '',
      amount: start.priceNaira ? String(start.priceNaira) : '',
      copay: '',
      copayTouched: false,
      diagnosis: '',
      copayMode: 'request',
    })
  }, [start])
  useEffect(() => {
    if (!form.coverId && covers.length > 0) setForm((f) => ({ ...f, coverId: covers[0]._id }))
  }, [covers, form.coverId])
  // The first usable PA code, and the HMO's price for the service, unless already chosen
  useEffect(() => {
    if (!form.authorisationId && codes.length > 0) setForm((f) => ({ ...f, authorisationId: codes[0]._id }))
  }, [codes, form.authorisationId])
  useEffect(() => {
    if (form.amount || !form.service) return
    const match = services.find((s) => s.name.toLowerCase() === form.service.toLowerCase())
    if (match) setForm((f) => ({ ...f, amount: String(match.priceNaira) }))
  }, [services, form.service, form.amount])

  const amount = numberOrUndefined(form.amount) ?? 0
  const autoCopay = cover ? Math.round((amount * cover.effectiveCopayPercent) / 100) : 0
  const copay = form.copayTouched ? numberOrUndefined(form.copay) ?? 0 : autoCopay
  const claim = Math.max(0, amount - copay)

  const submit = async () => {
    if (!start || !cover) return
    const serviceDate = dateInputToMs(form.date)
    if (!serviceDate) return toast.error('Pick the day of the visit')
    const choice: CopayChoice =
      copay <= 0 || form.copayMode === 'none'
        ? { mode: 'none' }
        : form.copayMode === 'request'
          ? { mode: 'request' }
          : { mode: 'record', method: form.copayMode }
    setBusy(true)
    try {
      await bill({
        coverId: cover._id,
        appointmentId: start.appointmentId,
        authorisationId: (form.authorisationId || undefined) as Id<'hmoAuthorisations'> | undefined,
        serviceDate,
        serviceName: form.service,
        amountNaira: amount,
        copayNaira: form.copayTouched ? copay : undefined,
        diagnosis: form.diagnosis || undefined,
        copay: choice,
      })
      playSound('paid')
      toast.success(`Billed to ${cover.hmoName}`, {
        description:
          choice.mode === 'request'
            ? `${start.patientName} was sent a payment request for the ${formatNaira(copay)} co-pay.`
            : choice.mode === 'record'
              ? `The ${formatNaira(copay)} co-pay is recorded as paid.`
              : 'Add it to a claim from HMO claims.',
      })
      onClose()
    } catch (err) {
      playSound('error')
      toast.error(errorText(err, 'Could not bill the visit. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormDrawer
      open={open}
      onClose={onClose}
      title="Bill visit to HMO"
      description={start?.patientName}
      submitLabel={`Bill ${formatNaira(claim)} to ${cover?.hmoName ?? 'HMO'}`}
      onSubmit={submit}
      busy={busy}
      disabled={!cover || !form.service.trim() || !(amount > 0) || copay > amount}
    >
      {patientHmo === undefined ? (
        <p className="text-sm text-pt-muted">Loading…</p>
      ) : covers.length === 0 ? (
        <p className="rounded-xl bg-pt-sunken px-4 py-3 text-sm text-pt-muted">
          This patient has no active HMO cover. Add it on their record (HMO tab) first.
        </p>
      ) : (
        <>
          {covers.length > 1 && (
            <Field label="Cover">
              <select value={form.coverId} onChange={(e) => setForm({ ...form, coverId: e.target.value, authorisationId: '' })} className={selectClass}>
                {covers.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.hmoName} · {c.enrolleeId}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {cover && (
            <p className="rounded-xl bg-pt-sunken px-4 py-2.5 text-xs text-pt-muted">
              {cover.hmoName} · Enrollee {cover.enrolleeId}
              {cover.plan ? ` · ${cover.plan}` : ''}
              {cover.expired ? ' · cover has ended' : ''}
            </p>
          )}
          <Field
            label="PA code"
            hint={
              codes.length === 0
                ? 'No PA code with visits left. Bill without one, or add the new code on their record.'
                : undefined
            }
          >
            <select value={form.authorisationId} onChange={(e) => setForm({ ...form, authorisationId: e.target.value })} className={selectClass}>
              <option value="">No PA code</option>
              {codes.map((a) => (
                <option key={a._id} value={a._id}>
                  {a.code}
                  {a.sessionsLeft !== null ? ` · ${a.sessionsLeft} visit${a.sessionsLeft === 1 ? '' : 's'} left` : ''}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Day of the visit">
              <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Service">
              <Input
                list="hmo-services"
                value={form.service}
                onChange={(e) => {
                  const match = services.find((s) => s.name.toLowerCase() === e.target.value.toLowerCase())
                  setForm({ ...form, service: e.target.value, amount: match ? String(match.priceNaira) : form.amount })
                }}
                className={inputClass}
              />
              <datalist id="hmo-services">
                {services.map((s) => (
                  <option key={s.name} value={s.name} />
                ))}
              </datalist>
            </Field>
            <Field label="HMO price (₦)">
              <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Patient's co-pay (₦)" hint={cover && !form.copayTouched ? `${cover.effectiveCopayPercent}% of the price` : undefined}>
              <Input
                inputMode="decimal"
                value={form.copayTouched ? form.copay : String(autoCopay)}
                onChange={(e) => setForm({ ...form, copay: e.target.value, copayTouched: true })}
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Diagnosis (optional)" hint="Taken from the PA code when you leave it empty.">
            <Input value={form.diagnosis} onChange={(e) => setForm({ ...form, diagnosis: e.target.value })} className={inputClass} />
          </Field>
          {copay > 0 && (
            <Field label={`The ${formatNaira(copay)} co-pay`}>
              <ChoiceChips label="The co-pay" value={form.copayMode} options={COPAY_OPTIONS} onChange={(value) => setForm({ ...form, copayMode: value })} />
            </Field>
          )}
          <div className="flex items-center justify-between rounded-xl border border-pt-line px-4 py-3 text-sm">
            <span className="text-pt-muted">The HMO owes</span>
            <span className="font-semibold tabular-nums text-pt-ink">{formatNaira(claim)}</span>
          </div>
          {start?.serviceDate && (
            <p className="text-xs text-pt-faint">Visit on {format(start.serviceDate, 'EEE d MMM yyyy, HH:mm')}</p>
          )}
        </>
      )}
    </FormDrawer>
  )
}
