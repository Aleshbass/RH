import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'

export type PatientSource = 'joy' | 'doctor' | 'partner' | 'clinic' | 'physio' | 'find_a_physio' | 'website'
export type CareFormat = 'online' | 'home_visit' | 'clinic'

export type LinkedPhysio = {
  physioId: Id<'users'>
  name: string
  source: string | null
  referredBy: string | null
  clinicId: Id<'clinics'> | null
  since: number
  primary: boolean
}

/** One patient at a glance (convex/helpers/patientFacts.ts). */
export type PatientFactsRow = {
  userId: Id<'users'>
  name: string
  rehabifyId: string | null
  imageUrl: string | null
  phone: string | null
  email: string | null
  joinedAt: number
  age: number | null
  gender: string | null
  language: string | null
  state: string | null
  city: string | null
  area: string | null
  complaint: string | null
  bodyAreas: string[]
  format: CareFormat | null
  triageLevel: 'green' | 'amber' | 'red' | null
  redFlags: string[]
  sources: PatientSource[]
  fromJoy: boolean
  physios: LinkedPhysio[]
  hasPhysio: boolean
  missing: string[]
  /** A clinic's patient the clinic keeps private: shown by their ID (convex/helpers/clinicPatientPrivacy.ts) */
  privateToClinic?: { view: 'names' | 'ids'; clinics: string[] } | null
}

export type DirectoryRow = PatientFactsRow & { lookingForCare: string | null }

export type PatientRecord = Omit<PatientFactsRow, 'physios'> & {
  address: string | null
  dateOfBirth: string | null
  ageYears: number | null
  medicalHistory: string | null
  mainComplaint: string | null
  preferredFormat: CareFormat | null
  careTeamNotes: string | null
  careDetailsUpdatedAt: number | null
  careDetailsUpdatedBy: string | null
  emergencyContact: { name: string; relationship: string; phone: string } | null
  clinicName: string | null
  physios: (LinkedPhysio & { clinicName: string | null })[]
  pastPhysios: { physioId: Id<'users'>; name: string; source: string | null; endedAt: number | null }[]
  intake: {
    receivedAt: number
    triageLevel: 'green' | 'amber' | 'red' | null
    chiefComplaint: string | null
    bodyAreas: string[]
    painScore: number | null
    onset: string | null
    duration: string | null
    redFlags: { question: string; answer: string; flagged: boolean }[]
    goals: string | null
    medicalHistory: string | null
    medications: string | null
    answers: { question: string; answer: string }[]
    clinicianSummary: string | null
    preferredTimes: string | null
    language: string | null
    consentGiven: boolean | null
  } | null
  referrals: {
    id: string
    from: string
    condition: string | null
    reason: string | null
    priority: string | null
    careSetting: string | null
    recommendedSessions: number | null
    clinicalNotes: string | null
    status: string
    createdAt: number
  }[]
  bookings: {
    id: Id<'marketplaceBookings'>
    line: string
    status: string
    paid: boolean
    test: boolean
    physioId: Id<'users'> | null
    physioName: string | null
    awaitingPhysio: boolean
    dueAt: number | null
    createdAt: number
  }[]
  upcoming: { id: string; startTime: number; status: string; online: boolean; physioName: string | null }[]
  past: { id: string; startTime: number; status: string; online: boolean; physioName: string | null }[]
  journey: { stage: string; occurredAt: number; note: string | null; source: string }[]
  signals: {
    id: string
    kind: string
    status: 'open' | 'handled'
    detail: string
    createdAt: number
    handledNote: string | null
    followUps: { at: number; outcome: string | null; text: string }[]
  }[]
  viewedPhysios: ViewedPhysio[]
  helpRequest: (HelpRequest & { askedAt: number; open: boolean }) | null
}

/** A physio profile the patient opened on Find a Physio. */
export type ViewedPhysio = { physioId: Id<'users'>; name: string; lastViewedAt: number; count: number }

/** Answers to "Help me choose a physio" (convex/findHelp.ts). */
export type HelpRequest = {
  complaint: string
  format: 'online' | 'home_visit' | 'either'
  state?: string
  area?: string
  viewedPhysioIds?: Id<'users'>[]
}

export const HELP_FORMAT_LABEL: Record<HelpRequest['format'], string> = { online: 'Video', home_visit: 'Home visit', either: 'Video or home visit' }

export type SuggestedPhysio = {
  userId: Id<'users'>
  name: string
  imageUrl: string | null
  rehabifyId: string | null
  location: string | null
  specializations: string[]
  languages: string[]
  formats: string[]
  nextSlot: number | null
  freeSlots: number
  booked7d: number
  recentReferrals: number
  acceptRate: number | null
  rating: number | null
  phone: string | null
  fits: string[]
  gaps: string[]
}

export type Suggestions = {
  patient: { state: string | null; city: string | null; area: string | null; language: string | null; zone: string | null }
  considered: number
  physios: SuggestedPhysio[]
}

/** Any physio found by name, phone, email or ID, with what doesn't fit (adminPatients:searchPhysios). */
export type FoundPhysio = {
  userId: Id<'users'>
  name: string
  imageUrl: string | null
  rehabifyId: string | null
  location: string | null
  specializations: string[]
  formats: string[]
  canPair: boolean
  fits: string[]
  gaps: string[]
}

export type DetailsPatch = {
  patientId: Id<'users'>
  dateOfBirth?: string
  ageYears?: number | null
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say' | null
  preferredLanguage?: string
  state?: string
  city?: string
  area?: string
  address?: string
  mainComplaint?: string
  preferredFormat?: CareFormat | null
  careTeamNotes?: string
}

