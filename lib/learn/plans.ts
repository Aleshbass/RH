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

export type Mix = { sets: number; podcasts: number; questions: number }

export type LearnPlan = {
  id: PlanId
  name: string
  priceKobo: number
  days: number
  credits: number
  /** After the price */
  per: string
  line: string
  /** What the credits come to, as one example mix (checked in tests/learn-study) */
  mix: Mix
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
    mix: { sets: 12, podcasts: 6, questions: 80 },
  },
  starter: {
    id: 'starter',
    name: 'Starter',
    priceKobo: 3_500_00,
    days: 30,
    credits: 125,
    per: 'for a month',
    line: 'For learning on the 3D body.',
    mix: { sets: 3, podcasts: 2, questions: 14 },
  },
  exam: {
    id: 'exam',
    name: 'Exam pass',
    priceKobo: 5_000_00,
    days: 7,
    credits: 160,
    per: 'for 7 days',
    line: 'For the week before your exam.',
    mix: { sets: 5, podcasts: 2, questions: 20 },
  },
}

/** Everyone without a plan, each calendar month (Lagos). About ₦1,000 of AI at ₦1,500 to the dollar. */
export const FREE_CREDITS = 65
export const FREE_MIX: Mix = { sets: 1, podcasts: 1, questions: 10 }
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

export const amount = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString('en-NG')}`

/** The message a student sends to whoever might pay. */
export const askMessage = (plan: LearnPlan) =>
  `Hi! Please could you pay for my Rehabify Learn ${plan.name}? It turns my physiotherapy lecture notes into flashcards, practice tests and podcasts, and a tutor answers my questions. It’s ${naira(plan.priceKobo)} ${plan.per}, paid once. You can pay safely here:`
