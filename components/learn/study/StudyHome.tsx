'use client'

/**
 * /study: "My exam is on…". The countdown and today's few tasks, worked out fresh each day so a
 * missed day spreads itself out; then cards by course, weak skills, revision and the 3D anatomy.
 */

import { useEffect, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, CalendarDays, Check, ClipboardCheck, Flame, GraduationCap, Headphones, Layers, Loader2, MessageCircle, Pencil } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { NewTag } from '@/components/common/NewTag'
import { studyError as errorMessage } from '../plans/plansApi'
import { addDays, MASTERY, MOCK_MINUTES, PLAN_MAX_DAYS, PLAN_MINUTES } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont, fieldClass, pillInk, pillLime } from '../shared'
import { Sheet, Skeleton } from '../social/ui'
import { examPath } from '../exams/examApi'
import { JourneyCard } from '../journey/JourneyPage'
import { AiLeft } from '../plans/AiLeft'
import { plansApi } from '../plans/plansApi'
import { WAYS } from './MakeSet'
import { DOT, MasteryRow } from './MasteryRow'
import { nextTask, TASK, useOpenTask } from './NextUp'
import { celebrate, PASTEL, type Pastel } from './play'
import { SampleSet } from './SampleSet'
import { StudyRing } from './ScoreRing'
import { ANATOMY_PATH, cardsPath, newSetPath, practicePath, setPath, setsApi, STUDY_PATH, STUDY_SINCE, studyApi, type MySet, type SetTab, type StudyHome as Home, type StudyPlan } from './studyApi'

const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function StudyHome() {
  const home = useQuery(studyApi.home, {})
  const sets = useQuery(setsApi.mine, {})
  const [editing, setEditing] = useState(false)
  if (home === null)
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
        <SampleSet />
      </main>
    )
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-6 sm:px-6 sm:pt-12">
      <div className="flex items-center justify-between gap-4">
        <h1 className={cn('text-[44px] leading-tight tracking-tight text-rh-ink sm:text-[60px]', displayFont)}>Study</h1>
        {home && home.streak > 1 && (
          <span className={cn('flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold', PASTEL.butter)}>
            <Flame className="h-4 w-4 text-orange-600" /> {home.streak} days in a row
          </span>
        )}
      </div>
      {home === undefined ? (
        <>
          <Skeleton className="mt-6 h-64 rounded-[2rem]" />
          <Skeleton className="mt-4 h-28 rounded-3xl" />
        </>
      ) : (
        <>
          {home.plan ? <PlanCard plan={home.plan} home={home} onEdit={() => setEditing(true)} /> : <NoPlan home={home} onStart={() => setEditing(true)} />}
          <Rest home={home} sets={sets ?? []} />
          {editing && <PlanSheet home={home} onClose={() => setEditing(false)} />}
        </>
      )}
    </main>
  )
}

function NoPlan({ home, onStart }: { home: Home; onStart: () => void }) {
  return (
    <section className="mt-5 rounded-[2.25rem] bg-rh-ink p-6 text-white sm:p-8">
      <CalendarDays className="h-6 w-6 text-rh-lime" />
      <h2 className={cn('mt-4 text-[38px] leading-[1.08] tracking-tight sm:text-[48px]', displayFont)}>When is your exam?</h2>
      <p className="mt-2 max-w-md text-[15px] leading-6 text-white/65">
        Pick the date and how long you have each day. You get a short list every day, and if you miss one, the rest adjusts.
      </p>
      <button type="button" onClick={onStart} className={cn(pillLime, 'mt-6 h-12 px-7')}>
        Set my exam date <ArrowRight className="h-4 w-4" />
      </button>
    </section>
  )
}

