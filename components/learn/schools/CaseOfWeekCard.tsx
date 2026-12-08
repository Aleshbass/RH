'use client'

/**
 * The case of the week (owner: "every Friday evening we discuss the case of the week together"):
 * the case, this week's board, bonus points, and the Friday evening Space. On the Learn home and
 * the Simulations page. Nothing shows when no case is set for the week.
 */

import Link from 'next/link'
import { useQuery } from 'convex/react'
import { CalendarDays, Crown, HeartPulse, Play, Radio } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont, pillLime } from '../shared'
import { Avatar } from '../social/ui'
import { learnPath } from '../platform/learnApi'
import { LEARN_EARN } from '@/lib/learn/points'
import { schoolApi } from './schoolApi'

function friday(ms: number) {
  return new Date(ms).toLocaleString('en-GB', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' })
}

export function CaseOfWeekCard({ className }: { className?: string }) {
  const data = useQuery(schoolApi.caseOfWeek, {})
  if (!data) return null
  const now = Date.now()
  const live = data.space?.status === 'live'
  return (
    <section className={cn('overflow-hidden rounded-[2rem] bg-rh-ink text-white', className)}>
      <div className="grid gap-0 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="p-6 sm:p-8">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-rh-lime">
            <HeartPulse className="h-3 w-3" /> Case of the week
          </p>
          <h2 className={cn('mt-3 text-[28px] leading-tight tracking-tight sm:text-[34px]', displayFont)}>{data.title}</h2>
          {data.summary && <p className="mt-2 line-clamp-3 text-[15px] leading-6 text-white/70">{data.summary}</p>}
          {data.note && <p className="mt-2 text-sm italic text-white/60">“{data.note}”</p>}
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Link href={learnPath(`/simulations/${data.slug}`)} className={cn(pillLime, 'h-12 px-6')}>
              <Play className="h-3.5 w-3.5" /> {data.board.me ? 'Play again' : 'Play the case'}
            </Link>
            {data.space && (
              <Link
                href={learnPath(`/spaces/${data.space.id}`)}
                className="inline-flex h-12 items-center gap-2 rounded-full border border-white/20 px-5 text-sm font-semibold text-white hover:bg-white/10"
              >
                {live ? <Radio className="h-4 w-4 text-rh-lime" /> : <CalendarDays className="h-4 w-4" />}
                {live ? 'Join the discussion now' : data.discussAt > now ? `Discuss it ${friday(data.discussAt)}` : 'The discussion'}
              </Link>
            )}
          </div>
          <p className="mt-4 text-xs text-white/50">+{LEARN_EARN.case_week.points} bonus points for playing it to the end this week.</p>
        </div>
        <div className="border-t border-white/10 bg-white/[0.04] p-6 sm:p-8 md:border-l md:border-t-0">
          <p className="flex items-center justify-between text-xs font-bold uppercase tracking-[0.12em] text-white/50">
            <span className="inline-flex items-center gap-1.5">
              <Crown className="h-3.5 w-3.5" /> This week’s board
            </span>
            <span className="normal-case tracking-normal">{data.board.players} played</span>
          </p>
          {data.board.top.length === 0 ? (
            <p className="mt-4 text-sm text-white/60">No one yet. Be the first on the board.</p>
          ) : (
            <ol className="mt-4 space-y-2.5">
              {data.board.top.slice(0, 5).map((r) => (
                <li key={`${r.rank}-${r.name}`} className="flex items-center gap-3 text-sm">
                  <span className="w-5 text-center font-semibold tabular-nums text-white/50">{r.rank}</span>
                  <Avatar name={r.name} imageUrl={r.imageUrl} size={28} />
                  <span className={cn('min-w-0 flex-1 truncate', r.isMe && 'font-semibold text-rh-lime')}>{r.isMe ? `${r.name} (you)` : r.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{r.score}%</span>
                </li>
              ))}
            </ol>
          )}
          {data.board.me && data.board.me.rank > 5 && (
            <p className="mt-3 text-sm text-white/60">
              You’re #{data.board.me.rank} with {data.board.me.score}%.
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
