import { makeFunctionReference, type PaginationOptions, type PaginationResult } from 'convex/server'
import type { Rule, ScreeningQuestion } from '@/lib/wellbeing/screening'

export type { Rule, ScreeningQuestion }

/**
 * Admin › Joy Wellbeing (convex/wellbeing.ts, convex/wellbeingAdmin.ts). String refs: the generated
 * api is at TypeScript's depth limit (TS2589), so the types here mirror the Convex code by hand.
 */

export type Mode = 'off' | 'test' | 'live'
export type ProfileStatus = 'invited' | 'onboarding' | 'active' | 'paused' | 'paused_care' | 'opted_out'
export type Audience = 'direct_patient' | 'prospect' | 'clinic' | 'independent'
export type SendStatus = 'queued' | 'handed' | 'sent' | 'delivered' | 'read' | 'failed' | 'skipped' | 'cancelled'
export type LibraryStatus = 'draft' | 'approved' | 'retired'
export type ContentKind = 'text' | 'image' | 'video' | 'audio'
export type MediaKind = Exclude<ContentKind, 'text'>
export type ProgrammeKind = 'programme' | 'challenge'
export type EnrolmentStatus = 'active' | 'paused' | 'stopped' | 'completed' | 'referred'
export type CampaignStatus = 'draft' | 'scheduled' | 'running' | 'paused' | 'done'

// ── Overview and people ─────────────────────────────────────────────────────

export type Overview = {
  mode: Mode
  testPhones: number
  profiles: Record<string, number>
  last30: {
    queued: number
    sent: number
    delivered: number
    read: number
    failed: number
    skipped: number
    free: number
    paid: number
    replied: number
    conversions: number
    costUsd: number
  }
  programmes: { active: number; completed: number }
  budgetUsd: number
}

export type PersonRow = {
  id: string
  userId: string
  rhId: string | null
  /** null when the person is masked (a clinic or physio now looks after them) */
  name: string | null
  status: ProfileStatus
  statusReason: string | null
  audience: Audience
  city: string | null
  supportTypes: string[]
  frequency: string | null
  lastSentAt: number | null
  lastInboundAt: number | null
  consentAt: number | null
  createdAt: number
}

export type PersonProfile = {
  status: ProfileStatus
  statusReason: string | null
  // Present only when not masked
  consent_at?: number | null
  paused_until?: number | null
  city?: string | null
  country?: string | null
  has_location?: boolean
  occupation?: string | null
  day_pattern?: string | null
  work_setting?: string | null
  activity_level?: string | null
  goals?: string[]
  support_types?: string[]
  frequency?: string | null
  send_time?: string | null
  audience?: Audience
  source?: string | null
  holdout?: boolean
}

export type PersonSend = {
  id: string
  kind: string
  status: SendStatus
  path: string | null
  skipReason: string | null
  text: string | null
  queuedAt: number
  sentAt: number | null
  readAt: number | null
  costUsd: number | null
  replied: boolean
}

export type PersonDetail = {
  id: string
  rhId: string | null
  name: string | null
  masked: boolean
  profile: PersonProfile
  sends: PersonSend[]
  enrolments: { id: string; programmeId: string; status: EnrolmentStatus; day: number; startedAt: number }[]
}

// ── Settings (convex/helpers/wellbeingRules.ts) ─────────────────────────────

export type RateCard = Record<string, { marketing: number; utility: number; service: number }>

export type WellbeingSettings = {
  mode: Mode
  testPhones: string[]
  maxPaidPerWeek: number
  maxPerWeek: number
  monthlyBudgetUsd: number
  quietStart: string
  quietEnd: string
  holdoutPct: number
  templates: { tip: string; alert: string; invite: string; reengage: string }
  templateLanguage: string
  rateCard: RateCard
  weather: { heatIndexAlertC: number; rainMmAlert: number; aqiAlert: number }
  autoPauseOnQuality: boolean
  inviteSentAt?: number
}

export type SaveSettingsArgs = Omit<WellbeingSettings, 'inviteSentAt'>

