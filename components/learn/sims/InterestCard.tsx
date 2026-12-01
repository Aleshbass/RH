'use client'

/**
 * "Sim Pass is coming: get notified" (the demand test: who would pay for more cases), shown at the
 * end of both debriefs (taps and talking).
 */

import { useState } from 'react'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { BellRing, Check, Loader2 } from '@/components/icons'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { pillLime } from '../shared'
import { errorText, simApi, simTrack } from './simApi'

export function InterestCard({ slug, interested }: { slug: string; interested: boolean }) {
  const register = useMutation(simApi.registerInterest)
  const [done, setDone] = useState(interested)
  const [busy, setBusy] = useState(false)
  const join = async () => {
    setBusy(true)
    try {
      await register({ caseSlug: slug })
      setDone(true)
      playSound('success')
      simTrack('sim_interest', { case: slug })
    } catch (err) {
      toast.error(errorText(err, 'Couldn’t save that. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="learn-fixed-dark rounded-[22px] bg-rh-ink p-5 text-white">
      <p className="text-[18px] font-semibold leading-tight">Want more cases like this?</p>
      <p className="mt-2 text-sm leading-6 text-white/70">
        Sim Pass is coming: new cases every month across MSK, neuro, cardio-respiratory and sports, with scored certificates you can share.
      </p>
      {done ? (
        <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2.5 text-sm font-semibold">
          <Check className="h-4 w-4 text-rh-lime" /> You’re on the list. We’ll let you know.
        </p>
      ) : (
        <button type="button" onClick={() => void join()} disabled={busy} className={cn(pillLime, 'mt-4 h-11 px-5')}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Get notified
        </button>
      )}
    </div>
  )
}
