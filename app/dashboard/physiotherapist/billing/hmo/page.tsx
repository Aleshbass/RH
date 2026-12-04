'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PhysioBillingTabs } from '@/components/clinic/billing/BillingTabs'
import { HmoClaimsPage } from '@/components/clinic/hmo/HmoClaimsPage'
import { PracticeAccess } from '@/components/physio/PracticeAccess'

/** Billing › HMO claims for an independent physio's own patients (helpers/practiceScope.ts). */
export default function PhysioHmoClaimsPage() {
  return (
    <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
      <HmoClaimsPage tabs={<PhysioBillingTabs />} base="/dashboard/physiotherapist" />
    </PracticeAccess>
  )
}
