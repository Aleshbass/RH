'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PhysioBillingTabs } from '@/components/clinic/billing/BillingTabs'
import { ReferralRoutesPage } from '@/components/clinic/referrals/ReferralRoutesPage'
import { PracticeAccess } from '@/components/physio/PracticeAccess'

/** Billing › Referral routes for an independent physio's own patients (helpers/practiceScope.ts). */
export default function PhysioReferralRoutesPage() {
  return (
    <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
      <ReferralRoutesPage tabs={<PhysioBillingTabs />} patientHref={(id) => `/dashboard/physiotherapist/patients/${id}`} />
    </PracticeAccess>
  )
}
