/** Journeys (convex/learnJourney.ts): references, links and what each step is called. */
import { makeFunctionReference, type RegisteredQuery } from 'convex/server'
import type { journey } from '@/convex/learnJourney'
import type { Journey, StepId } from '@/lib/learn/journey'
import { learnPath } from '../platform/learnApi'
import { attemptPath, simPath } from '../sims/simApi'
import { ANATOMY_PATH } from '../study/studyApi'

export type JourneyView = NonNullable<typeof journey extends RegisteredQuery<'public', infer _A, infer R> ? Awaited<R> : never>

export const journeyApi = {
  get: makeFunctionReference<'query', { id: string }, JourneyView | null>('learnJourney:journey'),
  toured: makeFunctionReference<'mutation', { id: string }, null>('learnJourney:markToured'),
}
export const JOURNEY_SINCE = '2027-01-01T18:00:00Z'
export const journeyPath = (id: string) => learnPath(`/journey/${id}`)
export const tourPath = (j: Journey) => `${ANATOMY_PATH}?area=${j.area}&tour=${j.id}`
export const solvePath = (j: Journey) => `${ANATOMY_PATH}?area=${j.area}&case=${j.id}`

export const stepText = (j: Journey): Record<StepId, { title: string; text: string; go: string }> => ({
  see: { title: 'See what’s hurt', text: 'A one-minute tour of the injury in 3D.', go: 'Start the tour' },
  solve: { title: 'Work out what’s wrong', text: 'Ask, find it on the body, test it and decide.', go: 'Work it out' },
  talk: { title: `Talk to ${j.first}`, text: 'Now without the help. Take the history, examine, then explain it in plain words.', go: `Talk to ${j.first}` },
  treat: { title: 'Choose the exercises', text: 'Build the programme from the 3D library, then write your note.', go: 'Choose exercises' },
  follow: { title: 'Two weeks later', text: `${j.first} messages you as the ankle heals. You decide what comes next.`, go: `See how ${j.first} is doing` },
})

/** Where a step opens. Exercises are part of the visit, so they open in it. */
export function stepHref(j: Journey, id: StepId, view: JourneyView | null | undefined) {
  if (id === 'see') return tourPath(j)
  if (id === 'solve') return solvePath(j)
  const visit = view?.attemptId
  if (!visit) return simPath(j.sim)
  if (id === 'follow') return `${attemptPath(j.sim, visit)}&followup=1`
  return attemptPath(j.sim, visit)
}
