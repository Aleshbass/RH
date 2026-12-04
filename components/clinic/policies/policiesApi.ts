import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'

/** Missed visits and the waitlist (convex/clinicPolicies.ts), by name. */

export type VisitPolicy = {
  lateCancelHours: number
  lateCancelFeeNaira: number | null
  noShowFeeNaira: number | null
  autoCharge: boolean
  missedUsesPackage: boolean
  depositNaira: number | null
  smsReminders: boolean
  smsAvailable: boolean
  /** An independent physio's own practice: no SMS or booking deposit yet */
  solo?: boolean
  saved: boolean
}

export type WaitlistEntry = {
  _id: Id<'clinicWaitlist'>
  patientId: Id<'users'>
  patientName: string
  phone: string | null
  clinicianId: Id<'users'> | null
  clinicianName: string | null
  days: string[]
  timeOfDay: 'any' | 'morning' | 'afternoon' | 'evening'
  note: string | null
  createdAt: number
}

export const policiesApi = {
  getPolicy: makeFunctionReference<'query', Record<string, never>, VisitPolicy | null>('clinicPolicies:getPolicy'),
  savePolicy: makeFunctionReference<
    'mutation',
    {
      lateCancelHours: number
      lateCancelFeeNaira?: number
      noShowFeeNaira?: number
      autoCharge: boolean
      missedUsesPackage: boolean
      depositNaira?: number
      smsReminders?: boolean
    },
    { success: boolean }
  >('clinicPolicies:savePolicy'),
  chargeVisitFee: makeFunctionReference<
    'mutation',
    { appointmentId: Id<'appointments'>; kind: 'no_show' | 'late_cancel'; amountNaira: number },
    { invoiceId: Id<'invoices'> }
  >('clinicPolicies:chargeVisitFee'),
  getVisitFees: makeFunctionReference<
    'query',
    { appointmentIds: Id<'appointments'>[] },
    { appointmentId: Id<'appointments'>; kind: string; packageUsed: boolean }[]
  >('clinicPolicies:getVisitFees'),
  getWaitlist: makeFunctionReference<
    'query',
    Record<string, never>,
    {
      entries: WaitlistEntry[]
      openings: { appointmentId: Id<'appointments'>; clinicianId: Id<'users'>; clinicianName: string; start: number; end: number; fits: Id<'clinicWaitlist'>[] }[]
    } | null
  >('clinicPolicies:getWaitlist'),
  addToWaitlist: makeFunctionReference<
    'mutation',
    { patientId: Id<'users'>; clinicianId?: Id<'users'>; days: string[]; timeOfDay: 'any' | 'morning' | 'afternoon' | 'evening'; note?: string },
    { entryId: Id<'clinicWaitlist'> }
  >('clinicPolicies:addToWaitlist'),
  closeWaitlistEntry: makeFunctionReference<'mutation', { entryId: Id<'clinicWaitlist'>; outcome: 'booked' | 'removed' }, { success: boolean }>(
    'clinicPolicies:closeWaitlistEntry'
  ),
}
