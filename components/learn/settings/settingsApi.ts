/** Learn's settings window: its Convex functions, its sections, and how any page opens it. */
import { makeFunctionReference } from 'convex/server'
import type { mine } from '@/convex/learnSettings'
import type { QueryResult } from '@/lib/convexUntyped'
import type { LearnGoal } from '@/lib/learn/start'

/** When settings went live (the "New" tag shows for 72 hours) */
export const SETTINGS_SINCE = '2027-01-01T20:00:00Z'

export const SECTIONS = ['account', 'preferences', 'plan', 'usage', 'notes', 'data'] as const
export type Section = (typeof SECTIONS)[number]
export const isSection = (value: string | null): value is Section => (SECTIONS as readonly string[]).includes(value ?? '')

export const settingsApi = {
  mine: makeFunctionReference<'query', Record<string, never>, QueryResult<typeof mine>>('learnSettings:mine'),
  saveAims: makeFunctionReference<'mutation', { goal?: LearnGoal; minutesPerDay?: number }, null>('learnSettings:saveAims'),
}

const EVENT = 'learn-settings'
/** Without a section: the list on a phone, Account on a computer. */
export const openSettings = (section?: Section) => window.dispatchEvent(new CustomEvent(EVENT, { detail: section ?? null }))
export const onOpenSettings = (run: (section: Section | null) => void) => {
  const hear = (e: Event) => run((e as CustomEvent<Section | null>).detail)
  window.addEventListener(EVENT, hear)
  return () => window.removeEventListener(EVENT, hear)
}
