'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PhysioBillingTabs } from '@/components/clinic/billing/BillingTabs'
import { PackagesAndVouchersPage } from '@/components/clinic/packages/PackagesAndVouchersPage'
import { PracticeAccess } from '@/components/physio/PracticeAccess'

/** Billing › Packages & vouchers for an independent physio's own patients (helpers/practiceScope.ts). */
export default function PhysioPackagesPage() {
  return (
    <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
      <PackagesAndVouchersPage tabs={<PhysioBillingTabs />} patientHref={(id) => `/dashboard/physiotherapist/patients/${id}?tab=payments`} />
    </PracticeAccess>
  )
}
