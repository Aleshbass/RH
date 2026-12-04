import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import type { Id } from '@/convex/_generated/dataModel'

/**
 * HMO billing (convex/clinicHmo.ts), by name: the generated `api` type is at TypeScript's depth
 * limit, so new clinic screens call functions through plain references.
 */

export type Tariff = { name: string; priceNaira: number }

export type Hmo = {
  _id: Id<'clinicHmos'>
  name: string
  contactName: string | null
  contactEmail: string | null
  contactPhone: string | null
  claimsPortal: string | null
  copayPercent: number | null
  paymentTermsDays: number | null
  tariffs: Tariff[]
  active: boolean
}

export type Cover = {
  _id: Id<'hmoCovers'>
  hmoId: Id<'clinicHmos'>
  hmoName: string
  enrolleeId: string
  plan: string | null
  employer: string | null
  principalName: string | null
  copayPercent: number | null
  effectiveCopayPercent: number
  validUntil: number | null
  expired: boolean
  active: boolean
}

export type Authorisation = {
  _id: Id<'hmoAuthorisations'>
  coverId: Id<'hmoCovers'>
  hmoName: string
  code: string
  sessionsApproved: number | null
  sessionsUsed: number
  sessionsLeft: number | null
  validFrom: number | null
  validUntil: number | null
  expired: boolean
  diagnosis: string | null
  note: string | null
}

export type PatientHmo = {
  canBill: boolean
  covers: Cover[]
  authorisations: Authorisation[]
  lines: {
    _id: Id<'hmoClaimLines'>
    hmoName: string
    serviceDate: number
    serviceName: string
    amountNaira: number
    copayNaira: number
    claimNaira: number
    claimNumber: string | null
    claimStatus: ClaimStatus | null
    rejected: boolean
  }[]
}

export type ClaimStatus = 'draft' | 'submitted' | 'queried' | 'part_paid' | 'paid' | 'rejected'

export type ToBill = {
  appointmentId: Id<'appointments'>
  patientId: Id<'users'>
  patientName: string
  startTime: number
  serviceType: string
  coverId: Id<'hmoCovers'>
  hmoId: Id<'clinicHmos'>
  hmoName: string
  enrolleeId: string
  suggestedPriceNaira: number | null
}

export type UnclaimedLine = {
  _id: Id<'hmoClaimLines'>
  hmoId: Id<'clinicHmos'>
  hmoName: string
  patientName: string
  enrolleeId: string
  serviceDate: number
  serviceName: string
  amountNaira: number
  copayNaira: number
  claimNaira: number
}

export type ClaimRow = {
  _id: Id<'hmoClaimBatches'>
  claimNumber: string
  hmoName: string
  periodLabel: string
  status: ClaimStatus
  lineCount: number
  claimedNaira: number
  approvedNaira: number | null
  paidNaira: number
  submittedAt: number | null
  paidAt: number | null
  overdue: boolean
  createdAt: number
}

export type ClaimsOverview = {
  hmoCount: number
  coveredPatients: number
  stats: { owedNaira: number; awaitingNaira: number; awaitingCount: number; paidThisMonthNaira: number; notClaimedNaira: number }
  toBill: ToBill[]
  unbatched: UnclaimedLine[]
  claims: ClaimRow[]
}

export type ClaimDetail = {
  _id: Id<'hmoClaimBatches'>
  claimNumber: string
  periodLabel: string
  status: ClaimStatus
  claimedNaira: number
  approvedNaira: number | null
  paidNaira: number
  submittedAt: number | null
  paidAt: number | null
  paymentReference: string | null
  note: string | null
  createdAt: number
  hmo: { name: string; contactName: string | null; contactEmail: string | null; claimsPortal: string | null }
  clinic: {
    name: string
    address: string | null
    phone: string | null
    email: string | null
    registrationNumber: string | null
    clinicNumber: string | null
  }
  lines: {
    _id: Id<'hmoClaimLines'>
    serviceDate: number
    patientName: string
    patientNumber: string | null
    enrolleeId: string
    plan: string | null
    employer: string | null
    principalName: string | null
    paCode: string | null
    diagnosis: string | null
    serviceName: string
    amountNaira: number
    copayNaira: number
    claimNaira: number
    approvedNaira: number | null
    rejected: boolean
    rejectionReason: string | null
  }[]
}

export type CopayChoice = { mode: 'none' } | { mode: 'request' } | { mode: 'record'; method: 'cash' | 'bank_transfer' | 'pos' }

