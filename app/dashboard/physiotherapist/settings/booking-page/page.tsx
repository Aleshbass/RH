'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { PublicPagePanel } from '@/components/clinic/settings/PublicPagePanel'
import { PracticeAccess } from '@/components/physio/PracticeAccess'
import { SettingsPageHeader } from '@/components/physio/SettingsUI'

/**
 * Settings › Booking page for an independent physio: their own page at /p/<link> where new
 * patients see their services and free times and ask to book (convex/clinicPublic.ts).
 */
export default function PhysioBookingPageSettings() {
  return (
    <div className="space-y-6">
      <SettingsPageHeader
        title="Booking page"
        description="A page of your own to share on WhatsApp, Instagram or Google: new patients see your services and free times and ask to book."
      />
      <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
        <PublicPagePanel />
      </PracticeAccess>
    </div>
  )
}
