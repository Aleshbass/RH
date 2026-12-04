'use client'

import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { HmoClaimsPage } from '@/components/clinic/hmo/HmoClaimsPage'

/** Billing › HMO claims (components/clinic/hmo/HmoClaimsPage.tsx, shared with independent physios). */
export default function ClinicHmoClaimsPage() {
  return <HmoClaimsPage tabs={<BillingTabs />} base="/dashboard/clinic" />
}
