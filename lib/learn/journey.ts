/**
 * A journey: one patient from the injured part to their recovery. It joins what's already there:
 * a short tour of the 3D body, Solve (bodyCases.ts), the talking simulation (history, explaining,
 * exercises, note) and its follow-up week. `id` is the Solve patient's id; progress is read from
 * each of those by convex/learnJourney.ts, so nothing is scored twice.
 *
 * DRAFT CONTENT like the patients: students see it once the area's patients are open and the
 * simulation is published.
 */
import type { AnatomyArea } from './anatomy'

export type TourStop = { parts: string[]; title: string; text: string }
export type Journey = {
  id: string
  area: AnatomyArea
  /** content/sim-cases slug: the same patient */
  sim: string
  first: string
  title: string
  line: string
  cover: string
  coverAlt: string
  tour: TourStop[]
}

export const JOURNEYS: Journey[] = [
  {
    id: 'ankle-sprain',
    area: 'leg',
    sim: 'ankle-sprain-after-football',
    first: 'Tunde',
    title: 'Get Tunde back to football',
    line: 'He rolled his ankle in yesterday’s match. The final is in three weeks.',
    cover: '/sims/ankle-sprain-after-football/v1/scene/couch-2d.webp',
    coverAlt: 'Tunde sits on the treatment couch in his football kit, his left ankle swollen and bruised.',
    tour: [
      { parts: ['talus', 'fibula', 'tibia'], title: 'This is the ankle', text: 'The talus sits between the two leg bones like a block in a fork. Tunde hurt his left. This is a right ankle, so picture it in a mirror.' },
      { parts: ['atfl'], title: 'The ligament that gives first', text: 'The ATFL is tight when the foot points down and rolls in. Landing on someone’s foot does exactly that.' },
      { parts: ['cfl'], title: 'The next one to go', text: 'In a worse sprain the CFL is hurt as well. It holds the heel bone to the outer ankle.' },
      { parts: ['fibula', 'metatarsal-5', 'navicular', 'tibia'], title: 'The bones to rule out', text: 'A fracture can look like a sprain. You’ll press the back edge and tip of both ankle bones, the navicular and the base of the fifth metatarsal.' },
      { parts: ['fibularis-longus', 'fibularis-brevis'], title: 'The muscles that guard it', text: 'These pull the foot outwards and help catch it as it rolls. That’s why strength and balance exercises matter so much after a sprain.' },
    ],
  },
]
export const journeyById = (id: string | null | undefined) => JOURNEYS.find((j) => j.id === id) ?? null
export const journeyForSim = (slug: string) => JOURNEYS.find((j) => j.sim === slug) ?? null
export const tourKey = (id: string) => `tour:${id}`

export type StepId = 'see' | 'solve' | 'talk' | 'treat' | 'follow'
export const JOURNEY_STEPS: StepId[] = ['see', 'solve', 'talk', 'treat', 'follow']
/** What's been done, from each part's own record. */
export type JourneyDone = {
  toured: boolean
  solved: boolean
  /** The visit's stage: null before it starts */
  stage: 'history' | 'case' | 'explain' | 'programme' | 'outcomes' | 'note' | 'done' | null
  followed: boolean
}

/** Each step's state. Only one is next; a step done out of order still counts. */
export function journeySteps(d: JourneyDone): { id: StepId; done: boolean; next: boolean }[] {
  const past = (...stages: JourneyDone['stage'][]) => stages.includes(d.stage)
  const done: Record<StepId, boolean> = {
    see: d.toured,
    solve: d.solved,
    talk: past('programme', 'outcomes', 'note', 'done'),
    treat: past('done'),
    follow: d.followed,
  }
  const next = JOURNEY_STEPS.find((id) => !done[id])
  return JOURNEY_STEPS.map((id) => ({ id, done: done[id], next: id === next }))
}

export const SKILL_WORDS: Record<string, { name: string; practise: string; step: StepId }> = {
  history: { name: 'Taking the history', practise: 'Ask about his past sprains, his goals and what worries him.', step: 'talk' },
  safety: { name: 'Keeping him safe', practise: 'Check what could be serious before you treat.', step: 'solve' },
  reasoning: { name: 'Working out the problem', practise: 'Choose the test that tells two problems apart.', step: 'solve' },
  communication: { name: 'Talking and explaining', practise: 'Use plain words, and ask him to say the plan back.', step: 'talk' },
  exercise: { name: 'Choosing exercises', practise: 'Match each exercise to what he can do today.', step: 'talk' },
  outcomes: { name: 'Measuring progress', practise: 'Pick a measure built on what he wants to get back to.', step: 'talk' },
  documentation: { name: 'Writing the note', practise: 'Write only what you asked, found and planned.', step: 'talk' },
}
/** The two strongest skills (70% or more) and the two weakest (under 70%). */
export function strongAndWeak(skills: Record<string, number | undefined>) {
  const all = Object.entries(skills).filter((s): s is [string, number] => typeof s[1] === 'number' && s[0] in SKILL_WORDS).sort((a, b) => b[1] - a[1])
  return { strong: all.filter(([, n]) => n >= 70).slice(0, 2), weak: all.filter(([, n]) => n < 70).slice(-2).reverse() }
}
