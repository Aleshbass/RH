'use client'

import { useQuery } from 'convex/react'
import { api } from '@/convex/_generated/api'
import { PhysioHome } from '@/components/physio/PhysioHome'
import { PhysioTour } from '@/components/physio/PhysioTour'
import { Quiet } from '@/components/physio/schedule/shared'
import { SetupReminder } from '@/components/physio/SetupReminder'
import type { SetupStatus } from '@/components/physio/SetupChecklist'

/** Home. Access (sign-in, role, approval) is handled by the portal shell in layout.tsx. */
export default function PhysiotherapistDashboardPage() {
  const user = useQuery(api.users.getMyUser)
  const setup = useQuery(api.physioSetup.getMySetupStatus) as SetupStatus | null | undefined

  return (
    <>
      <PhysioHome setup={setup} />
      {/* The welcome tour never takes Home down with it (Sentry REHABIFY-HEALTH-3C, 3E) */}
      <Quiet>
        <PhysioTour firstName={user?.firstName} enabled={setup?.approvalStatus !== 'pending_review'} />
      </Quiet>
      <SetupReminder setup={setup} />
    </>
  )
}
