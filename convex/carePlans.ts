/**
 * Rehabify Care self-guided plans (build prompt P9) and the links that open them.
 *
 * - A self-guided (AUTONOMOUS) outcome makes a plan from the pathway's care plan template: an
 *   exercise programme from the Rehabify library (3D demonstrations once approved), Joy's check-ins
 *   (careFollowUps.ts) and the clinician-approved safety net. A clinician can also "release" a case
 *   to a plan.
 * - Members aren't signed in. They open their plan with a link: Joy sends it on WhatsApp (if they
 *   agreed to WhatsApp follow-up), and the result screen makes one from the session cookie. Only
 *   token hashes are stored; links end two weeks after the plan does.
 * - Daily exercise ticks and pain scores go into exerciseProgramLogs (like any Rehabify programme),
 *   so adherence counts the same way everywhere.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertServerCaller } from "./helpers/serverSecret";
import { appendCareEvent, getMemberSessionFromToken, hashCareToken, logCareAudit, newCareToken } from "./helpers/careOrg";
import { publicAppUrl } from "./helpers/appUrl";
import { itemClipId } from "./helpers/exerciseAccess";
import { startOfZonedDay, timeZoneOffsetMs } from "./helpers/lagosTime";
import { LIBRARY } from "./exerciseLibraryContent";
import type { CarePlanTemplate, PathwayDefinition } from "../lib/care/engine";

type Ctx = QueryCtx | MutationCtx;

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
export const PLAN_LINK_GRACE_MS = 14 * DAY;
/** Joy only messages between 08:00 and 20:00 Lagos time, except for urgent matters */
const SEND_FROM_HOUR = 8;
const SEND_UNTIL_HOUR = 20;
/** Check-ins arrive at 10:00 Lagos time on their day */
const CHECKIN_HOUR = 10;

export const SAFETY_NET = [
  "Stop the exercises and tap “Talk to a clinician” if your pain gets much worse, or spreads down your leg.",
  "Get urgent help now (call Rehabify on 0806 152 5811, or go to the nearest hospital) if you have problems controlling your bladder or bowels, numbness around your groin or bottom, or weakness in both legs.",
  "Some soreness after exercise is normal and should settle within a day.",
];

const issueLinkRef = makeFunctionReference<"action", { planId: Id<"carePlans"> }, null>("carePlans:issueWhatsAppLink");

// ── Time helpers ────────────────────────────────────────────────────────────────────────────────

function lagosHour(utcMs: number) {
  return new Date(utcMs + timeZoneOffsetMs(utcMs, "Africa/Lagos")).getUTCHours();
}

/** The next moment Joy may send a non-urgent message: now, or 08:00 Lagos time. */
export function nextSendTime(now: number): number {
  const hour = lagosHour(now);
  if (hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR) return now;
  const dayStart = startOfZonedDay(now, "Africa/Lagos");
  return hour < SEND_FROM_HOUR ? dayStart + SEND_FROM_HOUR * HOUR : dayStart + DAY + SEND_FROM_HOUR * HOUR;
}

/** 10:00 Lagos time, `day` days after the plan started. */
export function checkInDueAt(startedAt: number, day: number): number {
  return startOfZonedDay(startedAt, "Africa/Lagos") + day * DAY + CHECKIN_HOUR * HOUR;
}

/** Made-up demo numbers (+234 800 000 0xxx) never get a WhatsApp. */
export function isMadeUpNumber(phone: string | undefined | null) {
  return !phone || /^\+2348000000\d{3}$/.test(phone);
}

export function doseText(e: { sets: number; reps?: number; holdSec?: number }) {
  const sets = e.sets > 1 ? `, ${e.sets} rounds` : "";
  if (e.holdSec) return `Hold ${e.holdSec} seconds, ${e.reps ?? 1} ${(e.reps ?? 1) === 1 ? "time" : "times"}${sets}`;
  return `${e.sets} ${e.sets === 1 ? "set" : "sets"} of ${e.reps ?? 1}`;
}

// ── Making a plan ───────────────────────────────────────────────────────────────────────────────

async function libraryExercise(ctx: Ctx, slug: string) {
  const rows = await ctx.db.query("exercises").withIndex("by_animation_slug", (q) => q.eq("animationSlug", slug)).take(5);
  return rows.find((row) => row.isPublic) ?? rows[0] ?? null;
}

const newItemKey = () => crypto.randomUUID().replace(/-/g, "").slice(0, 16);

async function consentGiven(ctx: Ctx, sessionId: Id<"careSessions">, type: Doc<"careConsents">["type"]) {
  const rows = await ctx.db.query("careConsents").withIndex("by_session", (q) => q.eq("sessionId", sessionId)).collect();
  return rows.some((c) => c.type === type && !c.withdrawnAt);
}

