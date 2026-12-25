/**
 * When will an AI provider's credit run out? Used for the Admin › AI usage page and its alerts
 * (convex/aiUsage.ts). Plain arithmetic, no imports, so it is easy to check.
 */

const DAY = 24 * 60 * 60 * 1000;

export type CreditLevel = "ok" | "low" | "empty" | "unknown";
export type Forecast = {
  level: CreditLevel;
  /** How much goes each day, at the faster of the last week's and the last four weeks' pace */
  perDay: number;
  /** Days left at that pace; null when nothing is being used or the balance isn't known */
  daysLeft: number | null;
  runsOutAt: number | null;
  /** When to top up by: three days before it runs out (never in the past) */
  topUpBy: number | null;
  /** The plan refills before the credit runs out */
  renewsFirst: boolean;
  /** Dollars to add so it lasts 30 days (dollar balances only), rounded up to the next $5 */
  suggestUsd: number | null;
};

/** Warn this many days before it runs out */
export const WARN_DAYS = 7;
/** ...or when a plan has less than this share left */
const LOW_SHARE = 0.1;
const ALMOST_NOTHING_USD = 1;

/**
 * Daily use from the balances we saw: only drops count, so a top-up or a refill never hides use.
 * Needs two readings at least three days apart; else null.
 */
export function useFromReadings(readings: { at: number; left: number }[], since: number): number | null {
  const list = readings.filter((r) => r.at >= since).sort((a, b) => a.at - b.at);
  if (list.length < 2) return null;
  const span = (list[list.length - 1].at - list[0].at) / DAY;
  if (span < 3) return null;
  let used = 0;
  for (let i = 1; i < list.length; i++) used += Math.max(0, list[i - 1].left - list[i].left);
  return used / span;
}

/** Average per day over a window, or over the days since counting began when that is shorter. */
export function averagePerDay(daily: { daysAgo: number; amount: number }[], windowDays: number, countingDays: number): number {
  const days = Math.max(1, Math.min(windowDays, countingDays));
  return daily.filter((d) => d.daysAgo < days).reduce((s, d) => s + d.amount, 0) / days;
}

export function forecast(input: {
  now: number;
  left: number | null;
  limit: number | null;
  unit: "usd" | "credits" | null;
  /** Average used per day, over the last week and the last four weeks */
  week: number;
  month: number;
  resetsAt: number | null;
  /** The provider refused a call for lack of credit and none has worked since */
  refused: boolean;
}): Forecast {
  const { now, left, limit, unit, resetsAt, refused } = input;
  const perDay = Math.max(0, input.week, input.month);
  const none: Forecast = { level: "unknown", perDay, daysLeft: null, runsOutAt: null, topUpBy: null, renewsFirst: false, suggestUsd: null };
  if (refused || (left !== null && left <= 0)) {
    const suggest = unit === "usd" ? roundUp(perDay * 30) : null;
    return { ...none, level: "empty", daysLeft: 0, runsOutAt: now, topUpBy: now, suggestUsd: suggest };
  }
  if (left === null) return none;
  const daysLeft = perDay > 0 ? left / perDay : null;
  // Past a year is guesswork: "plenty" says it better
  const runsOutAt = daysLeft !== null && daysLeft <= 365 ? now + daysLeft * DAY : null;
  const renewsFirst = Boolean(resetsAt && resetsAt > now && (runsOutAt === null || resetsAt < runsOutAt));
  const soon = daysLeft !== null && daysLeft <= WARN_DAYS;
  const thin = limit !== null && limit > 0 ? left / limit < LOW_SHARE : unit === "usd" && left < ALMOST_NOTHING_USD;
  return {
    level: !renewsFirst && (soon || thin) ? "low" : "ok",
    perDay,
    daysLeft,
    runsOutAt,
    topUpBy: runsOutAt === null || renewsFirst ? null : Math.max(now, runsOutAt - 3 * DAY),
    renewsFirst,
    suggestUsd: unit === "usd" && perDay * 30 > left ? roundUp(perDay * 30 - left) : null,
  };
}

const roundUp = (usd: number) => Math.max(5, Math.ceil(usd / 5) * 5);
