/**
 * What happens after a self-guided check-in (selfGuided.ts): carry on, move up to the next set of
 * exercises, finish, or stop and see a physio. Pure, so scripts/self-guided.test.ts can check it.
 * The patient sees these rules on the programme page (selfGuidedData.ts STOP_RULES).
 */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEK_MS = 7 * DAY_MS;

/** Pain at or above this stops the programme (and refuses a start) */
export const STOP_PAIN = 7;
/** Pain this much above the starting score stops the programme */
export const PAIN_RISE = 2;
/** By this weekly check-in, no improvement means a physio should look */
export const NO_IMPROVEMENT_CHECK_IN = 3;
/** A weekly check-in opens this many days after the last one (or the start) */
export const CHECK_IN_OPENS_DAYS = 6;
/** No check-in for this long and the programme is paused */
export const LAPSE_DAYS = 21;
/** After a stop for pain, a new programme can start after this many days */
export const RESTART_AFTER_DAYS = 14;

export type Change = "better" | "same" | "worse";
export type Adherence = "most" | "some" | "few";

export type CheckInAnswer = { pain: number; change: Change; adherence: Adherence };

export type CheckInState = {
  /** Days since the programme started */
  daysIn: number;
  /** Current phase, 1-based */
  phase: number;
  phaseCount: number;
  /** Total weeks in the programme */
  weeks: number;
  /** Pain (0 to 10) when they started */
  baselinePain: number;
  /** Earlier weekly check-ins, oldest first */
  previous: { pain: number; change: Change }[];
};

export type CheckInDecision =
  | { action: "stop"; reason: string }
  | { action: "complete" }
  | { action: "continue"; phase: number; movedUp: boolean; held?: "adherence" | "not_better" };

/** Week number (1-based) on a given day of the programme. */
export function weekOf(daysIn: number) {
  return Math.floor(Math.max(0, daysIn) / 7) + 1;
}

/** The phase their week has reached (2-week phases). */
export function phaseDueFor(daysIn: number, phaseCount: number) {
  return Math.min(phaseCount, Math.floor(Math.max(0, daysIn) / 14) + 1);
}

/** A pain score on its own: is it a reason to stop? */
export function painStopReason(pain: number, baselinePain: number): string | null {
  if (pain >= STOP_PAIN) return `Pain ${pain}/10`;
  if (pain - baselinePain >= PAIN_RISE) return `Pain went up from ${baselinePain}/10 to ${pain}/10`;
  return null;
}

export function decideCheckIn(state: CheckInState, answer: CheckInAnswer): CheckInDecision {
  const pain = Math.round(answer.pain);
  const painReason = painStopReason(pain, state.baselinePain);
  if (painReason) return { action: "stop", reason: painReason };

  const last = state.previous[state.previous.length - 1];
  if (answer.change === "worse" && last?.change === "worse") return { action: "stop", reason: "Worse two weeks in a row" };

  const checkInNumber = state.previous.length + 1;
  // Low pain that stays low isn't a worry; pain that hasn't dropped after 3 weeks is
  if (checkInNumber >= NO_IMPROVEMENT_CHECK_IN && pain >= 3 && pain >= state.baselinePain && answer.change !== "better") {
    return { action: "stop", reason: `No better after ${checkInNumber} weeks` };
  }

  if (state.daysIn >= state.weeks * 7) return { action: "complete" };

  const due = phaseDueFor(state.daysIn, state.phaseCount);
  if (due <= state.phase) return { action: "continue", phase: state.phase, movedUp: false };
  // Harder exercises only when they're doing them and the pain isn't creeping up
  if (answer.adherence === "few") return { action: "continue", phase: state.phase, movedUp: false, held: "adherence" };
  if (answer.change === "worse" || pain > state.baselinePain) {
    return { action: "continue", phase: state.phase, movedUp: false, held: "not_better" };
  }
  return { action: "continue", phase: state.phase + 1, movedUp: true };
}

/** When the next weekly check-in opens, and whether it's open now. */
export function checkInWindow(lastAt: number, now: number) {
  const opensAt = lastAt + CHECK_IN_OPENS_DAYS * DAY_MS;
  return { opensAt, open: now >= opensAt, overdue: now >= lastAt + WEEK_MS };
}
