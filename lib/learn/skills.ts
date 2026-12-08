/**
 * The clinical skills Rehabify Learn tracks (Dec 2026). Every exam question carries one, and the
 * talking simulations score the same ones, so the learner's skills chart on /progress puts lesson
 * checks, exams, revision and cases side by side. The ids are stored: never rename one.
 */

export const LEARN_SKILLS = [
  { id: 'history', label: 'History taking', short: 'History' },
  { id: 'safety', label: 'Red flags and safety', short: 'Safety' },
  { id: 'examination', label: 'Examination', short: 'Exam' },
  { id: 'reasoning', label: 'Clinical reasoning', short: 'Reasoning' },
  { id: 'exercise', label: 'Exercise prescription', short: 'Exercise' },
  { id: 'communication', label: 'Communication and education', short: 'Comms' },
  { id: 'documentation', label: 'Documentation', short: 'Notes' },
  { id: 'outcomes', label: 'Outcome measures and review', short: 'Outcomes' },
  { id: 'knowledge', label: 'Anatomy, conditions and evidence', short: 'Knowledge' },
] as const

export type LearnSkillId = (typeof LEARN_SKILLS)[number]['id']

const SKILL_IDS = new Set<string>(LEARN_SKILLS.map((s) => s.id))

export function isLearnSkill(value: unknown): value is LearnSkillId {
  return typeof value === 'string' && SKILL_IDS.has(value)
}

export function skillLabel(id: string): string {
  return LEARN_SKILLS.find((s) => s.id === id)?.label ?? 'General'
}