function PlanCard({ plan, home, onEdit }: { plan: StudyPlan; home: Home; onEdit: () => void }) {
  const reduce = useReducedMotion()
  const { open, busy } = useOpenTask(plan.setId)
  const own = plan.courseIds.length === 0
  const over = plan.daysLeft < 0
  const next = nextTask(plan.tasks)
  const done = plan.tasks.filter((t) => t.done >= t.target).length
  const pct = plan.tasks.length ? Math.round((plan.tasks.reduce((sum, t) => sum + Math.min(1, t.done / t.target), 0) / plan.tasks.length) * 100) : 0
  // The day's last task was finished elsewhere: mark the moment once, when they come back here
  useEffect(() => {
    if (!plan.complete) return
    const key = `learn-day-${home.today}`
    try {
      if (window.localStorage.getItem(key)) return
      window.localStorage.setItem(key, '1')
    } catch {
      return
    }
    celebrate(true)
  }, [plan.complete, home.today])
  return (
    <section className="mt-5 overflow-hidden rounded-[2.25rem] bg-rh-ink p-5 text-white sm:p-8">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <button type="button" onClick={onEdit} className="-ml-1 flex h-9 max-w-full items-center gap-1.5 rounded-full px-1 text-sm text-white/65 hover:text-white">
            <span className="truncate">{plan.title}</span> <Pencil className="h-3 w-3 shrink-0" />
            <span className="sr-only">Change the plan</span>
          </button>
          <p className={cn('mt-1 text-[52px] leading-none tracking-tight sm:text-[68px]', displayFont)}>{over ? 'All done' : plan.daysLeft === 0 ? 'It’s today' : plural(plan.daysLeft, 'day')}</p>
          <p className="mt-2 text-sm text-white/60">{longDate(plan.examDate)}</p>
        </div>
        {!over && plan.tasks.length > 0 && <StudyRing pct={pct} size={92} stroke={9} label={`${done}/${plan.tasks.length}`} onDark className="mt-1" />}
      </div>

      {over ? (
        <>
          <p className="mt-5 text-[15px] leading-6 text-white/70">We hope it went well.</p>
          <button type="button" onClick={onEdit} className={cn(pillLime, 'mt-5 h-12 px-6')}>
            Set a new date
          </button>
        </>
      ) : (
        <>
          <Week home={home} />
          {plan.tasks.length === 0 ? (
            <>
              <p className="mt-5 rounded-3xl bg-white/[0.07] p-5 text-[15px] leading-6 text-white/70">
                {own ? (plan.unseenCards ? 'Nothing due today. Go over any set below.' : 'Add a lecture, and its cards go into your plan.') : 'Nothing due today. Watch the next lesson, or go over any set of cards below.'}
              </p>
              {own && (
                <Link href={newSetPath('upload')} className={cn(pillLime, 'mt-3 h-14 w-full text-base')}>
                  Add a lecture <ArrowRight className="h-4 w-4" />
                </Link>
              )}
            </>
          ) : (
            <>
              {next ? (
                <motion.button
                  type="button"
                  whileTap={reduce ? undefined : { scale: 0.97 }}
                  onClick={() => void open(next)}
                  disabled={busy !== null}
                  className="mt-6 flex h-16 w-full items-center justify-between gap-3 rounded-full bg-[#00cd0f] pl-7 pr-2.5 text-left text-[17px] font-semibold text-[rgb(11_19_18)]"
                >
                  <span className="min-w-0 truncate">{next.done > 0 ? 'Carry on' : done > 0 ? 'Next' : 'Start'}: {TASK[next.kind].title(next).toLowerCase()}</span>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full learn-fixed-dark bg-[rgb(11_19_18)] text-white">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}</span>
                </motion.button>
              ) : (
                <p className={cn('mt-6 rounded-3xl bg-[#cff5cc] p-5 text-[22px] leading-7 tracking-tight text-[rgb(11_19_18)]', displayFont)}>Today is done. See you tomorrow.</p>
              )}
              <ul className="mt-3 grid grid-cols-2 gap-2">
                {plan.tasks.map((task, i) => {
                  const { icon: Icon, title, sub, tone } = TASK[task.kind]
                  const finished = task.done >= task.target
                  return (
                    <motion.li key={task.kind} initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.06 * i }}>
                      <button
                        type="button"
                        onClick={() => void open(task)}
                        disabled={finished || busy !== null}
                        className={cn('flex h-full min-h-32 w-full flex-col justify-between rounded-3xl p-4 text-left transition active:scale-[0.97]', finished ? 'bg-white/[0.06]' : 'bg-white/[0.1] hover:bg-white/[0.15]')}
                      >
                        <span className="flex items-center justify-between">
                          <span className={cn('flex h-10 w-10 items-center justify-center rounded-2xl', finished ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : PASTEL[tone])}>{finished ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}</span>
                          {!finished && <span className="text-sm tabular-nums text-white/60">{task.minutes} min</span>}
                        </span>
                        <span className="mt-4 block">
                          <span className={cn('block text-base font-semibold leading-5', finished && 'text-white/55')}>{title(task)}</span>
                          <span className="mt-1 block text-[13px] leading-[1.15rem] text-white/60">{finished ? 'Done' : task.done > 0 ? `${task.done} of ${task.target} done` : sub(task)}</span>
                        </span>
                      </button>
                    </motion.li>
                  )
                })}
              </ul>
            </>
          )}
          {!plan.fits && (
            <p className="mt-4 rounded-2xl bg-amber-300/15 p-4 text-sm leading-5 text-amber-100">
              {plan.unseenCards} cards are still new, which is more than this plan can fit before the day. Add time each day, or choose fewer courses.
            </p>
          )}
        </>
      )}
    </section>
  )
}

