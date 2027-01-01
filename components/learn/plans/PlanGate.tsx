'use client'

/** "See plans", when someone reaches the end of their AI or taps a patient that comes with a plan. */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowRight } from '@/components/icons'
import { cn } from '@/lib/utils'
import { pillInk, pillOutline } from '../shared'
import { Sheet } from '../social/ui'
import { AiLeft } from './AiLeft'
import { onOfferPlans, PLANS_PATH, plansApi } from './plansApi'

export function PlanGate() {
  const [message, setMessage] = useState('')
  const [open, setOpen] = useState(false)
  const path = usePathname()
  const state = useQuery(plansApi.state, open ? {} : 'skip')
  useEffect(
    () =>
      onOfferPlans((m) => {
        setMessage(m)
        setOpen(true)
        // The same words are on their way as a toast
        window.setTimeout(() => toast.dismiss(), 0)
      }),
    []
  )
  useEffect(() => setOpen(false), [path])
  return (
    <Sheet open={open} onClose={() => setOpen(false)} title="You need a plan for this">
      <p className="text-[15px] leading-6 text-rh-ink/70">{message}</p>
      {state?.signedIn && <AiLeft state={state} here className="mt-5 bg-rh-cream shadow-none" />}
      <div className="mt-6 grid gap-2">
        <Link href={PLANS_PATH} className={cn(pillInk, 'h-12 w-full')}>
          See plans <ArrowRight className="h-4 w-4" />
        </Link>
        <button type="button" onClick={() => setOpen(false)} className={cn(pillOutline, 'h-12 w-full')}>
          Not now
        </button>
      </div>
    </Sheet>
  )
}
