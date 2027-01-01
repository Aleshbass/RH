'use client'

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowRight } from '@/components/icons'
import { amount, FREE_MIX, LEARN_PLANS, naira } from '@/lib/learn/plans'
import { cn } from '@/lib/utils'
import { displayFont, pillOutline } from '../shared'
import { PASTEL } from '../study/play'
import { PLANS_PATH, plansApi } from './plansApi'

/** The plans on Learn's landing page: what each costs and comes to. */
export function PlansBand() {
  const state = useQuery(plansApi.state, {})
  const rows = [
    { id: 'free', name: 'Free', price: '₦0', per: 'every month', mix: FREE_MIX },
    ...(state?.onSale ?? []).map((id) => ({ id: id as string, name: LEARN_PLANS[id].name, price: naira(LEARN_PLANS[id].priceKobo), per: LEARN_PLANS[id].per, mix: LEARN_PLANS[id].mix })),
  ].sort((a, b) => a.mix.sets - b.mix.sets)
  return (
    <section className="bg-learn-page px-4 py-14 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-7xl">
        <div className="max-w-2xl">
          <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>Start free. Pay when you need more.</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-rh-ink/60">You pay once, and nothing renews by itself. A parent can pay for you.</p>
        </div>
        <ul className="mt-8 grid gap-3 lg:grid-flow-col lg:auto-cols-fr">
          {rows.map((r) => (
            <li key={r.id} className={cn('rounded-[2rem] p-5 sm:p-6', r.id === 'free' ? PASTEL.mint : 'learn-raise bg-white text-rh-ink shadow-soft')}>
              <p className="flex items-baseline justify-between gap-3">
                <span className={cn('text-2xl tracking-tight', displayFont)}>{r.name}</span>
                <span className="text-right">
                  <span className={cn('text-2xl tracking-tight', displayFont)}>{r.price}</span> <span className="text-sm opacity-65">{r.per}</span>
                </span>
              </p>
              <p className="mt-2 text-[15px] leading-6 opacity-70">
                About {amount(r.mix.sets, 'study set')}, {amount(r.mix.podcasts, 'podcast')} and {amount(r.mix.questions, 'tutor question')}
              </p>
            </li>
          ))}
        </ul>
        <Link href={PLANS_PATH} className={cn(pillOutline, 'mt-6 h-12 px-6')}>
          See what you get <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  )
}