/** The last seven days, today on the right. */
function Week({ home }: { home: Home }) {
  return (
    <div className="mt-6 flex items-center justify-between gap-1" role="img" aria-label={`You studied on ${home.week.filter((d) => d.done).length} of the last 7 days`}>
      {home.week.map((d, i) => (
        <span key={d.day} className="flex flex-col items-center gap-1.5 text-xs text-white/50">
          {new Date(`${d.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'narrow', timeZone: 'UTC' })}
          <span className={cn('flex h-9 w-9 items-center justify-center rounded-full', d.done ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : i === 6 ? 'ring-2 ring-inset ring-white/50' : 'bg-white/10')}>{d.done && <Check className="h-3.5 w-3.5" />}</span>
        </span>
      ))}
    </div>
  )
}

/** What a set of notes turns into. Opens in the newest set, or starts one. */
const TOOLS: { tab: SetTab; label: string; sub: string; icon: typeof Layers; tone: Pastel }[] = [
  { tab: 'listen', label: 'Podcast', sub: 'Two hosts talk it through. Put your hand up and ask.', icon: Headphones, tone: 'butter' },
  { tab: 'ask', label: 'Tutor', sub: 'Ask anything about your notes.', icon: MessageCircle, tone: 'lilac' },
  { tab: 'learn', label: 'Lesson', sub: 'Taught one step at a time.', icon: GraduationCap, tone: 'sky' },
  { tab: 'test', label: 'Tests', sub: 'Quiz, missing words, or written and marked.', icon: Pencil, tone: 'peach' },
]
function Tools({ sets }: { sets: MySet[] }) {
  const last = sets[0]
  return (
    <section className="mt-9">
      <h2 className={cn('text-[28px] leading-8 tracking-tight text-rh-ink', displayFont)}>Ways to study them</h2>
      <p className="mt-1.5 truncate text-[15px] leading-6 text-rh-ink/60">{last ? `With “${last.title}”` : 'Add your notes, then pick any of these.'}</p>
      <ul className="mt-4 grid grid-cols-2 gap-2.5">
        {TOOLS.map(({ tab, label, sub, icon: Icon, tone }) => (
          <li key={tab}>
            <Link href={last ? setPath(last.id, tab) : `${newSetPath('upload')}&then=${tab}`} className={cn('flex h-full min-h-40 flex-col justify-between rounded-[1.75rem] p-5 transition active:scale-[0.97]', PASTEL[tone])}>
              <Icon className="h-7 w-7" />
              <span className="mt-6 block">
                <span className={cn('block text-[24px] leading-7 tracking-tight', displayFont)}>{label}</span>
                <span className="mt-1 block text-sm leading-5 opacity-70">{sub}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Bring your own notes: three ways in, and the sets already made. */
function OwnNotes({ sets }: { sets: MySet[] }) {
  const reduce = useReducedMotion()
  const tones: Pastel[] = ['lilac', 'peach', 'sky', 'butter', 'mint']
  return (
    <section className="mt-9">
      <h2 className={cn('flex items-center gap-2 text-[28px] leading-8 tracking-tight text-rh-ink', displayFont)}>
        Bring your own notes <NewTag since={STUDY_SINCE} />
      </h2>
      <p className="mt-1.5 text-[15px] leading-6 text-rh-ink/60">Get cards, a quiz, short notes, a podcast and a tutor.</p>
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {WAYS.map(({ id, label, hint, icon: Icon, tone }) => (
          <motion.div key={id} whileTap={reduce ? undefined : { scale: 0.95 }} whileHover={reduce ? undefined : { y: -4, rotate: -1 }}>
            <Link href={newSetPath(id)} className={cn('flex h-36 flex-col justify-between rounded-[1.75rem] p-4', PASTEL[tone])}>
              <Icon className="h-6 w-6" />
              <span>
                <span className="block text-[17px] font-semibold leading-6">{label}</span>
                <span className="block text-xs leading-4 opacity-65">{hint}</span>
              </span>
            </Link>
          </motion.div>
        ))}
      </div>
      {sets.length > 0 && (
        <ul className="-mx-4 mt-3 flex snap-x gap-2.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label="Your study sets">
          {sets.map((s, i) => (
            <li key={s.id} className="w-60 shrink-0 snap-start scroll-ml-4">
              <Link href={setPath(s.id)} className="flex h-full min-h-40 flex-col justify-between rounded-[1.75rem] learn-raise bg-white p-5 shadow-soft transition active:scale-[0.98]">
                <span className="flex items-start justify-between gap-3">
                  <span className="line-clamp-2 text-lg font-semibold leading-6 text-rh-ink">{s.title}</span>
                  <span aria-hidden className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', PASTEL[tones[i % tones.length]])}>{s.making ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}</span>
                </span>
                <span className="mt-4 block text-sm text-rh-ink/55">
                  {s.making && s.cards === 0 ? 'Being made now' : `${plural(s.cards, 'card')}, ${s.due > 0 ? `${s.due} due` : plural(s.questions, 'question')}`}
                  {s.cards > 0 && (
                    <span className="mt-2.5 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                      {MASTERY.map((m) => s.mastery[m.id] > 0 && <span key={m.id} className={DOT[m.id]} style={{ flexGrow: s.mastery[m.id], flexBasis: 0 }} />)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Rest({ home, sets }: { home: Home; sets: MySet[] }) {
  const plans = useQuery(plansApi.state, {})
  const withCards = home.courses.filter((c) => c.cards > 0)
  return (
    <>
      {!home.plan && home.due > 0 && <Row href={cardsPath()} icon={<Layers className="h-4 w-4" />} title={`${plural(home.due, 'card')} due`} sub="A few minutes now saves an hour later" className="mt-4" />}
      <OwnNotes sets={sets} />
      <Tools sets={sets} />
      {plans?.signedIn && <AiLeft state={plans} className="mt-5" />}
      {home.anatomy && <JourneyCard id="ankle-sprain" className="mt-9" />}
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
          <h2 className={cn('text-[28px] leading-8 tracking-tight text-rh-ink', displayFont)}>Turn these around</h2>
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
      {home.lastMock && <Row href={examPath(home.lastMock.id)} icon={<ClipboardCheck className="h-4 w-4" />} title={`Last mock exam: ${home.lastMock.pct}%`} sub="See the answers and explanations" className="mt-3" />}
      <section className="mt-9">
        <h2 className={cn('text-[28px] leading-8 tracking-tight text-rh-ink', displayFont)}>Cards by course</h2>
        {withCards.length === 0 ? (
          <p className="mt-4 rounded-3xl border border-dashed border-rh-ink/15 p-6 text-[15px] leading-6 text-rh-ink/60">Your courses don’t have flashcards yet. They appear here once a physio has checked them.</p>
        ) : (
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
        )}
      </section>
    </>
  )
}

function Row({ href, icon, title, sub, className }: { href: string; icon: ReactNode; title: string; sub: string; className?: string }) {
  return (
    <Link href={href} className={cn('flex min-h-16 items-center gap-3 rounded-3xl learn-raise bg-white p-3 pr-5 shadow-soft transition active:scale-[0.99]', className)}>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-cream text-rh-ink">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold text-rh-ink">{title}</span>
        <span className="block text-sm leading-5 text-rh-ink/55">{sub}</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-rh-ink/40" />
    </Link>
  )
}

function PlanSheet({ home, onClose }: { home: Home; onClose: () => void }) {
  const plan = home.plan && home.plan.daysLeft >= 0 ? home.plan : null
  const save = useMutation(studyApi.savePlan)
  const end = useMutation(studyApi.endPlan)
  const [title, setTitle] = useState(plan?.title ?? '')
  const [examDate, setExamDate] = useState(plan?.examDate ?? '')
  const [minutes, setMinutes] = useState<number>(plan?.minutesPerDay ?? home.usualMinutes ?? 30)
  const [courses, setCourses] = useState<Id<'learnVideoCourses'>[]>(plan?.courseIds ?? (home.courses.length === 1 ? [home.courses[0].id] : []))
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await work()
      onClose()
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t save. Try again.'))
      setBusy(false)
    }
  }
  const ready = title.trim().length > 1 && examDate
  const pick = (on: boolean) => cn('min-h-11 rounded-2xl border px-4 text-[15px] font-medium transition', on ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/15 text-rh-ink hover:border-rh-ink/35')
  return (
    <Sheet
      open
      onClose={onClose}
      title={plan ? 'Change your plan' : 'My exam is on…'}
      footer={
        <button type="button" disabled={!ready || busy} onClick={() => void run(() => save({ title, examDate, minutesPerDay: minutes, courseIds: courses }))} className={cn(pillInk, 'h-12 w-full')}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} {plan ? 'Save changes' : 'Make my plan'}
        </button>
      }
    >
      <div className="space-y-6 pt-1">
        <label className="block text-sm font-semibold text-rh-ink">
          Which exam?
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="MSK finals, MRTB, second MB…" className={cn(fieldClass, 'mt-2 w-full font-normal')} />
        </label>
        <label className="block text-sm font-semibold text-rh-ink">
          What date?
          <input
            type="date"
            value={examDate}
            min={addDays(home.today, 1)}
            max={addDays(home.today, PLAN_MAX_DAYS)}
            onChange={(e) => setExamDate(e.target.value)}
            className={cn(fieldClass, 'mt-2 w-full font-normal')}
          />
        </label>
        <fieldset>
          <legend className="text-sm font-semibold text-rh-ink">How long each day?</legend>
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {PLAN_MINUTES.map((m) => (
              <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={cn(pick(minutes === m), 'px-0 tabular-nums')}>
                {m}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-rh-ink/50">Minutes. A mock exam day needs {MOCK_MINUTES} on top if you have less.</p>
        </fieldset>
        <fieldset>
          <legend className="text-sm font-semibold text-rh-ink">What’s it on?</legend>
          <div className="mt-2 space-y-2">
            <button type="button" aria-pressed={courses.length === 0} onClick={() => setCourses([])} className={cn(pick(courses.length === 0), 'flex w-full items-center justify-between gap-3 py-3 text-left')}>
              My own notes {courses.length === 0 && <Check className="h-4 w-4" />}
            </button>
            {home.courses.map((c) => {
              const on = courses.includes(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setCourses((list) => (on ? list.filter((x) => x !== c.id) : [...list, c.id]))}
                  className={cn(pick(on), 'flex w-full items-center justify-between gap-3 py-3 text-left')}
                >
                  <span className="min-w-0">{c.title}</span>
                  <span className={cn('shrink-0 text-sm font-normal', on ? 'text-white/65' : 'text-rh-ink/50')}>{on ? <Check className="h-4 w-4" /> : plural(c.cards, 'card')}</span>
                </button>
              )
            })}
          </div>
        </fieldset>
        {plan && (
          <button type="button" disabled={busy} onClick={() => (sure ? void run(() => end({})) : setSure(true))} className="h-11 text-sm font-semibold text-red-600">
            {sure ? 'Tap again to stop this plan' : 'Stop this plan'}
          </button>
        )}
      </div>
    </Sheet>
  )
}
