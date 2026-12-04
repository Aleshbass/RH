'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { HmoClaimView } from '@/components/clinic/hmo/HmoClaimView'
import { PracticeAccess } from '@/components/physio/PracticeAccess'

/** One HMO claim of an independent physio's (print, spreadsheet, payments). */
export default function PhysioHmoClaimPage() {
  return (
    <PracticeAccess fallback={<Skeleton className="h-64 rounded-xl" />}>
      <HmoClaimView base="/dashboard/physiotherapist" />
    </PracticeAccess>
  )
}