/** The one-time invite to people already chatting with Joy */
export type InvitePreview = {
  /** Joy users looked at (the first 2,000) */
  looked: number
  eligible: number
  /** Eligible and let in by the current mode (Test: listed numbers only) */
  allowedNow: number
  mode: Mode
  sentAt: number | null
  template: string
}

// ── Library ─────────────────────────────────────────────────────────────────

export type ContentButton = { action: string; title: string; reply?: string }

export type ContentRow = {
  id: string
  title: string
  kind: ContentKind
  topic: string
  body: string
  tags: string[]
  contraindications: string[]
  buttons: ContentButton[]
  mediaKey: string | null
  mediaMime: string | null
  status: LibraryStatus
  version: number
  live: boolean
  signedOffByName: string | null
  signedOffAt: number | null
  seedKey: string | null
  updatedAt: number
}

export type SaveContentArgs = {
  id?: string
  title: string
  kind: ContentKind
  body: string
  topic: string
  tags?: string[]
  contraindications?: string[]
  buttons?: ContentButton[]
  mediaKey?: string
  mediaMime?: string
}

export type ProgrammeRow = {
  id: string
  title: string
  kind: ProgrammeKind
  summary: string
  days: { day: number; contentId: string; note: string | null; title: string; live: boolean }[]
  screeningFormId: string | null
  tags: string[]
  contraindications: string[]
  startsAt: number | null
  status: LibraryStatus
  version: number
  live: boolean
  signedOffByName: string | null
  enrolled: { active: number; completed: number; stopped: number; total: number }
}

export type SaveProgrammeArgs = {
  id?: string
  title: string
  kind: ProgrammeKind
  summary: string
  days: { day: number; contentId: string; note?: string }[]
  screeningFormId?: string
  tags?: string[]
  contraindications?: string[]
  startsAt?: number
}

/** Screening questions: lib/wellbeing/screening.ts (the rules the server applies) */
export type ScreeningAnswer = ScreeningQuestion['answers'][number]

export type ScreeningFormRow = {
  id: string
  name: string
  questions: ScreeningQuestion[]
  status: LibraryStatus
  version: number
  live: boolean
  signedOffByName: string | null
  updatedAt: number
}

// ── Segments and campaigns (rules as convex/wellbeingAdmin.ts rulesValidator takes them) ──

export type SegmentRules = {
  audience?: string[]
  cities?: string[]
  states?: string[]
  countries?: string[]
  dayPattern?: string[]
  workSetting?: string[]
  activityLevel?: string[]
  goals?: string[]
  supportTypes?: string[]
}

export type SegmentRow = { id: string; name: string; rules: SegmentRules & { status?: string[] }; updatedAt: number; count: number }

export type CampaignRow = {
  id: string
  name: string
  text: string
  status: CampaignStatus
  segmentId: string | null
  segmentName: string | null
  contentId: string | null
  startAt: number | null
  endAt: number | null
  approved: boolean
  updatedAt: number
  stats: { queued: number; sent: number; read: number; replied: number; failed: number; skipped: number; costUsd: number }
}

export type SaveCampaignArgs = {
  id?: string
  name: string
  text: string
  segmentId?: string
  contentId?: string
  startAt?: number
  endAt?: number
}

type Ok = { ok: boolean }
type Empty = Record<string, never>

