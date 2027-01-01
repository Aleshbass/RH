/**
 * Rehabify Learn plans (Jan 2027): Pro, Starter and the exam pass, paid once through Paystack by the
 * learner or by anyone with their "Ask a parent to pay" link. Prices and allowances: lib/learn/plans.ts.
 * Spending the allowance: helpers/learnAllowance.ts. Tables: schema/learnPlans.ts.
 *
 * - References are LPLAN_<payment id>_<ms>. A plan starts only from Paystack's own word: the signed
 *   webhook, our verify call, or the reconciliation job. All three end in completePayment (safe to repeat).
 * - The pay link shows the learner's first name and nothing else about them.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { paystackRequest } from "./clinicBilling";
import { checkoutOrigin, fetchPaystackTransaction } from "./learn";
import { liveCaseAreas, requireUser, signedIn, useLimit } from "./learnStudy";
import { randomToken } from "./helpers/exerciseCrypto";
import { requireAdmin } from "./helpers/partnerAccess";
import { freeUse, isLearnTeam, passesNow, returnAi } from "./helpers/learnAllowance";
import { verifyPaystackSignature } from "./helpers/paystackSignature";
import { initializeWithRouting, rehabifyOnlySplit } from "./helpers/paystackRouting";
import { insertNotification } from "./helpers/pushNotify";
import { isJoyLoginEmail } from "../lib/auth/joyLoginEmail";
import { FREE_CREDITS, LEARN_PLANS, PLAN_IDS, type PlanId } from "../lib/learn/plans";
import { lagosMonth } from "../lib/learn/points";

const LEARN_URL = (process.env.LEARN_PUBLIC_URL ?? "https://learn.physioaroundme.com").replace(/\/+$/, "");
const DAY = 86_400_000;
const REFERENCE = /^LPLAN_([^_]+)_\d+$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const planArg = v.union(v.literal("pro"), v.literal("starter"), v.literal("exam"));
type Ctx = QueryCtx | MutationCtx;

const firstName = (user: Doc<"users">) => user.firstName?.trim().split(/\s+/)[0]?.slice(0, 40) || "this student";
const ownEmail = (user: Doc<"users">) => (user.email && EMAIL.test(user.email) && !isJoyLoginEmail(user.email) ? user.email : null);
/** Starter is mostly the patients on the 3D body: nothing to sell until students can open some. */
const plansOnSale = async (ctx: Ctx): Promise<PlanId[]> => {
  const patients = (await liveCaseAreas(ctx)).length > 0;
  return PLAN_IDS.filter((id) => id !== "starter" || patients);
};

/** What this learner has now, and what they can buy. */
export const state = query({
  args: {},
  handler: async (ctx) => {
    const onSale = await plansOnSale(ctx);
    const user = await signedIn(ctx);
    const patients = (await liveCaseAreas(ctx)).length > 0;
    if (!user) return { signedIn: false as const, onSale, patients };
    const passes = await passesNow(ctx, user._id);
    const used = (await freeUse(ctx, user._id))?.used ?? 0;
    return {
      signedIn: true as const,
      onSale,
      patients,
      team: isLearnTeam(user),
      needEmail: ownEmail(user) === null,
      passes: passes.map((p) => ({ plan: p.plan, endsAt: p.endsAt, credits: p.credits, left: Math.max(0, p.credits - p.used) })),
      free: { credits: FREE_CREDITS, left: Math.max(0, FREE_CREDITS - used) },
    };
  },
});

async function linkOwner(ctx: Ctx, code: string) {
  const link = /^[A-Za-z0-9]{20}$/.test(code)
    ? await ctx.db
        .query("learnPayLinks")
        .withIndex("by_code", (q) => q.eq("code", code))
        .first()
    : null;
  const user = link ? await ctx.db.get(link.userId) : null;
  return user && !user.deletedAt ? user : null;
}

/** The page someone else pays from: a first name and the plans. */
export const payLink = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const user = await linkOwner(ctx, args.code);
    return user ? { firstName: firstName(user), onSale: await plansOnSale(ctx), patients: (await liveCaseAreas(ctx)).length > 0 } : null;
  },
});

