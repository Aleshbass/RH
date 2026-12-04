'use client'

import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { PackagesAndVouchersPage } from '@/components/clinic/packages/PackagesAndVouchersPage'

/** Billing › Packages & vouchers (components/clinic/packages/PackagesAndVouchersPage.tsx, shared with independent physios). */
export default function ClinicPackagesPage() {
  return <PackagesAndVouchersPage tabs={<BillingTabs />} patientHref={(id) => `/dashboard/clinic/patients/${id}?tab=payments`} />
}
