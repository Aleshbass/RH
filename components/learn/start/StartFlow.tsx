'use client'

/**
 * /start on Learn: the first steps. One question on each screen with Gama, before there's an
 * account (owner 2027-01-01). The answers stay in this browser; joining brings the person back
 * here, and they're saved as their learner profile, school and exam plan.
 */

import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bone,
  BookOpen,
  CalendarDays,
  Check,
  ClipboardCheck,
  GraduationCap,
  Headphones,
  Layers,
  Loader2,
  MessageCircle,
  PlayCircle,
  Stethoscope,
  Upload,
  User,
  X,
} from '@/components/icons'
import { track } from '@/lib/analytics/posthog'
import { STUDENT_LEVELS, type LearnerKind } from '@/lib/learn/catalog'
import { lagosDay } from '@/lib/learn/points'
import { GOALS_FOR } from '@/lib/learn/home'
import { examDateOk, firstWeek, GOAL_LABEL, nextStep, packDraft, startSteps, studyTime, unpackDraft, type LearnGoal, type StartDraft, type StartStep, type WeekRow } from '@/lib/learn/start'
import { addDays, daysBetween, PLAN_MAX_DAYS } from '@/lib/learn/study'
import type { Id } from '@/convex/_generated/dataModel'
import { cn } from '@/lib/utils'
import { Gama, type GamaPose } from '../gama/Gama'
import { useLearnerIdentity } from '../platform/identity'
import { learnPath, learnPlatformApi, learnSignInHref, learnSignUpHref, startHref } from '../platform/learnApi'
import { studyError } from '../plans/plansApi'
import { schoolApi } from '../schools/schoolApi'
import { displayFont, fieldClass, pillInk, pillLime } from '../shared'
import { simApi, SIMULATIONS_PATH } from '../sims/simApi'
import { celebrate, PASTEL, tick, type Pastel } from '../study/play'
import { studyApi } from '../study/studyApi'
import { SchoolPicker } from './SchoolPicker'

const KEY = 'rehabify:learn-start'
const INK = 'text-[rgb(11_19_18)]'

const LOOK: Record<StartStep, { tone: Pastel; pose: GamaPose }> = {
  who: { tone: 'mint', pose: 'hello' },
  work: { tone: 'lilac', pose: 'listen' },
  goal: { tone: 'butter', pose: 'think' },
  exam: { tone: 'peach', pose: 'oops' },
  minutes: { tone: 'sky', pose: 'pressups' },
  school: { tone: 'lilac', pose: 'study' },
  proof: { tone: 'butter', pose: 'point' },
  ready: { tone: 'mint', pose: 'cheer' },
}

type Tile<T> = { id: T; icon: ComponentType<{ className?: string }>; tone: Pastel; label: string; sub?: string }
const WHO: Tile<LearnerKind>[] = [
  { id: 'student', icon: GraduationCap, tone: 'mint', label: 'Student', sub: 'Studying physiotherapy' },
  { id: 'physio', icon: Stethoscope, tone: 'sky', label: 'Clinician', sub: 'Qualified physiotherapist' },
]
const GOALS: Tile<LearnGoal>[] = [
  { id: 'exam', icon: ClipboardCheck, tone: 'peach', label: GOAL_LABEL.exam },
  { id: 'lectures', icon: BookOpen, tone: 'sky', label: GOAL_LABEL.lectures },
  { id: 'patients', icon: Stethoscope, tone: 'mint', label: GOAL_LABEL.patients },
  { id: 'course', icon: PlayCircle, tone: 'butter', label: GOAL_LABEL.course, sub: 'With a certificate' },
  { id: 'msk', icon: Award, tone: 'lilac', label: GOAL_LABEL.msk, sub: 'Live classes and real cases' },
]
const SOON = [
  { label: 'In a week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
  { label: 'In a month', days: 30 },
  { label: 'In 2 months', days: 60 },
]
const MINUTES = [
  { value: 15, label: '15 minutes' },
  { value: 30, label: '30 minutes' },
  { value: 45, label: '45 minutes' },
  { value: 60, label: '1 hour' },
]
const ROW: Record<WeekRow['kind'], { icon: ComponentType<{ className?: string }>; tone: Pastel }> = {
  add: { icon: Upload, tone: 'sky' },
  cards: { icon: Layers, tone: 'butter' },
  test: { icon: ClipboardCheck, tone: 'lilac' },
  podcast: { icon: Headphones, tone: 'mint' },
  patient: { icon: Stethoscope, tone: 'mint' },
  course: { icon: PlayCircle, tone: 'sky' },
  body: { icon: Bone, tone: 'butter' },
  ask: { icon: MessageCircle, tone: 'lilac' },
  exam: { icon: CalendarDays, tone: 'peach' },
}

const dateText = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options })
const shortDate = (day: string) => dateText(day, { weekday: 'short', day: 'numeric', month: 'short' })

