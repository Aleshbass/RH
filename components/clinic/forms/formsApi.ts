import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import type { FormAnswer, FormField, FormSnapshot } from '@/components/forms/formTypes'

/** Clinic forms (convex/clinicForms.ts), by name: the generated api type is too deep. */

export type ClinicForm = {
  _id: Id<'clinicForms'>
  title: string
  kind: 'intake' | 'consent' | 'other'
  intro: string | null
  fields: FormField[]
  consentText: string | null
  requireSignature: boolean
  autoSend: boolean
  active: boolean
  updatedAt: number
}

export type PatientFormRow = {
  _id: Id<'clinicFormRequests'>
  title: string
  kind: 'intake' | 'consent' | 'other'
  status: 'sent' | 'completed' | 'cancelled'
  sentAt: number
  completedAt: number | null
  link: string | null
  snapshot: FormSnapshot
  answers: FormAnswer[]
  signatureName: string | null
  signatureDrawing: string | null
  documentHash: string | null
  redFlags: string[]
  auto: boolean
}

type WaitingRow = {
  _id: Id<'clinicFormRequests'>
  patientId: Id<'users'>
  patientName: string
  title: string
  sentAt: number
  completedAt: number | null
  link: string | null
  redFlags: string[]
}

export const formsApi = {
  listForms: makeFunctionReference<'query', Record<string, never>, ClinicForm[] | null>('clinicForms:listForms'),
  saveForm: makeFunctionReference<
    'mutation',
    {
      formId?: Id<'clinicForms'>
      title: string
      kind: 'intake' | 'consent' | 'other'
      intro?: string
      fields: FormField[]
      consentText?: string
      requireSignature: boolean
      autoSend: boolean
      active?: boolean
    },
    { formId: Id<'clinicForms'> }
  >('clinicForms:saveForm'),
  addStarterForms: makeFunctionReference<'mutation', Record<string, never>, { added: number }>('clinicForms:addStarterForms'),
  sendForms: makeFunctionReference<
    'mutation',
    { patientId: Id<'users'>; formIds: Id<'clinicForms'>[]; email?: boolean },
    { links: { title: string; token: string; url: string }[]; emailed: boolean; phone: string | null; firstName: string | null }
  >('clinicForms:sendForms'),
  cancelFormRequest: makeFunctionReference<'mutation', { requestId: Id<'clinicFormRequests'> }, { success: boolean }>('clinicForms:cancelFormRequest'),
  getPatientForms: makeFunctionReference<'query', { patientId: Id<'users'> }, PatientFormRow[] | null>('clinicForms:getPatientForms'),
  getWaitingForms: makeFunctionReference<'query', Record<string, never>, { waiting: WaitingRow[]; recentlyDone: WaitingRow[] } | null>(
    'clinicForms:getWaitingForms'
  ),
}

/** A WhatsApp message with the form links, from the clinic. */
export function formsWhatsAppLink(phone: string | null, firstName: string | null, clinicName: string | null, links: { title: string; url: string }[]) {
  const lines = [
    `Hello${firstName ? ` ${firstName}` : ''}, this is ${clinicName ?? 'your clinic'}. Please fill in ${links.length === 1 ? 'this form' : 'these forms'} before your visit. No sign-in needed:`,
    ...links.map((l) => `${l.title}: ${l.url}`),
  ]
  const digits = (phone ?? '').replace(/\D/g, '')
  const to = digits.startsWith('0') ? `234${digits.slice(1)}` : digits
  return `https://wa.me/${to}?text=${encodeURIComponent(lines.join('\n'))}`
}
