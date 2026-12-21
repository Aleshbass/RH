/**
 * The guided check itself (Rehabify Care, build prompt P7). The member's browser shows a question,
 * sends the answer here, and gets back the next question or the outcome. The rules engine
 * (lib/care/engine) runs here, on the server, never in the browser (invariant 1).
 *
 * Only our Next.js routes call these (server secret + the member's session cookie, hashed).
 * - Every answer is an append-only careEvents row; the engine's state is rebuilt from the log each
 *   time (replay), so "Change my last answer" appends an answer_retracted event instead of
 *   editing anything.
 * - A repeated clientEventId (a phone retrying on a bad connection) changes nothing.
 * - CLINICIAN and URGENT outcomes, "Talk to a person" and "I need urgent help" open a clinician
 *   case (RH-CASE) with the structured handover, and alert Rehabify admins (not for demos).
 * - Safe mode turned on mid-check still applies: the current flag is added to the replayed state.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertServerCaller } from "./helpers/serverSecret";
import { appendCareEvent, getCareFlags, getMemberSessionFromToken, logCareAudit, requireMemberSession } from "./helpers/careOrg";
import { allocateRehabifyId } from "./helpers/rehabifyIds";
import { alertNewCase, recordBillable, slaDueAtFor } from "./helpers/careCases";
import { createCarePlan } from "./carePlans";
import { branding, maskPhone } from "./careMember";
import { LIBRARY } from "./exerciseLibraryContent";
import {
  buildClinicianSummary,
  candidateNext,
  pathwayChecksum,
  pathwayDefinitionSchema,
  replay,
  requestHuman as engineRequestHuman,
  startSession,
  submitAnswer,
  type Decision,
  type EngineState,
  type Mode,
  type PathwayDefinition,
} from "../lib/care/engine";
import {
  cleanAnswer,
  cleanTelemetry,
  engineEventsFrom,
  lastEffectiveAnswerSeq,
  progressFor,
  toNodeView,
  type CheckView,
  type ClipView,
  type ContactChannel,
  type DecisionView,
} from "../lib/care/session/view";
import { NIGERIAN_STATES, normalizeNigerianPhone } from "../lib/care/hmoApplication";
import { localizeNodeView, outcomeMessage, TRANSLATED_LOCALES, type CareLocale } from "../lib/care/i18n/translations";

type Ctx = QueryCtx | MutationCtx;

const MINUTE = 60_000;
export const URGENT_SLA_MS = 60 * MINUTE;
/** Demo sessions have no year of birth: the demo member is a synthetic 35-year-old. */
export const DEMO_AGE = 35;
const MAX_EVENTS_FOR_TELEMETRY = 800;
const ACTIVE = ["verified", "screening", "assessing"];

const URGENT_HELP_TEXT =
  "If this is an emergency, get help now. Call Rehabify on 0806 152 5811, or go to the nearest hospital emergency department. A Rehabify clinician has been told.";

// ── Loading ─────────────────────────────────────────────────────────────────────────────────────

type Loaded = {
  session: Doc<"careSessions">;
  version: Doc<"pathwayVersions">;
  def: PathwayDefinition | null;
  checksum: string;
  rows: Doc<"careEvents">[];
};

async function load(ctx: Ctx, session: Doc<"careSessions">): Promise<Loaded> {
  const version = await ctx.db.get(session.pathwayVersionId);
  if (!version) throw new ConvexError("This check can't continue. Please call Rehabify on 0806 152 5811.");
  const parsed = pathwayDefinitionSchema.safeParse(version.definition);
  const def = parsed.success ? parsed.data : null;
  const checksum = version.checksum ?? (def ? await pathwayChecksum(version.definition) : "invalid");
  const rows = await ctx.db.query("careEvents").withIndex("by_session_seq", (q) => q.eq("sessionId", session._id)).collect();
  return { session, version, def, checksum, rows };
}

function started(rows: Doc<"careEvents">[]) {
  return rows.some((r) => r.type === "engine_started");
}

function stateOf(l: Loaded, safeModeNow: boolean): EngineState | null {
  if (!l.def || !started(l.rows)) return null;
  const state = replay(l.def, engineEventsFrom(l.rows), l.checksum);
  return safeModeNow && !state.safeMode ? { ...state, safeMode: true } : state;
}

