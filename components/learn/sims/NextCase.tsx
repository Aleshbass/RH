'use client'

/** After a case: the next one they haven't finished, or a shorter patient on the 3D body. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { ArrowRight } from '@/components/icons'
import { journeyForSim } from '@/lib/learn/journey'
import { cn } from '@/lib/utils'
import { pillLime } from '../shared'
import { useNextPatient } from '../study/NextPatient'
import { ANATOMY_PATH } from '../study/studyApi'
import { simApi, SIMULATIONS_PATH, simPath } from './simApi'

export function NextCase({ slug, className }: { slug: string; className?: string }) {
  const list = useQuery(simApi.list, {})
  const body = useNextPatient(null, journeyForSim(slug)?.id)
  const next = list?.cases.find((c) => c.live && c.slug !== slug && c.mine?.best == null)
  const href = next ? simPath(next.slug) : body ? `${ANATOMY_PATH}?case=${body.id}` : SIMULATIONS_PATH
  return (
    <Link href={href} className={cn(pillLime, 'h-12 px-6 text-[15px]', className)}>
      {next || body ? 'Next patient' : 'All patients'} <ArrowRight className="h-4 w-4" />
    </Link>
  )
}
