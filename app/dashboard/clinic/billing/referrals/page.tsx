'use client'

import { BillingTabs } from '@/components/clinic/billing/BillingTabs'
import { ReferralRoutesPage } from '@/components/clinic/referrals/ReferralRoutesPage'

/** Billing › Referral routes (shared with independent physios). */
export default function ClinicReferralRoutesPage() {
  return <ReferralRoutesPage tabs={<BillingTabs />} patientHref={(id) => `/dashboard/clinic/patients/${id}`} />
}