function ageOf(session: Doc<"careSessions">, now: number): number | null {
  // The demo HMO's members give a year of birth; the public demo doesn't ask
  if (session.birthYear) return new Date(now).getUTCFullYear() - session.birthYear;
  return session.isDemo ? DEMO_AGE : null;
}

function isActive(session: Doc<"careSessions">) {
  return !!session.verifiedAt && !session.reverifyRequired && ACTIVE.includes(session.status);
}

async function activeSession(ctx: Ctx, token: string, now: number) {
  const session = await requireMemberSession(ctx, token, now);
  if (!session.verifiedAt || session.reverifyRequired) throw new ConvexError("Please verify your phone number to carry on.");
  return session;
}

export async function clipFor(ctx: Ctx, session: Doc<"careSessions">, nodeId: string): Promise<ClipView | null> {
  // A translated language only plays its own clips (English audio under Yoruba text would confuse);
  // without its clip the member gets the text card
  const locales = TRANSLATED_LOCALES.includes(session.locale as CareLocale) ? [session.locale] : [...new Set([session.locale, "en"])];
  for (const locale of locales) {
    const rows = await ctx.db
      .query("clips")
      .withIndex("by_version_node", (q) => q.eq("pathwayVersionId", session.pathwayVersionId).eq("nodeId", nodeId).eq("locale", locale))
      .collect();
    // Members only ever see approved clips; a demo may also show a finished clip awaiting review
    const usable = (c: Doc<"clips">) => !!c.playbackUrl && (c.status === "approved" || (session.isDemo && c.status === "ready"));
    const clip = rows.filter(usable).sort((a, b) => Number(b.status === "approved") - Number(a.status === "approved") || b.updatedAt - a.updatedAt)[0];
    if (clip?.playbackUrl) {
      return { playbackUrl: clip.playbackUrl, thumbnailUrl: clip.thumbnailUrl ?? null, durationSec: clip.durationSec ?? null, placeholder: !!clip.isPlaceholder, cues: clip.cues?.length ? clip.cues : null };
    }
  }
  // Development only: a stand-in clip for demo sessions until real clips exist (P8). Never set on production.
  const placeholder = process.env.CARE_PLACEHOLDER_PLAYBACK_URL;
  if (session.isDemo && placeholder?.startsWith("https://")) return { playbackUrl: placeholder, thumbnailUrl: null, durationSec: null, placeholder: true, cues: null };
  return null;
}

// ── The view the browser gets ───────────────────────────────────────────────────────────────────

const DEFAULT_TEXT: Record<DecisionView["level"], string> = {
  URGENT_MEDICAL: URGENT_HELP_TEXT,
  CLINICIAN: "A Rehabify physiotherapist should look at this with you. They will contact you soon.",
  AUTONOMOUS: "Your answers show you can start a guided exercise plan today, with check-ins from Joy.",
};

async function decisionView(ctx: Ctx, l: Loaded): Promise<DecisionView | null> {
  const s = l.session;
  if (ACTIVE.includes(s.status) || s.status === "started" || s.status === "consented") return null;
  const last = [...l.rows].reverse().find((r) => r.type === "decision");
  const p = (last?.payload ?? {}) as Partial<Decision> & { humanRequested?: boolean; urgentHelp?: boolean };
  const caseRow = await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", s._id)).first();
  // A member's own "I need urgent help" shows the urgent screen, even though the engine's outcome is CLINICIAN
  const level: DecisionView["level"] =
    s.status === "escalated_urgent" ? "URGENT_MEDICAL" : s.outcome?.level ?? (s.status === "completed" ? "AUTONOMOUS" : "CLINICIAN");
  let plan: DecisionView["plan"] = null;
  if (level === "AUTONOMOUS" && l.def && p.carePlanTemplateId) {
    const template = l.def.carePlanTemplates.find((t) => t.id === p.carePlanTemplateId);
    if (template) {
      plan = {
        weeks: template.weeks,
        exercises: template.exercises.map((e) => ({
          name: LIBRARY.find((x) => x.slug === e.exerciseId)?.name ?? e.exerciseId,
          sets: e.sets,
          reps: e.reps ?? null,
          holdSec: e.holdSec ?? null,
          perDay: e.frequencyPerDay,
        })),
      };
    }
  }
  const translated = !p.urgentHelp && l.def ? outcomeMessage(l.def.meta.id, s.locale, level) : null;
  const explanation = translated ?? (p.urgentHelp ? URGENT_HELP_TEXT : level === (p.level ?? level) && p.memberExplanation ? p.memberExplanation : DEFAULT_TEXT[level]);
  return {
    level,
    mode: s.outcome?.mode ?? null,
    explanation,
    caseRef: caseRow?.caseRef ?? null,
    humanRequested: !!p.humanRequested,
    contact: caseRow?.contactPreference ? { channel: caseRow.contactPreference.channel, bestTime: caseRow.contactPreference.bestTime ?? null } : null,
    plan,
    planReady: level === "AUTONOMOUS" && !!(await ctx.db.query("carePlans").withIndex("by_session", (q) => q.eq("sessionId", s._id)).first()),
    caseStatus: caseRow?.status ?? null,
    contactBy: caseRow && caseRow.status !== "resolved" && caseRow.status !== "cancelled" ? caseRow.slaDueAt ?? null : null,
  };
}

