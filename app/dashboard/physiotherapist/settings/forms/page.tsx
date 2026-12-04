'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { FormsAndLettersPage } from '@/components/clinic/forms/FormsAndLettersPage'
import { PracticeAccess } from '@/components/physio/PracticeAccess'

/**
 * Settings › Forms & letters for an independent physio: the same intake and consent forms (and
 * letter templates) clinics use, for their own patients (helpers/practiceScope.ts).
 */
export default function PhysioFormsPage() {
  return (
    <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
      <FormsAndLettersPage patientHref={(id) => `/dashboard/physiotherapist/patients/${id}?tab=forms`} />
    </PracticeAccess>
  )
}
