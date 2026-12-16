/**
 * When Joy Wellbeing next looks at someone (pure functions, tested in
 * scripts/wellbeing.test.ts). Times are the person's own local time.
 */
import { zonedDateKey, zonedDateTimeToUtc, zonedTimeKey, LAGOS_TIME_ZONE } from "../../convex/helpers/lagosTime";

export const DEFAULT_SEND_TIME = "08:00";
const DAY = 24 * 60 * 60 * 1000;

export type Frequency = "daily" | "3_week" | "weekly";

function validZone(zone: string | undefined): string {
  if (!zone) return LAGOS_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: zone });
    return zone;
  } catch {
    return LAGOS_TIME_ZONE;
  }
}

/** "08:00" clamped into the quiet-hours window [start, end). */
export function clampTime(time: string | undefined, start: string, end: string): string {
  const t = time && /^\d{2}:\d{2}$/.test(time) ? time : DEFAULT_SEND_TIME;
  if (t < start) return start;
  if (t >= end) return start;
  return t;
}

/** Day of week (0 = Sunday) of a local date key "YYYY-MM-DD". */
function weekday(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d) + days * DAY);
  return next.toISOString().slice(0, 10);
}

/** Days this frequency sends on (0 = Sunday). */
export function sendDays(frequency: string | undefined): number[] {
  if (frequency === "daily") return [0, 1, 2, 3, 4, 5, 6];
  if (frequency === "weekly") return [1]; // Monday
  return [1, 3, 5]; // 3 a week (default): Monday, Wednesday, Friday
}

/**
 * The next send moment strictly after `after`: the person's time on their next sending day.
 */
export function nextSendAt(
  profile: { timezone?: string; sendTime?: string; frequency?: string },
  quiet: { start: string; end: string },
  after: number
): number {
  const zone = validZone(profile.timezone);
  const time = clampTime(profile.sendTime, quiet.start, quiet.end);
  const days = sendDays(profile.frequency);
  const today = zonedDateKey(after, zone);
  for (let i = 0; i < 8; i++) {
    const key = addDays(today, i);
    if (!days.includes(weekday(key))) continue;
    const at = zonedDateTimeToUtc(key, time, zone);
    if (at > after) return at;
  }
  return after + DAY;
}

/** Whether `now` falls inside the person's allowed hours. */
export function inQuietWindow(now: number, timezone: string | undefined, quiet: { start: string; end: string }): boolean {
  const t = zonedTimeKey(now, validZone(timezone));
  return t >= quiet.start && t < quiet.end;
}

/** ISO-like week key (Monday start) in the person's zone, for the weekly counters. */
export function weekKey(now: number, timezone: string | undefined): string {
  const zone = validZone(timezone);
  const key = zonedDateKey(now, zone);
  const back = (weekday(key) + 6) % 7; // days since Monday
  return addDays(key, -back);
}

/** First day of the month in Lagos, for the monthly budget. */
export function monthKey(now: number): string {
  return zonedDateKey(now, LAGOS_TIME_ZONE).slice(0, 7);
}