async function buildView(ctx: Ctx, session: Doc<"careSessions">): Promise<CheckView> {
  const l = await load(ctx, session);
  const flags = await getCareFlags(ctx, session.orgId ? await ctx.db.get(session.orgId) : null);
  const isStarted = started(l.rows);
  const decision = await decisionView(ctx, l);
  const state = decision ? null : stateOf(l, flags.careSafeMode);
  const node = state && !state.decision && state.currentNodeId ? l.def?.nodes.find((n) => n.id === state.currentNodeId) ?? null : null;
  const org = session.orgId ? await ctx.db.get(session.orgId) : null;
  const enrolee = session.enroleeId ? await ctx.db.get(session.enroleeId) : null;
  const prefetch: ClipView[] = [];
  if (node && l.def) {
    for (const id of candidateNext(l.def, node.id)) {
      const c = await clipFor(ctx, session, id);
      if (c) prefetch.push(c);
    }
  }
  return {
    started: isStarted,
    status: session.status,
    isDemo: session.isDemo,
    locale: session.locale,
    org: await branding(ctx, org),
    // Not for a sales demo link (no phone check); the demo HMO's members did check their number
    maskedPhone: enrolee && session.verifiedMethod !== "none" ? maskPhone(enrolee.phoneE164) : null,
    node: node && l.def ? localizeNodeView(toNodeView(node), l.def.meta.id, session.locale) : null,
    clip: node ? await clipFor(ctx, session, node.id) : null,
    firstClip: !isStarted && l.def ? await clipFor(ctx, session, l.def.meta.startNodeId) : null,
    prefetch,
    progress: node ? progressFor(node.stage) : decision ? progressFor("result") : null,
    canUndo: !!node && isActive(session) && lastEffectiveAnswerSeq(l.rows) !== null,
    decision,
  };
}

/** The check, for /care/session. Null when the session has ended or needs the phone check again. */
export const view = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args): Promise<CheckView | null> => {
    assertServerCaller(args.serverSecret);
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, Date.now());
    if (!session || session.reverifyRequired) return null;
    // Before the phone check only an escalation (e.g. under 18) has anything to show
    if (!session.verifiedAt && session.status !== "escalated_human" && session.status !== "escalated_urgent") return null;
    return buildView(ctx, session);
  },
});

// ── Outcomes ────────────────────────────────────────────────────────────────────────────────────

type OutcomeOpts = {
  trigger: "engine" | "member_request" | "urgent";
  urgentHelp?: boolean;
  contact?: { channel: ContactChannel; bestTime?: string };
  contactPhoneE164?: string;
};

function caseMode(decision: Decision): Doc<"careCases">["mode"] {
  return decision.mode ?? (decision.level === "URGENT_MEDICAL" ? "urgent_medical" : "video");
}

/**
 * Records an outcome: the session's result, a decision event, and (anything but a self-guided
 * plan) a clinician case with the structured handover. Alerts admins for real members.
 */
