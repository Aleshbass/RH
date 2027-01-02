'use client'

/** Schools and cities against each other on the leaderboard: every learner's points added up. */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { BadgeCheck, MapPin, School as SchoolIcon } from '@/components/icons'
import { cn } from '@/lib/utils'
import { useLearnerIdentity } from '../platform/identity'
import { Skeleton } from '../social/ui'
import { formatPoints, PROGRESS_PATH } from '../points/pointsApi'
import { schoolApi } from './schoolApi'

const MEDAL: Record<number, string> = {
  1: 'bg-amber-300 text-[#3b2a00]',
  2: 'bg-zinc-300 text-zinc-800',
  3: 'bg-orange-300 text-[#3b1a00]',
}

export function AreaStandings({ kind, period }: { kind: 'school' | 'city'; period: 'month' | 'all' }) {
  const data = useQuery(schoolApi.standings, { kind, period })
  const reduce = useReducedMotion()
  const identity = useLearnerIdentity()
  // Nobody who has finished school is asked to add one
  const ask = kind === 'city' || !(identity?.signedIn && identity.profile && identity.profile.kind !== 'student')
  if (data === undefined) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-2xl" />
        ))}
      </div>
    )
  }
  const Icon = kind === 'school' ? SchoolIcon : MapPin
  const top = Math.max(1, ...data.rows.map((r) => r.points))
  return (
    <div>
      {data.signedIn && !data.hasPlace && ask && (
        <Link href={PROGRESS_PATH} className="mb-4 flex items-center gap-3 rounded-2xl bg-rh-ink px-4 py-3 text-sm text-white hover:bg-black">
          <Icon className="h-4 w-4 shrink-0 text-rh-lime" />
          <span className="min-w-0 flex-1">{kind === 'school' ? 'Add your school so your points count for it.' : 'Add your city so your points count for it.'}</span>
          <span className="shrink-0 font-semibold">Add</span>
        </Link>
      )}
      {data.rows.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-rh-ink/15 bg-white px-6 py-12 text-center">
          <Icon className="mx-auto h-6 w-6 text-rh-ink/40" />
          <p className="mt-3 font-semibold text-rh-ink">{kind === 'school' ? 'No schools on the board yet' : 'No cities on the board yet'}</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-rh-ink/55">Points earned after a learner adds their {kind} count here.</p>
        </div>
      ) : (
        <ol className="space-y-2">
          {data.rows.map((r, i) => (
            <motion.li
              key={r.key}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(i, 8) * 0.03 }}
              className={cn('rounded-2xl border bg-white px-4 py-3', r.isMine ? 'border-rh-lime ring-1 ring-rh-lime/60' : 'border-rh-ink/[0.07]')}
            >
              <div className="flex items-center gap-3">
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold', MEDAL[r.rank] ?? 'bg-rh-cream text-rh-ink/70')}>{r.rank}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-rh-ink">
                    <span className="truncate">{r.label}</span>
                    {r.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-rh-success-ink" />}
                    {r.isMine && <span className="shrink-0 text-xs font-medium text-rh-ink/50">yours</span>}
                  </span>
                  <span className="block text-xs text-rh-ink/50">
                    {r.learners} {r.learners === 1 ? 'learner' : 'learners'} earning
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-rh-ink">{formatPoints(r.points)}</span>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-rh-ink/[0.06]">
                <div className="h-full rounded-full bg-rh-lime" style={{ width: `${Math.round((r.points / top) * 100)}%` }} />
              </div>
            </motion.li>
          ))}
        </ol>
      )}
      {data.mine && !data.rows.some((r) => r.isMine) && (
        <p className="mt-3 text-center text-sm text-rh-ink/60">
          Yours: #{data.mine.rank} with {formatPoints(data.mine.points)} points
        </p>
      )}
    </div>
  )
}
