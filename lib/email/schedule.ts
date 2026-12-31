/**
 * When a scheduled campaign goes out (Admin › Email campaigns › Drafts & scheduled). Pure date
 * maths shared by the composer and convex/marketing.ts: the admin picks a date and time in a time
 * zone, once or repeating, and every repeat keeps that wall-clock time through clock changes.
 */
import { LAGOS_TIME_ZONE, formatLagos, zonedDateKey, zonedDateTimeToUtc, zonedTimeKey } from "../../convex/helpers/lagosTime";

export const REPEATS = ["weekly", "two_weeks", "monthly"] as const;
export type Repeat = (typeof REPEATS)[number];
export const REPEAT_LABEL: Record<Repeat, string> = { weekly: "Every week", two_weeks: "Every 2 weeks", monthly: "Every month" };

export type SendPlan = {
  /** "YYYY-MM-DD" and "HH:MM" on the clock in `timeZone`; the first send when repeating */
  date: string;
  time: string;
  timeZone: string;
  repeat?: Repeat;
  /** Last day it may repeat on ("YYYY-MM-DD"); no end when missing */
  until?: string;
};

export const SEND_ZONES: { timeZone: string; label: string }[] = [
  { timeZone: LAGOS_TIME_ZONE, label: "Lagos" },
  { timeZone: "Africa/Accra", label: "Accra" },
  { timeZone: "Africa/Johannesburg", label: "Johannesburg" },
  { timeZone: "Africa/Nairobi", label: "Nairobi" },
  { timeZone: "Europe/London", label: "London" },
  { timeZone: "Asia/Dubai", label: "Dubai" },
  { timeZone: "America/New_York", label: "New York, Toronto" },
  { timeZone: "America/Chicago", label: "Chicago, Houston" },
  { timeZone: "America/Los_Angeles", label: "Los Angeles, Vancouver" },
];

export const zoneLabel = (timeZone: string) =>
  SEND_ZONES.find((z) => z.timeZone === timeZone)?.label ?? timeZone.split("/").pop()!.replace(/_/g, " ");

const MINUTE = 60_000;
const YEAR = 366 * 24 * 60 * MINUTE;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const realDate = (date: string) => DATE_RE.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && addDays(date, 0) === date;

function knownZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** The date of the nth send (0 = the first). Monthly keeps the day, or the month's last day when it's shorter. */
export function nthDate(date: string, repeat: Repeat, n: number): string {
  if (repeat !== "monthly") return addDays(date, n * (repeat === "weekly" ? 7 : 14));
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** The first send after `after` (UTC ms), or null when the plan is finished. Missed repeats are skipped, never sent in a burst. */
export function nextSendAt(plan: SendPlan, after: number): number | null {
  const first = zonedDateTimeToUtc(plan.date, plan.time, plan.timeZone);
  if (first > after) return first;
  if (!plan.repeat) return null;
  for (let n = 1; n < 2000; n++) {
    const date = nthDate(plan.date, plan.repeat, n);
    if (plan.until && date > plan.until) return null;
    const at = zonedDateTimeToUtc(date, plan.time, plan.timeZone);
    if (at > after) return at;
  }
  return null;
}

/** What's wrong with a plan, in words for the admin, or null when it can be scheduled. */
export function planProblem(plan: SendPlan, now: number): string | null {
  if (!realDate(plan.date) || !TIME_RE.test(plan.time)) return "Choose a date and a time.";
  if (!knownZone(plan.timeZone)) return "Choose a time zone from the list.";
  const at = zonedDateTimeToUtc(plan.date, plan.time, plan.timeZone);
  if (at < now + MINUTE) return "That time has passed. Choose a later one.";
  if (at > now + YEAR) return "Choose a date within the next year.";
  if (plan.repeat && plan.until) {
    if (!realDate(plan.until)) return "Choose the last day it can repeat, or leave it empty.";
    if (plan.until < plan.date) return "The last day must be after the first send.";
  }
  return null;
}

/** One-tap times: this evening, tomorrow, and next Monday, in the zone. Times already gone are left out. */
export function quickTimes(now: number, timeZone: string): { label: string; date: string; time: string }[] {
  const today = zonedDateKey(now, timeZone);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
  const toMonday = (8 - weekday) % 7 || 7;
  const tomorrow = addDays(today, 1);
  return [
    { label: "This evening, 6 PM", date: today, time: "18:00" },
    { label: "Tomorrow, 9 AM", date: tomorrow, time: "09:00" },
    { label: "Tomorrow, 1 PM", date: tomorrow, time: "13:00" },
    // On a Sunday, tomorrow is that Monday already
    ...(toMonday > 1 ? [{ label: "Monday, 9 AM", date: addDays(today, toMonday), time: "09:00" }] : []),
  ].filter((q) => zonedDateTimeToUtc(q.date, q.time, timeZone) > now + 5 * MINUTE);
}

/** "Mon, 4 Jan 2027 at 9:00 AM" in the zone. */
export function sendTimeText(at: number, timeZone: string): string {
  const day = formatLagos(at, { weekday: "short", day: "numeric", month: "short", year: "numeric" }, "en-GB", timeZone);
  return `${day} at ${formatLagos(at, { hour: "numeric", minute: "2-digit", hour12: true }, "en-US", timeZone)}`;
}

/** The email would land at night in Lagos, where most people are (9 PM to 7 AM). */
export function lateInLagos(at: number): boolean {
  const time = zonedTimeKey(at, LAGOS_TIME_ZONE);
  return time >= "21:00" || time < "07:00";
}
