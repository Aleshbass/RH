/**
 * Learn's first steps (/start): a few questions before joining, one on each screen. The answers stay
 * in the browser until there's an account to save them to. Rules only, so they can be tested.
 */

import { LEARNER_KINDS, STUDENT_LEVELS, type LearnerKind } from './catalog'
import { addDays, daysBetween, isDay, PLAN_MAX_DAYS, PLAN_MINUTES } from './study'

/** 'certificate' is no longer offered: it's 'course' now (lib/learn/home.ts goalNow) */
export const LEARN_GOALS = ['exam', 'lectures', 'patients', 'course', 'msk', 'certificate'] as const
export type LearnGoal = (typeof LEARN_GOALS)[number]
export const GOAL_LABEL: Record<LearnGoal, string> = { exam: 'Pass an exam', lectures: 'Understand my lectures', patients: 'Practise on patients', course: 'Take a course', msk: 'MSK Specialist Program', certificate: 'Take a course' }

export type StartDraft = {
  who?: LearnerKind
  profession?: string
  goal?: LearnGoal
  /** The exam's date, or 'none' when they don't have one yet */
  exam?: string
  minutes?: number
  schoolId?: string
  school?: string
  level?: string
}
export type StartStep = 'who' | 'work' | 'goal' | 'exam' | 'minutes' | 'school' | 'proof' | 'ready'

/** The screens this person sees, in order. Time each day only shapes an exam plan, so only that asks for it. */
export function startSteps(d: StartDraft): StartStep[] {
  const studying = !d.goal || d.goal === 'exam' || d.goal === 'lectures'
  return [
    'who',
    ...(d.who === 'other' ? (['work'] as const) : []),
    'goal',
    ...(d.goal === 'exam' ? (['exam'] as const) : []),
    ...(d.goal === 'exam' && d.exam !== 'none' ? (['minutes'] as const) : []),
    ...(!d.who || d.who === 'student' ? (['school'] as const) : []),
    // What a tutor does for studying notes: nothing to do with a patient or a course
    ...(studying ? (['proof'] as const) : []),
    'ready',
  ]
}

const ANSWERED: Record<StartStep, (d: StartDraft) => boolean> = {
  who: (d) => Boolean(d.who),
  work: (d) => Boolean(d.profession?.trim()),
  goal: (d) => Boolean(d.goal),
  exam: (d) => Boolean(d.exam),
  minutes: (d) => Boolean(d.minutes),
  school: (d) => Boolean(d.school?.trim() && d.level),
  // Nothing to answer: shown on the way through, and never the place to pick up from
  proof: () => true,
  ready: () => false,
}

/** The first screen still to answer ('ready' when nothing is left). */
export const nextStep = (d: StartDraft): StartStep => startSteps(d).find((s) => !ANSWERED[s](d)) ?? 'ready'

const KEEP_MS = 7 * 86_400_000
export const packDraft = (d: StartDraft, now: number) => JSON.stringify({ at: now, d })

/** What was kept in the browser, with anything odd or out of date dropped. */
export function unpackDraft(raw: string | null, now: number, today: string): StartDraft {
  try {
    const { at, d } = JSON.parse(raw ?? '') as { at: number; d: Record<string, unknown> }
    if (!(now - at >= 0 && now - at < KEEP_MS) || !d || typeof d !== 'object') return {}
    const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined)
    const one = <T>(list: readonly T[], v: unknown) => list.find((x) => x === v)
    const exam = d.exam === 'none' || (typeof d.exam === 'string' && examDateOk(d.exam, today)) ? (d.exam as string) : undefined
    return {
      who: one(LEARNER_KINDS, d.who),
      profession: text(d.profession, 80),
      goal: one(LEARN_GOALS, d.goal),
      exam,
      minutes: one(PLAN_MINUTES, d.minutes),
      schoolId: text(d.schoolId, 64),
      school: text(d.school, 120),
      level: one(STUDENT_LEVELS, d.level),
    }
  } catch {
    return {}
  }
}

export function examDateOk(day: string, today: string) {
  if (!isDay(day)) return false
  const days = daysBetween(today, day)
  return days >= 1 && days <= PLAN_MAX_DAYS
}

export type WeekRow = { day: string; kind: 'add' | 'cards' | 'test' | 'podcast' | 'patient' | 'course' | 'body' | 'ask' | 'exam'; text: string }

/** The first few days, from what they told us. Only things Learn has; `patients` = simulated patients are open. */
export function firstWeek(d: StartDraft, today: string, patients: boolean): WeekRow[] {
  const on = (i: number) => addDays(today, i)
  const patient = (i: number): WeekRow[] => (patients ? [{ day: on(i), kind: 'patient', text: 'Treat a simulated patient' }] : [])
  const ask = (i: number): WeekRow => ({ day: on(i), kind: 'ask', text: 'Ask the community about a hard case' })
  if (d.goal === 'msk')
    return [
      { day: on(0), kind: 'course', text: 'See what the MSK program covers' },
      ...patient(1),
      { day: on(2), kind: 'body', text: 'Find what’s wrong on the 3D body' },
      ask(3),
    ]
  if (d.goal === 'certificate' || d.goal === 'course')
    return [
      { day: on(0), kind: 'course', text: 'Pick a course and watch lesson one' },
      { day: on(1), kind: 'cards', text: 'Flashcards from the lesson' },
      { day: on(2), kind: 'course', text: 'The next lesson, then its quiz' },
      ...patient(3),
    ]
  if (d.goal === 'patients' && patients)
    return d.who === 'physio'
      ? [...patient(0), { day: on(1), kind: 'body', text: 'Find what’s wrong on the 3D body' }, { day: on(2), kind: 'patient', text: 'Treat the next patient' }, ask(3)]
      : [
      ...patient(0),
      { day: on(1), kind: 'add', text: 'Add the lecture on that condition' },
      { day: on(2), kind: 'cards', text: 'Go over its flashcards' },
      { day: on(3), kind: 'patient', text: 'Treat the next patient' },
    ]
  const rows: WeekRow[] = [
    { day: on(0), kind: 'add', text: d.who === 'student' || !d.who ? 'Add a lecture, get your flashcards' : 'Add your notes, get your flashcards' },
    { day: on(1), kind: 'cards', text: 'Go over the ones you missed' },
    { day: on(2), kind: 'test', text: 'Test yourself on it' },
    ...patient(3),
  ]
  if (!patients) rows.push({ day: on(3), kind: 'podcast', text: 'Listen to it as a podcast' })
  const exam = d.goal === 'exam' && d.exam && isDay(d.exam) ? d.exam : null
  return exam ? [...rows.filter((r) => r.day < exam), { day: exam, kind: 'exam', text: 'Exam day' }] : rows
}

/** Study time between now and the exam, in plain words ("14 hours"). */
export function studyTime(days: number, minutes: number) {
  const total = days * minutes
  if (total < 60) return `${total} minutes`
  const hours = Math.round(total / 60)
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
}