/** A patient added by hand (convex/adminPatients.ts createPatient) */
export type NewPatient = {
  firstName: string
  lastName: string
  phoneNumber: string
  email?: string
  gender?: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  ageYears?: number
  state?: string
  city?: string
  area?: string
  address?: string
  mainComplaint?: string
  preferredFormat?: CareFormat
  careTeamNotes?: string
  sharedPhone?: boolean
}

export type CreatePatientResult =
  | { created: { patientId: Id<'users'>; patientNumber: string | null } }
  | { existing: { patientId: Id<'users'>; name: string; patientNumber: string | null; why: 'email' | 'phone' } }

export type PayMethod = 'bank_transfer' | 'cash' | 'pos'

/** Sessions a patient paid Rehabify for outside the app (convex/helpers/prepaidCare.ts) */
export type PaidSessions =
  | { allowed: false }
  | {
      allowed: true
      physios: { physioId: Id<'users'>; name: string }[]
      /** Physios who added them as their own patient: Rehabify doesn't bill those */
      ownLinks: { physioId: Id<'users'>; name: string }[]
      services: { id: string; name: string; mode: 'virtual' | 'home'; priceKobo: number; payoutKobo: number; travelApplies: boolean }[]
      credits: {
        id: Id<'prepaidCare'>
        physioName: string
        serviceName: string
        sessionsPaid: number
        used: number
        left: number
        amountPaidKobo: number
        method: string
        paidAt: number
        reference: string | null
        note: string | null
        status: 'active' | 'cancelled'
        recordedBy: string
      }[]
      /** Session packages bought from their clinic or physio (sessionTags.packagesForAdmin); missing until deployed */
      packages?: PracticePackage[]
    }

export type PracticePackage = {
  id: Id<'patientPackages'>
  practice: string
  practiceKind: 'clinic' | 'physio'
  name: string
  sessionsTotal: number
  sessionsUsed: number
  priceKobo: number
  soldAt: number
  expiresAt: number | null
  status: 'active' | 'used_up' | 'expired' | 'cancelled'
  /** The package's invoice is paid (null: no invoice) */
  paid: boolean | null
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
export const patientApi = {
  createPatient: makeFunctionReference<'mutation', NewPatient, CreatePatientResult>('adminPatients:createPatient'),
  prepaidSessions: makeFunctionReference<'query', { patientId: Id<'users'> }, PaidSessions | null>('adminPatients:prepaidSessions'),
  recordPrepaidSessions: makeFunctionReference<
    'mutation',
    {
      patientId: Id<'users'>
      physiotherapistId: Id<'users'>
      serviceId: string
      sessions: number
      amountNaira: number
      method: PayMethod
      paidOn: string
      reference?: string
      note?: string
    },
    { ok: boolean; amountLabel: string; addedArea: string | null; warning: string | null }
  >('adminPatients:recordPrepaidSessions'),
  makeRehabifyCare: makeFunctionReference<
    'mutation',
    { patientId: Id<'users'>; physiotherapistId: Id<'users'>; reason: string },
    { ok: boolean; already: boolean }
  >('adminPatients:makeRehabifyCare'),
  cancelPrepaidSessions: makeFunctionReference<'mutation', { creditId: Id<'prepaidCare'>; reason: string }, { ok: boolean }>(
    'adminPatients:cancelPrepaidSessions'
  ),
  directory: makeFunctionReference<'query', Record<string, never>, { rows: DirectoryRow[]; capped: boolean }>('adminPatients:directory'),
  record: makeFunctionReference<'query', { patientId: string }, PatientRecord | null>('adminPatients:record'),
  updateDetails: makeFunctionReference<'mutation', DetailsPatch, { ok: boolean }>('adminPatients:updateDetails'),
  suggestPhysios: makeFunctionReference<
    'action',
    { patientId: Id<'users'>; format: CareFormat; specialty?: string; withinDays?: number },
    Suggestions
  >('adminPatients:suggestPhysios'),
  searchPhysios: makeFunctionReference<
    'query',
    { query: string; format?: CareFormat },
    { physios: FoundPhysio[]; more: boolean; scanned: number; capped: boolean }
  >('adminPatients:searchPhysios'),
  pairWithPhysio: makeFunctionReference<
    'mutation',
    { patientId: Id<'users'>; physiotherapistId: Id<'users'>; note?: string },
    { ok: boolean; physioName: string }
  >('adminPatients:pairWithPhysio'),
  // A paid booking moves with its money (convex/admin/marketplaceBookings.ts)
  reassignBooking: makeFunctionReference<
    'mutation',
    { bookingId: Id<'marketplaceBookings'>; newPhysiotherapistId: Id<'users'>; reason?: string },
    unknown
  >('admin/marketplaceBookings:adminReassignBookingPhysio'),
}

export const SOURCE_LABEL: Record<PatientSource, string> = {
  joy: 'Joy',
  doctor: 'Doctor referral',
  partner: 'Partner referral',
  clinic: 'Clinic',
  physio: 'Added by physio',
  find_a_physio: 'Find a Physio',
  website: 'Website sign-up',
}

export const FORMAT_LABEL: Record<CareFormat, string> = { online: 'Video', home_visit: 'Home visit', clinic: 'Clinic visit' }

export const MISSING_LABEL: Record<string, string> = {
  age: 'Age',
  state: 'State',
  area: 'Area',
  complaint: 'Complaint',
  format: 'Video or home visit',
  phone: 'Phone',
}

/** "Lekki, Lagos" from whatever parts we have. */
export function placeText(p: { area: string | null; city: string | null; state: string | null }) {
  const parts = [p.area, p.city, p.state].filter((part, i, all): part is string => Boolean(part) && all.findIndex((x) => x?.toLowerCase() === part?.toLowerCase()) === i)
  return parts.join(', ')
}
