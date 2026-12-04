'use client'

import { PageContainer } from '@/components/clinic/ui'
import ReportIncidentPage from '@/app/dashboard/physiotherapist/settings/incidents/page'

/** Clinic teams report clinical incidents on the same page clinicians use (convex/incidents.ts). */
export default function ClinicIncidentsPage() {
  return (
    <PageContainer>
      <ReportIncidentPage />
    </PageContainer>
  )
}