async function applyOutcome(ctx: MutationCtx, l: Loaded, state: EngineState | null, decision: Decision, opts: OutcomeOpts, now: number) {
  const s = l.session;
  const urgent = decision.level === "URGENT_MEDICAL" || !!opts.urgentHelp;
  const status: Doc<"careSessions">["status"] = urgent
    ? "escalated_urgent"
    : decision.level === "AUTONOMOUS"
      ? "completed"
      : "escalated_human";
  const firstOutcome = !s.outcome;
  await ctx.db.patch(s._id, {
    status,
    currentNodeId: undefined,
    completedAt: s.completedAt ?? now,
    outcome: {
      level: decision.level,
      mode: decision.mode ?? undefined,
      reasonCodes: decision.reasonCodes,
      ruleIds: decision.ruleIds,
      rulesetChecksum: decision.rulesetChecksum,
      decidedAt: now,
    },
  });
  await appendCareEvent(
    ctx,
    s._id,
    {
      type: "decision",
      payload: { ...decision, trigger: opts.trigger, humanRequested: opts.trigger !== "engine", urgentHelp: !!opts.urgentHelp },
      actor: "system",
    },
    now
  );
  if (firstOutcome && s.accessLinkId) {
    const link = await ctx.db.get(s.accessLinkId);
    if (link) await ctx.db.patch(link._id, { completedCount: link.completedCount + 1 });
  }
  if (firstOutcome) await recordBillable(ctx, { orgId: s.orgId, kind: "assessment_completed", sessionId: s._id, patientId: s.patientId, isDemo: s.isDemo }, now);
  const org = s.orgId ? await ctx.db.get(s.orgId) : null;

  // A self-guided outcome: the plan, Joy's check-ins and the WhatsApp link (carePlans.ts)
  if (decision.level === "AUTONOMOUS" && !urgent && l.def && decision.carePlanTemplateId && state) {
    const template = l.def.carePlanTemplates.find((t) => t.id === decision.carePlanTemplateId);
    const painNode = l.def.nodes.find((n) => n.kind === "scale" && n.stage !== "followup");
    const baseline = painNode ? state.answers[painNode.id] : undefined;
    if (template) await createCarePlan(ctx, { session: (await ctx.db.get(s._id))!, def: l.def, template, baselinePain: typeof baseline === "number" ? baseline : null, now });
  }

  let caseRef: string | null = null;
  if (decision.level !== "AUTONOMOUS" || urgent) {
    const summary = l.def && state ? buildClinicianSummary(l.def, { ...state, decision }) : { reasonCodes: decision.reasonCodes };
    if (opts.urgentHelp) summary.reasonCodes = [...new Set([...summary.reasonCodes, "MEMBER_URGENT_HELP"])];
    const priority: Doc<"careCases">["priority"] = urgent ? "urgent" : opts.trigger === "member_request" ? "high" : "normal";
    const slaDueAt = slaDueAtFor(org, priority, now);
    const existing = (await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect()).find(
      (c) => c.status !== "resolved" && c.status !== "cancelled"
    );
    const contactPreference = opts.contact ? { channel: opts.contact.channel, bestTime: opts.contact.bestTime } : existing?.contactPreference;
    if (existing) {
      const rank = { urgent: 4, high: 3, normal: 2, low: 1 } as const;
      await ctx.db.patch(existing._id, {
        trigger: urgent ? "urgent" : existing.trigger,
        priority: rank[priority] > rank[existing.priority] ? priority : existing.priority,
        mode: urgent ? "urgent_medical" : caseMode(decision),
        summary,
        contactPreference,
        contactPhoneE164: opts.contactPhoneE164 ?? existing.contactPhoneE164,
        slaDueAt: Math.min(existing.slaDueAt ?? slaDueAt, slaDueAt),
        updatedAt: now,
      });
      caseRef = existing.caseRef;
    } else {
      caseRef = await allocateRehabifyId(ctx, "case");
      await ctx.db.insert("careCases", {
        caseRef,
        sessionId: s._id,
        orgId: s.orgId,
        patientId: s.patientId,
        trigger: urgent ? "urgent" : opts.trigger,
        mode: urgent ? "urgent_medical" : caseMode(decision),
        priority,
        status: "open",
        summary,
        contactPreference,
        contactPhoneE164: opts.contactPhoneE164,
        slaDueAt,
        isDemo: s.isDemo,
        createdAt: now,
        updatedAt: now,
      });
      await recordBillable(ctx, { orgId: s.orgId, kind: "clinician_case_opened", sessionId: s._id, patientId: s.patientId, caseRef, isDemo: s.isDemo }, now);
    }
    // Admins (real cases) and the Care clinicians. No names, answers or numbers: alerts can show on a lock screen.
    await alertNewCase(ctx, {
      caseRef,
      urgent,
      isDemo: s.isDemo,
      why: `a physiotherapist is needed${opts.trigger === "member_request" ? " (the member asked for a person)" : ""}.`,
    });
  }
  await logCareAudit(
    ctx,
    { actorKind: "system", orgId: s.orgId, action: "care_outcome", entity: "careSession", entityId: s._id, metadata: { level: decision.level, caseRef, trigger: opts.trigger } },
    now
  );
}