const keepLinkRef = makeFunctionReference<"mutation", { code: string }, string>("learnPlans:keepLink");
export const keepLink = internalMutation({
  args: { code: v.string() },
  handler: async (ctx, args): Promise<string> => {
    const user = await requireUser(ctx);
    const have = await ctx.db
      .query("learnPayLinks")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (have) return have.code;
    await ctx.db.insert("learnPayLinks", { code: args.code, userId: user._id, createdAt: Date.now() });
    return args.code;
  },
});

/** This learner's own pay link (the same one each time). The code is made here, where randomness is real. */
export const myPayLink = action({
  args: {},
  handler: async (ctx): Promise<{ code: string }> => ({ code: await ctx.runMutation(keepLinkRef, { code: randomToken(20) }) }),
});

// ─────────────────────────────────────────────────────────────────────────────
// Paying
// ─────────────────────────────────────────────────────────────────────────────

type Prepared = { paymentId: Id<"learnPlanPayments">; amountKobo: number; email: string; reference: string };
const prepareRef = makeFunctionReference<"mutation", { plan: PlanId; code?: string; email?: string }, Prepared>("learnPlans:prepare");

export const prepare = internalMutation({
  args: { plan: planArg, code: v.optional(v.string()), email: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Prepared> => {
    const user = args.code !== undefined ? await linkOwner(ctx, args.code) : await requireUser(ctx);
    if (!user) throw new ConvexError("This link doesn't work any more. Ask for a new one.");
    if (!(await plansOnSale(ctx)).includes(args.plan)) throw new ConvexError("That plan isn't available yet.");
    const typed = args.email?.trim().toLowerCase();
    const email = typed || (args.code === undefined ? ownEmail(user) : null);
    if (!email || !EMAIL.test(email) || email.length > 200) throw new ConvexError("Add an email address for the receipt.");
    await useLimit(ctx, `plan-pay:${user._id}`, 12, 60 * 60_000, "Too many payment attempts. Wait a little and try again.");
    const now = Date.now();
    const amountKobo = LEARN_PLANS[args.plan].priceKobo;
    const paymentId = await ctx.db.insert("learnPlanPayments", { userId: user._id, plan: args.plan, amountKobo, status: "pending", byLink: args.code !== undefined, createdAt: now });
    const reference = `LPLAN_${paymentId}_${now}`;
    await ctx.db.patch(paymentId, { reference });
    return { paymentId, amountKobo, email, reference };
  },
});

/** Starts the Paystack page. With `code`, for the learner whose link it is; no account needed. */
export const startCheckout = action({
  args: { plan: planArg, code: v.optional(v.string()), email: v.optional(v.string()), returnOrigin: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ url: string }> => {
    const { returnOrigin, ...rest } = args;
    const made = await ctx.runMutation(prepareRef, rest);
    const origin = checkoutOrigin(returnOrigin);
    const plan = LEARN_PLANS[args.plan];
    // Rehabify's own revenue: with money routing on, to Rehabify's sub-account
    const split = await rehabifyOnlySplit(ctx);
    const data = await initializeWithRouting(ctx, "learn_plan", split, { reference: made.reference, amountKobo: made.amountKobo }, (routed) =>
      paystackRequest("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          reference: made.reference,
          amount: made.amountKobo,
          email: made.email,
          currency: "NGN",
          callback_url: `${origin}/learn/plans/done`,
          channels: ["card", "bank", "ussd", "bank_transfer"],
          ...routed,
          metadata: {
            source: "rehabify_learn_plan",
            cancel_action: args.code !== undefined ? `${origin}/learn/pay/${args.code}` : `${origin}/learn/plans`,
            custom_fields: [{ display_name: "Plan", variable_name: "plan", value: `Rehabify Learn ${plan.name} (${plan.days} days)` }],
          },
        }),
      })
    );
    const url = typeof data?.authorization_url === "string" ? data.authorization_url : "";
    if (!url.startsWith("https://")) throw new ConvexError("We couldn't start the payment. Please try again.");
    return { url };
  },
});

type Paid = { reference: string; amountKobo: number; currency: string; channel?: string };
type Result = { ok: true; plan: PlanId; firstName: string; byLink: boolean; endsAt: number } | { ok: false; reason: string };