/** A Learn path only: never another site. */
const safeNext = (next: string | null) => (next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : null)

function keep(draft: StartDraft | null) {
  try {
    if (draft) window.localStorage.setItem(KEY, packDraft(draft, Date.now()))
    else window.localStorage.removeItem(KEY)
  } catch {
    // Private browsing: the answers last as long as the page does
  }
}

/** A big answer: tap it and the next question comes. */
function Choice({ label, sub, on, icon: Icon, tone, onClick, className }: { label: string; sub?: string; on: boolean; icon?: Tile<string>['icon']; tone?: Pastel; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'flex rounded-3xl p-4 text-left transition active:scale-[0.97]',
        Icon ? 'min-h-28 flex-col justify-between gap-4 sm:min-h-36 sm:p-5' : 'min-h-[4.5rem] flex-col justify-center gap-0.5 px-5',
        on ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'learn-raise bg-white text-rh-ink hover:bg-rh-cream',
        className
      )}
    >
      {Icon && (
        <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', tone && PASTEL[tone])}>
          <Icon className="h-5 w-5" />
        </span>
      )}
      <span className="text-[17px] font-semibold leading-[1.3]">
        {label}
        {sub && Icon && <span className={cn('mt-0.5 block text-sm font-normal', on ? 'text-[rgb(11_19_18)]/70' : 'text-rh-ink/55')}>{sub}</span>}
      </span>
      {sub && !Icon && <span className={cn('text-sm', on ? 'text-[rgb(11_19_18)]/70' : 'text-rh-ink/55')}>{sub}</span>}
    </button>
  )
}

/**
 * What the published study found, and nothing more: it was Harvard's own tutor in a physics course,
 * not Learn, and the page says so. Median test scores, Kestin et al., Scientific Reports 2025.
 */
function StudyChart() {
  const reduce = useReducedMotion()
  const bars = [
    { label: 'In class', up: 0.75, tone: 'bg-rh-ink/20' },
    { label: 'With an AI tutor', up: 1.75, tone: 'bg-[#00cd0f]' },
  ]
  return (
    <figure className="learn-raise rounded-3xl bg-white p-5">
      <p className="text-[15px] font-semibold text-rh-ink">How much test scores rose</p>
      <div className="mt-3 grid h-36 grid-cols-2 gap-4 sm:h-52">
        {bars.map((b, i) => (
          <div key={b.label} className="flex flex-col items-center justify-end">
            <span className={cn('text-[28px] leading-none text-rh-ink', displayFont)}>+{b.up}</span>
            <motion.span
              className={cn('mt-2 w-20 rounded-2xl', b.tone)}
              initial={reduce ? false : { height: 0 }}
              animate={{ height: `${(b.up / 1.75) * 62}%` }}
              transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 90, damping: 16, delay: 0.15 + i * 0.2 }}
            />
            <span className="mt-2 text-sm font-semibold text-rh-ink/70">{b.label}</span>
          </div>
        ))}
      </div>
      <figcaption className="mt-4 border-t border-rh-ink/10 pt-4 text-[15px] leading-6 text-rh-ink">
        “Students learn significantly more in less time when using the AI tutor, compared with the in-class active learning.”
        <span className="mt-1.5 block text-sm leading-5 text-rh-ink/60">
          <a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/" target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Harvard physics students, 2025
          </a>
          . The study tested their own tutor, not ours.
        </span>
      </figcaption>
    </figure>
  )
}

