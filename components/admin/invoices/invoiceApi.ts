import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import type { InvoiceShownStatus } from '@/lib/invoices/invoiceMath'

/** Admin invoices to patients (convex/patientInvoices.ts). */

export type InvoiceService = {
  id: string
  name: string
  mode: 'virtual' | 'home'
  kind: string
  listKobo: number
  payoutKobo: number
  travelIncluded: boolean
}

export type InvoiceSetup =
  | null
  | { allowed: false }
  | {
      allowed: true
      patientName: string
      email: string | null
      phone: string | null
      area: string | null
      zoneName: string | null
      needsArea: boolean
      physios: { physioId: Id<'users'>; name: string }[]
      /** Physios who added them as their own patient: Rehabify doesn't bill those */
      ownLinks: { physioId: Id<'users'>; name: string }[]
      services: InvoiceService[]
      suggested: { physioId: Id<'users'> | null; serviceId: string | null; reason: string }
      unpaid: { id: Id<'patientInvoices'>; number: string; totalKobo: number; paidKobo: number; status: InvoiceShownStatus }[]
      bankReady: boolean
      canDeliver: boolean
    }

export type InvoicePayMethod = 'bank_transfer' | 'cash' | 'pos'

export type InvoiceRow = {
  id: Id<'patientInvoices'>
  number: string
  status: InvoiceShownStatus
  totalKobo: number
  paidKobo: number
  balanceKobo: number
  overpaidKobo: number
  dueAt: number
  createdAt: number
  sentAt: number | null
  paidAt: number | null
  lines: { description: string; sessions: number; unitKobo: number }[]
  discountKobo: number
  payments: { amountKobo: number; method: string; paidAt: number; reference: string | null }[]
  remindersSent: number
  voidReason: string | null
  paidAfterVoid: boolean
}

export type BankDetails = { bankName: string; accountName: string; accountNumber: string }

export type InvoiceList = {
  rows: (InvoiceRow & { patientId: Id<'users'>; patientRef: string | null; physioRef: string | null })[]
  capped: boolean
  outstandingKobo: number
  overdueKobo: number
  overdueCount: number
  collected30dKobo: number
  drafts: number
  bank: BankDetails | null
}

export type PaymentResult = {
  ok: boolean
  duplicate: boolean
  status: string
  sessionsMade: number
  addedAreas: string[]
  warnings: string[]
}

export const invoiceApi = {
  invoiceSetup: makeFunctionReference<'query', { patientId: Id<'users'> }, InvoiceSetup>('patientInvoices:invoiceSetup'),
  forPatient: makeFunctionReference<'query', { patientId: Id<'users'> }, (InvoiceRow & { physioName: string })[]>('patientInvoices:forPatient'),
  listInvoices: makeFunctionReference<'query', Record<string, never>, InvoiceList>('patientInvoices:listInvoices'),
  saveBankDetails: makeFunctionReference<'mutation', BankDetails, { ok: boolean }>('patientInvoices:saveBankDetails'),
  createInvoice: makeFunctionReference<
    'action',
    {
      patientId: Id<'users'>
      physiotherapistId: Id<'users'>
      lines: { serviceId: string; sessions: number; unitKobo: number }[]
      discountKobo?: number
      dueOn: string
      noteToPatient?: string
      internalNote?: string
      send: boolean
    },
    { invoiceId: Id<'patientInvoices'>; invoiceNumber: string; link: string; sentBy: string[]; lossLines: number[] }
  >('patientInvoices:createInvoice'),
  sendInvoice: makeFunctionReference<
    'action',
    { invoiceId: Id<'patientInvoices'>; send: boolean },
    { link: string; sentBy: string[]; invoiceNumber: string }
  >('patientInvoices:sendInvoice'),
  recordInvoicePayment: makeFunctionReference<
    'mutation',
    { invoiceId: Id<'patientInvoices'>; amountNaira: number; method: InvoicePayMethod; paidOn: string; reference?: string },
    PaymentResult
  >('patientInvoices:recordInvoicePayment'),
  voidInvoice: makeFunctionReference<'mutation', { invoiceId: Id<'patientInvoices'>; reason: string }, { ok: boolean }>('patientInvoices:voidInvoice'),
}

export const STATUS_LABEL: Record<InvoiceShownStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  part_paid: 'Part paid',
  paid: 'Paid',
  overdue: 'Overdue',
  void: 'Cancelled',
}

export const STATUS_TONE: Record<InvoiceShownStatus, 'neutral' | 'teal' | 'green' | 'amber' | 'red'> = {
  draft: 'neutral',
  sent: 'teal',
  part_paid: 'amber',
  paid: 'green',
  overdue: 'red',
  void: 'neutral',
}

export const METHOD_LABEL: Record<string, string> = {
  paystack: 'Paid online',
  bank_transfer: 'Bank transfer',
  cash: 'Cash',
  pos: 'Card at POS',
}

/** Today in Lagos as YYYY-MM-DD, or `days` from today */
export function lagosDay(days = 0): string {
  return new Date(Date.now() + 3_600_000 + days * 86_400_000).toISOString().slice(0, 10)
}

/** A WhatsApp chat with the patient, the message typed in, for the team to send from their own phone. */
export function whatsAppHref(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
}
