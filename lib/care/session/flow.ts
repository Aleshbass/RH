/**
 * The member's screen state during the guided check (build prompt P7), as a pure reducer so it can
 * be tested without a browser. The server decides what the next question is; this only decides
 * what the screen shows while a question's clip loads, plays, fails, or an answer is on its way.
 *
 *   new question ─▶ loading ─▶ playing ─▶ ended ─▶ question sheet open ─▶ submitting ─▶ new question
 *                     │  └──▶ blocked (big Play button)        │
 *                     └──▶ failed / timed out ─▶ text card ────┘        offline ─▶ queued ─▶ resend
 *
 * The question can always be opened early ("Show the question"), and with no clip, text-only mode
 * or a failed clip it is shown straight away (the fallback ladder).
 */

export type ClipPhase = "none" | "loading" | "playing" | "ended" | "blocked" | "failed";
export type FallbackReason = "no_clip" | "text_only" | "error" | "timeout" | null;

export type PendingAnswer = { nodeId: string; answer: string | string[] | number | boolean; clientEventId: string };

export type FlowState = {
  nodeId: string | null;
  hasClip: boolean;
  clip: ClipPhase;
  sheetOpen: boolean;
  submitting: boolean;
  /** An answer waiting for the connection to come back */
  queued: PendingAnswer | null;
  textOnly: boolean;
  fallback: FallbackReason;
};

export type FlowEvent =
  | { type: "NODE"; nodeId: string | null; hasClip: boolean }
  | { type: "CLIP_PLAYING" }
  | { type: "CLIP_ENDED" }
  | { type: "CLIP_ERROR" }
  | { type: "CLIP_TIMEOUT" }
  | { type: "PLAY_BLOCKED" }
  | { type: "QUESTION_TIME" }
  | { type: "SHOW_QUESTION" }
  | { type: "REPLAY" }
  | { type: "SUBMIT" }
  | { type: "SUBMIT_DONE" }
  | { type: "SUBMIT_FAILED" }
  | { type: "QUEUED"; pending: PendingAnswer }
  | { type: "TEXT_ONLY"; on: boolean };

export const CLIP_START_TIMEOUT_MS = 8_000;

export function initialFlow(textOnly = false): FlowState {
  return { nodeId: null, hasClip: false, clip: "none", sheetOpen: false, submitting: false, queued: null, textOnly, fallback: null };
}

function showQuestionWithoutVideo(s: FlowState, fallback: FallbackReason): FlowState {
  return { ...s, clip: s.hasClip && fallback !== "text_only" ? "failed" : "none", sheetOpen: true, fallback };
}

export function flowReducer(s: FlowState, e: FlowEvent): FlowState {
  switch (e.type) {
    case "NODE": {
      if (e.nodeId === s.nodeId) return { ...s, submitting: false, hasClip: e.hasClip };
      const base: FlowState = { ...s, nodeId: e.nodeId, hasClip: e.hasClip, submitting: false, fallback: null };
      if (!e.nodeId) return { ...base, clip: "none", sheetOpen: false };
      if (s.textOnly) return showQuestionWithoutVideo(base, "text_only");
      if (!e.hasClip) return showQuestionWithoutVideo(base, "no_clip");
      return { ...base, clip: "loading", sheetOpen: false };
    }
    case "CLIP_PLAYING":
      return s.clip === "loading" || s.clip === "blocked" || s.clip === "ended" ? { ...s, clip: "playing" } : s;
    case "CLIP_ENDED":
      return s.clip === "playing" || s.clip === "loading" ? { ...s, clip: "ended", sheetOpen: true } : s;
    case "CLIP_ERROR":
      return s.clip === "loading" || s.clip === "playing" || s.clip === "blocked" ? showQuestionWithoutVideo(s, "error") : s;
    case "CLIP_TIMEOUT":
      // Only a clip that never started; a playing clip that stalls keeps its chance
      return s.clip === "loading" ? showQuestionWithoutVideo(s, "timeout") : s;
    case "PLAY_BLOCKED":
      return s.clip === "loading" ? { ...s, clip: "blocked" } : s;
    case "QUESTION_TIME":
    case "SHOW_QUESTION":
      return s.nodeId ? { ...s, sheetOpen: true } : s;
    case "REPLAY":
      return s.hasClip && !s.textOnly ? { ...s, clip: "playing", sheetOpen: false, fallback: null } : s;
    case "SUBMIT":
      return { ...s, submitting: true };
    case "SUBMIT_DONE":
      return { ...s, submitting: false, queued: null };
    case "SUBMIT_FAILED":
      return { ...s, submitting: false };
    case "QUEUED":
      return { ...s, submitting: false, queued: e.pending };
    case "TEXT_ONLY": {
      if (e.on) return { ...showQuestionWithoutVideo({ ...s, textOnly: true }, "text_only"), clip: "none" };
      const off = { ...s, textOnly: false };
      return off.hasClip && off.nodeId ? { ...off, clip: "loading", sheetOpen: false, fallback: null } : off;
    }
  }
}

/** Whether the connection looks too slow (or the member asked to save data) to warm up clips. */
export function shouldPrefetch(opts: { saver: string; effectiveType?: string; saveData?: boolean }): boolean {
  if (opts.saver !== "standard" || opts.saveData) return false;
  return !["slow-2g", "2g"].includes(opts.effectiveType ?? "");
}

/** A random id for an answer, so a retry is recognised (letters, digits, - and _). */
export function newClientEventId(random: () => string = () => crypto.randomUUID()): string {
  return random().replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
}

/** "None of these" can't be ticked with anything else. */
export function toggleMulti(selected: string[], optionId: string, exclusiveIds: string[] = ["none"]): string[] {
  if (selected.includes(optionId)) return selected.filter((x) => x !== optionId);
  if (exclusiveIds.includes(optionId)) return [optionId];
  return [...selected.filter((x) => !exclusiveIds.includes(x)), optionId];
}
