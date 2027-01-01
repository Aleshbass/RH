'use client'

/** How much AI a learner has left: on Study, the plans page and "You need a plan". */

import Link from 'next/link'
import { ArrowRight } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { LEARN_PLANS } from '@/lib/learn/plans'
import { cn } from '@/lib/utils'
import { PLANS_PATH, PLANS_SINCE, type PlanState } from './plansApi'

export const day = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })

/** The 1st of next month in Lagos, when free AI starts again. */
export const nextMonth = () => {
  const lagos = new Date(Date.now() + 3_600_000)
  return Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth() + 1, 1)
}

/** How much AI is left, in one bar. `here`: it's on the plans page already, so it isn't a link. */
export function AiLeft({ state, className, here }: { state: Extract<PlanState, { signedIn: true }>; className?: string; here?: boolean }) {
  if (state.team) return null
  const pass = state.passes[0]
  const credits = state.passes.length ? state.passes.reduce((n, p) => n + p.credits, 0) : state.free.credits
  const left = state.passes.length ? state.passes.reduce((n, p) => n + p.left, 0) : state.free.left
  const pct = Math.round((left / credits) * 100)
  const inside = (
    <>
      <span className="flex items-center justify-between gap-4">
        <span className="flex items-center gap-2 text-base font-semibold text-rh-ink">
          {pass ? `${LEARN_PLANS[pass.plan].name} until ${day(pass.endsAt)}` : 'Free plan'} {!pass && <NewTag since={PLANS_SINCE} />}
        </span>
        {!here && (
          <span className="flex items-center gap-2 text-sm font-semibold text-rh-ink">
            {pass ? 'Add time' : 'See plans'} <ArrowRight className="h-3.5 w-3.5" />
          </span>
        )}
      </span>
      <span className="mt-3 block h-2 overflow-hidden rounded-full bg-rh-ink/10" role="img" aria-label={`${pct}% of your AI is left`}>
        <span className="block h-full rounded-full bg-rh-lime" style={{ width: `${pct}%` }} />
      </span>
      <span className="mt-2 block text-sm text-rh-ink/60">{pct}% of your AI left{pass ? '' : `. It starts again on ${day(nextMonth())}.`}</span>
    </>
  )
  const box = cn('block rounded-3xl learn-raise bg-white p-5 shadow-soft', className)
  return here ? (
    <div className={box}>{inside}</div>
  ) : (
    <Link href={PLANS_PATH} className={cn(box, 'transition active:scale-[0.99]')}>
      {inside}
    </Link>
  )
}
