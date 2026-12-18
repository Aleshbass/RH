/**
 * What a member's browser is allowed to know about the check (build prompt P7), and how the stored
 * event log becomes the engine's event list. Pure: shared by Convex (convex/careSession.ts), the
 * session UI and tests.
 *
 * The browser gets the question text, the answer labels and the clip. Never option values, tags,
 * flags, transitions or rules: the server alone decides the next step (Context Block invariant 1).
 */
import type { Answer, EngineEvent, Mode, PathwayNode } from "../engine";

export type NodeView = {
  id: string;
  stage: PathwayNode["stage"];
  kind: PathwayNode["kind"];
  prompt: string;
  /** What Joy says (also the caption when the clip has no caption track) */
  script: string | null;
  transcript: string | null;
  options: { id: string; label: string }[];
  min: number | null;
  max: number | null;
  showQuestionAtSec: number | null;
};

export type ClipView = {
  playbackUrl: string;
  thumbnailUrl: string | null;
  durationSec: number | null;
  /** A stand-in clip outside production (shows the PLACEHOLDER CLIP ribbon) */
  placeholder: boolean;
  /** Timed captions (seconds): the phrase Joy is saying now; null = show the whole script */
  cues: { s: number; e: number; t: string }[] | null;
};

export type DecisionView = {
  level: "URGENT_MEDICAL" | "CLINICIAN" | "AUTONOMOUS";
  mode: Mode | null;
  explanation: string;
  caseRef: string | null;
  /** The member asked for a person (the check is paused until they're contacted) */
  humanRequested: boolean;
  /** "Talk to a person" answer: how and when we'll be in touch */
  contact: { channel: ContactChannel; bestTime: string | null } | null;
  plan: { weeks: number; exercises: { name: string; sets: number; reps: number | null; holdSec: number | null; perDay: number }[] } | null;
  /** The self-guided plan was made (P9): "Open my plan" opens /care/plan/<token> */
  planReady: boolean;
  /** The case's progress, for the member's status ("what happens next") */
  caseStatus: "open" | "accepted" | "contacted" | "scheduled" | "resolved" | "cancelled" | null;
  /** When to expect contact at the latest (the case's response time) */
  contactBy: number | null;
};

export type OrgBrandingView = {
  name: string;
  logoUrl: string | null;
  primaryColor: string | null;
  emergencyNumber: string | null;
  memberWhatsapp: string | null;
  memberPhone: string | null;
} | null;

export type ProgressView = { step: number; total: number; label: string };

export type CheckView = {
  started: boolean;
  status: string;
  isDemo: boolean;
  locale: string;
  /** The HMO co-brand and contacts (null for the public demo) */
  org: OrgBrandingView;
  maskedPhone: string | null;
  node: NodeView | null;
  clip: ClipView | null;
  /** The start node's clip before the check starts (so the Start tap can play it straight away) */
  firstClip: ClipView | null;
  /** Up to three likely next clips to warm up (never which answer leads where) */
  prefetch: ClipView[];
  progress: ProgressView | null;
  canUndo: boolean;
  decision: DecisionView | null;
};

export const CONTACT_CHANNELS = ["whatsapp_call", "video", "in_person", "home"] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];
export const BEST_TIMES = ["morning", "afternoon", "evening", "any"] as const;

/** Steps, not percentages: where the member is in the check. */
const STEPS: { stage: PathwayNode["stage"][]; label: string }[] = [
  { stage: ["screening"], label: "Safety questions" },
  { stage: ["assessment"], label: "About your pain" },
  { stage: ["movement"], label: "A simple movement" },
  { stage: ["result", "followup"], label: "Your result" },
];

export function progressFor(stage: PathwayNode["stage"]): ProgressView {
  const i = Math.max(0, STEPS.findIndex((s) => s.stage.includes(stage)));
  return { step: i + 1, total: STEPS.length, label: STEPS[i].label };
}

