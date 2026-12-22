/**
 * Joy and Rehabify Care members on WhatsApp (build prompt P10, "Joy chat safety").
 *
 * When a member with an active plan messages Joy (joyOperations care_member_message, only for numbers
 * Joy doesn't know as a patient), the reply comes from fixed rules (lib/care/joyChat.ts), never an
 * LLM: approved answers about the plan, check-ins, stopping messages, cost and privacy; anything
 * about symptoms or medicines (or anything not understood) gets "I'll ask a physiotherapist" and a
 * case with the member's words; urgent words get the urgent reply and an urgent case. Joy never
 * changes a plan. Every exchange is logged on the member's timeline.
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendCareEvent, hashCareToken, logCareAudit, newCareToken } from "./helpers/careOrg";
import { openFollowUpCase } from "./helpers/careCases";
import { publicAppUrl } from "./helpers/appUrl";
import { isMadeUpNumber, PLAN_LINK_GRACE_MS, queueJoyCareMessage } from "./carePlans";
import { decideJoyReply } from "../lib/care/joyChat";

const DAY = 24 * 60 * 60 * 1000;
const resendRef = makeFunctionReference<"action", { planId: Id<"carePlans"> }, null>("careJoyChat:resendPlanLink");
const storeRef = makeFunctionReference<"mutation", { planId: Id<"carePlans">; token: string; tokenHash: string }, null>("careJoyChat:storeResentLink");

/** The member's newest active (or paused) plan for this WhatsApp number, across HMOs. */
async function activePlanForPhone(ctx: MutationCtx, phone: string): Promise<Doc<"carePlans"> | null> {
  const plans: Doc<"carePlans">[] = [];
  for (const org of await ctx.db.query("organisations").take(500)) {
    for (const e of await ctx.db.query("enrolees").withIndex("by_org_phone", (q) => q.eq("orgId", org._id).eq("phoneE164", phone)).collect()) {
      if (!e.patientId) continue;
      const patientId = e.patientId;
      for (const p of await ctx.db.query("carePlans").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect()) {
        if (p.status === "active" || p.status === "escalated") plans.push(p);
      }
    }
  }
  plans.sort((a, b) => b.startedAt - a.startedAt);
  return plans[0] ?? null;
}

export async function careMemberMessage(ctx: MutationCtx, args: { phone: string; text: string }): Promise<{ handled: boolean; reply?: string; caseRef?: string; topic?: string }> {
  const text = (args.text ?? "").trim();
  if (!text) return { handled: false };
  const plan = await activePlanForPhone(ctx, args.phone);
  if (!plan) return { handled: false };
  const now = Date.now();
  const d = decideJoyReply(text);
  await appendCareEvent(ctx, plan.sessionId, { type: "joy_chat", payload: { topic: d.topic, text: text.slice(0, 500) }, actor: "member" }, now);

  let caseRef: string | undefined;
  if (d.openCase) {
    const urgent = d.openCase === "urgent";
    const opened = await openFollowUpCase(ctx, {
      plan,
      trigger: urgent ? "urgent" : "member_request",
      priority: d.openCase,
      reasonCodes: [urgent ? "URGENT_MESSAGE" : d.topic === "talk_to_person" ? "MEMBER_REQUEST" : "MEMBER_MESSAGE"],
      summary: { from: "whatsapp", topic: d.topic, lastPain: plan.latestPain ?? null, baselinePain: plan.baselinePain ?? null },
      why: urgent ? "a member on a self-guided plan sent Joy urgent symptoms." : "a member on a self-guided plan messaged Joy and needs a physiotherapist.",
      now,
    });
    caseRef = opened.caseRef;
    await ctx.db.insert("careCaseNotes", { caseId: opened.caseId, author: "member", text: `On WhatsApp: ${text.slice(0, 1000)}`, createdAt: now });
    // No self-guided steps while an urgent message is looked at
    if (urgent && plan.status === "active") await ctx.db.patch(plan._id, { status: "escalated" });
  }
  if (d.topic === "resend_link") await ctx.scheduler.runAfter(0, resendRef, { planId: plan._id });

  const reply = caseRef ? `${d.reply} Your reference is ${caseRef}.` : d.reply;
  await appendCareEvent(ctx, plan.sessionId, { type: "joy_reply", payload: { topic: d.topic, caseRef: caseRef ?? null }, actor: "system" }, now);
  await logCareAudit(ctx, { actorKind: "member", orgId: plan.orgId, action: "care_joy_chat", entity: "carePlan", entityId: plan._id, metadata: { topic: d.topic, caseRef: caseRef ?? null } }, now);
  return { handled: true, reply, caseRef, topic: d.topic };
}

/** LINK: a fresh plan link on WhatsApp (randomness is real in actions). */
export const resendPlanLink = internalAction({
  args: { planId: v.id("carePlans") },
  handler: async (ctx, args) => {
    const token = newCareToken();
    await ctx.runMutation(storeRef, { planId: args.planId, token, tokenHash: await hashCareToken(token) });
    return null;
  },
});

export const storeResentLink = internalMutation({
  args: { planId: v.id("carePlans"), token: v.string(), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    if (!plan || (plan.status !== "active" && plan.status !== "escalated")) return null;
    const session = await ctx.db.get(plan.sessionId);
    const enrolee = session?.enroleeId ? await ctx.db.get(session.enroleeId) : null;
    const phone = enrolee?.phoneE164;
    if (!phone || isMadeUpNumber(phone)) return null;
    const now = Date.now();
    await ctx.db.insert("carePlanLinks", { planId: plan._id, tokenHash: args.tokenHash, via: "whatsapp", expiresAt: plan.startedAt + plan.weeks * 7 * DAY + PLAN_LINK_GRACE_MS, createdAt: now });
    await queueJoyCareMessage(ctx, { eventId: `care-plan-link-${plan._id}-${now}`, phone, kind: "plan_link_resent", text: `Here's your exercise plan: ${publicAppUrl()}/care/plan/${args.token}` }, now);
    return null;
  },
});
