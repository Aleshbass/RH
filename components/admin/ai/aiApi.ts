import { makeFunctionReference } from 'convex/server'
import type { AiArea, AiFeature } from '@/convex/helpers/aiFeatures'
import { AI_AREAS, AI_FEATURES, isAiFeature } from '@/convex/helpers/aiFeatures'
import type { Forecast } from '@/convex/helpers/aiForecast'

/** Plain references: the generated `api` type is at TypeScript's depth limit (TS2589). */

export type Counters = {
  calls: number
  failed: number
  inputTokens: number
  outputTokens: number
  characters: number
  seconds: number
  searches: number
  costUsd: number
  unpriced: number
}
export type DailyRow = Counters & { day: string; feature: string; provider: string; model: string; kind: string }
export type Overview = { from: string; to: string; firstDay: string | null; nairaPerUsd: number | null; capped: boolean; rows: DailyRow[] }
export type Person = {
  person: string
  name: string
  kind: 'system' | 'visitor' | 'user'
  role: string | null
  /** A made-up account for demos, films and testing */
  demo: boolean
  rehabifyId: string | null
  userId: string | null
  lastAt: number
  activeDays: number
  total: Counters
  features: (Counters & { feature: string })[]
}
/** `count` and `costUsd` are real people only; demo accounts are in `demo` (and flagged in the list) */
export type People = { people: Person[]; count: number; costUsd: number; demo: { count: number; costUsd: number }; capped: boolean }
export type Balance = {
  provider: string
  label: string
  configured: boolean
  source: 'provider' | 'entered' | null
  canEnter: boolean
  unit: 'usd' | 'credits' | null
  left: number | null
  limit: number | null
  plan: string | null
  resetsAt: number | null
  checkedAt: number | null
  error: string | null
  outOfCreditAt: number | null
  history: { day: string; left: number }[]
  forecast: Forecast
}
export type Balances = {
  providers: Balance[]
  contacts: { provider: string; ok: boolean; resetDate: string | null; checkedAt: number; pools: { name: string; left: number; limit: number }[] }[]
}

export const overviewRef = makeFunctionReference<'query', { days: number }, Overview>('aiUsage:adminOverview')
export const peopleRef = makeFunctionReference<'query', { days: number; area?: string }, People>('aiUsage:adminPeople')
export const balancesRef = makeFunctionReference<'query', Record<string, never>, Balances>('aiUsage:adminBalances')
export const setCreditRef = makeFunctionReference<'mutation', { provider: string; usd: number | null }, null>('aiUsage:adminSetCredit')
export const refreshRef = makeFunctionReference<'action', Record<string, never>, null>('aiUsage:adminRefreshBalances')

// ── What the page measures ───────────────────────────────────────────────────

export type Measure = 'cost' | 'tokens' | 'calls'
export const MEASURES: { value: Measure; label: string }[] = [
  { value: 'cost', label: 'Cost' },
  { value: 'tokens', label: 'Tokens' },
  { value: 'calls', label: 'Calls' },
]
export const amountOf = (c: Counters, m: Measure) => (m === 'cost' ? c.costUsd : m === 'tokens' ? c.inputTokens + c.outputTokens : c.calls)

export const usd = (n: number) => (n === 0 ? '$0' : n < 0.01 ? '<$0.01' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
export const whole = (n: number) => Math.round(n).toLocaleString('en-GB')
export const compact = (n: number) => (n < 10_000 ? whole(n) : new Intl.NumberFormat('en-GB', { notation: 'compact', maximumFractionDigits: 1 }).format(n))
export const show = (n: number, m: Measure) => (m === 'cost' ? usd(n) : compact(n))
export const share = (n: number, total: number) => {
  if (total <= 0) return '0%'
  const p = (n / total) * 100
  return p > 0 && p < 1 ? '<1%' : `${Math.round(p)}%`
}

export const areaOf = (feature: string): AiArea => (isAiFeature(feature) ? AI_FEATURES[feature as AiFeature].area : 'content')
export const featureLabel = (feature: string) => (isAiFeature(feature) ? AI_FEATURES[feature as AiFeature].label : feature)

/**
 * One colour per area, always the same one: burnt orange, blue, amber, violet, green, pink. The order
 * was checked so that neighbours in a stack stay easy to tell apart, colour-blind people included, on
 * the light and the dark card (values in AiCharts' <style>). No teal (owner).
 */
export const areaColor = (area: AiArea) => `var(--ai-${AI_AREAS.findIndex((a) => a.key === area) + 1})`

export const dayMs = (day: string) => Date.parse(`${day}T12:00:00Z`)
export const shortDay = (day: string) => new Date(dayMs(day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
export const longDate = (ms: number) => new Date(ms).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })
