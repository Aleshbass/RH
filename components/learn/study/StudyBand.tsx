'use client'

/** Study on Learn's home: a card you can turn over for visitors, and today's study for members. */

import { useState } from 'react'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, CalendarDays, Flame, Headphones, Loader2, MessageCircle } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'
import { learnSignUpHref } from '../platform/learnApi'
import { displayFont, pillInk, pillLime } from '../shared'
import { Skeleton } from '../social/ui'
import { WAYS } from './MakeSet'
import { nextTask, TASK, useOpenTask } from './NextUp'
import { PASTEL, tick } from './play'
import { StudyRing } from './ScoreRing'
import { newSetPath, STUDY_PATH, STUDY_SINCE, studyApi } from './studyApi'

const FACE = 'absolute inset-0 flex flex-col justify-between rounded-[2rem] p-6 text-left [backface-visibility:hidden] [-webkit-backface-visibility:hidden] sm:p-8'

function TryCard() {
  const [turned, setTurned] = useState(false)
  const reduce = useReducedMotion()
  return (
    <div className="relative h-80 sm:h-full sm:min-h-[24rem]" style={{ perspective: 1600 }}>
      <div aria-hidden className={cn('absolute inset-0 origin-bottom translate-y-3 rotate-3 rounded-[2rem]', PASTEL.sky)} />
      <motion.button
        type="button"
        onClick={() => {
          tick()
          setTurned((t) => !t)
        }}
        aria-label={turned ? 'Answer: the anterior talofibular ligament, or ATFL. Turn back' : 'Which ligament is injured most often when the ankle rolls inwards? Turn over'}
        initial={false}
        animate={{ rotateY: turned ? 180 : 0 }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 210, damping: 24 }}
        className="absolute inset-0 w-full rounded-[2rem] outline-none [transform-style:preserve-3d] focus-visible:ring-2 focus-visible:ring-rh-ink"
      >
        <span className={cn(FACE, 'learn-raise bg-white text-rh-ink shadow-lift')}>
          <span className="text-sm font-semibold text-rh-ink/50">Flashcard</span>
          <span className={cn('text-[28px] leading-9 tracking-tight sm:text-[34px] sm:leading-[2.6rem]', displayFont)}>Which ligament is injured most often when the ankle rolls inwards?</span>
          <span className="text-sm text-rh-ink/50">Tap to turn over</span>
        </span>
        <span className={cn(FACE, PASTEL.mint, '[transform:rotateY(180deg)]')}>
          <span className="text-sm font-semibold opacity-50">Answer</span>
          <span className={cn('text-[28px] leading-9 tracking-tight sm:text-[34px] sm:leading-[2.6rem]', displayFont)}>The ATFL, at the front of the outer ankle.</span>
          <span className="text-sm opacity-60">Miss one and it comes back sooner</span>
        </span>
      </motion.button>
    </div>
  )
}

/** Visitors: what studying here feels like. */
export function StudyBand() {
  return (
    <section id="study" className="scroll-mt-20 bg-learn-page px-4 py-16 sm:px-6 lg:py-24">
      <div className="mx-auto max-w-7xl">
        <div className="max-w-2xl">
          <h2 className={cn('text-[30px] leading-[1.1] tracking-tight text-rh-ink sm:text-[40px]', displayFont)}>Your lecture notes, ready to revise</h2>
          <p className="mt-3 text-[16px] leading-relaxed text-rh-ink/60">Upload your slides, paste your notes or record the class. In about a minute you have flashcards, a quiz and a tutor to ask.</p>
        </div>
        <div className="mt-10 grid gap-4 sm:grid-cols-2">
          <TryCard />
          <div className="mt-3 grid gap-4 sm:mt-0">
            <div className={cn('flex flex-col justify-between gap-8 rounded-[2rem] p-6 sm:p-8', PASTEL.butter)}>
              <Headphones className="h-7 w-7" />
              <div>
                <h3 className={cn('text-[26px] leading-tight tracking-tight', displayFont)}>Turn it into a podcast</h3>
                <p className="mt-2 text-[15px] leading-6 opacity-70">Two hosts talk it through. Raise your hand mid-episode and ask them anything.</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className={cn('flex flex-col justify-between gap-8 rounded-[2rem] p-5 sm:p-6', PASTEL.lilac)}>
                <CalendarDays className="h-6 w-6" />
                <p className="text-[15px] font-semibold leading-5">Give us your exam date. Get a short list every day.</p>
              </div>
              <div className={cn('flex flex-col justify-between gap-8 rounded-[2rem] p-5 sm:p-6', PASTEL.peach)}>
                <MessageCircle className="h-6 w-6" />
                <p className="text-[15px] font-semibold leading-5">Stuck? Ask the tutor about your own notes.</p>
              </div>
            </div>
          </div>
        </div>
        <Link href={learnSignUpHref(STUDY_PATH)} className={cn(pillInk, 'mt-8 h-12 px-7 text-[15px]')}>
          Start studying free <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  )
}