/**
 * Makes a member's self-guided plan from a care plan template: the exercise programme, the plan,
 * Joy's check-ins, and (in an action) the WhatsApp link. Returns the plan, or null when the session
 * has no member record yet (the public demo).
 */
export async function createCarePlan(
  ctx: MutationCtx,
  opts: {
    session: Doc<"careSessions">;
    def: PathwayDefinition;
    template: CarePlanTemplate;
    baselinePain?: number | null;
    now: number;
  }
): Promise<Id<"carePlans"> | null> {
  const { session, template, now } = opts;
  if (!session.patientId) return null;
  const existing = await ctx.db.query("carePlans").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first();
  if (existing && existing.status === "active") return existing._id;

  const items: Doc<"exercisePrograms">["items"] = [];
  for (const e of template.exercises) {
    const exercise = await libraryExercise(ctx, e.exerciseId);
    const entry = LIBRARY.find((x) => x.slug === e.exerciseId) ?? null;
    items.push({
      ...(exercise ? { exerciseId: exercise._id } : { name: entry?.name ?? e.exerciseId.replace(/-/g, " ") }),
      kind: "exercise",
      sets: e.sets,
      ...(e.reps ? { reps: e.reps } : {}),
      ...(e.holdSec ? { holdSeconds: e.holdSec } : {}),
      frequency: e.frequencyPerDay === 1 ? "Once a day" : `${e.frequencyPerDay} times a day`,
      ...(!exercise && entry ? { note: entry.instructions.join(" ") } : {}),
      key: newItemKey(),
    });
  }
  items.push({ kind: "education", name: "Stay safe", note: SAFETY_NET.join(" "), key: newItemKey() });

  const title = opts.def.meta.title.replace(/\s*\(.*\)\s*$/, "");
  const programId = await ctx.db.insert("exercisePrograms", {
    patientId: session.patientId,
    // Made for the member by Rehabify Care, with no physio: marked like a self-guided programme
    createdBy: session.patientId,
    title: `Rehabify Care: ${title}`,
    note: `A ${template.weeks}-week plan from your Rehabify Care check. Joy checks in on WhatsApp. ${SAFETY_NET[0]}`,
    items,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const whatsappOptIn = await consentGiven(ctx, session._id, "whatsapp_followup");
  const planId = await ctx.db.insert("carePlans", {
    sessionId: session._id,
    orgId: session.orgId,
    patientId: session.patientId,
    pathwayVersionId: session.pathwayVersionId,
    templateId: template.id,
    exerciseProgramId: programId,
    weeks: template.weeks,
    reviewDay: template.reviewDay,
    status: "active",
    startedAt: now,
    title,
    isDemo: session.isDemo,
    whatsappOptIn,
    missedCheckIns: 0,
    baselinePain: opts.baselinePain ?? undefined,
    latestPain: opts.baselinePain ?? undefined,
  });
  const lastDay = Math.max(0, ...template.followUps.map((f) => f.day));
  for (const f of template.followUps) {
    await ctx.db.insert("careFollowUps", {
      planId,
      patientId: session.patientId,
      day: f.day,
      nodeId: f.nodeId,
      dueAt: checkInDueAt(now, f.day),
      status: "scheduled",
      final: f.day === lastDay,
      isDemo: session.isDemo,
    });
  }
  await appendCareEvent(ctx, session._id, { type: "plan_created", payload: { templateId: template.id, weeks: template.weeks, followUps: template.followUps.map((f) => f.day) }, actor: "system" }, now);
  await logCareAudit(ctx, { actorKind: "system", orgId: session.orgId, action: "care_plan_created", entity: "carePlan", entityId: planId, metadata: { templateId: template.id } }, now);
  if (whatsappOptIn) await ctx.scheduler.runAfter(0, issueLinkRef, { planId });
  return planId;
}

// ── Links ───────────────────────────────────────────────────────────────────────────────────────

async function memberPhone(ctx: Ctx, plan: Doc<"carePlans">): Promise<string | null> {
  const session = await ctx.db.get(plan.sessionId);
  const enrolee = session?.enroleeId ? await ctx.db.get(session.enroleeId) : null;
  return enrolee?.phoneE164 ?? null;
}

/** Queues a WhatsApp message from Joy to a Care member (Joy's rh_events "care.message"). */
export async function queueJoyCareMessage(
  ctx: MutationCtx,
  opts: { eventId: string; phone: string; text: string; kind: string; urgent?: boolean },
  now: number
) {
  const existing = await ctx.db.query("joyEventOutbox").withIndex("by_event_id", (q) => q.eq("eventId", opts.eventId)).first();
  if (existing) return;
  const payload = {
    event_id: opts.eventId,
    event_type: "care.message",
    api_version: "1",
    occurred_at: new Date(now).toISOString(),
    data: { phone: opts.phone, text: opts.text, kind: opts.kind, urgent: !!opts.urgent },
  };
  await ctx.db.insert("joyEventOutbox", { eventId: opts.eventId, eventType: "care.message", payload, status: "pending", attempts: 0, createdAt: now, updatedAt: now });
}

/** After a plan is made: a link for WhatsApp (in an action, where randomness is real). */
export const issueWhatsAppLink = internalAction({
  args: { planId: v.id("carePlans") },
  handler: async (ctx, args) => {
    const token = newCareToken();
    await ctx.runMutation(storeWhatsAppLinkRef, { planId: args.planId, token, tokenHash: await hashCareToken(token) });
    return null;
  },
});

export const storeWhatsAppLink = internalMutation({
  args: { planId: v.id("carePlans"), token: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan || plan.status !== "active" || plan.linkSentAt || plan.optedOutAt) return;
    const now = Date.now();
    const at = nextSendTime(now);
    if (at > now) {
      await ctx.scheduler.runAt(at, issueLinkRef, { planId: plan._id });
      return;
    }
    const phone = await memberPhone(ctx, plan);
    await ctx.db.insert("carePlanLinks", { planId: plan._id, tokenHash: args.tokenHash, via: "whatsapp", expiresAt: plan.startedAt + plan.weeks * 7 * DAY + PLAN_LINK_GRACE_MS, createdAt: now });
    await ctx.db.patch(plan._id, { linkSentAt: now });
    if (!phone || isMadeUpNumber(phone)) return;
    const org = plan.orgId ? await ctx.db.get(plan.orgId) : null;
    const text = [
      `Hello, it's Joy from Rehabify${org ? `, with ${org.name}` : ""}.`,
      `Your ${plan.weeks}-week exercise plan is ready: ${publicAppUrl()}/care/plan/${args.token}`,
      `I'll check in with you on WhatsApp on day 2, 7 and 14. If anything gets worse, open the plan and tap "Talk to a clinician". Reply STOP to stop these messages.`,
    ].join("\n\n");
    await queueJoyCareMessage(ctx, { eventId: `care-plan-link-${plan._id}`, phone, text, kind: "plan_ready" }, now);
  },
});
const storeWhatsAppLinkRef = makeFunctionReference<"mutation", { planId: Id<"carePlans">; token: string; tokenHash: string }, null>("carePlans:storeWhatsAppLink");

/** "Open my plan" on the result screen: a link from the session cookie (the API route makes the token). */
export const linkForSession = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, now);
    if (!session) throw new ConvexError("This session has ended. Open the plan from Joy's WhatsApp message.");
    const plan = await ctx.db.query("carePlans").withIndex("by_session", (q) => q.eq("sessionId", session._id)).order("desc").first();
    if (!plan) throw new ConvexError("Your plan isn't ready yet. Please try again in a moment.");
    if (!/^[a-f0-9]{64}$/.test(args.tokenHash)) throw new ConvexError("Something went wrong. Please try again.");
    await ctx.db.insert("carePlanLinks", { planId: plan._id, tokenHash: args.tokenHash, via: "session", expiresAt: plan.startedAt + plan.weeks * 7 * DAY + PLAN_LINK_GRACE_MS, createdAt: now });
    return { ok: true };
  },
});

