/**
 * Joy's follow-up check-ins for self-guided plans (build prompt P10).
 *
 * - A plan's check-ins (careFollowUps) are scheduled when it's made: day 2, 7 and 14 by default
 *   (the pathway's template decides), at 10:00 Lagos time. Never between 20:00 and 08:00.
 * - A cron sends each one when it's due: Joy WhatsApps a short-lived link (/care/followup/<token>,
 *   72 hours). Members who didn't agree to WhatsApp, or who sent STOP, get nothing.
 * - The check-in asks the pathway's follow-up questions (pain, the red-flag screen again), how
 *   often they did the exercises, and on the last one how satisfied they are. The engine's
 *   follow-up rules decide (lib/care/engine/followup.ts), never an LLM: a new red flag is urgent,
 *   worse pain goes to a clinician. Two missed check-ins in a row also go to a clinician.
 * - The last check-in closes the plan with a discharge summary (start and end pain, adherence).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertServerCaller } from "./helpers/serverSecret";
import { appendCareEvent, hashCareToken, logCareAudit, newCareToken } from "./helpers/careOrg";
import { publicAppUrl } from "./helpers/appUrl";
import { loadSessionState } from "./helpers/careSessionState";
import { openFollowUpCase } from "./helpers/careCases";
import { isMadeUpNumber, nextSendTime, planForToken, queueJoyCareMessage } from "./carePlans";
import { clipFor } from "./careSession";
import { cleanAnswer, toNodeView } from "../lib/care/session/view";
import { evaluateFollowUp, followUpNodes, type Answer } from "../lib/care/engine";
import { localizeNodeView } from "../lib/care/i18n/translations";

type Ctx = QueryCtx | MutationCtx;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
export const CHECKIN_LINK_TTL_MS = 72 * HOUR;
/** A check-in not answered within two days counts as missed */
export const MISSED_AFTER_MS = 48 * HOUR;
/** Two missed check-ins in a row go to a clinician */
export const MISSED_LIMIT = 2;

export const ADHERENCE = ["most_days", "some_days", "not_at_all"] as const;
type Adherence = (typeof ADHERENCE)[number];

const sendRef = makeFunctionReference<"action", { followUpId: Id<"careFollowUps"> }, null>("careFollowUps:sendCheckIn");
const markSentRef = makeFunctionReference<"mutation", { followUpId: Id<"careFollowUps">; token: string; tokenHash: string }, null>("careFollowUps:markCheckInSent");

async function memberPhone(ctx: Ctx, plan: Doc<"carePlans">) {
  const session = await ctx.db.get(plan.sessionId);
  const enrolee = session?.enroleeId ? await ctx.db.get(session.enroleeId) : null;
  return enrolee?.phoneE164 ?? null;
}

async function cancelRemaining(ctx: MutationCtx, planId: Id<"carePlans">) {
  for (const f of await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", planId)).collect()) {
    if (f.status === "scheduled" || f.status === "sent") await ctx.db.patch(f._id, { status: "cancelled" });
  }
}

// ── Sending ─────────────────────────────────────────────────────────────────────────────────────

/** Every 15 minutes (crons.ts): sends what's due and marks what was missed. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    let queued = 0;
    const due = await ctx.db.query("careFollowUps").withIndex("by_status_due", (q) => q.eq("status", "scheduled").lte("dueAt", now)).take(25);
    for (const f of due) {
      const plan = await ctx.db.get(f.planId);
      if (!plan || plan.status !== "active") {
        await ctx.db.patch(f._id, { status: "cancelled" });
        continue;
      }
      const at = nextSendTime(now);
      if (at > now) {
        await ctx.db.patch(f._id, { dueAt: at });
        continue;
      }
      await ctx.scheduler.runAfter(0, sendRef, { followUpId: f._id });
      queued++;
    }
    // Sent but not answered in time
    const stale = await ctx.db.query("careFollowUps").withIndex("by_status_due", (q) => q.eq("status", "sent").lte("dueAt", now - MISSED_AFTER_MS)).take(25);
    for (const f of stale) await markMissed(ctx, f, now);
    return { queued, missed: stale.length };
  },
});

async function markMissed(ctx: MutationCtx, f: Doc<"careFollowUps">, now: number) {
  await ctx.db.patch(f._id, { status: "missed" });
  const plan = await ctx.db.get(f.planId);
  if (!plan || plan.status !== "active") return;
  const missed = (plan.missedCheckIns ?? 0) + 1;
  await ctx.db.patch(plan._id, { missedCheckIns: missed });
  await appendCareEvent(ctx, plan.sessionId, { type: "checkin_missed", payload: { day: f.day, missedInARow: missed }, actor: "system" }, now);
  if (missed >= MISSED_LIMIT) {
    await openFollowUpCase(ctx, {
      plan,
      trigger: "followup_rule",
      priority: "normal",
      reasonCodes: ["MISSED_CHECK_INS"],
      summary: { missedInARow: missed, lastPain: plan.latestPain ?? null, baselinePain: plan.baselinePain ?? null },
      why: "a member on a self-guided plan has missed two check-ins.",
      now,
    });
  }
  if (f.final) {
    await ctx.db.patch(plan._id, { status: "completed", completedAt: now, stoppedReason: "no_final_check_in" });
    await appendCareEvent(ctx, plan.sessionId, { type: "plan_completed", payload: { reason: "no_final_check_in", baselinePain: plan.baselinePain ?? null, lastPain: plan.latestPain ?? null }, actor: "system" }, now);
  }
}

/** Makes the check-in's link (randomness is real in actions) and hands it to Joy. */
export const sendCheckIn = internalAction({
  args: { followUpId: v.id("careFollowUps") },
  handler: async (ctx, args) => {
    const token = newCareToken();
    await ctx.runMutation(markSentRef, { followUpId: args.followUpId, token, tokenHash: await hashCareToken(token) });
    return null;
  },
});

