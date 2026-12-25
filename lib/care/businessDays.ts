/**
 * Business days (Monday to Friday, Lagos time) between two moments, for the partnerships review
 * promise (REVIEW_BUSINESS_DAYS). Public holidays aren't counted yet. Pure, so the admin page and
 * tests share it.
 */
const LAGOS_OFFSET_MS = 60 * 60 * 1000; // West Africa Time, UTC+1, no daylight saving
const DAY = 24 * 60 * 60 * 1000;

function lagosDayNumber(ms: number): number {
  return Math.floor((ms + LAGOS_OFFSET_MS) / DAY);
}

/** Whole business days from `from` to `to` (0 on the same day; weekends never count). */
export function businessDaysBetween(from: number, to: number): number {
  if (to <= from) return 0;
  const start = lagosDayNumber(from);
  const end = lagosDayNumber(to);
  let count = 0;
  for (let d = start + 1; d <= end; d++) {
    const weekday = new Date(d * DAY).getUTCDay(); // 0 Sunday … 6 Saturday
    if (weekday !== 0 && weekday !== 6) count++;
  }
  return count;
}

export type SlaState = "ok" | "due_soon" | "overdue";

/** Where an application stands against the review promise: due soon on the last day, then overdue. */
export function reviewSla(createdAt: number, now: number, slaDays: number): { age: number; state: SlaState } {
  const age = businessDaysBetween(createdAt, now);
  return { age, state: age > slaDays ? "overdue" : age >= slaDays ? "due_soon" : "ok" };
}

export type DeadlineAlertsSent = { dueSoonAt?: number; overdueAt?: number };

/**
 * The deadline alert an open application needs now, if any (careAdmin.alertReviewDeadlinesInternal):
 * "due_soon" once on its last business day, "overdue" once after. An application found already
 * overdue gets only the overdue alert.
 */
export function reviewAlertToSend(createdAt: number, now: number, slaDays: number, sent: DeadlineAlertsSent | undefined): "due_soon" | "overdue" | null {
  const { state } = reviewSla(createdAt, now, slaDays);
  if (state === "overdue") return sent?.overdueAt ? null : "overdue";
  if (state === "due_soon") return sent?.dueSoonAt || sent?.overdueAt ? null : "due_soon";
  return null;
}
