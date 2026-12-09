/**
 * Rehabify Learn lesson player rules (Dec 2026), shared by the player (components/learn/video),
 * the admin course editor and convex/learnPlayer.ts. Pure functions only, so they're tested in
 * tests/learn-player (`npm run test:player`).
 *
 *  - Captions come from the lesson transcript (lib/learn/exams.ts segments: start second + text).
 *    Long segments (YouTube transcripts come in 10 to 30 second blocks) are cut into short lines
 *    and the segment's time is shared between them by length.
 *  - Chapters: "2:15 Palpation" lines typed by the instructor (or suggested by the AI).
 *  - Ratings: Netflix-style Not for me / I like this / Love this, with reasons after a thumbs-down.
 *  - Keyboard shortcuts, YouTube-style.
 */
// No imports: Node runs the tests on this file directly (type stripping needs no other modules)

/** Same shape as lib/learn/exams.ts TranscriptSegment: start second (-1 untimed) and the words. */
export type TranscriptSegment = { s: number; t: string }

/** "2:15" or "1:02:03" (same as formatStamp in lib/learn/exams.ts). */
export function formatStamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

function parseStamp(text: string): number | null {
  const m = text.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/)
  if (!m || Number(m[3]) > 59 || (m[1] !== undefined && Number(m[2]) > 59)) return null
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

// ─────────────────────────────────────────────────────────────────────────────
// Captions
// ─────────────────────────────────────────────────────────────────────────────

export type Cue = { start: number; end: number; text: string }

/** Longest caption line set (two short lines on a phone). */
export const CAPTION_MAX_CHARS = 84

/** Cuts text into caption chunks of at most `max` characters, at sentence ends where possible. */
export function captionChunks(text: string, max = CAPTION_MAX_CHARS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  const sentences = clean.split(/(?<=[.!?])\s+/)
  const out: string[] = []
  let current = ''
  const push = () => {
    if (current) out.push(current)
    current = ''
  }
  for (const sentence of sentences) {
    if (sentence.length > max) {
      push()
      let line = ''
      for (const word of sentence.split(' ')) {
        if (!line) line = word
        else if (line.length + 1 + word.length <= max) line += ` ${word}`
        else {
          out.push(line)
          line = word
        }
      }
      current = line
      continue
    }
    if (!current) current = sentence
    else if (current.length + 1 + sentence.length <= max) current += ` ${sentence}`
    else {
      push()
      current = sentence
    }
  }
  push()
  // A single word longer than the limit stays whole (it can wrap); nothing is dropped
  return out
}

/**
 * Timed caption cues from transcript segments. A segment shows from its start until the next one
 * starts, but no longer than it takes to read (so a short "Okay." doesn't sit through a silence).
 * Untimed segments (s < 0) give no captions.
 */
export function buildCues(segments: readonly TranscriptSegment[], durationSec = 0, max = CAPTION_MAX_CHARS): Cue[] {
  const timed = segments.filter((s) => s.s >= 0 && s.t.trim()).sort((a, b) => a.s - b.s)
  const cues: Cue[] = []
  for (let i = 0; i < timed.length; i++) {
    const seg = timed[i]
    const chunks = captionChunks(seg.t, max)
    if (chunks.length === 0) continue
    const chars = chunks.reduce((n, c) => n + c.length, 0)
    const readFor = chars / 10 + 3
    const nextStart = timed[i + 1]?.s ?? (durationSec > seg.s ? durationSec : Infinity)
    const end = Math.max(seg.s + 1, Math.min(nextStart, seg.s + readFor))
    const span = end - seg.s
    let at = seg.s
    for (const chunk of chunks) {
      const length = (span * chunk.length) / chars
      cues.push({ start: at, end: at + length, text: chunk })
      at += length
    }
  }
  return cues
}

/** The cue showing at `time`, or null (binary search; cues are in order). */
export function cueAt(cues: readonly Cue[], time: number): Cue | null {
  let lo = 0
  let hi = cues.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= time) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  if (found < 0) return null
  const cue = cues[found]
  return time < cue.end ? cue : null
}

/** Index of the transcript segment being spoken at `time` (timed transcripts), else -1. */
export function segmentAt(segments: readonly TranscriptSegment[], time: number): number {
  let found = -1
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].s < 0) continue
    if (segments[i].s <= time) found = i
    else break
  }
  return found
}