/**
 * The plan behind a member's token: a plan link, or a check-in link (careFollowUps.tokenHash),
 * which also opens the plan while it's valid.
 */
export async function planForToken(ctx: Ctx, token: string, now: number): Promise<Doc<"carePlans"> | null> {
  if (token.length < 20 || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const tokenHash = await hashCareToken(token);
  const link = await ctx.db.query("carePlanLinks").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
  if (link && link.expiresAt > now) return await ctx.db.get(link.planId);
  const checkIn = await ctx.db.query("careFollowUps").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
  if (checkIn && (checkIn.tokenExpiresAt ?? 0) > now) return await ctx.db.get(checkIn.planId);
  return null;
}

// ── The member's plan page ──────────────────────────────────────────────────────────────────────

function lagosDayKey(utcMs: number) {
  return new Date(utcMs + timeZoneOffsetMs(utcMs, "Africa/Lagos")).toISOString().slice(0, 10);
}

export const planView = query({
  args: { serverSecret: v.string(), token: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const plan = await planForToken(ctx, args.token, now);
    if (!plan) return null;
    const program = plan.exerciseProgramId ? await ctx.db.get(plan.exerciseProgramId) : null;
    const org = plan.orgId ? await ctx.db.get(plan.orgId) : null;
    const todayStart = startOfZonedDay(now, "Africa/Lagos");
    const logs = program
      ? await ctx.db.query("exerciseProgramLogs").withIndex("by_program", (q) => q.eq("programId", program._id).gt("createdAt", plan.startedAt - 1)).collect()
      : [];
    const exercises = [];
    for (const [index, item] of (program?.items ?? []).entries()) {
      if (item.kind === "education") continue;
      const exercise = item.exerciseId ? await ctx.db.get(item.exerciseId) : null;
      const slug = exercise?.animationSlug ?? null;
      const entry = slug ? LIBRARY.find((x) => x.slug === slug) : null;
      exercises.push({
        index,
        name: exercise?.name ?? item.name ?? "Exercise",
        dose: doseText({ sets: item.sets ?? 1, reps: item.reps, holdSec: item.holdSeconds }),
        frequency: item.frequency ?? null,
        steps: entry?.instructions ?? (item.note ? [item.note] : []),
        clipId: exercise?.animationStatus === "approved" ? itemClipId(exercise, item.side) : null,
        doneToday: logs.filter((l) => l.itemIndex === index && l.createdAt >= todayStart).length,
      });
    }
    // Days with at least one exercise done, and the daily pain scores
    const activeDays = new Set(logs.map((l) => lagosDayKey(l.createdAt)));
    const painByDay = new Map<string, number>((plan.painLog ?? []).map((p) => [p.day, p.pain]));
    const checkIns = await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect();
    const openCase = (await ctx.db.query("careCases").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect()).find(
      (c) => c.status !== "resolved" && c.status !== "cancelled"
    );
    const dayNumber = Math.max(1, Math.floor((todayStart - startOfZonedDay(plan.startedAt, "Africa/Lagos")) / DAY) + 1);
    const session = await ctx.db.get(plan.sessionId);
    return {
      title: plan.title ?? "Your exercise plan",
      status: plan.status,
      isDemo: plan.isDemo === true,
      locale: session?.locale ?? "en",
      weeks: plan.weeks,
      day: Math.min(dayNumber, plan.weeks * 7),
      totalDays: plan.weeks * 7,
      startedAt: plan.startedAt,
      org: org ? { name: org.name, emergencyNumber: org.emergencyNumber ?? null, primaryColor: org.branding?.primaryColor ?? null } : null,
      exercises,
      activeDays: activeDays.size,
      painToday: painByDay.get(lagosDayKey(now)) ?? null,
      painTrend: [...painByDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-14).map(([day, pain]) => ({ day, pain })),
      baselinePain: plan.baselinePain ?? null,
      safetyNet: SAFETY_NET,
      checkIns: checkIns.map((c) => ({ day: c.day, dueAt: c.dueAt, status: c.status })),
      caseRef: openCase?.caseRef ?? null,
      caseStatus: openCase?.status ?? null,
      whatsapp: plan.whatsappOptIn === true && !plan.optedOutAt,
    };
  },
});

/** A tick for an exercise done today (itemIndex), or today's pain score (itemIndex -1, kept on the plan). */
export const logFromPlan = mutation({
  args: { serverSecret: v.string(), token: v.string(), itemIndex: v.number(), painScore: v.optional(v.number()) },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const plan = await planForToken(ctx, args.token, now);
    if (!plan || plan.status !== "active") throw new ConvexError("This plan has finished. Message Joy if you need more help.");
    const program = plan.exerciseProgramId ? await ctx.db.get(plan.exerciseProgramId) : null;
    if (!program) throw new ConvexError("This plan has finished. Message Joy if you need more help.");
    const pain = args.painScore;
    if (pain !== undefined && (!Number.isInteger(pain) || pain < 0 || pain > 10)) throw new ConvexError("Choose a number from 0 to 10.");
    if (args.itemIndex === -1) {
      if (pain === undefined) throw new ConvexError("Choose a number from 0 to 10.");
      const day = lagosDayKey(now);
      const painLog = [...(plan.painLog ?? []).filter((p) => p.day !== day), { day, pain }].slice(-60);
      await ctx.db.patch(plan._id, { painLog, latestPain: pain });
      return { ok: true };
    }
    if (!Number.isInteger(args.itemIndex) || !program.items[args.itemIndex] || program.items[args.itemIndex].kind === "education") {
      throw new ConvexError("That exercise isn't in your plan.");
    }
    // A day's ticks are capped, so a double tap doesn't count many times
    const today = await ctx.db
      .query("exerciseProgramLogs")
      .withIndex("by_program", (q) => q.eq("programId", program._id).gt("createdAt", startOfZonedDay(now, "Africa/Lagos")))
      .collect();
    if (today.filter((l) => l.itemIndex === args.itemIndex).length >= 3) return { ok: true };
    await ctx.db.insert("exerciseProgramLogs", { programId: program._id, patientId: plan.patientId, itemIndex: args.itemIndex, painScore: pain, source: "link", createdAt: now });
    return { ok: true };
  },
});
