/**
 * Rehabify Learn study tools (Dec 2026): flashcards, the exam-date plan and audio recaps. Rules
 * shared by the server (convex/learnStudy.ts) and the pages. Pure functions, no imports, so
 * `node --test` can run them (tests/learn-study).
 *
 * - Cards use the same Leitner steps as revision questions (lib/learn/exams.ts REVISION_DAYS).
 * - The plan is worked out fresh each day from what's left, so a missed day spreads itself over the
 *   days that remain instead of piling up.
 */

export const CARD_DAYS = [1, 3, 7, 16, 35] as const
const DAY_MS = 86_400_000

export type Mastery = 'new' | 'learning' | 'familiar' | 'mastered'
export const MASTERY: { id: Mastery; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'learning', label: 'Learning' },
  { id: 'familiar', label: 'Familiar' },
  { id: 'mastered', label: 'Mastered' },
]

/** Box 1 = learning, 2–3 = familiar, 4+ = mastered; no box = not seen yet. */
export function masteryOf(box: number | null | undefined): Mastery {
  if (!box) return 'new'
  if (box <= 1) return 'learning'
  return box <= 3 ? 'familiar' : 'mastered'
}

/** The next step after a card: "Knew it" moves up a box, "Still learning" goes back to the start. */
export function reviewCard(box: number | null, knew: boolean, now: number): { box: number; dueAt: number } {
  if (!knew) return { box: 1, dueAt: now + CARD_DAYS[0] * DAY_MS }
  const next = Math.min(CARD_DAYS.length, Math.max(1, box ?? 1) + 1)
  return { box: next, dueAt: now + CARD_DAYS[next - 1] * DAY_MS }
}

// ── Dates (YYYY-MM-DD, compared as calendar days) ────────────────────────────

const dayNumber = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS)
export const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(dayNumber(day)) && addDays(day, 0) === day
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from)
export function addDays(day: string, n: number): string {
  return new Date((dayNumber(day) + n) * DAY_MS).toISOString().slice(0, 10)
}

// ── The plan ─────────────────────────────────────────────────────────────────

export const PLAN_MINUTES = [15, 30, 45, 60, 90] as const
export const PLAN_MAX_DAYS = 365
export const MOCK_SIZE = 20
export const MOCK_MINUTES = 25
/** Minutes per item, used to fit a day into the time the learner has */
const COST = { newCard: 0.6, review: 0.3, question: 0.6 }

export type PlanTask =
  | { kind: 'cards'; target: number; done: number; fresh: number; minutes: number }
  | { kind: 'questions'; target: number; done: number; minutes: number }
  | { kind: 'mock'; target: 1; done: number; minutes: number }
  | { kind: 'case'; target: 1; done: number; minutes: number }

export type PlanInput = {
  today: string
  examDate: string
  startDay: string
  minutesPerDay: number
  /** What's left right now */
  unseenCards: number
  dueCards: number
  dueQuestions: number
  /** Enough approved questions for a mock exam */
  mockReady: boolean
  lastMockDay: string | null
  /** A clinical case is available */
  caseReady: boolean
  /** What the learner has already done today */
  done: { newCards: number; reviews: number; questions: number; mocks: number; cases: number }
}

/** Days at the end kept for revision only (no new cards): up to 3. */
export const revisionDays = (total: number) => Math.min(3, Math.floor(total / 4))

/** Whether a mock exam belongs on this day. */
export function mockDue(o: { today: string; examDate: string; startDay: string; lastMockDay: string | null }): boolean {
  const left = daysBetween(o.today, o.examDate)
  if (left < 1) return false
  if (o.lastMockDay === o.today) return true
  if (!o.lastMockDay) return daysBetween(o.startDay, o.today) >= 2 || left <= 3
  return daysBetween(o.lastMockDay, o.today) >= (left <= 7 ? 3 : 7)
}