export function toNodeView(node: PathwayNode): NodeView {
  return {
    id: node.id,
    stage: node.stage,
    kind: node.kind,
    prompt: node.prompt,
    script: node.script ?? null,
    transcript: node.transcript && !node.transcript.includes("TODO_CLINICIAN") ? node.transcript : null,
    options: node.options.map((o) => ({ id: o.id, label: o.label })),
    min: node.min ?? null,
    max: node.max ?? null,
    showQuestionAtSec: node.showQuestionAtSec ?? null,
  };
}

/** A stored careEvents row, as far as the engine needs it. */
export type StoredEvent = { seq: number; type: string; nodeId?: string; payload?: unknown; at: number };

/**
 * The engine's events from the stored log. "Change my last answer" appends an answer_retracted
 * event (the log is append-only); the retracted answer is left out of the replay.
 */
export function engineEventsFrom(rows: StoredEvent[]): EngineEvent[] {
  const retracted = new Set<number>();
  for (const r of rows) {
    const seq = (r.payload as { seq?: unknown } | undefined)?.seq;
    if (r.type === "answer_retracted" && typeof seq === "number") retracted.add(seq);
  }
  const out: EngineEvent[] = [];
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    const at = new Date(r.at).toISOString();
    const p = (r.payload ?? {}) as Record<string, unknown>;
    if (r.type === "engine_started") out.push({ type: "started", at, age: typeof p.age === "number" ? p.age : null, safeMode: p.safeMode === true });
    else if (r.type === "answer" && r.nodeId && !retracted.has(r.seq)) out.push({ type: "answer", at, nodeId: r.nodeId, answer: p.answer as Answer });
    else if (r.type === "human_requested" && typeof p.mode === "string") out.push({ type: "human_requested", at, mode: p.mode as Mode });
  }
  return out;
}

/** The seq of the answer "Change my last answer" would take back, or null. */
export function lastEffectiveAnswerSeq(rows: StoredEvent[]): number | null {
  const retracted = new Set<number>();
  for (const r of rows) {
    const seq = (r.payload as { seq?: unknown } | undefined)?.seq;
    if (r.type === "answer_retracted" && typeof seq === "number") retracted.add(seq);
  }
  const answers = rows.filter((r) => r.type === "answer" && !retracted.has(r.seq)).sort((a, b) => a.seq - b.seq);
  return answers.length ? answers[answers.length - 1].seq : null;
}

/** UI telemetry the browser may send. No health data, no free text. */
export const TELEMETRY_EVENTS = [
  "clip_started",
  "clip_ended",
  "clip_error",
  "stall",
  "fallback_used",
  "play_blocked",
  "human_help_clicked",
  "urgent_shown",
  "data_saver_on",
  "text_only_on",
  "offline_queued",
] as const;
export type TelemetryEvent = (typeof TELEMETRY_EVENTS)[number];
export const TELEMETRY_REASONS = ["error", "timeout", "no_clip", "data_saver", "text_only", "network", "decode"] as const;

/** Validates one telemetry item; anything unexpected is dropped, never stored. */
export function cleanTelemetry(input: unknown): { name: TelemetryEvent; nodeId?: string; ms?: number; reason?: string } | null {
  if (!input || typeof input !== "object") return null;
  const i = input as Record<string, unknown>;
  if (!(TELEMETRY_EVENTS as readonly string[]).includes(i.name as string)) return null;
  const out: { name: TelemetryEvent; nodeId?: string; ms?: number; reason?: string } = { name: i.name as TelemetryEvent };
  if (typeof i.nodeId === "string" && /^[a-z][a-z0-9_]{0,63}$/.test(i.nodeId)) out.nodeId = i.nodeId;
  if (typeof i.ms === "number" && Number.isFinite(i.ms) && i.ms >= 0) out.ms = Math.min(Math.round(i.ms), 600_000);
  if (typeof i.reason === "string" && (TELEMETRY_REASONS as readonly string[]).includes(i.reason)) out.reason = i.reason;
  return out;
}

/** Answers the browser may send, in the engine's shape (the engine still validates them per node). */
export function cleanAnswer(input: unknown): Answer | null {
  if (typeof input === "boolean") return input;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  if (typeof input === "string") return input.length <= 64 ? input : null;
  if (Array.isArray(input) && input.length <= 30 && input.every((x) => typeof x === "string" && x.length <= 64)) return input as string[];
  return null;
}
