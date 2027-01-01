import { defineTable } from "convex/server";
import { v } from "convex/values";

const plan = v.union(v.literal("pro"), v.literal("starter"), v.literal("exam"));

/** Rehabify Learn plans (Jan 2027): what was paid for, and how much AI each learner has used. */
export const learnPlansTables = {
  // One paid stretch of a plan. Buying the same plan again adds another that starts when this ends
  learnPasses: defineTable({
    userId: v.id("users"),
    plan,
    status: v.union(v.literal("active"), v.literal("refunded")),
    startsAt: v.number(),
    endsAt: v.number(),
    credits: v.number(),
    used: v.number(),
    paymentId: v.id("learnPlanPayments"),
    remindedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId", "endsAt"])
    .index("by_end", ["endsAt"])
    .index("by_payment", ["paymentId"]),

  // The free allowance, by Lagos month
  learnFreeUse: defineTable({ userId: v.id("users"), month: v.string(), used: v.number() }).index("by_user_month", ["userId", "month"]),

  learnPlanPayments: defineTable({
    userId: v.id("users"), // who it's for
    plan,
    amountKobo: v.number(),
    status: v.union(v.literal("pending"), v.literal("paid"), v.literal("review"), v.literal("refunded")),
    reference: v.optional(v.string()),
    // Paid by someone else, from the learner's link
    byLink: v.boolean(),
    paidKobo: v.optional(v.number()),
    channel: v.optional(v.string()),
    problem: v.optional(v.string()),
    paidAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_user", ["userId"]),

  // "Ask a parent to pay": whoever has the link can pay for this learner, and sees only a first name
  learnPayLinks: defineTable({ code: v.string(), userId: v.id("users"), createdAt: v.number() }).index("by_code", ["code"]).index("by_user", ["userId"]),
};