/** Today's tasks. Counts what's already done today, so ticking off work never moves the target. */
export function planToday(p: PlanInput): { daysLeft: number; tasks: PlanTask[]; minutes: number; complete: boolean } {
  const daysLeft = daysBetween(p.today, p.examDate)
  if (daysLeft < 0) return { daysLeft, tasks: [], minutes: 0, complete: false }
  const tasks: PlanTask[] = []
  let budget = p.minutesPerDay

  const mock = p.mockReady && mockDue(p)
  if (mock) budget -= MOCK_MINUTES
  // A case every third day, only when the day has room for it
  const withCase = p.caseReady && !mock && daysLeft > 0 && daysBetween(p.startDay, p.today) % 3 === 1 && p.minutesPerDay >= 30
  if (withCase) budget -= 10
  budget = Math.max(6, budget)

  // Questions they've missed: up to a third of what's left
  const questionsWanted = p.dueQuestions + p.done.questions
  const questions = Math.max(p.done.questions, Math.min(questionsWanted, Math.max(5, Math.floor(budget / 3 / COST.question))))
  budget -= questions * COST.question

  // Cards due first, then new ones spread over the days left before the revision-only days
  const reviewsWanted = p.dueCards + p.done.reviews
  const reviews = Math.max(p.done.reviews, Math.min(reviewsWanted, Math.max(5, Math.floor(budget / COST.review))))
  budget -= reviews * COST.review
  const unseenAtStart = p.unseenCards + p.done.newCards
  const total = Math.max(1, daysBetween(p.startDay, p.examDate))
  const learnDays = daysLeft - revisionDays(total)
  const quota = daysLeft === 0 || learnDays <= 0 ? 0 : Math.ceil(unseenAtStart / learnDays)
  const fresh = Math.max(p.done.newCards, Math.min(quota, unseenAtStart, Math.max(0, Math.floor(budget / COST.newCard))))

  const cards = reviews + fresh
  if (cards > 0) {
    tasks.push({ kind: 'cards', target: cards, done: p.done.reviews + p.done.newCards, fresh, minutes: Math.max(1, Math.round(reviews * COST.review + fresh * COST.newCard)) })
  }
  if (questions > 0) tasks.push({ kind: 'questions', target: questions, done: p.done.questions, minutes: Math.max(1, Math.round(questions * COST.question)) })
  if (mock) tasks.push({ kind: 'mock', target: 1, done: Math.min(1, p.done.mocks), minutes: MOCK_MINUTES })
  if (withCase) tasks.push({ kind: 'case', target: 1, done: Math.min(1, p.done.cases), minutes: 10 })
  return {
    daysLeft,
    tasks,
    minutes: tasks.reduce((s, t) => s + t.minutes, 0),
    complete: tasks.length > 0 && tasks.every((t) => t.done >= t.target),
  }
}

/** Whether new cards can all be met before the exam at this pace (the page says so if not). */
export function planFits(o: { unseenCards: number; daysLeft: number; totalDays: number; minutesPerDay: number }): boolean {
  const learnDays = o.daysLeft - revisionDays(o.totalDays)
  if (o.unseenCards === 0) return true
  if (learnDays <= 0) return false
  // About half of each day is free for new cards once reviews and questions are in
  return (o.unseenCards / learnDays) * COST.newCard <= o.minutesPerDay * 0.5
}

// ── A learner's own study sets (convex/learnSets.ts) ──────────────────────────

export const OWN_SET = {
  minChars: 150,
  maxChars: 60_000,
  maxFileBytes: 8 * 1024 * 1024,
  /** Sets one learner can keep */
  keep: 40,
  setsPerDay: 5,
  filesPerDay: 15,
  /** Recording goes up in stretches of 45 seconds */
  clipSeconds: 45,
  recordMinutes: 30,
  clipsPerDay: 42,
  /** Parts made on request, or made again */
  partsPerDay: 15,
  recapsPerDay: 2,
  recapChars: 3600,
  questionsPerDay: 40,
  /** New card recordings a learner can set off; ones already made are free */
  readsPerDay: 40,
} as const