// ─────────────────────────────────────────────────────────────────────────────
// Chapters
// ─────────────────────────────────────────────────────────────────────────────

export type Chapter = { at: number; title: string }

export const MAX_CHAPTERS = 40
export const CHAPTER_TITLE_MAX = 80

/**
 * Chapters from what the instructor typed, one per line: "0:00 Introduction", "2:15 - Palpation",
 * "[1:02:03] Special tests". Returns the chapters in time order and a message for each bad line.
 */
export function parseChapters(text: string, durationSec = 0): { chapters: Chapter[]; errors: string[] } {
  const chapters: Chapter[] = []
  const errors: string[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  lines.forEach((raw, i) => {
    const line = raw.trim().replace(/^[-•*]\s*/, '')
    if (!line) return
    const m = line.match(/^\[?((?:\d+:)?\d{1,2}:\d{2})\]?\s*(?:[-–—:.)|]\s*)?(.*)$/)
    const at = m ? parseStamp(m[1]) : null
    if (!m || at === null) {
      errors.push(`Line ${i + 1}: start with a time, like 2:15 Palpation.`)
      return
    }
    const title = m[2].trim()
    if (!title) {
      errors.push(`Line ${i + 1}: add a name after the time.`)
      return
    }
    if (durationSec > 0 && at >= durationSec) {
      errors.push(`Line ${i + 1}: ${formatStamp(at)} is after the end of the video.`)
      return
    }
    chapters.push({ at, title: title.slice(0, CHAPTER_TITLE_MAX) })
  })
  chapters.sort((a, b) => a.at - b.at)
  const unique: Chapter[] = []
  for (const c of chapters) {
    if (unique.length && unique[unique.length - 1].at === c.at) {
      errors.push(`Two chapters start at ${formatStamp(c.at)}.`)
      continue
    }
    unique.push(c)
  }
  if (unique.length > MAX_CHAPTERS) errors.push(`Use ${MAX_CHAPTERS} chapters or fewer.`)
  return { chapters: unique.slice(0, MAX_CHAPTERS), errors }
}

export function formatChapters(chapters: readonly Chapter[]): string {
  return chapters.map((c) => `${formatStamp(c.at)} ${c.title}`).join('\n')
}

/** Server-side check of chapters sent by a client or the AI: sane, in order, unique, capped. */
export function cleanChapters(raw: unknown, durationSec = 0): Chapter[] {
  if (!Array.isArray(raw)) return []
  const out: Chapter[] = []
  for (const item of raw) {
    const at = Number((item as { at?: unknown })?.at)
    const title = String((item as { title?: unknown })?.title ?? '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, CHAPTER_TITLE_MAX)
    if (!Number.isFinite(at) || at < 0 || !title) continue
    if (durationSec > 0 && at >= durationSec) continue
    out.push({ at: Math.floor(at), title })
  }
  out.sort((a, b) => a.at - b.at)
  return out.filter((c, i) => i === 0 || c.at !== out[i - 1].at).slice(0, MAX_CHAPTERS)
}

/** Index of the chapter playing at `time`, or -1 before the first one. */
export function chapterAt(chapters: readonly Chapter[], time: number): number {
  let found = -1
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].at <= time) found = i
    else break
  }
  return found
}

// ─────────────────────────────────────────────────────────────────────────────
// Ratings
// ─────────────────────────────────────────────────────────────────────────────

export const LESSON_RATINGS = ['down', 'up', 'love'] as const
export type LessonRating = (typeof LESSON_RATINGS)[number]

export const RATING_LABELS: Record<LessonRating, string> = {
  down: 'Not for me',
  up: 'I like this',
  love: 'Love this!',
}

/** What can go wrong with a lesson (asked after a thumbs-down; several can be picked). */
export const RATING_REASONS = [
  { id: 'unclear', label: 'Hard to follow' },
  { id: 'av', label: 'Sound or picture problem' },
  { id: 'basic', label: 'Too basic' },
  { id: 'advanced', label: 'Too advanced' },
  { id: 'long', label: 'Too long' },
  { id: 'wrong', label: 'Something looks wrong' },
] as const
export type RatingReason = (typeof RATING_REASONS)[number]['id']

export const RATING_NOTE_MAX = 300

