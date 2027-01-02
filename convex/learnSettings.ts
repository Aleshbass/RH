/** Learn's settings window: what someone came for, their usual study time, and what they've paid. */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { PLAN_MINUTES } from "../lib/learn/study";
import { requireUser, signedIn } from "./learnStudy";

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const user = await signedIn(ctx);
    if (!user) return null;
    const profile = await ctx.db
      .query("learnProfiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    const payments = await ctx.db
      .query("learnPlanPayments")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(60);
    return {
      goal: profile?.goal ?? null,
      minutesPerDay: profile?.minutesPerDay ?? null,
      payments: payments
        .filter((p) => p.status === "paid" || p.status === "refunded")
        .slice(0, 20)
        .map((p) => ({ id: p._id, plan: p.plan, amountKobo: p.paidKobo ?? p.amountKobo, at: p.paidAt ?? p.createdAt, refunded: p.status === "refunded", byLink: p.byLink })),
    };
  },
});

export const saveAims = mutation({
  args: {
    goal: v.optional(v.union(v.literal("exam"), v.literal("lectures"), v.literal("patients"), v.literal("course"), v.literal("msk"), v.literal("certificate"))),
    minutesPerDay: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    if (args.minutesPerDay !== undefined && !(PLAN_MINUTES as readonly number[]).includes(args.minutesPerDay)) throw new ConvexError("Pick one of the times shown.");
    const profile = await ctx.db
      .query("learnProfiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    if (!profile) throw new ConvexError("Tell us about you first.");
    await ctx.db.patch(profile._id, {
      ...(args.goal ? { goal: args.goal } : {}),
      ...(args.minutesPerDay ? { minutesPerDay: args.minutesPerDay } : {}),
      updatedAt: Date.now(),
    });
    return null;
  },
});
