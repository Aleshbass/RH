/**
 * Turns free windows in a diary into bookable start times.
 *
 * Without a step, sessions sit back to back from each window's start (a 45-minute session gives
 * 9:00, 9:45, 10:30…): what patients and the marketplace see. With `stepMinutes`, starts sit on
 * the clock in the physio's zone (every 30 minutes: 9:00, 9:30, 10:00…), so a clinician can book
 * 11:00 whatever the length. Every start still fits whole inside its window, so booked and
 * blocked times never show.
 */
import { startOfZonedDay } from "./lagosTime";

export type FreeWindow = { start: number; end: number };
export type BookableSlot = { start: number; end: number; duration: number };

const MINUTE_MS = 60_000;

/** A usable step in minutes (5 to 120), or null when none was asked for. */
export function clampStepMinutes(stepMinutes: number | undefined | null): number | null {
  if (stepMinutes === undefined || stepMinutes === null || !Number.isFinite(stepMinutes)) return null;
  return Math.min(120, Math.max(5, Math.round(stepMinutes)));
}

export function splitIntoBookableSlots(
  windows: FreeWindow[],
  sessionDuration: number,
  stepMinutes?: number | null,
  timeZone?: string
): BookableSlot[] {
  const result: BookableSlot[] = [];
  const durationMs = sessionDuration * MINUTE_MS;
  if (!(durationMs > 0)) return result;
  const step = clampStepMinutes(stepMinutes);

  for (const window of windows) {
    if (step === null) {
      // Back to back from the window's start (unchanged behaviour)
      for (let start = window.start; start + durationMs <= window.end; start += durationMs) {
        result.push({ start, end: start + durationMs, duration: sessionDuration });
      }
      continue;
    }
    // On the clock: the first step at or after the window opens, counted from that day's midnight
    const stepMs = step * MINUTE_MS;
    const dayStart = startOfZonedDay(window.start, timeZone);
    let start = dayStart + Math.ceil((window.start - dayStart) / stepMs) * stepMs;
    for (; start + durationMs <= window.end; start += stepMs) {
      result.push({ start, end: start + durationMs, duration: sessionDuration });
    }
  }

  return result;
}
