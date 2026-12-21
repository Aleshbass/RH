/**
 * Admin invoices to patients (owner, 21 Dec 2026): the pure money and timing rules, with no I/O,
 * so the server, the admin screens and the public invoice page all agree. Amounts are kobo.
 * Tests: scripts/invoice-math.test.ts.
 */

export type InvoiceLineInput = {
  serviceId: string
  sessions: number
  /** Price per session, after any package price the admin set */
  unitKobo: number
  /** What the physio is paid per session (fixed payout), to warn about loss-making prices */
  payoutKobo?: number
}

export type InvoiceStatus = 'draft' | 'sent' | 'part_paid' | 'paid' | 'void'
/** What people see: a sent or part-paid invoice past its due date shows as overdue */
export type InvoiceShownStatus = InvoiceStatus | 'overdue'

export const MAX_INVOICE_LINES = 10
export const MAX_SESSIONS_PER_LINE = 30
export const MAX_INVOICE_KOBO = 10_000_000 * 100 // ₦10m

const DAY = 24 * 60 * 60 * 1000

export function lineTotalKobo(line: Pick<InvoiceLineInput, 'sessions' | 'unitKobo'>): number {
  return Math.round(line.sessions) * Math.round(line.unitKobo)
}

/** Subtotal, the discount (never more than the subtotal) and what the patient pays. */
export function invoiceTotals(lines: Pick<InvoiceLineInput, 'sessions' | 'unitKobo'>[], discountKobo = 0) {
  const subtotalKobo = lines.reduce((sum, line) => sum + lineTotalKobo(line), 0)
  const discount = Math.min(Math.max(0, Math.round(discountKobo)), subtotalKobo)
  return { subtotalKobo, discountKobo: discount, totalKobo: subtotalKobo - discount }
}

/**
 * What each line is worth once the discount is shared across lines in proportion to their size,
 * so the amounts add up to exactly the total (the kobo left over goes on the last line). Each
 * line becomes prepaid sessions with this amount when the invoice is paid.
 */
export function lineAmountsAfterDiscount(lines: Pick<InvoiceLineInput, 'sessions' | 'unitKobo'>[], discountKobo = 0): number[] {
  const { subtotalKobo, totalKobo } = invoiceTotals(lines, discountKobo)
  if (subtotalKobo === 0) return lines.map(() => 0)
  const amounts = lines.map((line) => Math.floor((lineTotalKobo(line) * totalKobo) / subtotalKobo))
  const short = totalKobo - amounts.reduce((sum, n) => sum + n, 0)
  if (amounts.length) amounts[amounts.length - 1] += short
  return amounts
}

/** Lines whose price per session (after the discount) is below the physio's payout: Rehabify loses money. */
export function belowPayoutLines(lines: InvoiceLineInput[], discountKobo = 0): number[] {
  const amounts = lineAmountsAfterDiscount(lines, discountKobo)
  return lines.flatMap((line, i) => {
    if (!line.payoutKobo || line.sessions < 1) return []
    return amounts[i] / line.sessions < line.payoutKobo ? [i] : []
  })
}

/** Problems with the lines, in plain words, or [] when they're fine. */
export function lineProblems(lines: InvoiceLineInput[]): string[] {
  const problems: string[] = []
  if (!lines.length) problems.push('Add at least one service.')
  if (lines.length > MAX_INVOICE_LINES) problems.push(`An invoice can have up to ${MAX_INVOICE_LINES} lines.`)
  lines.forEach((line, i) => {
    if (!Number.isInteger(line.sessions) || line.sessions < 1 || line.sessions > MAX_SESSIONS_PER_LINE) {
      problems.push(`Line ${i + 1}: sessions must be a whole number from 1 to ${MAX_SESSIONS_PER_LINE}.`)
    }
    if (!Number.isFinite(line.unitKobo) || line.unitKobo < 100) problems.push(`Line ${i + 1}: enter the price per session.`)
  })
  if (invoiceTotals(lines).subtotalKobo > MAX_INVOICE_KOBO) problems.push('That total looks too large. Check the prices.')
  return problems
}

export function shownStatus(invoice: { status: InvoiceStatus; dueAt: number }, now: number): InvoiceShownStatus {
  if ((invoice.status === 'sent' || invoice.status === 'part_paid') && now > endOfLagosDay(invoice.dueAt)) return 'overdue'
  return invoice.status
}

/** Status after a payment: paid in full (or more), part-paid, or unchanged. */
export function statusAfterPayment(totalKobo: number, paidKobo: number): 'paid' | 'part_paid' | 'sent' {
  if (paidKobo >= totalKobo) return 'paid'
  return paidKobo > 0 ? 'part_paid' : 'sent'
}

/**
 * Reminder stages for an unpaid invoice, by days from its due date: 2 days before, on the day,
 * then 3 and 7 days late. Returns the next stage due now that hasn't been sent, or null.
 */
export const REMINDER_STAGES = [
  { stage: 'due_soon', daysFromDue: -2 },
  { stage: 'due_today', daysFromDue: 0 },
  { stage: 'late_3', daysFromDue: 3 },
  { stage: 'late_7', daysFromDue: 7 },
] as const
export type ReminderStage = (typeof REMINDER_STAGES)[number]['stage']

export function nextReminder(
  invoice: { status: InvoiceStatus; dueAt: number; sentAt?: number | null; remindersSent?: string[] },
  now: number
): ReminderStage | null {
  if (invoice.status !== 'sent' && invoice.status !== 'part_paid') return null
  const sent = new Set(invoice.remindersSent ?? [])
  // Only the latest stage that's due: a late invoice never gets the "due soon" message as well
  const due = REMINDER_STAGES.filter((r) => now >= startOfLagosDay(invoice.dueAt) + r.daysFromDue * DAY)
  const latest = due[due.length - 1]
  if (!latest || sent.has(latest.stage)) return null
  // Not on the day it was sent: they've just had the invoice
  if (invoice.sentAt && now - invoice.sentAt < 20 * 60 * 60 * 1000) return null
  return latest.stage
}

// Lagos is UTC+1 all year (no daylight saving)
const LAGOS_OFFSET = 60 * 60 * 1000
export function startOfLagosDay(t: number): number {
  return Math.floor((t + LAGOS_OFFSET) / DAY) * DAY - LAGOS_OFFSET
}
export function endOfLagosDay(t: number): number {
  return startOfLagosDay(t) + DAY - 1
}

/** "₦36,000" or "₦36,000.50" */
export function nairaText(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
}
