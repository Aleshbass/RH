import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'

/** Referral routes (convex/referralRoutes.ts), by name: the generated api type is too deep. */

/** When referral routes went live: the "New" tag shows for 72 hours from here (components/common/NewTag.tsx). */
export const REFERRAL_ROUTES_SINCE = '2026-12-30T19:15:00Z'

export type ProfileType = 'pharmacy' | 'hospital' | 'doctor' | 'lab' | 'gym' | 'company' | 'community' | 'other'
export type GeneralRoute = 'walk_in' | 'friend_family' | 'social_media' | 'online_search'

export const PROFILE_TYPES: { value: ProfileType; label: string }[] = [
  { value: 'pharmacy', label: 'Pharmacy' },
  { value: 'hospital', label: 'Hospital or clinic' },
  { value: 'doctor', label: 'Doctor or clinician' },
  { value: 'lab', label: 'Lab or imaging' },
  { value: 'gym', label: 'Gym or sports club' },
  { value: 'company', label: 'Company' },
  { value: 'community', label: 'Community group' },
  { value: 'other', label: 'Other' },
]
export const GENERAL_ROUTES: { value: GeneralRoute; label: string }[] = [
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'friend_family', label: 'Friend or family' },
  { value: 'social_media', label: 'Social media' },
  { value: 'online_search', label: 'Online search' },
]
export const typeLabel = (type: string) => PROFILE_TYPES.find((t) => t.value === type)?.label ?? 'General'

/** What a form sends */
export type RouteChoice = { routeId: Id<'referralRoutes'> } | { general: GeneralRoute }
/** What the picker shows as chosen */
export type PickedRoute = { choice: RouteChoice; name: string; type: string }

export type Rebate = { kind: 'percent' | 'fixed'; value: number }
export type RouteProfile = {
  _id: Id<'referralRoutes'>
  name: string
  type: ProfileType | GeneralRoute
  general: boolean
  area: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  notes: string | null
  rebate: Rebate | null
  active: boolean
}
export type RouteRow = RouteProfile & { patients: number; paidNaira: number; rebateEarnedNaira: number; rebatePaidNaira: number; rebateOwedNaira: number }
export type PaymentMethod = 'bank_transfer' | 'cash' | 'other'
export type RouteDetail = RouteProfile & {
  patients: { patientId: Id<'users'>; name: string; referredAt: number; paidNaira: number; rebateNaira: number }[]
  payments: { _id: Id<'referralRoutePayments'>; amountNaira: number; paidAt: number; method: PaymentMethod; note: string | null }[]
  rebateEarnedNaira: number
  rebatePaidNaira: number
  rebateBalanceNaira: number
}

export const routesApi = {
  list: makeFunctionReference<'query', Record<string, never>, { _id: Id<'referralRoutes'>; name: string; type: ProfileType; area: string | null }[]>('referralRoutes:listRoutes'),
  forPatient: makeFunctionReference<
    'query',
    { patientId: Id<'users'> },
    { route: { _id: Id<'referralRoutes'>; name: string; type: ProfileType | GeneralRoute; general: boolean; referredAt: number } | null } | null
  >('referralRoutes:getPatientRoute'),
  quickAdd: makeFunctionReference<'mutation', { name: string; type: ProfileType }, { routeId: Id<'referralRoutes'>; name: string; type: string }>('referralRoutes:quickAddRoute'),
  save: makeFunctionReference<
    'mutation',
    {
      routeId?: Id<'referralRoutes'>
      name: string
      type?: ProfileType
      area?: string
      contactName?: string
      phone?: string
      email?: string
      notes?: string
      rebate?: Rebate
      active?: boolean
      applyToExisting?: boolean
    },
    { routeId: Id<'referralRoutes'> }
  >('referralRoutes:saveRoute'),
  setForPatient: makeFunctionReference<'mutation', { patientId: Id<'users'>; route?: RouteChoice }, null>('referralRoutes:setPatientRoute'),
  overview: makeFunctionReference<
    'query',
    { from?: number },
    { routes: RouteRow[]; totals: { patients: number; paidNaira: number; rebateOwedNaira: number; rebatePaidNaira: number } } | null
  >('referralRoutes:getOverview'),
  detail: makeFunctionReference<'query', { routeId: Id<'referralRoutes'> }, RouteDetail | null>('referralRoutes:getRoute'),
  recordPayment: makeFunctionReference<
    'mutation',
    { routeId: Id<'referralRoutes'>; amountNaira: number; method: PaymentMethod; paidAt?: number; note?: string },
    { paymentId: Id<'referralRoutePayments'> }
  >('referralRoutes:recordPayment'),
  removePayment: makeFunctionReference<'mutation', { paymentId: Id<'referralRoutePayments'> }, null>('referralRoutes:removePayment'),
}
