import { defineTable } from "convex/server";
import { v } from "convex/values";

/** Added up as calls happen (helpers/aiMeter.ts). Never holds prompts, answers or phone numbers. */
const counters = {
  calls: v.number(),
  failed: v.number(),
  inputTokens: v.number(),
  outputTokens: v.number(),
  characters: v.number(), // spoken by a voice
  seconds: v.number(), // of audio heard, or video made
  searches: v.number(), // web searches
  costUsd: v.number(), // estimated from list prices
  unpriced: v.number(), // calls we have no price for, so costUsd leaves them out
};

export const aiUsageTables = {
  // Admin › AI usage (convex/aiUsage.ts): one row per Lagos day, feature, provider and model
  aiUsageDaily: defineTable({
    day: v.string(),
    feature: v.string(),
    provider: v.string(),
    model: v.string(),
    kind: v.string(),
    ...counters,
  }).index("by_day", ["day", "feature", "provider", "model", "kind"]),

  // The same, per person: one row per Lagos day, person and feature. `person` is a user id,
  // "system" for work nobody asked for by hand, or "wa:…" (a keyed code, not the number) for
  // someone who writes to Joy without an account.
  aiUsagePeople: defineTable({
    day: v.string(),
    person: v.string(),
    userId: v.optional(v.id("users")),
    feature: v.string(),
    lastAt: v.number(),
    ...counters,
  }).index("by_day", ["day", "person", "feature"]),

  // What's left with each AI provider: read from the provider where it says, else worked out from
  // the credit an admin typed in, less the estimated cost since
  aiProviderStatus: defineTable({
    provider: v.string(),
    unit: v.optional(v.union(v.literal("usd"), v.literal("credits"))),
    left: v.optional(v.number()),
    limit: v.optional(v.number()),
    plan: v.optional(v.string()),
    resetsAt: v.optional(v.number()),
    checkedAt: v.optional(v.number()),
    error: v.optional(v.string()),
    // Typed in by an admin
    enteredUsd: v.optional(v.number()),
    enteredAt: v.optional(v.number()),
    enteredBy: v.optional(v.id("users")),
    spentSinceUsd: v.optional(v.number()),
    // The provider refused a call because the account is out of credit; cleared by the next success
    outOfCreditAt: v.optional(v.number()),
    // The alert last sent (email, bell, push and pop-up); cleared when there is credit again
    alertLevel: v.optional(v.union(v.literal("low"), v.literal("empty"))),
    alertAt: v.optional(v.number()),
  }).index("by_provider", ["provider"]),

  // The balance as it was each day (last reading), for the charts and the "runs out on" forecast
  aiBalanceHistory: defineTable({
    provider: v.string(),
    day: v.string(),
    left: v.number(),
    at: v.number(),
  }).index("by_provider_day", ["provider", "day"]),
};
