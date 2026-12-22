'use client'

/**
 * Patient record › Invoices (owner, 21 Dec 2026): bill a patient or their family for sessions with
 * their physio. Pre-filled from where they are in care; sent by email and WhatsApp with a private
 * link to pay online or by transfer. Paid in full, it becomes Paid sessions their physio books.
 */

import { useEffect, useMemo, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { AlertTriangle, Copy, Loader2, Plus, Send, Trash2, WhatsApp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ConfirmDialog, StatusBadge, inputClass, primaryButtonClass, softButtonClass } from '@/components/admin/ui'
import { NewTag } from '@/components/common/NewTag'
import { errorMessage } from '@/components/partners/portal/shared'
import { belowPayoutLines, invoiceTotals, nairaText } from '@/lib/invoices/invoiceMath'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import type { Id } from '@/convex/_generated/dataModel'
import {
  METHOD_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  invoiceApi,
  lagosDay,
  whatsAppHref,
  type InvoicePayMethod,
  type InvoiceRow,
  type InvoiceSetup,
} from './invoiceApi'

export const INVOICES_LIVE_SINCE = '2026-12-21T12:00:00Z'

const muted = 'text-xs text-neutral-500 dark:text-neutral-400'
const label = 'text-xs font-medium text-neutral-600 dark:text-neutral-300'

export function PatientInvoices({ patientId, patientName }: { patientId: Id<'users'>; patientName: string }) {
  const invoices = useQuery(invoiceApi.forPatient, { patientId })
  const setup = useQuery(invoiceApi.invoiceSetup, { patientId })
  const [creating, setCreating] = useState(false)

  if (invoices === undefined || setup === undefined) return <p className="text-sm text-neutral-500">Loading…</p>
  if (setup === null) return null
  if (!setup.allowed) {
    return <p className="text-sm text-neutral-500">This patient belongs to a clinic that keeps its patients private. The clinic bills them itself.</p>
  }

  return (
    <div className="space-y-3">
      {invoices.length === 0 && !creating && (
        <p className="text-sm text-neutral-500">
          No invoices yet. Send one to bill {patientName.split(' ')[0] || 'them'} (or their family) before their sessions: once it&apos;s paid,
          their physio books the sessions with no payment step.
        </p>
      )}
      {invoices.length > 0 && (
        <ul className="space-y-2">
          {invoices.map((invoice) => (
            <InvoiceCard key={invoice.id} invoice={invoice} phone={setup.phone} patientName={setup.patientName} />
          ))}
        </ul>
      )}
      {creating ? (
        <NewInvoice patientId={patientId} setup={setup} onDone={() => setCreating(false)} />
      ) : setup.physios.length === 0 ? (
        setup.ownLinks.length > 0 ? (
        <p className="text-sm font-medium text-[#b4690e] dark:text-amber-300">
          {setup.ownLinks.map((p) => p.name).join(' and ')} added them as their own patient, so Rehabify doesn&apos;t bill them. If Rehabify sent them,
          use <span className="font-semibold">Make Rehabify Care</span> next to the physio in Their physio above, then invoice them.
        </p>
      ) : (
        <p className="text-sm font-medium text-[#b4690e] dark:text-amber-300">Pair them with a physio first (Their physio), then invoice them.</p>
      )
      ) : (
        <Button type="button" variant="outline" className={cn(softButtonClass, 'h-9')} onClick={() => setCreating(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> New invoice <NewTag since={INVOICES_LIVE_SINCE} />
        </Button>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// New invoice
// ─────────────────────────────────────────────────────────────────────────────

type Allowed = Extract<NonNullable<InvoiceSetup>, { allowed: true }>
type DraftLine = { key: number; serviceId: string; sessions: string; price: string }

const toKobo = (naira: string) => Math.round(Number(naira.replace(/[,\s₦]/g, '')) * 100)
const toNaira = (kobo: number) => String(Math.round(kobo) / 100)

function NewInvoice({ patientId, setup, onDone }: { patientId: Id<'users'>; setup: Allowed; onDone: () => void }) {
  const create = useAction(invoiceApi.createInvoice)
  const byId = useMemo(() => new Map(setup.services.map((s) => [s.id, s])), [setup.services])
  const first = setup.suggested.serviceId ? byId.get(setup.suggested.serviceId) : setup.services[0]
  const [physioId, setPhysioId] = useState<string>(setup.suggested.physioId ?? setup.physios[0]?.physioId ?? '')
  const [lines, setLines] = useState<DraftLine[]>(
    first ? [{ key: 1, serviceId: first.id, sessions: '1', price: toNaira(first.listKobo) }] : []
  )
  const [discount, setDiscount] = useState('')
  const [dueOn, setDueOn] = useState(lagosDay(3))
  const [note, setNote] = useState('')
  const [internal, setInternal] = useState('')
  const [busy, setBusy] = useState<'draft' | 'send' | null>(null)
  const [made, setMade] = useState<{ number: string; link: string; sentBy: string[] } | null>(null)

  const parsed = lines.map((l) => ({
    serviceId: l.serviceId,
    sessions: Number(l.sessions),
    unitKobo: toKobo(l.price),
    payoutKobo: byId.get(l.serviceId)?.payoutKobo,
  }))
  const discountKobo = discount.trim() ? toKobo(discount) : 0
  const totals = invoiceTotals(
    parsed.map((p) => ({ sessions: Number.isFinite(p.sessions) ? p.sessions : 0, unitKobo: Number.isFinite(p.unitKobo) ? p.unitKobo : 0 })),
    Number.isFinite(discountKobo) ? discountKobo : 0
  )
  const loss = belowPayoutLines(
    parsed.filter((p) => Number.isInteger(p.sessions) && p.sessions > 0 && p.unitKobo > 0),
    Number.isFinite(discountKobo) ? discountKobo : 0
  )
  const listTotal = parsed.reduce((s, p) => s + (byId.get(p.serviceId)?.listKobo ?? 0) * (Number.isInteger(p.sessions) ? p.sessions : 0), 0)
  const saving = listTotal - totals.totalKobo

  const setLine = (key: number, patch: Partial<DraftLine>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const addLine = () => {
    // The usual next step: treatment of the same kind after an assessment
    const mode = byId.get(lines[lines.length - 1]?.serviceId ?? '')?.mode ?? 'virtual'
    const next = setup.services.find((s) => s.mode === mode && s.kind === 'treatment' && !lines.some((l) => l.serviceId === s.id)) ?? setup.services[0]
    if (!next) return
    setLines((all) => [...all, { key: Date.now(), serviceId: next.id, sessions: '1', price: toNaira(next.listKobo) }])
  }

  const submit = async (send: boolean) => {
    if (!physioId) return toast.error('Choose the physio.')
    if (!lines.length) return toast.error('Add at least one service.')
    setBusy(send ? 'send' : 'draft')
    try {
      const result = await create({
        patientId,
        physiotherapistId: physioId as Id<'users'>,
        lines: parsed.map(({ serviceId, sessions, unitKobo }) => ({ serviceId, sessions, unitKobo })),
        discountKobo: discountKobo || undefined,
        dueOn,
        noteToPatient: note.trim() || undefined,
        internalNote: internal.trim() || undefined,
        send,
      })
      playSound('success')
      setMade({ number: result.invoiceNumber, link: result.link, sentBy: result.sentBy })
      toast.success(
        send
          ? `${result.invoiceNumber} sent${result.sentBy.length ? ` by ${result.sentBy.join(' and ')}` : ''}`
          : `${result.invoiceNumber} saved as a draft`
      )
    } catch (error) {
      playSound('error')
      toast.error(errorMessage(error, 'Couldn’t make the invoice. Please try again.'))
    } finally {
      setBusy(null)
    }
  }

  if (made) {
    return (
      <div className="space-y-3 rounded-2xl border border-black/[0.06] p-4 dark:border-white/[0.08]">
        <p className="text-sm font-semibold text-rh-ink dark:text-white">{made.number} is ready</p>
        <p className={muted}>
          {made.sentBy.length
            ? `Sent by ${made.sentBy.join(' and ')}. You can also share the link yourself:`
            : 'Share this private link with them. It shows the invoice, lets them pay online and has our bank details.'}
        </p>
        <ShareLink link={made.link} phone={setup.phone} number={made.number} patientName={setup.patientName} />
        <Button type="button" variant="outline" className={cn(softButtonClass, 'h-9')} onClick={onDone}>
          Done
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3 rounded-2xl border border-black/[0.06] p-4 dark:border-white/[0.08]">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-rh-ink dark:text-white">New invoice</p>
        <p className={muted}>{setup.suggested.reason}</p>
      </div>

      {setup.unpaid.length > 0 && (
        <p className="flex items-start gap-1.5 rounded-xl bg-rh-peach px-3 py-2 text-xs text-[#b4690e] dark:bg-white/[0.06] dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          They already have {setup.unpaid.length === 1 ? 'an unpaid invoice' : `${setup.unpaid.length} unpaid invoices`} (
          {setup.unpaid.map((u) => `${u.number}: ${nairaText(u.totalKobo - u.paidKobo)} ${STATUS_LABEL[u.status].toLowerCase()}`).join(', ')}). Make sure this
          isn&apos;t a duplicate.
        </p>
      )}
      {setup.needsArea && (
        <p className="text-xs text-[#b4690e] dark:text-amber-300">
          Their area isn&apos;t on their record, so home-visit prices don&apos;t include travel yet. Add their area (Edit details) first.
        </p>
      )}

      <div className="space-y-1.5">
        <p className={label}>Physio</p>
        <Select value={physioId} onValueChange={setPhysioId}>
          <SelectTrigger className={cn(inputClass, 'h-10')}>
            <SelectValue placeholder="Choose the physio" />
          </SelectTrigger>
          <SelectContent>
            {setup.physios.map((p) => (
              <SelectItem key={p.physioId} value={p.physioId}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        <p className={label}>What they&apos;re paying for</p>
        {lines.map((line, i) => {
          const service = byId.get(line.serviceId)
          const unit = toKobo(line.price)
          const below = loss.includes(i)
          return (
            <div key={line.key} className="space-y-1.5 rounded-xl bg-rh-canvas p-2.5 dark:bg-white/[0.04]">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_90px_130px_auto]">
                <Select
                  value={line.serviceId}
                  onValueChange={(id) => setLine(line.key, { serviceId: id, price: toNaira(byId.get(id)?.listKobo ?? 0) })}
                >
                  <SelectTrigger className={cn(inputClass, 'h-10')} aria-label="Service">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {setup.services.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name} · {nairaText(s.listKobo)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  inputMode="numeric"
                  value={line.sessions}
                  onChange={(e) => setLine(line.key, { sessions: e.target.value.replace(/\D/g, '') })}
                  aria-label="Sessions"
                  placeholder="Sessions"
                  className={cn(inputClass, 'h-10')}
                />
                <Input
                  inputMode="decimal"
                  value={line.price}
                  onChange={(e) => setLine(line.key, { price: e.target.value })}
                  aria-label="Price per session (₦)"
                  placeholder="₦ per session"
                  className={cn(inputClass, 'h-10')}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  aria-label="Remove line"
                  disabled={lines.length === 1}
                  onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <p className={cn(muted, below && 'font-medium text-[#be123c] dark:text-rose-300')}>
                {service ? `List ${nairaText(service.listKobo)} per session${service.travelIncluded ? ` incl. travel to ${setup.zoneName}` : ''}` : ''}
                {service && unit > 0 && unit !== service.listKobo ? ` · package price ${unit < service.listKobo ? 'saves' : 'adds'} ${nairaText(Math.abs(service.listKobo - unit))} each` : ''}
                {below && service ? ` · below the physio's ${nairaText(service.payoutKobo)} payout: Rehabify loses money on this line` : ''}
              </p>
            </div>
          )
        })}
        <button type="button" onClick={addLine} className="text-xs font-semibold text-rh-ink underline-offset-2 hover:underline dark:text-rh-lime">
          + Add another service
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <p className={label}>Discount (₦, optional)</p>
          <Input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" className={cn(inputClass, 'h-10')} />
        </div>
        <div className="space-y-1.5">
          <p className={label}>Due on</p>
          <Input type="date" value={dueOn} min={lagosDay()} max={lagosDay(90)} onChange={(e) => setDueOn(e.target.value)} className={cn(inputClass, 'h-10')} />
        </div>
      </div>
      <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note on the invoice for them (optional)" className={inputClass} />
      <Textarea rows={2} value={internal} onChange={(e) => setInternal(e.target.value)} placeholder="Note for the team only (optional)" className={inputClass} />

      <div className="flex flex-wrap items-end justify-between gap-2 border-t border-black/[0.05] pt-3 dark:border-white/[0.06]">
        <div>
          <p className="text-lg font-semibold text-rh-ink dark:text-white">{nairaText(totals.totalKobo)}</p>
          <p className={muted}>
            {totals.discountKobo ? `${nairaText(totals.subtotalKobo)} less ${nairaText(totals.discountKobo)} discount · ` : ''}
            {saving > 0 ? `${nairaText(saving)} below the price list` : saving < 0 ? `${nairaText(-saving)} above the price list` : 'Price list'}
          </p>
        </div>
        <p className={cn(muted, 'max-w-xs text-right')}>
          {setup.canDeliver
            ? `Sending emails${setup.email ? ` ${setup.email}` : ''}${setup.email && setup.phone ? ' and' : ''}${setup.phone ? ` WhatsApps ${setup.phone}` : ''}.`
            : 'No email or phone on their record: save it, then share the link yourself.'}
          {!setup.bankReady && ' Add Rehabify’s bank details on Finance › Patient invoices so they can pay by transfer.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={() => void submit(true)} disabled={busy !== null || !setup.canDeliver} className={cn(primaryButtonClass, 'h-10')}>
          {busy === 'send' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
          Send invoice
        </Button>
        <Button type="button" variant="outline" onClick={() => void submit(false)} disabled={busy !== null} className={cn(softButtonClass, 'h-10')}>
          {busy === 'draft' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Save as draft
        </Button>
        <Button type="button" variant="ghost" onClick={onDone} disabled={busy !== null} className="h-10">
          Cancel
        </Button>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// One invoice
// ─────────────────────────────────────────────────────────────────────────────

function ShareLink({ link, phone, number, patientName }: { link: string; phone: string | null; number: string; patientName: string }) {
  const text = `Hello ${patientName.split(' ')[0] || ''}, here is your Rehabify invoice ${number}. You can view it and pay online or by transfer here: ${link}`
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Input readOnly value={link} onFocus={(e) => e.target.select()} className={cn(inputClass, 'h-9 text-xs sm:flex-1')} aria-label="Invoice link" />
      <Button
        type="button"
        variant="outline"
        className={cn(softButtonClass, 'h-9')}
        onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link copied'))}
      >
        <Copy className="mr-1.5 h-4 w-4" /> Copy
      </Button>
      {phone && (
        <Button asChild variant="outline" className={cn(softButtonClass, 'h-9')}>
          <a href={whatsAppHref(phone, text)} target="_blank" rel="noopener noreferrer">
            <WhatsApp className="mr-1.5 h-4 w-4" /> WhatsApp
          </a>
        </Button>
      )}
    </div>
  )
}

export function InvoiceCard({ invoice, phone, patientName }: { invoice: InvoiceRow & { physioName?: string }; phone: string | null; patientName?: string }) {
  const sendAction = useAction(invoiceApi.sendInvoice)
  const voidInvoice = useMutation(invoiceApi.voidInvoice)
  const [link, setLink] = useState<string | null>(null)
  const [busy, setBusy] = useState<'link' | 'send' | null>(null)
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const open = invoice.status === 'sent' || invoice.status === 'part_paid' || invoice.status === 'overdue'

  const getLink = async (send: boolean) => {
    setBusy(send ? 'send' : 'link')
    try {
      const result = await sendAction({ invoiceId: invoice.id, send })
      setLink(result.link)
      if (send) toast.success(result.sentBy.length ? `Sent by ${result.sentBy.join(' and ')}` : 'Marked as sent. Share the link with them.')
    } catch (error) {
      toast.error(errorMessage(error, 'That didn’t work. Please try again.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <li className="rounded-xl bg-rh-canvas px-3 py-2.5 dark:bg-white/[0.04]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-rh-ink dark:text-white">
          {invoice.number} · {nairaText(invoice.totalKobo)}
        </p>
        <div className="flex items-center gap-1.5">
          {invoice.paidAfterVoid && <StatusBadge tone="red">Paid after cancelling: refund</StatusBadge>}
          {invoice.overpaidKobo > 0 && <StatusBadge tone="red">Overpaid {nairaText(invoice.overpaidKobo)}</StatusBadge>}
          <StatusBadge tone={STATUS_TONE[invoice.status]}>{STATUS_LABEL[invoice.status]}</StatusBadge>
        </div>
      </div>
      <p className={muted}>
        {[
          invoice.lines.map((l) => `${l.description} × ${l.sessions}`).join(', '),
          invoice.physioName ? `with ${invoice.physioName}` : null,
          invoice.status === 'void' ? `cancelled${invoice.voidReason ? `: ${invoice.voidReason}` : ''}` : `due ${format(invoice.dueAt, 'd MMM yyyy')}`,
          invoice.paidKobo > 0 && invoice.balanceKobo > 0 ? `${nairaText(invoice.paidKobo)} paid, ${nairaText(invoice.balanceKobo)} to go` : null,
          invoice.paidAt ? `paid ${format(invoice.paidAt, 'd MMM')}` : null,
          invoice.remindersSent ? `${invoice.remindersSent} reminder${invoice.remindersSent === 1 ? '' : 's'}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {invoice.payments.length > 0 && (
        <p className={muted}>
          {invoice.payments.map((p) => `${nairaText(p.amountKobo)} ${METHOD_LABEL[p.method]?.toLowerCase() ?? p.method} ${format(p.paidAt, 'd MMM')}`).join(' · ')}
        </p>
      )}
      {invoice.status === 'paid' && <p className="mt-0.5 text-xs font-medium text-[#047857] dark:text-rh-lime">Their physio can book these now (Paid sessions).</p>}

      {invoice.status !== 'void' && invoice.status !== 'paid' && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => void getLink(true)} disabled={busy !== null} className={cn(invoice.status === 'draft' ? primaryButtonClass : softButtonClass, 'h-8')}>
            {busy === 'send' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1 h-3.5 w-3.5" />}
            {invoice.status === 'draft' ? 'Send' : 'Send again'}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void getLink(false)} disabled={busy !== null} className={cn(softButtonClass, 'h-8')}>
            {busy === 'link' ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
            Get link
          </Button>
          {open && (
            <Button size="sm" variant="outline" onClick={() => setPaying((v) => !v)} className={cn(softButtonClass, 'h-8')}>
              Record a payment
            </Button>
          )}
          {invoice.paidKobo === 0 && (
            <Button size="sm" variant="ghost" onClick={() => setCancelling(true)} className="h-8 text-neutral-500">
              Cancel invoice
            </Button>
          )}
        </div>
      )}
      {link && (
        <div className="mt-2">
          <ShareLink link={link} phone={phone} number={invoice.number} patientName={patientName ?? ''} />
        </div>
      )}
      {paying && <RecordPayment invoice={invoice} onDone={() => setPaying(false)} />}

      <ConfirmDialog
        open={cancelling}
        onOpenChange={(o) => !o && setCancelling(false)}
        title={`Cancel ${invoice.number}?`}
        description="Its links stop working and no more reminders go out. This can’t be undone; make a new invoice if needed."
        confirmLabel="Cancel invoice"
        destructive
        onConfirm={async () => {
          try {
            await voidInvoice({ invoiceId: invoice.id, reason: reason.trim() || 'Cancelled by the care team' })
            toast.success(`${invoice.number} cancelled`)
            setCancelling(false)
          } catch (error) {
            toast.error(errorMessage(error, 'Couldn’t cancel it. Please try again.'))
            throw error
          }
        }}
      >
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? (e.g. wrong amount, they chose another plan)" className={inputClass} />
      </ConfirmDialog>
    </li>
  )
}

function RecordPayment({ invoice, onDone }: { invoice: InvoiceRow; onDone: () => void }) {
  const record = useMutation(invoiceApi.recordInvoicePayment)
  const [amount, setAmount] = useState(toNaira(invoice.balanceKobo))
  const [method, setMethod] = useState<InvoicePayMethod>('bank_transfer')
  const [paidOn, setPaidOn] = useState(lagosDay())
  const [reference, setReference] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => setAmount(toNaira(invoice.balanceKobo)), [invoice.balanceKobo])

  const save = async () => {
    const kobo = toKobo(amount)
    if (!(kobo > 0)) return toast.error('Enter the amount they paid.')
    setSaving(true)
    try {
      const result = await record({ invoiceId: invoice.id, amountNaira: kobo / 100, method, paidOn, reference: reference.trim() || undefined })
      playSound('success')
      if (result.status === 'paid') {
        toast.success(`${invoice.number} is paid`, {
          description: [
            `${result.sessionsMade} session${result.sessionsMade === 1 ? '' : 's'} added to Paid sessions for their physio to book. Receipt sent.`,
            result.addedAreas.length ? `We added ${result.addedAreas.join(', ')} to the physio's home-visit areas.` : '',
          ]
            .filter(Boolean)
            .join(' '),
          duration: 12_000,
        })
        for (const warning of result.warnings) toast.warning('The physio can’t book these yet', { description: warning, duration: 20_000 })
      } else {
        toast.success(`${nairaText(kobo)} recorded`, { description: 'The sessions are made once the rest is paid. Receipt sent.' })
      }
      onDone()
    } catch (error) {
      playSound('error')
      toast.error(errorMessage(error, 'Couldn’t record the payment. Please try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mt-2 grid grid-cols-1 gap-2 rounded-xl border border-black/[0.06] p-2.5 dark:border-white/[0.08] sm:grid-cols-2">
      <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount paid (₦)" className={cn(inputClass, 'h-9')} />
      <Select value={method} onValueChange={(v) => setMethod(v as InvoicePayMethod)}>
        <SelectTrigger className={cn(inputClass, 'h-9')} aria-label="How they paid">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="bank_transfer">Bank transfer</SelectItem>
          <SelectItem value="cash">Cash</SelectItem>
          <SelectItem value="pos">Card at POS</SelectItem>
        </SelectContent>
      </Select>
      <Input type="date" value={paidOn} max={lagosDay()} onChange={(e) => setPaidOn(e.target.value)} aria-label="Date paid" className={cn(inputClass, 'h-9')} />
      <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Reference or sender (optional)" className={cn(inputClass, 'h-9')} />
      <div className="flex gap-2 sm:col-span-2">
        <Button size="sm" onClick={() => void save()} disabled={saving} className={cn(primaryButtonClass, 'h-8')}>
          {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />} Save payment
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone} className="h-8">
          Cancel
        </Button>
      </div>
    </div>
  )
}