/** Where the missing words go in a fill-in-the-blanks sentence. */
export const GAP = '___'
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9.]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
/** One letter added or missing, or two swapped. Never one changed: abduction isn't adduction. */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  let j = 0
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++
  const x = a.slice(i, a.length - j)
  const y = b.slice(i, b.length - j)
  return a === b || x.length + y.length === 1 || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0])
}
/** Whether a typed blank is right: capitals, accents, "the" and one slip in a long word don't matter. Numbers must be exact. */
export function gapRight(typed: string, item: { answer: string; also: readonly string[] }): boolean {
  const said = plain(typed)
  if (!said) return false
  return [item.answer, ...item.also].some((a) => {
    const want = plain(a)
    return want === said || (want.length >= 6 && !/\d/.test(want + said) && nearly(want, said))
  })
}

/** Days studied in a row, ending today (or yesterday, while today can still be saved). */
export function streakOf(days: ReadonlySet<string>, today: string): number {
  let day = days.has(today) ? today : addDays(today, -1)
  let n = 0
  while (days.has(day)) {
    n++
    day = addDays(day, -1)
  }
  return n
}

// ── Audio recaps ─────────────────────────────────────────────────────────────

export type RecapTurn = { who: 'a' | 'b'; text: string }
export const RECAP_HOSTS = { a: 'Ada', b: 'Tobi' } as const
export const RECAP_MAX_CHARS = 6500
/** The recap audio is constant bitrate, so a turn's length comes from its size. */
export const RECAP_KBPS = 64
export const recapSeconds = (bytes: number) => (bytes * 8) / (RECAP_KBPS * 1000)

/**
 * The sound frames of one MP3, without the tag and the "Info" frame at its start. Those carry the
 * length of that one clip, so leaving them in would give the joined recording the wrong length.
 */
export function mp3Frames(bytes: Uint8Array): Uint8Array {
  let at = 0
  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    at = 10 + ((bytes[6] & 127) << 21) + ((bytes[7] & 127) << 14) + ((bytes[8] & 127) << 7) + (bytes[9] & 127)
  }
  while (at + 4 < bytes.length && !(bytes[at] === 0xff && (bytes[at + 1] & 0xe0) === 0xe0)) at++
  if (at + 4 >= bytes.length) return new Uint8Array(0)
  const head = String.fromCharCode(...bytes.subarray(at, Math.min(bytes.length, at + 48)))
  if (head.includes('Info') || head.includes('Xing')) {
    // MPEG-1 layer III: 144 × bitrate / sample rate, plus the padding byte
    const kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][bytes[at + 2] >> 4] ?? 0
    const rate = [44100, 48000, 32000][(bytes[at + 2] >> 2) & 3] ?? 44100
    at += Math.floor((144 * kbps * 1000) / rate) + ((bytes[at + 2] >> 1) & 1)
  }
  return bytes.subarray(at)
}

/** Reads a script the AI wrote or an editor changed ("Ada: ..." lines). */
export function parseRecap(text: string): RecapTurn[] {
  const out: RecapTurn[] = []
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trim()
    if (!t) continue
    const m = t.match(/^(ada|tobi)\s*:\s*(.+)$/i)
    if (m) out.push({ who: m[1].toLowerCase() === 'ada' ? 'a' : 'b', text: m[2].trim() })
    else if (out.length) out[out.length - 1].text += ` ${t}`
  }
  return out.filter((t) => t.text)
}
export const formatRecap = (turns: readonly RecapTurn[]) => turns.map((t) => `${RECAP_HOSTS[t.who]}: ${t.text}`).join('\n\n')

/** The turn being spoken at a time. */
export function turnAt(starts: readonly number[], sec: number): number {
  let i = 0
  while (i + 1 < starts.length && starts[i + 1] <= sec) i++
  return i
}