export const hmoApi = {
  listHmos: makeFunctionReference<'query', Record<string, never>, Hmo[]>('clinicHmo:listHmos'),
  saveHmo: makeFunctionReference<
    'mutation',
    {
      hmoId?: Id<'clinicHmos'>
      name: string
      contactName?: string
      contactEmail?: string
      contactPhone?: string
      claimsPortal?: string
      copayPercent?: number
      paymentTermsDays?: number
      tariffs: Tariff[]
      active?: boolean
    },
    { hmoId: Id<'clinicHmos'> }
  >('clinicHmo:saveHmo'),
  getPatientHmo: makeFunctionReference<'query', { patientId: Id<'users'> }, PatientHmo | null>('clinicHmo:getPatientHmo'),
  savePatientCover: makeFunctionReference<
    'mutation',
    {
      coverId?: Id<'hmoCovers'>
      patientId: Id<'users'>
      hmoId: Id<'clinicHmos'>
      enrolleeId: string
      plan?: string
      employer?: string
      principalName?: string
      copayPercent?: number
      validUntil?: number
      active?: boolean
    },
    { coverId: Id<'hmoCovers'> }
  >('clinicHmo:savePatientCover'),
  addAuthorisation: makeFunctionReference<
    'mutation',
    {
      coverId: Id<'hmoCovers'>
      code: string
      sessionsApproved?: number
      validFrom?: number
      validUntil?: number
      diagnosis?: string
      note?: string
    },
    { authorisationId: Id<'hmoAuthorisations'> }
  >('clinicHmo:addAuthorisation'),
  removeAuthorisation: makeFunctionReference<'mutation', { authorisationId: Id<'hmoAuthorisations'> }, { success: boolean }>(
    'clinicHmo:removeAuthorisation'
  ),
  billVisitToHmo: makeFunctionReference<
    'mutation',
    {
      coverId: Id<'hmoCovers'>
      appointmentId?: Id<'appointments'>
      authorisationId?: Id<'hmoAuthorisations'>
      serviceDate: number
      serviceName: string
      amountNaira: number
      copayNaira?: number
      diagnosis?: string
      copay: CopayChoice
    },
    { lineId: Id<'hmoClaimLines'>; copayInvoiceId: Id<'invoices'> | null }
  >('clinicHmo:billVisitToHmo'),
  removeClaimLine: makeFunctionReference<'mutation', { lineId: Id<'hmoClaimLines'> }, { success: boolean; copayInvoiceKept: boolean }>(
    'clinicHmo:removeClaimLine'
  ),
  getHmoClaimsOverview: makeFunctionReference<'query', Record<string, never>, ClaimsOverview | null>('clinicHmo:getHmoClaimsOverview'),
  getClaim: makeFunctionReference<'query', { batchId: Id<'hmoClaimBatches'> }, ClaimDetail | null>('clinicHmo:getClaim'),
  createClaim: makeFunctionReference<
    'mutation',
    { hmoId: Id<'clinicHmos'>; lineIds: Id<'hmoClaimLines'>[]; periodLabel: string },
    { batchId: Id<'hmoClaimBatches'> }
  >('clinicHmo:createClaim'),
  removeLineFromClaim: makeFunctionReference<'mutation', { lineId: Id<'hmoClaimLines'> }, { success: boolean }>(
    'clinicHmo:removeLineFromClaim'
  ),
  deleteDraftClaim: makeFunctionReference<'mutation', { batchId: Id<'hmoClaimBatches'> }, { success: boolean }>(
    'clinicHmo:deleteDraftClaim'
  ),
  setClaimStatus: makeFunctionReference<
    'mutation',
    { batchId: Id<'hmoClaimBatches'>; status: 'submitted' | 'queried' | 'rejected' | 'draft'; note?: string },
    { success: boolean }
  >('clinicHmo:setClaimStatus'),
  recordClaimPayment: makeFunctionReference<
    'mutation',
    {
      batchId: Id<'hmoClaimBatches'>
      paidNaira: number
      paidAt?: number
      reference?: string
      lineAdjustments?: { lineId: Id<'hmoClaimLines'>; approvedNaira?: number; rejected?: boolean; reason?: string }[]
    },
    { success: boolean; status: 'paid' | 'part_paid' }
  >('clinicHmo:recordClaimPayment'),
  clearClaimPayments: makeFunctionReference<'mutation', { batchId: Id<'hmoClaimBatches'> }, { success: boolean }>(
    'clinicHmo:clearClaimPayments'
  ),
}

export const CLAIM_STATUS: Record<ClaimStatus, { label: string; tone: 'neutral' | 'blue' | 'amber' | 'green' | 'red' | 'ink' }> = {
  draft: { label: 'Not sent', tone: 'neutral' },
  submitted: { label: 'Sent', tone: 'blue' },
  queried: { label: 'Queried', tone: 'amber' },
  part_paid: { label: 'Part paid', tone: 'amber' },
  paid: { label: 'Paid', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
}

/** Convex only passes ConvexError messages through to the browser in production */
export function errorText(err: unknown, fallback: string) {
  return err instanceof ConvexError ? String(err.data) : fallback
}

/** A payment day from a date input: now for today (midday could still be ahead), else midday that day. */
export function paidDayToMs(value: string): number | undefined {
  return value === msToDateInput(Date.now()) ? undefined : dateInputToMs(value)
}

/** A date input's "yyyy-MM-dd" as a timestamp at midday, so time zones never shift the day. */
export function dateInputToMs(value: string): number | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined
  const [y, m, d] = value.split('-').map(Number)
  return new Date(y, m - 1, d, 12).getTime()
}

export function msToDateInput(ms: number | null | undefined): string {
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A number typed in a field, or undefined when it's empty. */
export function numberOrUndefined(value: string): number | undefined {
  const trimmed = value.replace(/,/g, '').trim()
  if (!trimmed) return undefined
  const n = Number(trimmed)
  return Number.isFinite(n) ? n : undefined
}

export const priceListRef = makeFunctionReference<'query', Record<string, never>, { name: string; priceNaira: number }[]>(
  'clinicHmo:getClinicPriceList'
)