/** Members: what today wants, or three ways to start. */
export function StudyToday({ className }: { className?: string }) {
  const home = useQuery(studyApi.home, {})
  const { open, busy } = useOpenTask()
  if (home === null) return null
  if (home === undefined) return <Skeleton className={cn('h-52 rounded-[2rem]', className)} />
  const plan = home.plan && home.plan.daysLeft >= 0 ? home.plan : null
  const next = plan ? nextTask(plan.tasks) : null
  const done = plan ? plan.tasks.filter((t) => t.done >= t.target).length : 0
  return (
    <section className={cn('overflow-hidden rounded-[2rem] bg-rh-ink p-5 text-white sm:p-7', className)} aria-label="Study">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className={cn('flex flex-wrap items-center gap-2 text-[28px] leading-tight tracking-tight sm:text-[34px]', displayFont)}>
            {plan ? (plan.daysLeft === 0 ? 'Your exam is today' : `${plan.daysLeft} ${plan.daysLeft === 1 ? 'day' : 'days'} to ${plan.title}`) : 'Study'} {!plan && <NewTag since={STUDY_SINCE} />}
          </h2>
          <p className="mt-1.5 text-[15px] leading-6 text-white/65">{plan ? (next ? 'Pick up where you left off.' : 'Today is done. See you tomorrow.') : 'Turn your notes into flashcards, a quiz and a podcast.'}</p>
        </div>
        {plan && plan.tasks.length > 0 ? (
          <StudyRing pct={Math.round((done / plan.tasks.length) * 100)} label={`${done}/${plan.tasks.length}`} size={64} stroke={7} onDark />
        ) : (
          home.streak > 1 && (
            <span className={cn('flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold', PASTEL.butter)}>
              <Flame className="h-4 w-4 text-orange-600" /> {home.streak}
            </span>
          )
        )}
      </div>
      <ul className="mt-5 grid grid-cols-3 gap-2.5">
        {WAYS.map(({ id, label, icon: Icon, tone }) => (
          <li key={id}>
            <Link href={newSetPath(id)} className={cn('flex h-24 flex-col justify-between rounded-3xl p-3.5 transition active:scale-95', PASTEL[tone])}>
              <Icon className="h-5 w-5" />
              <span className="text-[15px] font-semibold">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
        {next && (
          <button type="button" disabled={busy !== null} onClick={() => void open(next)} className={cn(pillLime, 'h-12 text-[15px] sm:flex-1')}>
            Next: {TASK[next.kind].title(next).toLowerCase()} {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
          </button>
        )}
        <Link href={STUDY_PATH} className={cn('flex h-12 items-center sm:flex-1 justify-center gap-2 rounded-full text-[15px] font-semibold', next ? 'bg-white/10 hover:bg-white/15' : 'bg-rh-lime text-[rgb(11_19_18)]')}>
          {plan ? 'Open Study' : 'Set my exam date'} {!next && <ArrowRight className="h-4 w-4" />}
        </Link>
      </div>
    </section>
  )
}