export const wellbeingRefs = {
  // convex/wellbeing.ts
  adminOverview: makeFunctionReference<'query', Empty, Overview>('wellbeing:adminOverview'),
  adminUsers: makeFunctionReference<'query', { status?: string; paginationOpts: PaginationOptions }, PaginationResult<PersonRow>>(
    'wellbeing:adminUsers'
  ),
  adminUser: makeFunctionReference<'query', { profileId: string }, PersonDetail | null>('wellbeing:adminUser'),
  adminSetUserStatus: makeFunctionReference<'mutation', { profileId: string; action: 'pause' | 'resume' }, Ok>('wellbeing:adminSetUserStatus'),
  adminSettings: makeFunctionReference<'query', Empty, { settings: WellbeingSettings; defaults: WellbeingSettings; consentVersion: string }>(
    'wellbeing:adminSettings'
  ),
  adminSaveSettings: makeFunctionReference<'mutation', SaveSettingsArgs, Ok>('wellbeing:adminSaveSettings'),
  adminInvitePreview: makeFunctionReference<'query', Empty, InvitePreview>('wellbeing:adminInvitePreview'),
  adminSendInvites: makeFunctionReference<'mutation', Empty, { ok: boolean; mode: Mode }>('wellbeing:adminSendInvites'),

  // convex/wellbeingAdmin.ts: content
  listContent: makeFunctionReference<'query', Empty, ContentRow[]>('wellbeingAdmin:listContent'),
  saveContent: makeFunctionReference<'mutation', SaveContentArgs, { id: string }>('wellbeingAdmin:saveContent'),
  signOffContent: makeFunctionReference<'mutation', { id: string; signed: boolean }, Ok>('wellbeingAdmin:signOffContent'),
  setContentRetired: makeFunctionReference<'mutation', { id: string; retired: boolean }, Ok>('wellbeingAdmin:setContentRetired'),
  addStarterDrafts: makeFunctionReference<'mutation', Empty, { added: number }>('wellbeingAdmin:addStarterDrafts'),
  mediaUploadUrl: makeFunctionReference<'mutation', { kind: MediaKind; mime: string; size: number; fileName: string }, { key: string; url: string }>(
    'wellbeingAdmin:mediaUploadUrl'
  ),
  mediaPreviewUrl: makeFunctionReference<'query', { key: string }, string | null>('wellbeingAdmin:mediaPreviewUrl'),

  // programmes and challenges
  listProgrammes: makeFunctionReference<'query', Empty, ProgrammeRow[]>('wellbeingAdmin:listProgrammes'),
  saveProgramme: makeFunctionReference<'mutation', SaveProgrammeArgs, { id: string }>('wellbeingAdmin:saveProgramme'),
  signOffProgramme: makeFunctionReference<'mutation', { id: string; signed: boolean }, Ok>('wellbeingAdmin:signOffProgramme'),
  setProgrammeRetired: makeFunctionReference<'mutation', { id: string; retired: boolean }, Ok>('wellbeingAdmin:setProgrammeRetired'),

  // screening questions
  listScreeningForms: makeFunctionReference<'query', Empty, ScreeningFormRow[]>('wellbeingAdmin:listScreeningForms'),
  saveScreeningForm: makeFunctionReference<'mutation', { id?: string; name: string; questions: ScreeningQuestion[] }, { id: string }>(
    'wellbeingAdmin:saveScreeningForm'
  ),
  signOffScreeningForm: makeFunctionReference<'mutation', { id: string; signed: boolean }, Ok>('wellbeingAdmin:signOffScreeningForm'),

  // segments
  listSegments: makeFunctionReference<'query', Empty, SegmentRow[]>('wellbeingAdmin:listSegments'),
  countSegment: makeFunctionReference<'query', { rules: SegmentRules }, { count: number; active: number }>('wellbeingAdmin:countSegment'),
  saveSegment: makeFunctionReference<'mutation', { id?: string; name: string; rules: SegmentRules }, { id: string }>('wellbeingAdmin:saveSegment'),
  deleteSegment: makeFunctionReference<'mutation', { id: string }, Ok>('wellbeingAdmin:deleteSegment'),

  // campaigns
  listCampaigns: makeFunctionReference<'query', Empty, CampaignRow[]>('wellbeingAdmin:listCampaigns'),
  saveCampaign: makeFunctionReference<'mutation', SaveCampaignArgs, { id: string }>('wellbeingAdmin:saveCampaign'),
  approveCampaign: makeFunctionReference<'mutation', { id: string }, Ok>('wellbeingAdmin:approveCampaign'),
  setCampaignStatus: makeFunctionReference<'mutation', { id: string; status: 'running' | 'paused' | 'done' }, Ok>('wellbeingAdmin:setCampaignStatus'),
  campaignAudience: makeFunctionReference<'query', { segmentId?: string }, { count: number; sample: string[]; mode: Mode }>(
    'wellbeingAdmin:campaignAudience'
  ),
  sendTest: makeFunctionReference<'mutation', { campaignId?: string; contentId?: string }, { queued: number }>('wellbeingAdmin:sendTest'),
}