/** Starts the plan for a payment Paystack has confirmed. Repeating it changes nothing. */
async function completePayment(ctx: MutationCtx, paid: Paid): Promise<Result> {
  const id = REFERENCE.exec(paid.reference)?.[1];
  const paymentId = id ? ctx.db.normalizeId("learnPlanPayments", id) : null;
  const payment = paymentId ? await ctx.db.get(paymentId) : null;
  if (!payment || payment.reference !== paid.reference) return { ok: false, reason: "not_found" };
  const user = await ctx.db.get(payment.userId);
  const name = user ? firstName(user) : "this student";
  const now = Date.now();
  if (payment.status === "paid") {
    const pass = await ctx.db
      .query("learnPasses")
      .withIndex("by_payment", (q) => q.eq("paymentId", payment._id))
      .first();
    return { ok: true, plan: payment.plan, firstName: name, byLink: payment.byLink, endsAt: pass?.endsAt ?? now };
  }
  if (payment.status === "refunded") return { ok: false, reason: "refunded" };
  const problem = paid.currency !== "NGN" ? "currency_mismatch" : !(paid.amountKobo >= payment.amountKobo) ? "amount_mismatch" : !user || user.deletedAt ? "account_closed" : null;
  if (problem) {
    if (payment.status !== "review") {
      await ctx.db.patch(payment._id, { status: "review", problem, paidKobo: paid.amountKobo, channel: paid.channel, paidAt: now });
      await ctx.db.insert("systemLogs", { action: "learn_plan_payment_review", type: "learn", timestamp: now, targetEntityType: "learn_plan_payment", targetEntityId: String(payment._id), details: { reference: paid.reference, problem, amountKobo: paid.amountKobo } });
    }
    return { ok: false, reason: problem };
  }
  const plan = LEARN_PLANS[payment.plan];
  // The same plan again carries on from where the last one ends
  const ahead = await ctx.db
    .query("learnPasses")
    .withIndex("by_user", (q) => q.eq("userId", payment.userId).gt("endsAt", now))
    .collect();
  const startsAt = Math.max(now, ...ahead.filter((p) => p.status === "active" && p.plan === payment.plan).map((p) => p.endsAt));
  const endsAt = startsAt + plan.days * DAY;
  await ctx.db.patch(payment._id, { status: "paid", problem: undefined, paidKobo: paid.amountKobo, channel: paid.channel, paidAt: now });
  await ctx.db.insert("learnPasses", { userId: payment.userId, plan: payment.plan, status: "active", startsAt, endsAt, credits: plan.credits, used: 0, paymentId: payment._id, createdAt: now });
  if (payment.byLink) {
    await insertNotification(ctx, {
      userId: payment.userId,
      type: "learn_plan_paid",
      priority: "medium",
      status: "pending",
      payload: { title: `Your ${plan.name} is paid for`, body: "It's ready. Turn your next lecture into cards, a test and a podcast.", link: `${LEARN_URL}/study` },
      createdAt: now,
    });
  }
  return { ok: true, plan: payment.plan, firstName: name, byLink: payment.byLink, endsAt };
}

const completeRef = makeFunctionReference<"mutation", Paid, Result>("learnPlans:completeVerified");
export const completeVerified = internalMutation({
  args: { reference: v.string(), amountKobo: v.number(), currency: v.string(), channel: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Result> => completePayment(ctx, args),
});

/** The page Paystack sends the payer back to asks Paystack itself. Only a real payment does anything. */
export const confirm = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<Result> => {
    const reference = args.reference.trim();
    if (!REFERENCE.test(reference)) return { ok: false, reason: "not_found" };
    const tx = await fetchPaystackTransaction(reference);
    if (!tx || tx.reference !== reference) return { ok: false, reason: "pending" };
    if (tx.status !== "success") return { ok: false, reason: ["failed", "abandoned", "reversed"].includes(tx.status) ? "failed" : "pending" };
    return await ctx.runMutation(completeRef, { reference, amountKobo: Number(tx.amount) || 0, currency: String(tx.currency || ""), channel: typeof tx.channel === "string" ? tx.channel : undefined });
  },
});