export const markCheckInSent = internalMutation({
  args: { followUpId: v.id("careFollowUps"), token: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const f = await ctx.db.get(args.followUpId);
    if (!f || f.status !== "scheduled") return null;
    const plan = await ctx.db.get(f.planId);
    if (!plan || plan.status !== "active") {
      await ctx.db.patch(f._id, { status: "cancelled" });
      return null;
    }
    const now = Date.now();
    await ctx.db.patch(f._id, { status: "sent", sentAt: now, dueAt: now, tokenHash: args.tokenHash, tokenExpiresAt: now + CHECKIN_LINK_TTL_MS });
    await appendCareEvent(ctx, plan.sessionId, { type: "checkin_sent", payload: { day: f.day }, actor: "system" }, now);
    const phone = await memberPhone(ctx, plan);
    if (!plan.whatsappOptIn || plan.optedOutAt || !phone || isMadeUpNumber(phone)) return null;
    const org = plan.orgId ? await ctx.db.get(plan.orgId) : null;
    const text = [
      `Hello, it's Joy from Rehabify${org ? `, with ${org.name}` : ""}. It's day ${f.day} of your exercise plan.`,
      `How are you doing? Answer 2 or 3 quick questions here (it takes a minute): ${publicAppUrl()}/care/followup/${args.token}`,
      f.final ? "This is your last check-in for this plan." : "If anything gets worse before then, open the link and tap \"Talk to a clinician\".",
      "Reply STOP to stop these messages.",
    ].join("\n\n");
    await queueJoyCareMessage(ctx, { eventId: `care-checkin-${f._id}`, phone, text, kind: "checkin_due" }, now);
    return null;
  },
});

/**
 * Recording the sales demo (command line only): sends a demo plan's next check-in now and returns
 * its link (demo plans have made-up numbers, so Joy never messages them). Demo plans only.
 */
export const demoCheckInLinkInternal = internalAction({
  args: {},
  handler: async (ctx): Promise<{ url: string | null }> => {
    const followUpId = await ctx.runQuery(nextDemoCheckInRef, {});
    if (!followUpId) return { url: null };
    const token = newCareToken();
    await ctx.runMutation(markSentRef, { followUpId, token, tokenHash: await hashCareToken(token) });
    return { url: `${publicAppUrl()}/care/followup/${token}` };
  },
});

export const nextDemoCheckIn = internalQuery({
  args: {},
  handler: async (ctx) => {
    const plans = await ctx.db.query("carePlans").withIndex("by_status", (q) => q.eq("status", "active")).order("desc").take(50);
    for (const plan of plans) {
      if (!plan.isDemo) continue;
      const next = (await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect()).find((f) => f.status === "scheduled");
      if (next) return next._id;
    }
    return null;
  },
});
const nextDemoCheckInRef = makeFunctionReference<"query", Record<string, never>, Id<"careFollowUps"> | null>("careFollowUps:nextDemoCheckIn");

// ── The check-in page ───────────────────────────────────────────────────────────────────────────

