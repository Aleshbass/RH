/**
 * Rehabify Learn exams (Dec 2026): the rules shared by the server (convex/learnExams.ts) and the
 * pages. Pure functions, no imports, so `node --test` can run them (tests/learn-exams).
 *
 * - A lesson check: a few approved questions from that lesson, after the learner finishes it.
 * - A final exam: questions drawn from the whole course (every lesson's bank and the final bank),
 *   multiple choice plus written case questions marked against a physio's marking guide.
 * - Revision: questions the learner got wrong come back on a Leitner schedule (1, 3, 7, 16, 35 days).
 */

export type ExamSettings = {
  /** A short check after each lesson */
  lessonChecks: boolean
  lessonCheckSize: number
  /** The course's final exam */
  finalEnabled: boolean
  /** Multiple-choice questions drawn for each final exam */
  finalSize: number
  /** Written case questions drawn for each final exam (marked by AI against the guide) */
  writtenCount: number
  passMark: number
  /** 0 = no time limit */
  timeLimitMin: number
  /** Final exam tries; a new try opens 24 hours after a failed one */
  maxAttempts: number
  /** Passing the final exam earns the course certificate */
  certificate: boolean
}

export const DEFAULT_EXAM: ExamSettings = {
  lessonChecks: true,
  lessonCheckSize: 3,
  finalEnabled: true,
  finalSize: 15,
  writtenCount: 1,
  passMark: 70,
  timeLimitMin: 30,
  maxAttempts: 3,
  certificate: true,
}

/** Settings from the course, with anything missing or out of range set to the default. */
export function examSettings(raw: Partial<ExamSettings> | null | undefined): ExamSettings {
  const s = { ...DEFAULT_EXAM, ...(raw ?? {}) }
  const int = (n: unknown, min: number, max: number, fallback: number) =>
    typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
  return {
    lessonChecks: Boolean(s.lessonChecks),
    lessonCheckSize: int(s.lessonCheckSize, 1, 10, DEFAULT_EXAM.lessonCheckSize),
    finalEnabled: Boolean(s.finalEnabled),
    finalSize: int(s.finalSize, 1, 60, DEFAULT_EXAM.finalSize),
    writtenCount: int(s.writtenCount, 0, 5, DEFAULT_EXAM.writtenCount),
    passMark: int(s.passMark, 1, 100, DEFAULT_EXAM.passMark),
    timeLimitMin: int(s.timeLimitMin, 0, 240, DEFAULT_EXAM.timeLimitMin),
    maxAttempts: int(s.maxAttempts, 1, 10, DEFAULT_EXAM.maxAttempts),
    certificate: Boolean(s.certificate),
  }
}

/** Lesson checks pass at this mark (they're practice: they can be retaken at once). */
export const LESSON_CHECK_PASS = 60
/** A failed final exam can be retried after this long */
export const RETRY_AFTER_MS = 24 * 60 * 60 * 1000
/** Extra time before a timed exam stops taking answers (slow networks) */
export const DEADLINE_GRACE_MS = 30 * 1000

// ─────────────────────────────────────────────────────────────────────────────
// Random draws (seeded, so tests and re-reads are stable)
// ─────────────────────────────────────────────────────────────────────────────

