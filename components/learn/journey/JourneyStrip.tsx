'use client'

/** On each screen of a journey: which step this is, and the way back to the whole of it. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowLeft, ArrowRight } from '@/components/icons'
import { journeyForSim, journeySteps } from '@/lib/learn/journey'
import { cn } from '@/lib/utils'
import { journeyApi, journeyPath, stepText } from './journeyApi'

/** Above a simulation that belongs to a journey (nothing for the others). */
export function JourneyStrip({ sim, dark, className }: { sim: string; dark?: boolean; className?: string }) {
  const j = journeyForSim(sim)
  const view = useQuery(journeyApi.get, j ? { id: j.id } : 'skip')
  if (!j || !view) return null
  const steps = journeySteps({ toured: view.toured, solved: view.solved, stage: view.stage, followed: Boolean(view.follow?.done) })
  const done = steps.every((s) => s.done)
  const next = steps.find((s) => s.next)
  return (
    <Link href={journeyPath(j.id)} className={cn('flex min-h-14 items-center gap-3 rounded-full px-5 transition active:scale-[0.99]', dark ? 'bg-white/10 text-white hover:bg-white/15' : 'learn-raise bg-white text-rh-ink shadow-soft', className)}>
      {!done && <ArrowLeft className="h-4 w-4 shrink-0" />}
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{done ? `See how you did with ${j.first}` : stepText(j)[next!.id].title}</span>
      <span className="flex w-20 shrink-0 gap-1" role="img" aria-label={`${steps.filter((s) => s.done).length} of ${steps.length} steps done`}>
        {steps.map((s) => (
          <span key={s.id} className={cn('h-1.5 flex-1 rounded-full', s.done ? 'bg-rh-lime' : s.next ? (dark ? 'bg-white' : 'bg-rh-ink') : dark ? 'bg-white/20' : 'bg-rh-ink/15')} />
        ))}
      </span>
      {done && <ArrowRight className="h-4 w-4 shrink-0" />}
    </Link>
  )
}
