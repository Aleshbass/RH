'use client'

/**
 * /portfolio: a learner's learning portfolio (owner Dec 2026: "build their learning portfolio within
 * Rehabify"). What they've taught (and what the team reviewed), what they've saved, certificates,
 * cases passed, exams and their skills, in one place.
 */

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { Award, BadgeCheck, Bookmark, HeartPulse, Presentation, Star } from '@/components/icons'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../shared'
import { Avatar, EmptyState, JoinPrompt, Skeleton } from '../social/ui'
import { TagBadge } from '../platform/identity'
import { learnPath } from '../platform/learnApi'
import { peerApi, PORTFOLIO_PATH, TEACH_PATH } from '../social/socialApi'
import { PeerCardView } from '../social/TeachingFeed'
import { examApi, examPath } from '../exams/examApi'
import { SkillsChart } from '../exams/SkillsChart'
import { formatPoints } from '../points/pointsApi'
import { relativeTime } from '../social/socialApi'

type Tab = 'taught' | 'saved'

function Stat({ icon: Icon, label, value }: { icon: typeof Star; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-3xl border border-rh-ink/[0.07] bg-white p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-rh-ink/50">
        <Icon className="h-3.5 w-3.5" /> <span className="truncate">{label}</span>
      </p>
      <p className="mt-2 text-[26px] font-semibold leading-none tabular-nums text-rh-ink">{value}</p>
    </div>
  )
}

export function Portfolio() {
  const data = useQuery(peerApi.portfolio, {})
  const skills = useQuery(examApi.skills, {})
  const attempts = useQuery(examApi.myAttempts, {})
  const [tab, setTab] = useState<Tab>('taught')

  if (data === undefined) {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 pt-10 sm:px-6">
        <Skeleton className="h-14 w-1/2" />
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-3xl" />
          ))}
        </div>
      </main>
    )
  }
  if (data === null) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <h1 className={cn('text-[36px] leading-tight tracking-tight text-rh-ink sm:text-[48px]', displayFont)}>My portfolio</h1>
        <div className="mt-6">
          <JoinPrompt signedIn={false} returnTo={PORTFOLIO_PATH} />
        </div>
      </main>
    )
  }

  const exams = (attempts ?? []).filter((a) => a.kind !== 'lesson' && a.passed).slice(0, 8)
  const list = tab === 'taught' ? data.taught : data.saved

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <div className="flex min-w-0 items-center gap-3 sm:gap-4">
        <Avatar name={data.name} imageUrl={data.imageUrl} size={56} />
        <div className="min-w-0">
          <h1 className={cn('text-[28px] leading-tight tracking-tight text-rh-ink sm:text-[44px]', displayFont)}>My portfolio</h1>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate text-sm text-rh-ink/60">{data.name}</span>
            <TagBadge tag={data.tag} size="xs" />
          </div>
        </div>
      </div>

      <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat icon={Star} label="Points" value={formatPoints(data.points)} />
        <Stat icon={Award} label="Certificates" value={String(data.certificates.length)} />
        <Stat icon={HeartPulse} label="Cases passed" value={String(data.cases.length)} />
        <Stat icon={BadgeCheck} label="Reviewed posts" value={`${data.reviewedCount}/${data.taught.length}`} />
      </div>

      {skills && skills.some((s) => s.score !== null) && <SkillsChart rows={skills} className="mt-8" />}

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
          <h2 className="text-lg font-semibold text-rh-ink">Certificates and exams</h2>
          {data.certificates.length === 0 && exams.length === 0 ? (
            <p className="mt-3 text-sm leading-6 text-rh-ink/55">Pass a course’s final exam to earn its certificate. It shows here and on your public physio profile.</p>
          ) : (
            <ul className="mt-3 divide-y divide-rh-ink/[0.06]">
              {data.certificates.map((c) => (
                <li key={c.code}>
                  <Link href={learnPath(`/verify/${c.code}`)} className="flex items-center gap-3 py-3">
                    <Award className="h-4 w-4 shrink-0 text-rh-ink/60" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-rh-ink">{c.title}</span>
                      <span className="block text-xs text-rh-ink/45">
                        Certificate {c.code}
                        {c.scorePct ? ` · ${c.scorePct}%` : ''}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
              {exams.map((a) => (
                <li key={a.id}>
                  <Link href={examPath(a.id)} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span className="min-w-0 flex-1 truncate text-rh-ink">{a.title}</span>
                    <span className="shrink-0 text-xs font-semibold text-rh-success-ink">Passed · {a.scorePct}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="min-w-0 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
          <h2 className="text-lg font-semibold text-rh-ink">Simulation cases passed</h2>
          {data.cases.length === 0 ? (
            <p className="mt-3 text-sm leading-6 text-rh-ink/55">Pass a simulation case and it shows here.</p>
          ) : (
            <ul className="mt-3 divide-y divide-rh-ink/[0.06]">
              {data.cases.map((c) => (
                <li key={c.slug} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-rh-ink">{c.title}</span>
                    <span className="block text-xs text-rh-ink/45">{relativeTime(c.at)}</span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-rh-ink/60">Best {c.score}%</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-full bg-rh-ink/[0.05] p-1" role="tablist">
            {(
              [
                { id: 'taught', label: `What I’ve taught (${data.taught.length})`, icon: Presentation },
                { id: 'saved', label: `Saved (${data.saved.length})`, icon: Bookmark },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn('inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold', tab === t.id ? 'bg-white text-rh-ink shadow-sm' : 'text-rh-ink/55')}
              >
                <t.icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            ))}
          </div>
          <Link href={TEACH_PATH} className={cn(pillInk, 'h-10 px-4 text-sm')}>
            {tab === 'taught' ? 'Teach something' : 'Find posts to save'}
          </Link>
        </div>
        {list.length === 0 ? (
          <div className="mt-4">
            <EmptyState icon={tab === 'taught' ? <Presentation className="h-5 w-5" /> : <Bookmark className="h-5 w-5" />} title={tab === 'taught' ? 'Nothing taught yet' : 'Nothing saved yet'}>
              {tab === 'taught'
                ? 'Explain something you know well. The Rehabify team reviews good teaching posts, and reviewed posts earn points.'
                : 'Tap Save on any post worth coming back to. Your saves live here.'}
            </EmptyState>
          </div>
        ) : (
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((card, i) => (
              <PeerCardView key={card.id} card={card} index={i} />
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
