'use client'

/**
 * /study: a learner's own material. Their notes and the ways to study them, the 3D body, weak skills
 * and course cards. What to do today is on Home (platform/LearnDashboard.tsx), so it's said once.
 */

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useQuery } from 'convex/react'
import { ArrowLeft, ArrowRight, CalendarDays, ClipboardCheck, GraduationCap, Headphones, Layers, MessageCircle, Mic, Pencil } from '@/components/icons'
import { cn } from '@/lib/utils'
import { AiLeft } from '../plans/AiLeft'
import { plansApi } from '../plans/plansApi'
import { displayFont } from '../shared'
import { examPath } from '../exams/examApi'
import { LinkRow } from '../platform/LinkRow'
import { useLearnerIdentity } from '../platform/identity'
import { learnPath } from '../platform/learnApi'
import { Skeleton } from '../social/ui'
import { MasteryRow } from './MasteryRow'
import { AddNotes, FirstLecture, SetCard } from './MySets'
import { PlanSheet } from './PlanCard'
import { PASTEL, type Pastel } from './play'
import { SampleSet } from './SampleSet'
import { ANATOMY_PATH, cardsPath, practicePath, setPath, setsApi, STUDY_PATH, studyApi, type MySet, type SetTab, type StudyHome as Home } from './studyApi'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const h2 = cn('text-[28px] leading-8 tracking-tight text-rh-ink', displayFont)

export function StudyHome() {
  const params = useSearchParams()
  const home = useQuery(studyApi.home, {})
  const sets = useQuery(setsApi.mine, {})
  const shell = 'mx-auto w-full max-w-3xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12'
  if (home === null)
    return (
      <main className={shell}>
        <SampleSet />
      </main>
    )
  // Signed in, with no lecture to hand yet
  if (home && params.get('example'))
    return (
      <main className={shell}>
        <Link href={STUDY_PATH} className="mb-3 inline-flex h-11 items-center gap-2 text-sm font-semibold text-rh-ink/65">
          <ArrowLeft className="h-4 w-4" /> My notes
        </Link>
        <SampleSet member />
      </main>
    )
  return (
    <main className={shell}>
      <h1 className={cn('text-[40px] leading-tight tracking-tight text-rh-ink sm:text-[56px]', displayFont)}>My notes</h1>
      {home === undefined || sets === undefined ? (
        <>
          <Skeleton className="mt-4 h-24 rounded-3xl" />
          <Skeleton className="mt-3 h-36 rounded-[1.75rem]" />
        </>
      ) : (
        <Library home={home} sets={sets ?? []} />
      )}
    </main>
  )
}