/** Paystack's webhook (app/api/webhooks/paystack). The signature is checked here before anything else. */
export const recordPaystackWebhook = mutation({
  args: { rawBody: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    if (!(await verifyPaystackSignature(args.rawBody, args.signature))) throw new Error("Invalid Paystack webhook signature");
    const payload = JSON.parse(args.rawBody) as { event?: string; data?: Record<string, unknown> };
    const data = payload.data ?? {};
    const reference = typeof data.reference === "string" ? data.reference : "";
    if (!reference.startsWith("LPLAN_")) return { handled: false };
    if (payload.event !== "charge.success" || (data.status !== undefined && data.status !== "success")) return { handled: true, ok: false };
    const result = await completePayment(ctx, {
      reference,
      amountKobo: Number(data.amount) || 0,
      currency: typeof data.currency === "string" ? data.currency : "",
      channel: typeof data.channel === "string" ? data.channel : undefined,
    });
    return { handled: true, ok: result.ok };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Looking after them
// ─────────────────────────────────────────────────────────────────────────────

export const giveBack = internalMutation({
  args: { credits: v.number() },
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    if (user) await returnAi(ctx, user, args.credits);
    return null;
  },
});

/** Daily: a month that ends within three days, or an exam pass within one, unless the next is paid for. */
export const remindEnding = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const soon = await ctx.db
      .query("learnPasses")
      .withIndex("by_end", (q) => q.gt("endsAt", now).lt("endsAt", now + 3 * DAY))
      .take(500);
    for (const pass of soon) {
      if (pass.status !== "active" || pass.remindedAt || pass.startsAt > now || (pass.plan === "exam" && pass.endsAt > now + DAY)) continue;
      const later = await ctx.db
        .query("learnPasses")
        .withIndex("by_user", (q) => q.eq("userId", pass.userId).gt("endsAt", pass.endsAt))
        .first();
      await ctx.db.patch(pass._id, { remindedAt: now });
      if (later?.status === "active") continue;
      await insertNotification(ctx, {
        userId: pass.userId,
        type: "learn_plan_ending",
        priority: "low",
        status: "pending",
        payload: { title: `Your ${LEARN_PLANS[pass.plan].name} ends soon`, body: "Nothing renews by itself. Everything you've made stays yours.", link: `${LEARN_URL}/plans` },
        createdAt: now,
      });
    }
    return null;
  },
});

/** Admin › Learn › Plans: who has one, what has been paid, and payments that need a look. */
export const adminPlans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "learnPlans:adminPlans");
    const now = Date.now();
    const current = await ctx.db
      .query("learnPasses")
      .withIndex("by_end", (q) => q.gt("endsAt", now))
      .take(2000);
    const active = current.filter((p) => p.status === "active" && p.startsAt <= now);
    const paid = await ctx.db
      .query("learnPlanPayments")
      .withIndex("by_status", (q) => q.eq("status", "paid"))
      .order("desc")
      .take(1000);
    const review = await ctx.db
      .query("learnPlanPayments")
      .withIndex("by_status", (q) => q.eq("status", "review"))
      .order("desc")
      .take(50);
    const month = paid.filter((p) => lagosMonth(p.paidAt ?? p.createdAt) === lagosMonth(now));
    const row = async (p: Doc<"learnPlanPayments">) => {
      const who = await ctx.db.get(p.userId);
      return { id: p._id, name: [who?.firstName, who?.lastName].filter(Boolean).join(" ") || "A learner", plan: p.plan, paidKobo: p.paidKobo ?? p.amountKobo, byLink: p.byLink, at: p.paidAt ?? p.createdAt, reference: p.reference ?? "", problem: p.problem ?? null };
    };
    return {
      active: PLAN_IDS.map((id) => ({ plan: id, count: active.filter((p) => p.plan === id).length })),
      monthKobo: month.reduce((n, p) => n + (p.paidKobo ?? 0), 0),
      monthCount: month.length,
      byLink: month.filter((p) => p.byLink).length,
      recent: await Promise.all(paid.slice(0, 50).map(row)),
      review: await Promise.all(review.map(row)),
    };
  },
});
