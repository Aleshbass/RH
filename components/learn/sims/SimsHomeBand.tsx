'use client'

/** Learn home: the simulation cases, once any are live. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowRight } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { simApi, SIMULATIONS_PATH } from './simApi'
import { CaseCard } from './SimLobby'

export function SimsHomeBand() {
  const data = useQuery(simApi.list, {})
  const cases = data?.cases.filter((c) => c.live).slice(0, 3) ?? []
  if (data && cases.length === 0) return null
  return (
    <section className="bg-learn-page px-4 py-14 sm:px-6 lg:py-20">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl">
            <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>Now treat a patient</h2>
            <p className="mt-3 text-[16px] leading-relaxed text-rh-ink/60">
              Talk to them, examine them and decide what to do. Then see how an expert would have handled it.
            </p>
          </div>
          <Link href={SIMULATIONS_PATH} className="inline-flex items-center gap-1.5 text-sm font-semibold text-rh-ink hover:underline">
            All simulations <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <ul className="-mx-4 mt-8 flex snap-x gap-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:px-0 lg:grid-cols-3 [&>*]:w-[82vw] [&>*]:shrink-0 [&>*]:snap-center sm:[&>*]:w-auto">
          {!data && [0, 1, 2].map((i) => <li key={i} className="h-[26rem] animate-pulse rounded-[28px] bg-rh-ink/[0.05]" />)}
          {cases.map((card, i) => (
            <CaseCard key={card.slug} card={card} index={i} />
          ))}
        </ul>
      </div>
    </section>
  )
}
