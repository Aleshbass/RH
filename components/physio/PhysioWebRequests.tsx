'use client'

import { WebsiteRequests } from '@/components/clinic/appointments/WebsiteRequests'
import { PracticeAccess, useMyPractice } from '@/components/physio/PracticeAccess'
import { useBooking } from '@/components/physio/schedule/BookingDrawer'

/**
 * Schedule › requests from an independent physio's booking page (/p/<slug>): add them as a
 * patient and the booking drawer opens at the time they picked (convex/clinicPublic.ts).
 */
export function PhysioWebRequests() {
  const practice = useMyPractice()
  const openBooking = useBooking()
  if (!practice || practice.kind !== 'solo') return null
  return (
    <PracticeAccess>
      <WebsiteRequests
        clinicName={practice.name}
        onBook={(patientId, _clinicianId, start, name) =>
          openBooking({ patient: { id: patientId, name: name ?? 'New patient' }, slot: start ? { start } : undefined })
        }
      />
    </PracticeAccess>
  )
}
