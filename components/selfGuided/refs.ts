import { makeFunctionReference } from 'convex/server'

/** Self-guided programmes (convex/selfGuided.ts). String refs: the generated api is too deep to type here. */

export type Change = 'better' | 'same' | 'worse'
export type Adherence = 'most' | 'some' | 'few'
export type EnrolmentStatus = 'active' | 'completed' | 'referred' | 'stopped'

export type StageView = {
  number: number
  weeks: [number, number]
  title: string
  aim: string
  tips: string[]
  exercises: { slug: string; name: string; dose: string; note: string | null }[]
}

export type ProgrammeView = {
  key: string
  title: string
  summary: string
  forWho: string[]
  weeks: number
  extraChecks: { id: string; text: string }[]
  phases: StageView[]
}

export type CheckInRow = {
  id: string
  kind: 'weekly' | 'flare' | 'refused_start'
  week: number
  pain: number
  change: Change | null
  adherence: Adherence | null
  outcome: 'continue' | 'moved_up' | 'completed' | 'referred' | 'refused'
  reason: string | null
  at: number
}

export type MyProgramme = {
  offered: ProgrammeView[]
  /** A demo account seeing drafts that aren't signed off yet */
  demoPreview?: boolean
  generalChecks: { id: string; text: string; urgent?: boolean }[]
  painGuide: { band: string; meaning: string }[]
  stopRules: string[]
  education: { title: string; body: string }[]
  stopPain: number
  current: null | {
    enrolmentId: string
    key: string
    title: string
    status: EnrolmentStatus
    phase: number
    phaseCount: number
    week: number
    weeks: number
    startedAt: number
    baselinePain: number
    latestPain: number | null
    stage: StageView | null
    nextStage: StageView | null
    checkIn: { opensAt: number; open: boolean; overdue: boolean } | null
    endedAt: number | null
    endReason: string | null
    restartFrom: number | null
    history: CheckInRow[]
  }
}

export type CheckInResult =
  | { outcome: 'referred'; reason: string }
  | { outcome: 'completed' }
  | { outcome: 'moved_up'; phase: number; title: string }
  | { outcome: 'continue'; held: 'adherence' | 'not_better' | null }

export type AdminOverview = {
  enabled: boolean
  generalChecks: { id: string; text: string; urgent?: boolean }[]
  stopRules: string[]
  painGuide: { band: string; meaning: string }[]
  education: { title: string; body: string }[]
  programmes: (Omit<ProgrammeView, 'phases'> & {
    version: string
    signOff: { byName: string; at: number; version: string; current: boolean } | null
    phases: (Omit<StageView, 'exercises'> & {
      exercises: (StageView['exercises'][number] & { inLibrary: boolean; animationApproved: boolean })[]
    })[]
  })[]
  counts: Record<EnrolmentStatus, number>
  enrolments: {
    id: string
    patientId: string
    patientName: string
    patientNumber: string | null
    programme: string
    status: EnrolmentStatus
    week: number
    phase: number
    baselinePain: number
    latestPain: number | null
    startedAt: number
    lastCheckInAt: number | null
    endedAt: number | null
    endReason: string | null
  }[]
  refused: { id: string; patientId: string; patientName: string; patientNumber: string | null; programme: string; reason: string | null; at: number }[]
}

export const selfGuidedRefs = {
  available: makeFunctionReference<'query', Record<string, never>, { on: boolean }>('selfGuided:available'),
  myProgramme: makeFunctionReference<'query', Record<string, never>, MyProgramme | null>('selfGuided:myProgramme'),
  start: makeFunctionReference<
    'mutation',
    { key: string; flags: string[]; pain: number; agreed: boolean },
    { started: true; programId: string } | { started: false; urgent: boolean; reason: string }
  >('selfGuided:start'),
  checkIn: makeFunctionReference<'mutation', { pain: number; change: Change; adherence: Adherence; note?: string }, CheckInResult>(
    'selfGuided:checkIn'
  ),
  reportFlare: makeFunctionReference<'mutation', { pain: number; note?: string }, { referred: true; reason: string } | { referred: false }>(
    'selfGuided:reportFlare'
  ),
  stop: makeFunctionReference<'mutation', { reason?: string }, { ok: boolean }>('selfGuided:stop'),
  adminOverview: makeFunctionReference<'query', Record<string, never>, AdminOverview>('selfGuided:adminOverview'),
  adminSetEnabled: makeFunctionReference<'mutation', { enabled: boolean }, { ok: boolean }>('selfGuided:adminSetEnabled'),
  adminSignOff: makeFunctionReference<'mutation', { key: string; signed: boolean }, { ok: boolean }>('selfGuided:adminSignOff'),
}
