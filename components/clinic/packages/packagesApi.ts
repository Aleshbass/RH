import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'

/** Packages and vouchers (convex/clinicPackages.ts), by name: the generated api type is too deep. */

export type PackageItem = { _id: Id<'clinicPackages'>; name: string; sessions: number; priceNaira: number; validDays: number | null; active: boolean }

export type Voucher = {
  _id: Id<'clinicVouchers'>
  code: string
  kind: 'percent' | 'amount'
  value: number
  maxUses: number | null
  uses: number
  expiresAt: number | null
  active: boolean
  note: string | null
  usable: boolean
}

export type PatientPackage = {
  _id: Id<'patientPackages'>
  name: string
  sessionsTotal: number
  sessionsUsed: number
  sessionsLeft: number
  priceNaira: number
  soldAt: number
  expiresAt: number | null
  status: 'active' | 'used_up' | 'expired' | 'cancelled'
  invoiceId: Id<'invoices'> | null
  note: string | null
}

export type PaymentChoice =
  | { mode: 'request' }
  | { mode: 'record'; method: 'cash' | 'bank_transfer' | 'pos'; paidAt?: number }

export const packagesApi = {
  listPackages: makeFunctionReference<'query', Record<string, never>, PackageItem[]>('clinicPackages:listPackages'),
  savePackage: makeFunctionReference<
    'mutation',
    { packageId?: Id<'clinicPackages'>; name: string; sessions: number; priceNaira: number; validDays?: number; active?: boolean },
    { packageId: Id<'clinicPackages'> }
  >('clinicPackages:savePackage'),
  listVouchers: makeFunctionReference<'query', Record<string, never>, Voucher[]>('clinicPackages:listVouchers'),
  saveVoucher: makeFunctionReference<
    'mutation',
    {
      voucherId?: Id<'clinicVouchers'>
      code: string
      kind: 'percent' | 'amount'
      value: number
      maxUses?: number
      expiresAt?: number
      active?: boolean
      note?: string
    },
    { voucherId: Id<'clinicVouchers'> }
  >('clinicPackages:saveVoucher'),
  getPatientPackages: makeFunctionReference<
    'query',
    { patientId: Id<'users'> },
    {
      canSell: boolean
      packages: (PatientPackage & {
        paid: boolean | null
        uses: { _id: string; appointmentId: Id<'appointments'>; at: number; how: 'auto' | 'manual'; service: string | null }[]
      })[]
    } | null
  >('clinicPackages:getPatientPackages'),
  getPatientPackageSummary: makeFunctionReference<'query', { patientId: Id<'users'> }, { name: string; sessionsLeft: number } | null>(
    'clinicPackages:getPatientPackageSummary'
  ),
  sellPackage: makeFunctionReference<
    'mutation',
    {
      patientId: Id<'users'>
      packageId?: Id<'clinicPackages'>
      custom?: { name: string; sessions: number; priceNaira: number; validDays?: number }
      voucherCode?: string
      payment: PaymentChoice
      note?: string
    },
    { patientPackageId: Id<'patientPackages'>; invoiceId: Id<'invoices'>; invoiceNumber: string }
  >('clinicPackages:sellPackage'),
  setVisitPackageUse: makeFunctionReference<'mutation', { appointmentId: Id<'appointments'>; use: boolean }, { sessionsLeft: number | null }>(
    'clinicPackages:setVisitPackageUse'
  ),
  cancelPatientPackage: makeFunctionReference<'mutation', { patientPackageId: Id<'patientPackages'>; reason?: string }, { success: boolean }>(
    'clinicPackages:cancelPatientPackage'
  ),
  getPackagesOverview: makeFunctionReference<
    'query',
    Record<string, never>,
    {
      stats: { activeCount: number; sessionsLeft: number; soldThisMonthNaira: number; soldThisMonthCount: number }
      active: (PatientPackage & { patientId: Id<'users'>; patientName: string })[]
    } | null
  >('clinicPackages:getPackagesOverview'),
}

/** An independent physio's own patients, for pickers (practice.listPracticePatients). */
export const practicePatientsRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { _id: Id<'users'>; firstName?: string; lastName?: string; email?: string; phoneNumber?: string }[]
>('practice:listPracticePatients')

/** The clinic's patients, for pickers (clinics.getClinicPatients). */
export const clinicPatientsRef = makeFunctionReference<
  'query',
  Record<string, never>,
  { _id: Id<'users'>; firstName?: string; lastName?: string; email?: string; phoneNumber?: string }[]
>('clinics:getClinicPatients')