export function StartFlow() {
  const reduce = useReducedMotion()
  const router = useRouter()
  const identity = useLearnerIdentity()
  const [draft, setDraft] = useState<StartDraft>({})
  const [step, setStep] = useState<StartStep>('who')
  const [today, setToday] = useState<string | null>(null)
  const [next, setNext] = useState<string | null>(null)
  const [cheer, setCheer] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pushed = useRef(0)
  const moving = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  /** They'd already finished when the page opened: back from joining, so save without asking */
  const [cameBack, setCameBack] = useState(false)
  const [cameEmpty, setCameEmpty] = useState(false)
  const autoSaved = useRef(false)

  const signedIn = Boolean(identity?.signedIn)
  const person = identity?.signedIn ? identity : null
  // The first seconds after joining: the account is still being made
  const settling = Boolean(person && !person.needsWelcome && !person.profile && person.canJoinAsClinician)
  const realExam = draft.goal === 'exam' && draft.exam && draft.exam !== 'none' ? draft.exam : null
  const home = useQuery(studyApi.home, signedIn && realExam ? {} : 'skip')
  const sims = useQuery(simApi.list, {})
  const patients = Boolean(sims?.cases.some((c) => c.live))

  const saveProfile = useMutation(learnPlatformApi.saveProfile)
  const setPlace = useMutation(schoolApi.setMyPlace)
  const savePlan = useMutation(studyApi.savePlan)

  // What this browser remembers
  useEffect(() => {
    const day = lagosDay(Date.now())
    let raw: string | null = null
    try {
      raw = window.localStorage.getItem(KEY)
    } catch {
      // Not available
    }
    const kept = unpackDraft(raw, Date.now(), day)
    const at = nextStep(kept)
    setToday(day)
    setNext(safeNext(new URLSearchParams(window.location.search).get('next')))
    setDraft(kept)
    setStep(at)
    setCameBack(at === 'ready')
    setCameEmpty(!kept.who)
  }, [])

  const show = useCallback((to: StartStep) => {
    setError(null)
    setStep(to)
    window.scrollTo({ top: 0 })
    // The new question is read out, and the keyboard starts from it
    window.setTimeout(() => heading.current?.focus({ preventScroll: true }), 60)
  }, [])

  const go = (to: StartStep) => {
    const url = new URL(window.location.href)
    url.searchParams.set('step', to)
    window.history.pushState(null, '', url)
    pushed.current++
    track('learn_first_steps', { step: to, goal: draft.goal ?? null })
    show(to)
  }

  // The phone's own back button goes to the question before
  useEffect(() => {
    const onPop = () => {
      pushed.current = Math.max(0, pushed.current - 1)
      const asked = new URLSearchParams(window.location.search).get('step') as StartStep | null
      show(asked && asked in LOOK ? asked : 'who')
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [show])

  const steps = startSteps(draft)
  const goals = GOALS_FOR[draft.who ?? 'student'].map((id) => GOALS.find((g) => g.id === id)!)
  const at = Math.max(0, steps.indexOf(step))
  const back = () => (pushed.current > 0 ? window.history.back() : show(steps[Math.max(0, at - 1)]))

  const change = (patch: Partial<StartDraft>) => {
    const now = { ...draft, ...patch }
    setDraft(now)
    keep(now)
    return now
  }
  /** Saves the answer and, after Gama has reacted, opens the next question. */
  const answer = (patch: Partial<StartDraft>) => {
    if (moving.current) return
    const now = change(patch)
    const list = startSteps(now)
    const to = list[list.indexOf(step) + 1]
    if (!to) return
    tick()
    moving.current = true
    setCheer(true)
    window.setTimeout(
      () => {
        moving.current = false
        setCheer(false)
        go(to)
      },
      reduce ? 120 : 420
    )
  }

  /** A clinician, then: no school, and the choices meant for them. */
  const finishedSchool = () => {
    tick()
    const keepGoal = draft.goal && GOALS_FOR.physio.includes(draft.goal)
    go(nextStep(change({ who: 'physio', school: undefined, schoolId: undefined, level: undefined, ...(keepGoal ? {} : { goal: undefined, exam: undefined }) })))
  }

  const planLoading = Boolean(signedIn && realExam && home === undefined)
  const finish = async () => {
    if (!person || busy || settling || planLoading || !draft.who) return
    setBusy(true)
    setError(null)
    try {
      if (person.needsWelcome) {
        const aims = { goal: draft.goal, minutesPerDay: draft.goal === 'exam' ? draft.minutes : undefined }
        await saveProfile(
          draft.who === 'student'
            ? { kind: 'student', school: draft.school, studentLevel: draft.level, ...aims }
            : draft.who === 'other'
              ? { kind: 'other', profession: draft.profession, ...aims }
              : { kind: 'physio', ...aims }
        )
        if (draft.who === 'student' && draft.school) {
          const byName = () => setPlace({ newSchool: draft.school })
          // The school may have been merged into another since they picked it
          await (draft.schoolId ? setPlace({ schoolId: draft.schoolId as Id<'learnSchools'> }).catch(byName) : byName()).catch(() => undefined)
        }
      }
      // Someone who already has a plan keeps it
      const running = home?.plan && home.plan.daysLeft >= 0
      if (realExam && today && !running && examDateOk(realExam, today)) {
        await savePlan({ title: 'My exam', examDate: realExam, minutesPerDay: draft.minutes ?? 30, courseIds: [] })
      }
      keep(null)
      celebrate(true)
      track('learn_first_steps_saved', { who: draft.who, goal: draft.goal ?? null })
      router.replace(next ?? learnPath())
    } catch (err) {
      setError(studyError(err, 'That didn’t save. Check your connection and try again.'))
      setBusy(false)
    }
  }

  // Back from joining: save what they answered before
  const canSave = cameBack && signedIn && !settling && !planLoading && step === 'ready'
  useEffect(() => {
    if (!canSave || autoSaved.current) return
    autoSaved.current = true
    void finish()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSave])

  // Already told us who they are, and nothing to save
  const alreadyIn = cameEmpty && !draft.who && Boolean(person) && !settling && !person?.needsWelcome
  useEffect(() => {
    if (alreadyIn) router.replace(next ?? learnPath())
  }, [alreadyIn, next, router])

  const saving = busy || (cameBack && signedIn && !error && step === 'ready')
  const look = LOOK[step]
  const days = realExam && today ? daysBetween(today, realExam) : 0
  const title: Record<StartStep, ReactNode> = {
    who: person?.firstName ? `Hi ${person.firstName}, I’m Gama. Who are you?` : 'Hi, I’m Gama. Who are you?',
    work: 'What do you do?',
    goal: 'What do you need most?',
    exam: 'When’s the exam?',
    minutes: 'How long each day?',
    school: 'Your school and level',
    proof: 'A tutor of your own helps',
    ready: saving ? 'Saving your answers' : realExam ? `${days} ${days === 1 ? 'day' : 'days'} to go` : draft.goal === 'exam' || draft.goal === 'lectures' ? 'Your plan is ready' : 'Here’s where to start',
  }

  const q = (
    <h1 ref={heading} tabIndex={-1} className={cn('text-[34px] leading-[1.08] tracking-tight text-rh-ink outline-none sm:text-[46px]', displayFont)}>
      {title[step]}
    </h1>
  )

  const body: Record<StartStep, () => ReactNode> = {
    who: () => (
      <div className="grid grid-cols-2 gap-2.5">
        {WHO.map((c) => (
          <Choice key={c.id} {...c} on={draft.who === c.id} onClick={() => answer({ who: c.id, ...(draft.goal && !GOALS_FOR[c.id].includes(draft.goal) ? { goal: undefined, exam: undefined } : {}) })} />
        ))}
      </div>
    ),
    work: () => (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.profession?.trim()) answer({ profession: draft.profession.trim() })
        }}
      >
        <label htmlFor="start-work" className="sr-only">
          What you do
        </label>
        <input id="start-work" value={draft.profession ?? ''} onChange={(e) => change({ profession: e.target.value })} maxLength={80} placeholder="Nurse, fitness coach, sports scientist…" className={cn(fieldClass, 'h-14 text-base')} />
        <button type="submit" disabled={!draft.profession?.trim()} className={cn(pillInk, 'mt-4 h-14 w-full text-base')}>
          Next <ArrowRight className="h-4 w-4" />
        </button>
      </form>
    ),
    goal: () => (
      <div className="grid grid-cols-2 gap-2.5">
        {goals.map((c, i) => (
          <Choice key={c.id} {...c} className={goals.length % 2 && i === goals.length - 1 ? 'col-span-2 !min-h-0 !flex-row !items-center !justify-start' : undefined} on={draft.goal === c.id} onClick={() => answer({ goal: c.id, ...(c.id === 'exam' ? {} : { exam: undefined }) })} />
        ))}
      </div>
    ),
    exam: () =>
      today && (
        <div className="grid grid-cols-2 gap-2.5">
          {SOON.map((o) => {
            const day = addDays(today, o.days)
            return <Choice key={o.days} label={o.label} sub={shortDate(day)} on={draft.exam === day} onClick={() => answer({ exam: day })} />
          })}
          <label className="col-span-2 flex min-h-16 items-center justify-between gap-3 learn-raise rounded-3xl bg-white py-2 pl-5 pr-3 text-[17px] font-semibold text-rh-ink focus-within:ring-2 focus-within:ring-rh-ink">
            I know the date
            <input
              type="date"
              min={addDays(today, 1)}
              max={addDays(today, PLAN_MAX_DAYS)}
              value={draft.exam && draft.exam !== 'none' ? draft.exam : ''}
              onChange={(e) => change({ exam: examDateOk(e.target.value, today) ? e.target.value : undefined })}
              className="h-11 min-w-0 rounded-2xl bg-transparent px-2 text-base font-normal text-rh-ink outline-none"
            />
          </label>
          {realExam ? (
            <button type="button" onClick={() => answer({})} className={cn(pillInk, 'col-span-2 h-14 w-full text-base')}>
              Next <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={() => answer({ exam: 'none' })} className="col-span-2 h-12 text-[15px] font-semibold text-rh-ink/60 hover:text-rh-ink">
              No date yet
            </button>
          )}
        </div>
      ),
    minutes: () => (
      <div className="grid grid-cols-2 gap-2.5">
        {MINUTES.map((m) => (
          <Choice key={m.value} label={m.label} on={draft.minutes === m.value} onClick={() => answer({ minutes: m.value })} />
        ))}
      </div>
    ),
    school: () => (
      <>
        <SchoolPicker value={draft.school ? { id: draft.schoolId, name: draft.school } : null} onPick={(s) => change({ school: s?.name, schoolId: s?.id })} />
        <fieldset className="mt-6">
          <legend className="sr-only">Level</legend>
          <div className="grid grid-cols-3 gap-2">
            {STUDENT_LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={draft.level === l}
                onClick={() => {
                  tick()
                  change({ level: l })
                }}
                className={cn('h-12 rounded-2xl text-[15px] font-semibold transition active:scale-[0.97]', draft.level === l ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : 'learn-raise bg-white text-rh-ink hover:bg-rh-cream')}
              >
                {l}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="button" disabled={!draft.school || !draft.level} onClick={() => answer({})} className={cn(pillInk, 'mt-5 h-14 w-full text-base')}>
          Next <ArrowRight className="h-4 w-4" />
        </button>
        {/* Their answers are kept for a week, so this can be the first thing a clinician sees */}
        <button type="button" onClick={finishedSchool} className="mt-2 h-12 w-full text-[15px] font-semibold text-rh-ink/60 hover:text-rh-ink">
          I’ve finished school
        </button>
      </>
    ),
    proof: () => (
      <>
        <StudyChart />
        <button type="button" onClick={() => answer({})} className={cn(pillInk, 'mt-5 h-14 w-full text-base')}>
          See my plan <ArrowRight className="h-4 w-4" />
        </button>
      </>
    ),
    ready: () =>
      saving ? (
        <p role="status" className="flex items-center gap-3 text-[17px] text-rh-ink/70">
          <Loader2 className="h-5 w-5 animate-spin" /> One moment
        </p>
      ) : (
        <>
          {realExam && draft.minutes && <p className="-mt-3 mb-5 text-[17px] leading-7 text-rh-ink/70">{draft.minutes === 60 ? 'An hour' : `${draft.minutes} minutes`} a day gives you {studyTime(days, draft.minutes)} of study before it.</p>}
          <ol className="space-y-2">
            {today &&
              firstWeek(draft, today, patients).map((row, i) => {
                const { icon: Icon, tone } = ROW[row.kind]
                const on = daysBetween(today, row.day)
                return (
                  <motion.li key={`${row.day}${row.kind}`} initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: reduce ? 0 : 0.1 + i * 0.09 }} className="flex items-center gap-3.5 learn-raise rounded-3xl bg-white p-3">
                    <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl', PASTEL[tone])}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm text-rh-ink/55">{on === 0 ? 'Today' : on === 1 ? 'Tomorrow' : on < 7 ? dateText(row.day, { weekday: 'long' }) : shortDate(row.day)}</span>
                      <span className="block text-[16px] font-semibold leading-6 text-rh-ink">{row.text}</span>
                    </span>
                  </motion.li>
                )
              })}
          </ol>
          {error && (
            <p role="alert" className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {error}
            </p>
          )}
          <div className="sticky bottom-0 -mx-4 bg-learn-page px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3 sm:static sm:mx-0 sm:px-0">
            {signedIn ? (
              <button type="button" onClick={() => void finish()} className={cn(pillLime, 'h-14 w-full text-base')}>
                Start <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <>
                <Link href={learnSignUpHref(startHref(next ?? undefined))} className={cn(pillLime, 'h-14 w-full text-base')}>
                  Join free to save it <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href={learnSignInHref(startHref(next ?? undefined))} className="mt-1 flex h-12 items-center justify-center text-[15px] font-semibold text-rh-ink/60 hover:text-rh-ink">
                  I have an account
                </Link>
              </>
            )}
          </div>
        </>
      ),
  }

  const progress = step === 'ready' ? 100 : Math.round((at / (steps.length - 1)) * 100)
  return (
    <main className="flex min-h-svh flex-col bg-learn-page lg:flex-row">
      {/* Gama's panel: on top on a phone, down the side on a computer */}
      <div className={cn('relative flex shrink-0 flex-col overflow-hidden rounded-b-[2.25rem] transition-colors duration-500 lg:sticky lg:top-0 lg:h-svh lg:w-[42%] lg:rounded-b-none lg:rounded-r-[3rem]', PASTEL[look.tone])}>
        <div className="flex items-center gap-3 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5">
          {at > 0 && !saving ? (
            <button type="button" onClick={back} className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-[#fff]/50', INK)}>
              <ArrowLeft className="h-5 w-5" />
              <span className="sr-only">Back</span>
            </button>
          ) : (
            <span className="w-2 shrink-0" />
          )}
          <div role="progressbar" aria-label="First steps" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} className="h-2 flex-1 overflow-hidden rounded-full bg-[rgb(11_19_18)]/10">
            <motion.div className="h-full rounded-full bg-[rgb(11_19_18)]" initial={false} animate={{ width: `${Math.max(6, progress)}%` }} transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 160, damping: 24 }} />
          </div>
          <Link href={learnPath()} className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-[#fff]/50', INK)}>
            <X className="h-5 w-5" />
            <span className="sr-only">Close</span>
          </Link>
        </div>
        <div className={cn('flex flex-none items-end justify-center transition-[height] duration-300 lg:h-auto lg:flex-1 lg:items-center', step === 'school' || step === 'proof' || step === 'ready' ? 'h-[19svh]' : 'h-[28svh]')}>
          <Gama pose={saving ? 'pressups' : cheer ? 'cheer' : look.pose} className="h-full w-auto max-w-full lg:h-[min(62svh,32rem)]" />
        </div>
      </div>

      <div className="flex flex-1 flex-col lg:justify-center">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={reduce ? false : { opacity: 0, x: 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: -28 }}
            transition={{ duration: 0.2 }}
            className="mx-auto w-full max-w-xl px-4 pb-10 pt-7 sm:px-6"
          >
            {q}
            <div className="mt-6">{body[step]()}</div>
            {step === 'who' && !signedIn && (
              <div className="mt-4 text-center text-[15px] text-rh-ink/60">
                <button type="button" onClick={() => answer({ who: 'other' })} className="h-11 px-4 font-semibold hover:text-rh-ink">
                  I’m neither
                </button>
              <p>
                Have an account?{' '}
                <Link href={learnSignInHref(next ?? learnPath())} className="font-semibold text-rh-ink underline underline-offset-4">
                  Sign in
                </Link>
              </p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </main>
  )
}