/** A small fast PRNG (mulberry32) from a 32-bit seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A seed from any string (FNV-1a). */
export function seedFrom(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * Picks `count` questions, spreading the draw across skills and lessons so one topic can't fill an
 * exam, and preferring questions this learner hasn't seen (`seen`). Returns ids in exam order.
 */
export function drawQuestions<Q extends { id: string; skill: string; group: string }>(
  pool: readonly Q[],
  count: number,
  random: () => number,
  seen: ReadonlySet<string> = new Set()
): string[] {
  if (count <= 0 || pool.length === 0) return []
  const fresh = shuffled(pool.filter((q) => !seen.has(q.id)), random)
  const old = shuffled(pool.filter((q) => seen.has(q.id)), random)
  const picked: Q[] = []
  const bySkill = new Map<string, number>()
  const byGroup = new Map<string, number>()
  // Spread: at most ceil(count / lessons) from each lesson and ceil(count / skills) per skill
  const groups = new Set(pool.map((q) => q.group)).size || 1
  const skills = new Set(pool.map((q) => q.skill)).size || 1
  const groupCap = Math.ceil(count / groups)
  const skillCap = Math.ceil(count / skills)
  const take = (list: Q[], capped: boolean) => {
    for (const q of list) {
      if (picked.length >= count) return
      if (picked.includes(q)) continue
      if (capped && ((byGroup.get(q.group) ?? 0) >= groupCap || (bySkill.get(q.skill) ?? 0) >= skillCap)) continue
      picked.push(q)
      byGroup.set(q.group, (byGroup.get(q.group) ?? 0) + 1)
      bySkill.set(q.skill, (bySkill.get(q.skill) ?? 0) + 1)
    }
  }
  // Questions they haven't seen always come before ones they have; spread within each
  take(fresh, true)
  take(fresh, false)
  take(old, true)
  take(old, false)
  return shuffled(picked, random).map((q) => q.id)
}

/** The order to show a question's options in (indices into the stored options). */
export function optionOrder(optionCount: number, random: () => number): number[] {
  return shuffled(
    Array.from({ length: optionCount }, (_, i) => i),
    random
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Marking
// ─────────────────────────────────────────────────────────────────────────────

export type MarkedItem = { marks: number; maxMarks: number }

/** A percentage from marked items (0 when there's nothing to mark). */
export function scorePct(items: readonly MarkedItem[]): number {
  const max = items.reduce((s, i) => s + i.maxMarks, 0)
  if (max <= 0) return 0
  const got = items.reduce((s, i) => s + Math.min(i.maxMarks, Math.max(0, i.marks)), 0)
  return Math.round((got / max) * 100)
}

/** Marks a written answer gets from the rubric points it met (unknown ids ignored). */
export function rubricMarks(rubric: readonly { id: string; marks: number }[], hitIds: readonly string[]): number {
  const hits = new Set(hitIds)
  return rubric.reduce((sum, r) => sum + (hits.has(r.id) ? r.marks : 0), 0)
}

export const rubricMax = (rubric: readonly { marks: number }[]) => rubric.reduce((s, r) => s + r.marks, 0)

/** Multiple choice: one mark when right. A written question: its marking guide's total. */
export function questionMax(q: { kind: 'mcq' | 'written'; rubric?: readonly { marks: number }[] | null }): number {
  return q.kind === 'written' ? Math.max(1, rubricMax(q.rubric ?? [])) : 1
}

// ─────────────────────────────────────────────────────────────────────────────
// Revision (Leitner boxes)
// ─────────────────────────────────────────────────────────────────────────────

/** Days until a question comes back, by box (1 = just got it wrong). */
export const REVISION_DAYS = [1, 3, 7, 16, 35] as const
export const MAX_BOX = REVISION_DAYS.length
const DAY_MS = 24 * 60 * 60 * 1000

/** The next box and due time after a revision answer. Right moves up a box; wrong goes back to 1. */
export function nextReview(box: number, correct: boolean, now: number): { box: number; dueAt: number; retired: boolean } {
  if (!correct) return { box: 1, dueAt: now + REVISION_DAYS[0] * DAY_MS, retired: false }
  const next = Math.min(MAX_BOX + 1, Math.max(1, box) + 1)
  // Right in the last box: learnt, so it stops coming back
  if (next > MAX_BOX) return { box: MAX_BOX, dueAt: now + 365 * DAY_MS, retired: true }
  return { box: next, dueAt: now + REVISION_DAYS[next - 1] * DAY_MS, retired: false }
}

// ─────────────────────────────────────────────────────────────────────────────
// Transcripts (for the AI tutor and question drafts)
// ─────────────────────────────────────────────────────────────────────────────

export type TranscriptSegment = { s: number; t: string }

function clock(text: string): number | null {
  const m = text.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/)
  if (!m) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4].padEnd(3, '0')) / 1000 : 0)
}

/**
 * Reads a transcript an instructor pasted or uploaded: WebVTT, SRT, lines starting with a time
 * ("01:23 text" or "[1:02:03] text"), or plain text (one segment per paragraph, no times).
 */
export function parseTranscript(raw: string): TranscriptSegment[] {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^﻿/, '').trim()
  if (!text) return []
  const out: TranscriptSegment[] = []
  const cue = /^(?:\d+\n)?((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?)\s*-->\s*(?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d{1,3})?[^\n]*\n([\s\S]*)$/
  const blocks = text.split(/\n{2,}/)
  let cues = 0
  for (const block of blocks) {
    const m = block.trim().match(cue)
    if (!m) continue
    const s = clock(m[1])
    const t = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    if (s !== null && t) {
      out.push({ s, t })
      cues++
    }
  }
  if (cues > 0) return mergeSegments(out)
  // "00:12 text", "[00:12] text", "0:12 - text"
  const timed = /^\[?((?:\d+:)?\d{1,2}:\d{2})\]?\s*[-–:]?\s*(.+)$/
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const stamped = lines.filter((l) => timed.test(l)).length
  if (stamped >= Math.max(2, lines.length * 0.5)) {
    let current: TranscriptSegment | null = null
    for (const line of lines) {
      const m = line.match(timed)
      const s = m ? clock(m[1]) : null
      if (m && s !== null) {
        if (current) out.push(current)
        current = { s, t: m[2].trim() }
      } else if (current) current.t += ` ${line}`
    }
    if (current) out.push(current)
    return mergeSegments(out)
  }
  // Plain text: paragraphs without times (s = -1)
  return text
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => ({ s: -1, t }))
}

/** Joins tiny caption cues into readable segments of about 20–40 seconds. */
export function mergeSegments(segments: readonly TranscriptSegment[], maxSec = 30, maxChars = 600): TranscriptSegment[] {
  const out: TranscriptSegment[] = []
  for (const seg of segments) {
    const last = out[out.length - 1]
    if (last && last.s >= 0 && seg.s >= 0 && seg.s - last.s < maxSec && last.t.length + seg.t.length < maxChars) {
      // Caption files often repeat the end of the previous cue
      if (!last.t.endsWith(seg.t)) last.t = `${last.t} ${seg.t}`
    } else out.push({ s: seg.s, t: seg.t })
  }
  return out
}

/** "[12:05] text" lines for a prompt (no time for untimed segments). */
export function transcriptForPrompt(segments: readonly TranscriptSegment[], maxChars = 60_000): string {
  let out = ''
  for (const seg of segments) {
    const line = `${seg.s >= 0 ? `[${formatStamp(seg.s)}] ` : ''}${seg.t}\n`
    if (out.length + line.length > maxChars) break
    out += line
  }
  return out
}

export function formatStamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

/** "12:05" or "1:02:03" back to seconds (null when it isn't a time). */
export function parseStamp(text: string): number | null {
  return clock(text)
}
