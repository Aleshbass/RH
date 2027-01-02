/**
 * What Learn's Home puts first, from who someone is and what they said they came for (owner,
 * 2 Jan 2027: "personalize the page base on what the user selected"). Rules only, so they can be tested.
 */
import type { LearnerKind } from './catalog'
import type { LearnGoal } from './start'

/** What the top card is about. */
export type HomeLead = 'notes' | 'patients' | 'course' | 'msk'
/** A small thing to try after the first one, for someone on their first day. */
export type TryThis = 'patient' | 'body' | 'notes' | 'courses' | 'community'
export type HomePart = 'notes' | 'patients' | 'courses' | 'community'

/** The choices each person is offered: someone who has finished school isn't asked about lectures. */
export const GOALS_FOR: Record<LearnerKind, readonly LearnGoal[]> = {
  student: ['exam', 'lectures', 'patients', 'course', 'msk'],
  physio: ['patients', 'course', 'msk', 'exam'],
  other: ['course', 'patients', 'lectures'],
}

/** "Earn a certificate" became "Take a course"; people who chose it before keep what they meant. */
export const goalNow = (goal: LearnGoal | null | undefined): LearnGoal | null => (goal === 'certificate' ? 'course' : goal ?? null)

const ORDER: Record<HomeLead, readonly HomePart[]> = {
  notes: ['notes', 'patients', 'courses', 'community'],
  patients: ['patients', 'courses', 'community', 'notes'],
  course: ['courses', 'patients', 'notes', 'community'],
  msk: ['courses', 'patients', 'community', 'notes'],
}

export function homeFor(kind: LearnerKind | null | undefined, goal: LearnGoal | null | undefined): { lead: HomeLead; order: readonly HomePart[] } {
  const g = goalNow(goal)
  const lead: HomeLead =
    g === 'exam' || g === 'lectures' ? 'notes' : g === 'patients' ? 'patients' : g === 'course' ? 'course' : g === 'msk' ? 'msk' : kind === 'physio' ? 'patients' : kind === 'other' ? 'course' : 'notes'
  return { lead, order: ORDER[lead] }
}

/** Day one: Home is the next step and these three, until something has been done (owner, 2 Jan 2027). */
const AFTER: Record<HomeLead, readonly TryThis[]> = {
  notes: ['patient', 'body', 'community'],
  patients: ['body', 'courses', 'community'],
  course: ['patient', 'body', 'community'],
  msk: ['patient', 'body', 'community'],
}
export const firstDayFor = (kind: LearnerKind | null | undefined, lead: HomeLead): readonly TryThis[] =>
  lead === 'patients' && (!kind || kind === 'student') ? ['body', 'notes', 'community'] : AFTER[lead]
