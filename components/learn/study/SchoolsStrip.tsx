'use client'

/**
 * The universities our learners say they belong to, on Learn's landing page. Only schools the
 * Rehabify team has confirmed, with at least two learners, and only once there are four of them.
 * Names only: a logo needs the university's permission.
 */

import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'

type School = { id: string; name: string; shortName: string | null; city: string | null; verified: boolean; members: number }
const searchSchools = makeFunctionReference<'query', { q: string }, School[]>('learnSchools:searchSchools')

export const MIN_SCHOOLS = 4
/** The schools we can honestly show: confirmed, more than one learner, and not our own academy. */
export const schoolsToShow = (all: School[] | undefined) => {
  const good = (all ?? []).filter((s) => s.verified && s.members >= 2 && !/rehabify/i.test(s.name))
  return good.length >= MIN_SCHOOLS ? good : []
}

export function SchoolsStrip({ className }: { className?: string }) {
  const schools = schoolsToShow(useQuery(searchSchools, { q: '' }))
  if (!schools.length) return null
  return (
    <div className={className}>
      <p className="text-[15px] text-rh-ink/60">Learners from these universities study here</p>
      <ul className="mt-5 flex flex-wrap gap-x-8 gap-y-4 sm:gap-x-12">
        {schools.map((s) => (
          <li key={s.id} className={cn('text-[19px] leading-snug tracking-tight text-rh-ink/80 sm:text-[22px]', displayFont)}>
            {s.name}
          </li>
        ))}
      </ul>
    </div>
  )
}