/** What a set of notes turns into. Opens in the newest set. */
const TOOLS: { tab: SetTab; label: string; sub: string; icon: typeof Layers; tone: Pastel }[] = [
  { tab: 'talk', label: 'Talk to Gama', sub: 'A call about your notes, out loud.', icon: Mic, tone: 'mint' },
  { tab: 'listen', label: 'Podcast', sub: 'Two hosts talk it through.', icon: Headphones, tone: 'butter' },
  { tab: 'test', label: 'Tests', sub: 'Quiz, missing words, or written.', icon: Pencil, tone: 'peach' },
  { tab: 'learn', label: 'Lesson', sub: 'Taught one step at a time.', icon: GraduationCap, tone: 'sky' },
]
function Tools({ last }: { last: MySet }) {
  return (
    <section className="mt-10">
      <h2 className={h2}>Ways to study</h2>
      <p className="mt-1 truncate text-[15px] leading-6 text-rh-ink/60">Opens “{last.title}”</p>
      <ul className="mt-4 grid grid-cols-2 gap-2.5">
        {TOOLS.map(({ tab, label, sub, icon: Icon, tone }) => (
          <li key={tab}>
            <Link href={setPath(last.id, tab)} className={cn('flex h-full min-h-32 flex-col justify-between rounded-[1.75rem] p-4 transition active:scale-[0.97]', PASTEL[tone])}>
              <Icon className="h-6 w-6" />
              <span className="mt-4 block">
                <span className={cn('block text-[21px] leading-6 tracking-tight', displayFont)}>{label}</span>
                <span className="mt-1 block text-sm leading-5 opacity-70">{sub}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={setPath(last.id, 'ask')} className="mt-3 inline-flex h-11 items-center gap-2 text-[15px] font-semibold text-rh-ink">
        <MessageCircle className="h-4 w-4" /> Or type a question to the tutor
      </Link>
    </section>
  )
}

function Library({ home, sets }: { home: Home; sets: MySet[] }) {
  const plans = useQuery(plansApi.state, {})
  const identity = useLearnerIdentity()
  const student = !(identity?.signedIn && identity.profile && identity.profile.kind !== 'student')
  const [editing, setEditing] = useState(false)
  const [all, setAll] = useState(false)
  const withCards = home.courses.filter((c) => c.cards > 0)
  const shown = all ? sets : sets.slice(0, 4)
  return (
    <>
      {sets.length === 0 ? (
        <FirstLecture className="mt-4" student={student} />
      ) : (
        <section className="mt-3" aria-label="Your notes">
          <AddNotes />
          <ul className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            {shown.map((s, i) => (
              <li key={s.id}>
                <SetCard set={s} index={i} />
              </li>
            ))}
          </ul>
          {sets.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className="mt-2 h-11 w-full text-[15px] font-semibold text-rh-ink">
              Show all {sets.length}
            </button>
          )}
        </section>
      )}
      {home.plan && home.plan.daysLeft >= 0 ? (
        <LinkRow href={learnPath()} icon={CalendarDays} title={home.plan.daysLeft === 0 ? 'Your exam is today' : `${plural(home.plan.daysLeft, 'day')} to ${home.plan.title}`} sub="Today’s list is on Home" className="mt-2.5" />
      ) : (
        <LinkRow onClick={() => setEditing(true)} icon={CalendarDays} title="Have an exam coming?" sub="Set the date and get a short list each day" className="mt-2.5" />
      )}
      {sets[0] && <Tools last={sets[0]} />}
      {home.anatomy && (
        <Link href={ANATOMY_PATH} className="group relative mt-9 flex min-h-64 overflow-hidden rounded-[2.25rem] learn-fixed-dark bg-[#0b1312] p-6 text-white sm:p-8">
          <Image src="/learn/body/all.webp" alt="" width={640} height={1600} className="pointer-events-none absolute -right-6 top-5 h-[250%] w-auto max-w-none transition-transform duration-700 ease-out group-hover:-translate-y-8 sm:right-8" />
          <span className="relative flex max-w-[52%] flex-col justify-between">
            <span>
              <span className={cn('block text-balance text-[32px] leading-9 tracking-tight sm:text-[42px] sm:leading-[2.9rem]', displayFont)}>The body, in 3D</span>
              <span className="mt-2 block text-[15px] leading-6 text-white/65">{home.anatomy === 'preview' ? 'Team preview for now.' : 'Turn it, peel it, then test yourself.'}</span>
            </span>
            <span className="mt-6 inline-flex h-12 w-fit items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-[#0b1312]">
              Open <ArrowRight className="h-4 w-4" />
            </span>
          </span>
        </Link>
      )}
      {home.weak.length > 0 && (
        <section className="mt-9">
          <h2 className={h2}>Turn these around</h2>
          <ul className="mt-4 space-y-2.5">
            {home.weak.map((w) => (
              <li key={w.skill}>
                <Link href={practicePath(w.skill)} className="relative flex min-h-16 items-center justify-between gap-4 overflow-hidden rounded-3xl learn-raise bg-white px-5 shadow-soft transition active:scale-[0.98]">
                  <span aria-hidden className="absolute inset-y-0 left-0 bg-amber-300/25" style={{ width: `${w.pct}%` }} />
                  <span className="relative text-base font-semibold text-rh-ink">{w.label}</span>
                  <span className="relative flex shrink-0 items-center gap-3 text-sm tabular-nums text-rh-ink/65">
                    {w.pct}% <ArrowRight className="h-4 w-4 text-rh-ink" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {home.lastMock && <LinkRow href={examPath(home.lastMock.id)} icon={ClipboardCheck} title={`Last mock exam: ${home.lastMock.pct}%`} sub="See the answers and explanations" className="mt-3" />}
      {withCards.length > 0 && (
        <section className="mt-9">
          <h2 className={h2}>Cards by course</h2>
          <ul className="mt-4 space-y-3">
            {withCards.map((c) => (
              <li key={c.id}>
                <Link href={cardsPath({ courseId: c.id })} className="block rounded-3xl learn-raise bg-white p-5 shadow-soft transition hover:-translate-y-0.5 active:scale-[0.99]">
                  <span className="flex items-baseline justify-between gap-4">
                    <span className="min-w-0 truncate text-base font-semibold text-rh-ink">{c.title}</span>
                    <span className="shrink-0 text-sm tabular-nums text-rh-ink/55">{c.due > 0 ? `${c.due} due` : plural(c.cards, 'card')}</span>
                  </span>
                  <MasteryRow counts={c.mastery} className="mt-4" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plans?.signedIn && <AiLeft state={plans} className="mt-9" />}
      {editing && <PlanSheet home={home} onClose={() => setEditing(false)} />}
    </>
  )
}
