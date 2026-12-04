'use client'

import { useQuery } from 'convex/react'
import { Skeleton } from '@/components/ui/skeleton'
import { VisitPolicyPanel } from '@/components/clinic/policies/VisitPolicyPanel'
import { WaitlistPanel } from '@/components/clinic/policies/WaitlistPanel'
import { practicePatientsRef } from '@/components/clinic/packages/packagesApi'
import { PracticeAccess, useMyPractice } from '@/components/physio/PracticeAccess'
import { useBooking } from '@/components/physio/schedule/BookingDrawer'
import { SettingsPageHeader } from '@/components/physio/SettingsUI'

/**
 * Settings › Missed visits for an independent physio: their own late-cancellation and no-show
 * fees (or a package session used instead), and a waitlist matched to cancelled times
 * (helpers/practiceScope.ts). Rehabify's patients are never charged these.
 */
function MissedVisits() {
  const practice = useMyPractice()
  const patients = useQuery(practicePatientsRef, {})
  const openBooking = useBooking()
  const options = (patients ?? []).map((p) => ({ id: p._id, name: `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || 'Patient' }))
  return (
    <div className="space-y-6">
      <VisitPolicyPanel />
      <WaitlistPanel
        patients={options}
        clinicians={[]}
        clinicName={practice?.name ?? null}
        onBook={(patientId, _clinicianId, start) => {
          const patient = options.find((o) => o.id === patientId)
          openBooking({ patient: patient ? { id: patient.id, name: patient.name } : undefined, slot: start ? { start } : undefined })
        }}
      />
    </div>
  )
}

export default function PhysioMissedVisitsPage() {
  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Missed visits & waitlist"
        description="Fees for late cancellations and no-shows with your own patients, and patients waiting for an earlier time."
      />
      <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
        <MissedVisits />
      </PracticeAccess>
    </div>
  )
}