/** Keeps the session row in step with where the member is (for resume and analytics). */
async function syncPosition(ctx: MutationCtx, l: Loaded, state: EngineState) {
  const node = l.def?.nodes.find((n) => n.id === state.currentNodeId);
  await ctx.db.patch(l.session._id, {
    currentNodeId: state.currentNodeId ?? undefined,
    status: node && node.stage !== "screening" ? "assessing" : "screening",
  });
}

/** Starts the engine for a session (once). A broken pathway or an age outside it goes to a clinician. */
async function ensureStarted(ctx: MutationCtx, l: Loaded, now: number): Promise<{ l: Loaded; state: EngineState | null; decided: boolean }> {
  const flags = await getCareFlags(ctx, l.session.orgId ? await ctx.db.get(l.session.orgId) : null);
  if (started(l.rows)) return { l, state: stateOf(l, flags.careSafeMode), decided: false };
  const age = ageOf(l.session, now);
  await appendCareEvent(ctx, l.session._id, { type: "engine_started", payload: { age, safeMode: flags.careSafeMode, version: l.version.version }, actor: "system" }, now);
  const fresh = await load(ctx, (await ctx.db.get(l.session._id))!);
  if (!fresh.def) {
    await applyOutcome(ctx, fresh, null, failSafe(fresh, "PATHWAY_INVALID"), { trigger: "engine" }, now);
    return { l: fresh, state: null, decided: true };
  }
  const res = startSession(fresh.def, { age, safeMode: flags.careSafeMode, rulesetChecksum: fresh.checksum, nowIso: new Date(now).toISOString() });
  if (res.next.kind === "decision") {
    await applyOutcome(ctx, fresh, res.state, res.next.decision, { trigger: "engine" }, now);
    return { l: fresh, state: res.state, decided: true };
  }
  await syncPosition(ctx, fresh, res.state);
  return { l: fresh, state: res.state, decided: false };
}

/** A CLINICIAN outcome when the pathway itself can't be run (fail safe, invariant 2). */
function failSafe(l: Loaded, reason: string, mode: Mode = "video"): Decision {
  return {
    level: "CLINICIAN",
    mode,
    reasonCodes: [reason],
    ruleIds: [],
    rulesetChecksum: l.checksum,
    memberExplanation: DEFAULT_TEXT.CLINICIAN,
    decisionPointId: null,
    carePlanTemplateId: null,
  };
}

async function duplicateOf(ctx: MutationCtx, sessionId: Id<"careSessions">, clientEventId: string) {
  return ctx.db
    .query("careEvents")
    .withIndex("by_session_client_event", (q) => q.eq("sessionId", sessionId).eq("clientEventId", clientEventId))
    .first();
}

async function freshView(ctx: MutationCtx, sessionId: Id<"careSessions">) {
  return buildView(ctx, (await ctx.db.get(sessionId))!);
}

// ── What the member does ────────────────────────────────────────────────────────────────────────

/** The Start tap: the engine starts and the first question comes back. */
export const start = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args): Promise<CheckView> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await activeSession(ctx, args.sessionToken, now);
    if (isActive(session)) await ensureStarted(ctx, await load(ctx, session), now);
    return freshView(ctx, session._id);
  },
});

