'use client'

/** The referral route on a patient's record: who sent them, and a drawer to set or change it. Nothing for patients Rehabify sent. */

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { FormDrawer } from '@/components/clinic/formKit'
import { friendlyError } from '@/components/clinic/patients/patient-record-shared'
import { playSound } from '@/lib/sounds'
import { RoutePicker } from './RoutePicker'
import { routesApi, type PickedRoute } from './routesApi'

export function PatientRoute({ patientId, firstName }: { patientId: Id<'users'>; firstName: string }) {
  const { canUse, requireFullAccess } = useClinicAccess()
  const data = useQuery(routesApi.forPatient, { patientId })
  const save = useMutation(routesApi.setForPatient)
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<PickedRoute | null>(null)
  const [busy, setBusy] = useState(false)
  const route = data?.route ?? null

  // Starts from what's saved, each time it opens
  useEffect(() => {
    if (open) setPicked(route ? { choice: { routeId: route._id }, name: route.name, type: route.type } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!data || !canUse('patients')) return null

  const submit = async () => {
    setBusy(true)
    try {
      await save({ patientId, route: picked?.choice })
      playSound('success')
      toast.success(picked ? `Referral route saved: ${picked.name}` : 'Referral route removed')
      setOpen(false)
    } catch (err) {
      playSound('error')
      toast.error(friendlyError(err, 'Could not save the referral route. Please try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => requireFullAccess('Set the referral route', () => setOpen(true))}
        className="inline-flex min-h-7 max-w-full items-center rounded-full border border-pt-line px-2.5 text-xs font-medium text-pt-ink transition hover:bg-pt-hover"
      >
        <span className="truncate">{route ? `Referral: ${route.name}` : 'Add referral route'}</span>
      </button>
      <FormDrawer
        open={open}
        onClose={() => setOpen(false)}
        title="Referral route"
        description={`Who sent ${firstName} to you.`}
        submitLabel="Save"
        onSubmit={() => void submit()}
        busy={busy}
        disabled={!picked && !route}
      >
        <RoutePicker value={picked} onChange={setPicked} />
      </FormDrawer>
    </>
  )
}
