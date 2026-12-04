'use client'

import { FormsAndLettersPage } from '@/components/clinic/forms/FormsAndLettersPage'

/** Patients › Forms & letters (components/clinic/forms/FormsAndLettersPage.tsx, shared with independent physios). */
export default function ClinicFormsPage() {
  return <FormsAndLettersPage patientHref={(id) => `/dashboard/clinic/patients/${id}?tab=forms`} />
}
