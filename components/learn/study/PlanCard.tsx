'use client'

/** "My exam is on…": the countdown and today's few tasks (on Home), and the sheet that sets the date. */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Check, Loader2, Pencil } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { studyError as errorMessage } from '../plans/plansApi'
import { addDays, MOCK_MINUTES, PLAN_MAX_DAYS, PLAN_MINUTES } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont, fieldClass, pillInk, pillLime } from '../shared'
import { Sheet } from '../social/ui'
import { nextTask, TASK, useOpenTask } from './NextUp'
import { celebrate, PASTEL } from './play'
import { StudyRing } from './ScoreRing'
import { newSetPath, studyApi, type StudyHome as Home, type StudyPlan } from './studyApi'

const longDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function PlanCard({ plan, home, onEdit }: { plan: StudyPlan; home: Home; onEdit: () => void }) {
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
    <section className="overflow-hidden rounded-[2.25rem] bg-rh-ink p-5 text-white sm:p-8">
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
                {own ? (plan.unseenCards ? 'Nothing due today. Go over any set of your notes.' : 'Add a lecture, and its cards go into your plan.') : 'Nothing due today. Watch the next lesson, or go over any set of cards.'}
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

export function PlanSheet({ home, onClose }: { home: Home; onClose: () => void }) {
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