const answerV = v.union(v.string(), v.number(), v.boolean(), v.array(v.string()));

/** One answer. The server runs the engine and returns the next question or the outcome. */
export const answer = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), nodeId: v.string(), answer: answerV, clientEventId: v.string() },
  handler: async (ctx, args): Promise<CheckView & { stale?: boolean }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await activeSession(ctx, args.sessionToken, now);
    if (await duplicateOf(ctx, session._id, args.clientEventId)) return freshView(ctx, session._id);
    if (!isActive(session)) return freshView(ctx, session._id);
    const value = cleanAnswer(args.answer);
    if (value === null) throw new ConvexError("That answer didn't go through. Please try again.");

    const { l, state, decided } = await ensureStarted(ctx, await load(ctx, session), now);
    if (decided || !state || !l.def) return freshView(ctx, session._id);
    const res = submitAnswer(l.def, state, args.nodeId, value, new Date(now).toISOString());
    if (res.rejected === "not_current") return { ...(await freshView(ctx, session._id)), stale: true };

    await appendCareEvent(ctx, session._id, { type: "answer", nodeId: args.nodeId, payload: { answer: value }, clientEventId: args.clientEventId, actor: "member" }, now);
    const after = await load(ctx, (await ctx.db.get(session._id))!);
    if (res.next.kind === "decision") await applyOutcome(ctx, after, res.state, res.next.decision, { trigger: "engine" }, now);
    else await syncPosition(ctx, after, res.state);
    return freshView(ctx, session._id);
  },
});

/** "Change my last answer": takes back the last answer (an answer_retracted event) and asks it again. */
export const undo = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), clientEventId: v.string() },
  handler: async (ctx, args): Promise<CheckView> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await activeSession(ctx, args.sessionToken, now);
    if ((await duplicateOf(ctx, session._id, args.clientEventId)) || !isActive(session)) return freshView(ctx, session._id);
    const l = await load(ctx, session);
    const seq = lastEffectiveAnswerSeq(l.rows);
    if (seq === null || !l.def) return freshView(ctx, session._id);
    await appendCareEvent(ctx, session._id, { type: "answer_retracted", payload: { seq }, clientEventId: args.clientEventId, actor: "member" }, now);
    const after = await load(ctx, (await ctx.db.get(session._id))!);
    const flags = await getCareFlags(ctx, session.orgId ? await ctx.db.get(session.orgId) : null);
    const state = stateOf(after, flags.careSafeMode);
    if (state) await syncPosition(ctx, after, state);
    return freshView(ctx, session._id);
  },
});

const channelV = v.union(v.literal("whatsapp_call"), v.literal("video"), v.literal("in_person"), v.literal("home"));
const bestTimeV = v.optional(v.union(v.literal("morning"), v.literal("afternoon"), v.literal("evening"), v.literal("any")));

function modeFor(channel: ContactChannel): Mode {
  return channel === "in_person" ? "in_person" : channel === "home" ? "home" : "video";
}

/**
 * "Talk to a clinician", from any screen. Always reaches a person (invariant 4): a clinician case
 * with how and when to call, and the check pauses. An urgent outcome stays urgent.
 */
export const requestHuman = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), channel: channelV, bestTime: bestTimeV, phone: v.optional(v.string()), clientEventId: v.string() },
  handler: async (ctx, args): Promise<{ view: CheckView; caseRef: string | null }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await activeSession(ctx, args.sessionToken, now);
    const caseRefOf = async () => (await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first())?.caseRef ?? null;
    if (await duplicateOf(ctx, session._id, args.clientEventId)) return { view: await freshView(ctx, session._id), caseRef: await caseRefOf() };
    let phone: string | undefined;
    if (args.phone && !session.isDemo) {
      const normalized = normalizeNigerianPhone(args.phone);
      if (!normalized) throw new ConvexError("Check the phone number, e.g. 0803 123 4567.");
      phone = normalized;
    }
    const mode = modeFor(args.channel);
    const contact = { channel: args.channel, bestTime: args.bestTime };
    await appendCareEvent(ctx, session._id, { type: "human_requested", payload: { mode, channel: args.channel, bestTime: args.bestTime }, clientEventId: args.clientEventId, actor: "member" }, now);

    const l = await load(ctx, (await ctx.db.get(session._id))!);
    const flags = await getCareFlags(ctx, session.orgId ? await ctx.db.get(session.orgId) : null);
    // Before the check started (or with a pathway that can't run): straight to a clinician
    const state = l.def ? stateOf(l, flags.careSafeMode) ?? startSession(l.def, { age: ageOf(session, now), safeMode: flags.careSafeMode, rulesetChecksum: l.checksum, nowIso: new Date(now).toISOString() }).state : null;
    let decision: Decision;
    if (l.def && state) {
      const res = engineRequestHuman(l.def, state, mode, new Date(now).toISOString());
      decision = res.next.decision;
    } else decision = failSafe(l, "MEMBER_REQUESTED_HUMAN", mode);
    // An urgent outcome stays urgent; the case just learns how to reach them
    await applyOutcome(ctx, l, state, decision, { trigger: decision.level === "URGENT_MEDICAL" ? "urgent" : "member_request", contact, contactPhoneE164: phone }, now);
    return { view: await freshView(ctx, session._id), caseRef: await caseRefOf() };
  },
});