async function checkInForToken(ctx: Ctx, token: string, now: number) {
  if (token.length < 20 || token.length > 128 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const tokenHash = await hashCareToken(token);
  const f = await ctx.db.query("careFollowUps").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
  if (!f || (f.tokenExpiresAt ?? 0) <= now) return null;
  return f;
}

export const checkInView = query({
  args: { serverSecret: v.string(), token: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const f = await checkInForToken(ctx, args.token, now);
    if (!f) return null;
    const plan = await ctx.db.get(f.planId);
    const session = plan ? await ctx.db.get(plan.sessionId) : null;
    if (!plan || !session) return null;
    const org = plan.orgId ? await ctx.db.get(plan.orgId) : null;
    const { def } = await loadSessionState(ctx, session);
    const nodes = [];
    for (const n of def ? followUpNodes(def) : []) nodes.push({ node: localizeNodeView(toNodeView(n), def!.meta.id, session.locale), clip: await clipFor(ctx, session, n.id) });
    const openCase = (await ctx.db.query("careCases").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect()).find(
      (c) => c.status !== "resolved" && c.status !== "cancelled"
    );
    return {
      day: f.day,
      final: f.final === true,
      status: f.status,
      result: f.status === "completed" ? { level: f.level ?? "ok", reasonCodes: f.reasonCodes ?? [] } : null,
      planStatus: plan.status,
      planTitle: plan.title ?? "Your exercise plan",
      isDemo: plan.isDemo === true,
      locale: session.locale ?? "en",
      org: org ? { name: org.name, emergencyNumber: org.emergencyNumber ?? null } : null,
      nodes,
      caseRef: openCase?.caseRef ?? null,
    };
  },
});

export const submitCheckIn = mutation({
  args: {
    serverSecret: v.string(),
    token: v.string(),
    answers: v.record(v.string(), v.any()),
    adherence: v.string(),
    satisfaction: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const f = await checkInForToken(ctx, args.token, now);
    if (!f) throw new ConvexError("This check-in link has expired. Joy will send the next one.");
    if (f.status === "completed") return { level: f.level ?? "ok", caseRef: null, alreadyDone: true };
    if (f.status !== "sent" && f.status !== "missed") throw new ConvexError("This check-in is closed.");
    const plan = await ctx.db.get(f.planId);
    const session = plan ? await ctx.db.get(plan.sessionId) : null;
    if (!plan || !session) throw new ConvexError("This check-in is closed.");
    if (plan.status !== "active" && plan.status !== "escalated") throw new ConvexError("This plan has finished. Message Joy if you need more help.");
    if (!(ADHERENCE as readonly string[]).includes(args.adherence)) throw new ConvexError("Tell us how often you did your exercises.");
    const satisfaction = args.satisfaction;
    if (satisfaction !== undefined && (!Number.isInteger(satisfaction) || satisfaction < 1 || satisfaction > 5)) throw new ConvexError("Choose from 1 to 5.");

    const { def, state } = await loadSessionState(ctx, session);
    const answers: Record<string, Answer> = {};
    for (const [nodeId, raw] of Object.entries(args.answers).slice(0, 10)) {
      const a = cleanAnswer(raw);
      if (a !== null) answers[nodeId.slice(0, 64)] = a;
    }
    const result =
      def && state
        ? evaluateFollowUp(def, state, answers)
        : { level: "CLINICIAN" as const, reasonCodes: ["PATHWAY_INVALID"], ruleIds: [] as string[] };
    const painNode = def ? followUpNodes(def).find((n) => n.kind === "scale") : undefined;
    const pain = painNode && typeof answers[painNode.id] === "number" ? (answers[painNode.id] as number) : undefined;

    await ctx.db.patch(f._id, {
      status: "completed",
      completedAt: now,
      answers: { ...answers, adherence: args.adherence, ...(satisfaction !== undefined ? { satisfaction } : {}) },
      pain,
      level: result.level,
      reasonCodes: result.reasonCodes,
      tokenExpiresAt: now + HOUR, // the result page can still be read for a little while
    });
    await ctx.db.patch(plan._id, { missedCheckIns: 0, ...(pain !== undefined ? { latestPain: pain } : {}) });
    await appendCareEvent(
      ctx,
      plan.sessionId,
      { type: "checkin_completed", payload: { day: f.day, answers, adherence: args.adherence as Adherence, satisfaction: satisfaction ?? null, level: result.level, reasonCodes: result.reasonCodes, ruleIds: result.ruleIds }, actor: "member" },
      now
    );

    let caseRef: string | null = null;
    if (result.level !== "ok") {
      const urgent = result.level === "URGENT_MEDICAL";
      const opened = await openFollowUpCase(ctx, {
        plan,
        trigger: urgent ? "urgent" : "followup_rule",
        priority: urgent ? "urgent" : "high",
        reasonCodes: result.reasonCodes,
        ruleIds: result.ruleIds,
        summary: { day: f.day, baselinePain: plan.baselinePain ?? null, pain: pain ?? null, adherence: args.adherence, answers },
        why: urgent ? "a new red flag at a check-in." : `a check-in on day ${f.day} needs a physiotherapist (${result.reasonCodes.join(", ")}).`,
        now,
      });
      caseRef = opened.caseRef;
      // No self-guided steps after an urgent answer
      if (urgent) {
        await ctx.db.patch(plan._id, { status: "stopped", stoppedReason: "urgent", completedAt: now });
        await cancelRemaining(ctx, plan._id);
      } else {
        await ctx.db.patch(plan._id, { status: "escalated" });
      }
    } else if (f.final) {
      await ctx.db.patch(plan._id, { status: "completed", completedAt: now, endPain: pain, satisfaction });
      await cancelRemaining(ctx, plan._id);
      const done = await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect();
      await appendCareEvent(
        ctx,
        plan.sessionId,
        {
          type: "plan_completed",
          payload: { reason: "finished", baselinePain: plan.baselinePain ?? null, endPain: pain ?? null, satisfaction: satisfaction ?? null, checkInsAnswered: done.filter((d) => d.status === "completed").length + 1, checkIns: done.length },
          actor: "system",
        },
        now
      );
      const phone = await memberPhone(ctx, plan);
      if (plan.whatsappOptIn && !plan.optedOutAt && phone && !isMadeUpNumber(phone)) {
        const better = plan.baselinePain !== undefined && pain !== undefined && pain < plan.baselinePain;
        await queueJoyCareMessage(
          ctx,
          {
            eventId: `care-plan-done-${plan._id}`,
            phone,
            kind: "programme_complete",
            text: [
              `Well done for finishing your ${plan.weeks}-week plan.${better ? ` Your pain went from ${plan.baselinePain} to ${pain} out of 10.` : ""}`,
              "Keep moving with the exercises that helped. If the pain comes back or gets worse, open your Rehabify Care link again any time.",
            ].join("\n\n"),
          },
          now
        );
      }
    }
    await logCareAudit(ctx, { actorKind: "member", orgId: plan.orgId, action: "care_checkin_completed", entity: "careFollowUp", entityId: f._id, metadata: { day: f.day, level: result.level } }, now);
    return { level: result.level, caseRef, alreadyDone: false };
  },
});

// ── "Talk to a clinician" from a plan or check-in, and STOP ─────────────────────────────────────

export const requestClinicianFromPlan = mutation({
  args: { serverSecret: v.string(), token: v.string(), channel: v.string(), bestTime: v.optional(v.string()), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const plan = await planForToken(ctx, args.token, now);
    if (!plan) throw new ConvexError("This link has expired. Message Joy on WhatsApp and a clinician will call you.");
    const channel = (["whatsapp_call", "video", "in_person", "home"] as const).find((c) => c === args.channel) ?? "whatsapp_call";
    const opened = await openFollowUpCase(ctx, {
      plan,
      trigger: "member_request",
      priority: "high",
      reasonCodes: ["MEMBER_REQUEST"],
      summary: { from: "plan", channel, bestTime: args.bestTime ?? null, lastPain: plan.latestPain ?? null, baselinePain: plan.baselinePain ?? null },
      why: "a member on a self-guided plan asked to talk to a physiotherapist.",
      now,
    });
    await ctx.db.patch(opened.caseId, { contactPreference: { channel, bestTime: args.bestTime?.slice(0, 40) } });
    const note = args.note?.trim().slice(0, 500);
    if (note) await ctx.db.insert("careCaseNotes", { caseId: opened.caseId, author: "member", text: note, createdAt: now });
    await appendCareEvent(ctx, plan.sessionId, { type: "human_requested", payload: { from: "plan", channel }, actor: "member" }, now);
    return { caseRef: opened.caseRef };
  },
});

/**
 * STOP to Joy from a Care member's number (joyOperations care_stop): stops check-in messages for
 * that number's active plans. The plans carry on; the member can still open their links.
 */
export async function stopCareMessages(ctx: MutationCtx, phone: string): Promise<{ stopped: boolean; plans: number }> {
  const now = Date.now();
  let plans = 0;
  // HMOs are few; each one's roster is looked up by number
  const enrolees: Doc<"enrolees">[] = [];
  for (const org of await ctx.db.query("organisations").take(500)) {
    enrolees.push(...(await ctx.db.query("enrolees").withIndex("by_org_phone", (q) => q.eq("orgId", org._id).eq("phoneE164", phone)).collect()));
  }
  for (const e of enrolees.filter((row) => row.patientId)) {
    const patientId = e.patientId!;
    for (const plan of await ctx.db.query("carePlans").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect()) {
      if (plan.status !== "active" || plan.optedOutAt) continue;
      await ctx.db.patch(plan._id, { optedOutAt: now });
      await appendCareEvent(ctx, plan.sessionId, { type: "whatsapp_opt_out", actor: "member" }, now);
      plans++;
    }
  }
  return { stopped: plans > 0, plans };
}
