/** Clinic forms (convex/clinicForms.ts) as the browser sees them. */

export type FieldType = 'short_text' | 'long_text' | 'yes_no' | 'choice' | 'multi_choice' | 'date' | 'number' | 'scale' | 'body_map'

export type FormField = {
  id: string
  type: FieldType
  label: string
  help?: string
  required: boolean
  options?: string[]
  purpose?: 'referral_source' | 'red_flags' | 'recommend'
}

export type FormSnapshot = {
  title: string
  kind: 'intake' | 'consent' | 'other'
  intro?: string
  fields: FormField[]
  consentText?: string
  requireSignature: boolean
}

export type AnswerValue = string | string[] | boolean | number | null
export type FormAnswer = { fieldId: string; value: AnswerValue }

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
  short_text: 'Short answer',
  long_text: 'Long answer',
  yes_no: 'Yes or no',
  choice: 'One choice',
  multi_choice: 'Several choices',
  date: 'Date',
  number: 'Number',
  scale: '0 to 10 scale',
  body_map: 'Body chart',
}