/**
 * "I need urgent help" inside a check: the urgent screen (static, shown by the browser at once)
 * and an urgent clinician case. No further questions.
 */
export const urgentHelp = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), clientEventId: v.string() },
  handler: async (ctx, args): Promise<{ caseRef: string | null }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await activeSession(ctx, args.sessionToken, now);
    const caseRefOf = async () => (await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first())?.caseRef ?? null;
    if ((await duplicateOf(ctx, session._id, args.clientEventId)) || session.status === "escalated_urgent") return { caseRef: await caseRefOf() };
    await appendCareEvent(ctx, session._id, { type: "human_requested", payload: { mode: "video", urgentHelp: true }, clientEventId: args.clientEventId, actor: "member" }, now);
    const l = await load(ctx, (await ctx.db.get(session._id))!);
    const flags = await getCareFlags(ctx, session.orgId ? await ctx.db.get(session.orgId) : null);
    const state = l.def ? stateOf(l, flags.careSafeMode) ?? startSession(l.def, { age: ageOf(session, now), safeMode: flags.careSafeMode, rulesetChecksum: l.checksum, nowIso: new Date(now).toISOString() }).state : null;
    const decision = l.def && state ? engineRequestHuman(l.def, state, "video", new Date(now).toISOString()).next.decision : failSafe(l, "MEMBER_REQUESTED_HUMAN");
    await applyOutcome(ctx, l, state, decision, { trigger: "urgent", urgentHelp: true }, now);
    return { caseRef: await caseRefOf() };
  },
});

/** Player and screen telemetry (no health data, no free text; anything unexpected is dropped). */
export const track = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), items: v.array(v.any()) },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, now);
    if (!session || session.eventSeq > MAX_EVENTS_FOR_TELEMETRY) return { stored: 0 };
    let stored = 0;
    for (const raw of args.items.slice(0, 20)) {
      const item = cleanTelemetry(raw);
      if (!item) continue;
      await appendCareEvent(ctx, session._id, { type: `ui_${item.name}`, nodeId: item.nodeId, payload: { ms: item.ms, reason: item.reason }, actor: "member" }, now);
      stored++;
    }
    return { stored };
  },
});

/** For the urgent screen: up to three of the HMO's approved facilities in the member's state. */
export const urgentFacilities = query({
  args: { serverSecret: v.string(), sessionToken: v.string(), state: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, Date.now());
    if (!session?.orgId || !(NIGERIAN_STATES as readonly string[]).includes(args.state)) return [];
    const orgId = session.orgId;
    const rows = await ctx.db
      .query("orgProviders")
      .withIndex("by_org_state", (q) => q.eq("orgId", orgId).eq("state", args.state))
      .take(50);
    const hospitalFirst = (t: string) => (/hospital|emergency|clinic/i.test(t) ? 0 : 1);
    return rows
      .sort((a, b) => hospitalFirst(a.type) - hospitalFirst(b.type) || a.name.localeCompare(b.name))
      .slice(0, 3)
      .map((p) => ({ name: p.name, type: p.type, address: p.address ?? null, phone: p.phoneE164 ?? null }));
  },
});
