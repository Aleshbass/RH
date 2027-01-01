/**
 * Rehabify Learn plans (owner agreed the prices 1 Jan 2027). Paid once for a set time: nothing renews
 * by itself. AI is charged to us in dollars, so each plan carries an allowance of credits.
 *
 * 1 credit = 1 US cent of what the AI costs us. Change a price or an allowance here only, and check
 * what is left after Paystack (1.5% + ₦100) and the AI at the day's exchange rate.
 */
export const PLAN_IDS = ['pro', 'starter', 'exam'] as const
export type PlanId = (typeof PLAN_IDS)[number]
export const isPlanId = (id: unknown): id is PlanId => PLAN_IDS.includes(id as PlanId)

export type LearnPlan = {
  id: PlanId
  name: string
  priceKobo: number
  days: number
  credits: number
  /** After the price */
  per: string
  line: string
  points: string[]
}

export const LEARN_PLANS: Record<PlanId, LearnPlan> = {
  pro: {
    id: 'pro',
    name: 'Pro',
    priceKobo: 15_000_00,
    days: 30,
    credits: 500,
    per: 'for a month',
    line: 'For a whole month of lectures.',
    points: ['About 12 study sets, 6 podcasts and 80 tutor questions', 'Every patient on the 3D body'],
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    priceKobo: 3_500_00,
    days: 30,
    credits: 125,
    per: 'for a month',
    line: 'For learning on the 3D body.',
    points: ['Every patient on the 3D body', 'About 3 study sets, 2 podcasts and 14 tutor questions'],
  },
  exam: {
    id: 'exam',
    name: 'Exam pass',
    priceKobo: 5_000_00,
    days: 7,
    credits: 160,
    per: 'for 7 days',
    line: 'For the week before your exam.',
    points: ['About 5 study sets, 2 podcasts and 20 tutor questions', 'Every patient on the 3D body'],
  },
}

/** Everyone without a plan, each calendar month (Lagos). About ₦1,000 of AI at ₦1,500 to the dollar. */
export const FREE_CREDITS = 65
export const FREE_EXAMPLE = 'About 1 study set, 1 podcast and 10 tutor questions a month'

/** What each thing uses. Studying what's already made is always free. */
export const AI_CREDITS = {
  set: 12,
  /** A lesson, fill in the blanks or a written test, the first time */
  part: 5,
  podcast: 30,
  file: 6,
  /** 45 seconds of recording */
  clip: 0.5,
  ask: 2,
  mark: 1,
  /** A raised hand is answered out loud */
  hand: 6,
  /** One 3D structure or patient */
  askBody: 1,
  /** A question to a free course's lesson tutor */
  askLesson: 1,
} as const
/** A learner's own card read out, by its length */
export const readCredits = (chars: number) => Math.max(1, Math.ceil(chars * 0.008))

/** The error a screen turns into "See plans". */
export const NEEDS_PLAN = 'learn_plan_needed'

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG')}`

/** The message a student sends to whoever might pay. */
export const askMessage = (plan: LearnPlan) =>
  `Hi! Please could you pay for my Rehabify Learn ${plan.name}? It turns my physiotherapy lecture notes into flashcards, practice tests and podcasts, and a tutor answers my questions. It’s ${naira(plan.priceKobo)} ${plan.per}, paid once. You can pay safely here:`
