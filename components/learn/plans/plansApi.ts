/** Learn plans: Convex references by name (TS2589), links, and the error that opens "See plans". */
import { ConvexError } from 'convex/values'
import { makeFunctionReference } from 'convex/server'
import type { adminPlans, payLink, state } from '@/convex/learnPlans'
import { errorMessage } from '@/components/partners/portal/shared'
import type { QueryResult } from '@/lib/convexUntyped'
import { NEEDS_PLAN, type PlanId } from '@/lib/learn/plans'
import { learnPath } from '../platform/learnApi'

/** When plans went live (the "New" tag shows for 72 hours) */
export const PLANS_SINCE = '2027-01-01T20:00:00Z'
export const PLANS_PATH = learnPath('/plans')
export const payPath = (code: string, plan: PlanId) => `${learnPath(`/pay/${code}`)}?plan=${plan}`

export type PlanState = QueryResult<typeof state>
export type AdminPlans = QueryResult<typeof adminPlans>
export type PayResult = { ok: true; plan: PlanId; firstName: string; byLink: boolean; endsAt: number } | { ok: false; reason: string }
export const plansApi = {
  state: makeFunctionReference<'query', Record<string, never>, PlanState>('learnPlans:state'),
  payLink: makeFunctionReference<'query', { code: string }, QueryResult<typeof payLink>>('learnPlans:payLink'),
  myPayLink: makeFunctionReference<'action', Record<string, never>, { code: string }>('learnPlans:myPayLink'),
  checkout: makeFunctionReference<'action', { plan: PlanId; code?: string; email?: string; returnOrigin?: string }, { url: string }>('learnPlans:startCheckout'),
  confirm: makeFunctionReference<'action', { reference: string }, PayResult>('learnPlans:confirm'),
  admin: makeFunctionReference<'query', Record<string, never>, AdminPlans>('learnPlans:adminPlans'),
}

const EVENT = 'learn-need-plan'
/** Opens "See plans" over whatever they were doing (PlanGate, in Learn's layout). */
export const offerPlans = (message: string) => window.dispatchEvent(new CustomEvent(EVENT, { detail: message }))
export const onOfferPlans = (run: (message: string) => void) => {
  const hear = (e: Event) => run((e as CustomEvent<string>).detail)
  window.addEventListener(EVENT, hear)
  return () => window.removeEventListener(EVENT, hear)
}
/** errorMessage, and when what's missing is a plan, the way to get one. */
export function studyError(err: unknown, fallback: string): string {
  const message = errorMessage(err, fallback)
  const data = err instanceof ConvexError ? (err.data as { code?: unknown }) : null
  if (data && typeof data === 'object' && data.code === NEEDS_PLAN) offerPlans(message)
  return message
}
