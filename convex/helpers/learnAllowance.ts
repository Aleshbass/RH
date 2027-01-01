/**
 * How much AI a learner has left (lib/learn/plans.ts). Spent before the AI is called, from the plan
 * that ends first; without a plan, from the month's free allowance. Given back if the AI fails.
 * Administrators and instructors aren't limited.
 */
import { ConvexError } from "convex/values";
import { makeFunctionReference } from "convex/server";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { lagosMonth } from "../../lib/learn/points";
import { FREE_CREDITS, NEEDS_PLAN } from "../../lib/learn/plans";

type Ctx = QueryCtx | MutationCtx;
export const isLearnTeam = (user: Doc<"users"> | null | undefined) => Boolean(user && !user.deletedAt && (user.role === "admin" || user.role === "learn_instructor"));

/** Passes in use now, the one that ends first at the front. */
export async function passesNow(ctx: Ctx, userId: Id<"users">, now = Date.now()) {
  const rows = await ctx.db
    .query("learnPasses")
    .withIndex("by_user", (q) => q.eq("userId", userId).gt("endsAt", now))
    .take(50);
  return rows.filter((p) => p.status === "active" && p.startsAt <= now);
}

export const freeUse = (ctx: Ctx, userId: Id<"users">, now = Date.now()) =>
  ctx.db
    .query("learnFreeUse")
    .withIndex("by_user_month", (q) => q.eq("userId", userId).eq("month", lagosMonth(now)))
    .first();

export async function spendAi(ctx: MutationCtx, user: Doc<"users">, credits: number): Promise<void> {
  if (isLearnTeam(user) || credits <= 0) return;
  const passes = await passesNow(ctx, user._id);
  if (passes.length) {
    const left = passes.reduce((n, p) => n + Math.max(0, p.credits - p.used), 0);
    if (left < credits) throw new ConvexError({ code: NEEDS_PLAN, message: "Your plan doesn't have enough AI left for this. Everything you've already made still works." });
    let need = credits;
    for (const p of passes) {
      const take = Math.min(need, Math.max(0, p.credits - p.used));
      if (take > 0) await ctx.db.patch(p._id, { used: p.used + take });
      need -= take;
    }
    return;
  }
  const row = await freeUse(ctx, user._id);
  if ((row?.used ?? 0) + credits > FREE_CREDITS) throw new ConvexError({ code: NEEDS_PLAN, message: "You don't have enough free AI left this month for this. Everything you've already made still works." });
  if (row) await ctx.db.patch(row._id, { used: row.used + credits });
  else await ctx.db.insert("learnFreeUse", { userId: user._id, month: lagosMonth(Date.now()), used: credits });
}

/** Puts back what a failed request used. */
export async function returnAi(ctx: MutationCtx, user: Doc<"users">, credits: number): Promise<void> {
  if (isLearnTeam(user)) return;
  let back = credits;
  for (const p of await passesNow(ctx, user._id)) {
    const give = Math.min(back, p.used);
    if (give > 0) await ctx.db.patch(p._id, { used: p.used - give });
    back -= give;
  }
  const row = back > 0 ? await freeUse(ctx, user._id) : null;
  if (row) await ctx.db.patch(row._id, { used: Math.max(0, row.used - back) });
}

const giveBackRef = makeFunctionReference<"mutation", { credits: number }, null>("learnPlans:giveBack");
/** Runs AI work that has been paid for in credits; if it fails, the credits go back. */
export async function orGiveBack<T>(ctx: Pick<ActionCtx, "runMutation">, credits: number, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    await ctx.runMutation(giveBackRef, { credits }).catch(() => null);
    throw err;
  }
}
