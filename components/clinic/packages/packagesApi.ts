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
  /** Of those, used before the package was put on Rehabify (no visit here) */
  usedBefore: number
  sessionsLeft: number
  /** Null for roles without Billing: they see sessions, not amounts */
  priceNaira: number | null
  soldAt: number
  expiresAt: number | null
  status: 'active' | 'used_up' | 'expired' | 'cancelled'
  invoiceId: Id<'invoices'> | null
  note: string | null
}

/** What a package brought in, apart from its sessions (clinicPackages.packageMoney). */
export type PackageMoney = {
  totalNaira: number
  paidNaira: number
  outstandingNaira: number
  /** The price of the sessions they've had so far */
  deliveredNaira: number
  invoiceNumber: string
  state: 'paid' | 'part' | 'unpaid' | 'void'
}

/** An attended visit no package has counted (clinicPackages.getUncountedVisits). */
export type UncountedVisit = { appointmentId: Id<'appointments'>; at: number; service: string | null; clinician: string }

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
        money: PackageMoney | null
        uses: { _id: string; appointmentId: Id<'appointments'>; at: number; how: 'auto' | 'manual'; service: string | null }[]
      })[]
    } | null
  >('clinicPackages:getPatientPackages'),
  getPatientPackageSummary: makeFunctionReference<'query', { patientId: Id<'users'> }, { name: string; sessionsLeft: number; sessionsUsed: number; sessionsTotal: number } | null>(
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
      start?: { usedBefore: number; visitIds: Id<'appointments'>[] }
    },
    { patientPackageId: Id<'patientPackages'>; invoiceId: Id<'invoices'>; invoiceNumber: string }
  >('clinicPackages:sellPackage'),
  getUncountedVisits: makeFunctionReference<'query', { patientId: Id<'users'> }, UncountedVisit[]>('clinicPackages:getUncountedVisits'),
  correctPackageUse: makeFunctionReference<
    'mutation',
    { patientPackageId: Id<'patientPackages'>; start: { usedBefore: number; visitIds: Id<'appointments'>[] } },
    { sessionsUsed: number; sessionsLeft: number }
  >('clinicPackages:correctPackageUse'),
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
      stats: { activeCount: number; sessionsLeft: number; sessionsUsed: number; outstandingNaira: number; soldThisMonthNaira: number; soldThisMonthCount: number }
      active: (PatientPackage & { money: PackageMoney | null; patientId: Id<'users'>; patientName: string })[]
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
