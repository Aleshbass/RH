/**
 * Free start times for one clinician on one day, for the clinic's booking form: every 30 minutes
 * on the clock inside the clinic's opening hours, where a visit of the chosen length still ends by
 * closing time and doesn't overlap one the clinician already has. Pure, so it can be tested
 * (scripts/slot-steps.test.ts).
 */

export type BusyTime = { start: number; end: number }

/** "09:30" → 570 minutes after midnight; null when it isn't a time. */
export function clockToMinutes(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 24 || minutes > 59) return null
  return hours * 60 + minutes
}

/** 570 → "09:30". */
export function minutesToClock(total: number): string {
  const hours = Math.floor(total / 60)
  const minutes = total % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** The first visit that overlaps [start, end); visits that only touch the edges don't count. */
export function overlapping(start: number, end: number, busy: BusyTime[]): BusyTime | null {
  return busy.find((b) => b.start < end && b.end > start) ?? null
}

export function freeStartsForDay({
  open,
  close,
  lengthMinutes,
  stepMinutes = 30,
  busy,
  notBefore,
  toMs,
}: {
  /** Opening and closing time that day, "HH:mm" */
  open: string
  close: string
  lengthMinutes: number
  stepMinutes?: number
  busy: BusyTime[]
  /** Starts before this moment are left out (today's past times) */
  notBefore?: number
  /** The day's clock time as a timestamp, the same way the form reads its Time box */
  toMs: (clock: string) => number
}): string[] {
  const openMin = clockToMinutes(open)
  const closeMin = clockToMinutes(close)
  if (openMin === null || closeMin === null || !(lengthMinutes > 0) || !(stepMinutes > 0)) return []
  const result: string[] = []
  // From the first step on the clock at or after opening
  for (let m = Math.ceil(openMin / stepMinutes) * stepMinutes; m + lengthMinutes <= closeMin; m += stepMinutes) {
    const clock = minutesToClock(m)
    const start = toMs(clock)
    if (!Number.isFinite(start)) continue
    if (notBefore !== undefined && start < notBefore) continue
    if (overlapping(start, start + lengthMinutes * 60_000, busy)) continue
    result.push(clock)
  }
  return result
}
