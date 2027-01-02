'use client'

/** The way on after finishing something: a patient they haven't met yet, close to what they just did. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowRight, Stethoscope } from '@/components/icons'
import { nextPatient } from '@/lib/learn/next'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { SIMULATIONS_PATH } from '../sims/simApi'
import { PASTEL } from './play'
import { ANATOMY_PATH, studyApi } from './studyApi'

/** undefined while it loads, null when there's nobody new to meet. */
export function useNextPatient(wanted: string | null, except?: string) {
  const state = useQuery(studyApi.anatomy, {})
  return state && nextPatient(state, wanted, except)
}

export function NextPatient({ wanted = null, except, className }: { wanted?: string | null; except?: string; className?: string }) {
  const c = useNextPatient(wanted, except)
  if (c === undefined) return null
  return (
    <Link href={c ? `${ANATOMY_PATH}?case=${c.id}` : SIMULATIONS_PATH} className={cn('flex items-center gap-4 rounded-[1.75rem] p-4 pr-5 text-left transition active:scale-[0.98]', PASTEL.sky, className)}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#fff]">
        <Stethoscope className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[21px] leading-6 tracking-tight', displayFont)}>{c ? 'Now meet a patient' : 'Now treat a patient'}</span>
        <span className="mt-1 block text-[15px] leading-5 opacity-75">{c ? `${c.who}. ${c.hint}` : 'Ask, examine, decide'}</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0" />
    </Link>
  )
}
