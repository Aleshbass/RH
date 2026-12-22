'use client'

/**
 * Patient record › Paid sessions (owner, 17 Dec 2026): what the patient paid Rehabify outside the
 * app (bank transfer, cash, POS), as sessions with their physio. The physio books them with no
 * payment step and gets their usual payout after each; the patient gets a receipt.
 */

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Loader2, Plus } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog, StatusBadge, inputClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { errorMessage } from '@/components/partners/portal/shared'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import type { Id } from '@/convex/_generated/dataModel'
import { patientApi, type PaidSessions as PaidSessionsData, type PatientRecord, type PayMethod, type PracticePackage } from './patientApi'
import { NewTag } from '@/components/common/NewTag'
import { SESSION_TAGS_SINCE } from '@/components/sessions/SessionTag'

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`

/** Today in Lagos, as YYYY-MM-DD */
const lagosToday = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10)

const METHODS: { value: PayMethod; label: string }[] = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'cash', label: 'Cash' },
  { value: 'pos', label: 'Card at POS' },
]

export function PaidSessions({ record }: { record: PatientRecord }) {
  const data = useQuery(patientApi.prepaidSessions, { patientId: record.userId })
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const cancel = useMutation(patientApi.cancelPrepaidSessions)

  if (data === undefined) return <p className="text-sm text-neutral-500">Loading…</p>
  if (data === null) return null
  if (!data.allowed) {
    return <p className="text-sm text-neutral-500">This patient belongs to a clinic that keeps its patients private. The clinic records its own payments.</p>
  }

  const muted = 'text-xs text-neutral-500 dark:text-neutral-400'
  return (
    <div className="space-y-3">
      {data.credits.length === 0 && !adding && (
        <p className="text-sm text-neutral-500">
          Nothing recorded. When they pay Rehabify by transfer, cash or POS, record it here: their physio then books those sessions with no payment step.
        </p>
      )}
      {data.credits.length > 0 && (
        <ul className="space-y-2">
          {data.credits.map((c) => (
            <li key={c.id} className="rounded-xl bg-rh-canvas px-3 py-2.5 dark:bg-white/[0.04]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-rh-ink dark:text-white">
                  {c.serviceName} × {c.sessionsPaid} · {naira(c.amountPaidKobo)}
                </p>
                {c.status === 'cancelled' ? (
                  <StatusBadge tone="neutral">Cancelled</StatusBadge>
                ) : c.left === 0 ? (
                  <StatusBadge tone="neutral">All booked</StatusBadge>
                ) : (
                  <StatusBadge tone="green">{c.left} left to book</StatusBadge>
                )}
              </div>
              <p className={muted}>
                {[
                  `with ${c.physioName}`,
                  `${c.method} on ${format(c.paidAt, 'd MMM yyyy')}`,
                  c.reference ? `ref ${c.reference}` : null,
                  `${c.used} booked`,
                  `recorded by ${c.recordedBy}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {c.note && <p className={cn(muted, 'mt-0.5')}>{c.note}</p>}
              {c.status === 'active' && c.used === 0 && (
                <button type="button" onClick={() => setCancelling(c.id)} className="mt-1 text-xs font-medium text-neutral-500 underline-offset-2 hover:underline">
                  Recorded by mistake? Cancel it
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <PracticePackages packages={data.packages ?? []} />

      {adding ? (
        <RecordPayment record={record} data={data} onDone={() => setAdding(false)} />
      ) : data.physios.length === 0 ? (
        data.ownLinks.length > 0 ? (
        <p className="text-sm font-medium text-[#b4690e] dark:text-amber-300">
          {data.ownLinks.map((p) => p.name).join(' and ')} added them as their own patient, so Rehabify doesn&apos;t bill them. If Rehabify sent them,
          use <span className="font-semibold">Make Rehabify Care</span> next to the physio in Their physio above, then record what they paid.
        </p>
      ) : (
        <p className="text-sm font-medium text-[#b4690e] dark:text-amber-300">Pair them with a physio first (Their physio), then record what they paid.</p>
      )
      ) : (
        <Button type="button" variant="outline" className={cn(softButtonClass, 'h-9')} onClick={() => setAdding(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Record a payment
        </Button>
      )}

      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title="Cancel this payment record?"
        description="Its sessions disappear from the physio’s booking screen. The receipt already sent isn’t withdrawn, so tell the patient if needed."
        confirmLabel="Cancel the record"
        destructive
        onConfirm={async () => {
          if (!cancelling) return
          try {
            await cancel({ creditId: cancelling as Id<'prepaidCare'>, reason: 'Recorded by mistake' })
            toast.success('Payment record cancelled')
          } catch (error) {
            toast.error(errorMessage(error, 'Couldn’t cancel it. Please try again.'))
          } finally {
            setCancelling(null)
          }
        }}
      />
    </div>
  )
}

/**
 * Packages they bought from their clinic or physio (22 Dec 2026): the same counts the clinicians
 * see as "3/10" on their calendars, so everyone works from one number.
 */
function PracticePackages({ packages }: { packages: PracticePackage[] }) {
  if (packages.length === 0) return null
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-neutral-500">
        Packages with their clinic or physio <NewTag since={SESSION_TAGS_SINCE} />
      </p>
      <ul className="space-y-2">
        {packages.map((p) => {
          const left = Math.max(0, p.sessionsTotal - p.sessionsUsed)
          const live = p.status === 'active'
          return (
            <li key={p.id} className={cn('rounded-xl bg-rh-canvas px-3 py-2.5 dark:bg-white/[0.04]', !live && 'opacity-75')}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 truncate text-sm font-semibold text-rh-ink dark:text-white">
                  {p.name} <span className="font-normal text-neutral-500">· {p.practice}</span>
                </p>
                <span className="flex flex-wrap gap-1">
                  {p.paid === false && <StatusBadge tone="amber">Awaiting payment</StatusBadge>}
                  {p.status === 'cancelled' ? (
                    <StatusBadge tone="neutral">Cancelled</StatusBadge>
                  ) : p.status === 'expired' ? (
                    <StatusBadge tone="neutral">Expired</StatusBadge>
                  ) : left === 0 ? (
                    <StatusBadge tone="neutral">All used</StatusBadge>
                  ) : (
                    <StatusBadge tone={left === 1 ? 'amber' : 'green'}>{left} left</StatusBadge>
                  )}
                </span>
              </div>
              <div className="mt-2 flex gap-[3px]" aria-hidden>
                {p.sessionsTotal <= 30 ? (
                  Array.from({ length: p.sessionsTotal }, (_, i) => (
                    <span key={i} className={cn('h-1.5 flex-1 rounded-full', i < p.sessionsUsed ? 'bg-rh-ink dark:bg-rh-lime' : 'bg-black/[0.08] dark:bg-white/10')} />
                  ))
                ) : (
                  <span className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/10">
                    <span className="absolute inset-y-0 left-0 rounded-full bg-rh-ink dark:bg-rh-lime" style={{ width: `${(p.sessionsUsed / p.sessionsTotal) * 100}%` }} />
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                {[
                  `${p.sessionsUsed} of ${p.sessionsTotal} used`,
                  naira(p.priceKobo),
                  `sold ${format(p.soldAt, 'd MMM yyyy')}`,
                  p.expiresAt ? `use by ${format(p.expiresAt, 'd MMM yyyy')}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

type Allowed = Extract<PaidSessionsData, { allowed: true }>

function RecordPayment({ record, data, onDone }: { record: PatientRecord; data: Allowed; onDone: () => void }) {
  const save = useMutation(patientApi.recordPrepaidSessions)
  const [physioId, setPhysioId] = useState<string>(data.physios[0]?.physioId ?? '')
  const [serviceId, setServiceId] = useState('')
  const [sessions, setSessions] = useState('1')
  const [amount, setAmount] = useState('')
  const [amountTouched, setAmountTouched] = useState(false)
  const [method, setMethod] = useState<PayMethod>('bank_transfer')
  const [paidOn, setPaidOn] = useState(lagosToday)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const service = data.services.find((s) => s.id === serviceId) ?? null
  const count = Number(sessions)
  const validCount = Number.isInteger(count) && count >= 1 && count <= 30
  const listKobo = service && validCount ? service.priceKobo * count : null
  // The price list as a starting point; the team types what was actually paid (a package price)
  useEffect(() => {
    if (!amountTouched && listKobo !== null) setAmount(String(listKobo / 100))
  }, [listKobo, amountTouched])

  const amountKobo = Math.round(Number(amount.replace(/[,\s₦]/g, '')) * 100)
  const perSession = validCount && amountKobo > 0 ? Math.floor(amountKobo / count) : null
  // A package below what the physio is paid per session costs Rehabify money
  const belowPayout = Boolean(service && perSession !== null && perSession < service.payoutKobo)
  const differs = listKobo !== null && amountKobo > 0 && amountKobo !== listKobo

  const physioName = useMemo(() => data.physios.find((p) => p.physioId === physioId)?.name ?? 'the physio', [data.physios, physioId])

  const submit = async () => {
    if (!physioId) return toast.error('Choose the physio.')
    if (!service) return toast.error('Choose the service they paid for.')
    if (!validCount) return toast.error('Sessions must be a whole number from 1 to 30.')
    if (!(amountKobo > 0)) return toast.error('Enter the amount they paid.')
    setSaving(true)
    try {
      const result = await save({
        patientId: record.userId,
        physiotherapistId: physioId as Id<'users'>,
        serviceId: service.id,
        sessions: count,
        amountNaira: amountKobo / 100,
        method,
        paidOn,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      })
      playSound('success')
      const receipt = record.email ? ' Their receipt is on its way.' : ''
      if (result.warning) {
        // Recorded, but the physio can't book them until this is fixed
        toast.warning(`${result.amountLabel} recorded, but ${physioName} can't book these yet`, { description: result.warning, duration: 20_000 })
      } else {
        toast.success(`${result.amountLabel} recorded`, {
          description: `${physioName} can now book ${count} session${count === 1 ? '' : 's'} with no payment step.${
            result.addedArea ? ` We added ${result.addedArea} to their home-visit areas so they can.` : ''
          }${receipt}`,
          duration: result.addedArea ? 12_000 : undefined,
        })
      }
      onDone()
    } catch (error) {
      playSound('error')
      toast.error(errorMessage(error, 'Couldn’t record the payment. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  const field = 'space-y-1.5'
  const label = 'text-xs font-medium text-neutral-600 dark:text-neutral-300'
  return (
    <div className="space-y-3 rounded-2xl border border-black/[0.06] p-4 dark:border-white/[0.08]">
      <p className="text-sm font-semibold text-rh-ink dark:text-white">Record a payment</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className={field}>
          <Label className={label}>Physio</Label>
          <Select value={physioId} onValueChange={setPhysioId}>
            <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="Physio">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {data.physios.map((p) => (
                <SelectItem key={p.physioId} value={p.physioId}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={field}>
          <Label className={label}>Service</Label>
          <Select value={serviceId} onValueChange={setServiceId}>
            <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="Service">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {data.services.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name} · {naira(s.priceKobo)}
                  {s.travelApplies ? ' + travel' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={field}>
          <Label htmlFor="pp-sessions" className={label}>Sessions</Label>
          <Input id="pp-sessions" inputMode="numeric" value={sessions} onChange={(e) => setSessions(e.target.value)} className={inputClass} />
        </div>
        <div className={field}>
          <Label htmlFor="pp-amount" className={label}>Amount paid (₦)</Label>
          <Input
            id="pp-amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmountTouched(true)
              setAmount(e.target.value)
            }}
            placeholder="e.g. 150000"
            className={inputClass}
          />
        </div>
        <div className={field}>
          <Label className={label}>How they paid</Label>
          <Select value={method} onValueChange={(value) => setMethod(value as PayMethod)}>
            <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="How they paid">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {METHODS.map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className={field}>
          <Label htmlFor="pp-date" className={label}>Date paid</Label>
          <Input id="pp-date" type="date" max={lagosToday()} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} className={inputClass} />
        </div>
        <div className={field}>
          <Label htmlFor="pp-ref" className={label}>Reference <span className="font-normal text-neutral-400">(optional)</span></Label>
          <Input id="pp-ref" placeholder="Bank reference or sender’s name" value={reference} onChange={(e) => setReference(e.target.value)} className={inputClass} />
        </div>
        <div className={field}>
          <Label htmlFor="pp-note" className={label}>Note <span className="font-normal text-neutral-400">(optional)</span></Label>
          <Input id="pp-note" placeholder="e.g. 10% package discount" value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </div>
      </div>

      {service && perSession !== null && (
        <p className={cn('rounded-xl px-3 py-2 text-xs', belowPayout ? 'bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200' : 'bg-rh-canvas text-neutral-600 dark:bg-white/[0.04] dark:text-neutral-300')}>
          {naira(perSession)} a session{differs && listKobo !== null ? ` (price list ${naira(listKobo / count)})` : ''}. {physioName} is paid {naira(service.payoutKobo)}
          {service.travelApplies ? ' plus their travel share' : ''} after each.
          {belowPayout ? ' That’s less than the physio’s payout, so Rehabify covers the difference.' : ''}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={saving} className={softButtonClass}>
          Cancel
        </Button>
        <Button type="button" onClick={() => void submit()} disabled={saving} className={primaryButtonClass}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Record payment
        </Button>
      </div>
    </div>
  )
}