export function isLessonRating(value: unknown): value is LessonRating {
  return typeof value === 'string' && (LESSON_RATINGS as readonly string[]).includes(value)
}

export function cleanReasons(raw: readonly string[] | undefined): RatingReason[] {
  const known = new Set<string>(RATING_REASONS.map((r) => r.id))
  return [...new Set((raw ?? []).filter((r) => known.has(r)))] as RatingReason[]
}

export type RatingCounts = { down: number; up: number; love: number }

/** Share of ratings that were a thumbs-up or a love (0 to 100), or null with no ratings. */
export function likedPct(c: RatingCounts): number | null {
  const total = c.down + c.up + c.love
  return total ? Math.round(((c.up + c.love) / total) * 100) : null
}

// ─────────────────────────────────────────────────────────────────────────────
// Speed and keyboard
// ─────────────────────────────────────────────────────────────────────────────

export const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const

export function nextRate(current: number, dir: 1 | -1): number {
  const i = PLAYBACK_RATES.findIndex((r) => Math.abs(r - current) < 0.01)
  if (i < 0) return 1
  return PLAYBACK_RATES[Math.max(0, Math.min(PLAYBACK_RATES.length - 1, i + dir))]
}

export function formatRate(rate: number): string {
  return `${Number(rate.toFixed(2))}×`
}

export type PlayerAction =
  | { kind: 'toggle' }
  | { kind: 'skip'; by: number }
  | { kind: 'seekPct'; pct: number }
  | { kind: 'volume'; by: number }
  | { kind: 'mute' }
  | { kind: 'fullscreen' }
  | { kind: 'captions' }
  | { kind: 'rate'; dir: 1 | -1 }
  | { kind: 'help' }

/** The player action for a key press (YouTube's keys), or null for keys the player leaves alone. */
export function keyAction(e: { key: string; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }): PlayerAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (key === '>' || (e.shiftKey && key === '.')) return { kind: 'rate', dir: 1 }
  if (key === '<' || (e.shiftKey && key === ',')) return { kind: 'rate', dir: -1 }
  if (key === '?' || (e.shiftKey && key === '/')) return { kind: 'help' }
  if (e.shiftKey) return null
  switch (key) {
    case ' ':
    case 'k':
      return { kind: 'toggle' }
    case 'ArrowLeft':
      return { kind: 'skip', by: -5 }
    case 'ArrowRight':
      return { kind: 'skip', by: 5 }
    case 'j':
      return { kind: 'skip', by: -10 }
    case 'l':
      return { kind: 'skip', by: 10 }
    case 'ArrowUp':
      return { kind: 'volume', by: 0.1 }
    case 'ArrowDown':
      return { kind: 'volume', by: -0.1 }
    case 'm':
      return { kind: 'mute' }
    case 'f':
      return { kind: 'fullscreen' }
    case 'c':
      return { kind: 'captions' }
    case 'Home':
      return { kind: 'seekPct', pct: 0 }
    case 'End':
      return { kind: 'seekPct', pct: 100 }
  }
  if (/^[0-9]$/.test(key)) return { kind: 'seekPct', pct: Number(key) * 10 }
  return null
}

/** The list shown in the player's "Keyboard shortcuts" panel. */
export const SHORTCUTS: { keys: string; does: string }[] = [
  { keys: 'Space or K', does: 'Play or pause' },
  { keys: '← / →', does: 'Back or forward 5 seconds' },
  { keys: 'J / L', does: 'Back or forward 10 seconds' },
  { keys: '↑ / ↓', does: 'Volume up or down' },
  { keys: 'M', does: 'Mute' },
  { keys: 'C', does: 'Captions on or off' },
  { keys: 'F', does: 'Full screen' },
  { keys: '< / >', does: 'Slower or faster' },
  { keys: '0 to 9', does: 'Jump to 0% to 90%' },
  { keys: '?', does: 'Show these shortcuts' },
]

/** "3 minutes 12 seconds", for screen readers on the timeline. */
export function spokenTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const parts: string[] = []
  if (h) parts.push(`${h} ${h === 1 ? 'hour' : 'hours'}`)
  if (m) parts.push(`${m} ${m === 1 ? 'minute' : 'minutes'}`)
  if (r || parts.length === 0) parts.push(`${r} ${r === 1 ? 'second' : 'seconds'}`)
  return parts.join(' ')
}
