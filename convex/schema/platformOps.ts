import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Platform-wide trust, safety and operations tables (owner, 4 Dec 2026: "build" the gap list for
 * clinicians, platform admin and Rehabify as a whole).
 */
export const platformOpsTables = {
  // A report on a public review (marketplace/reviews.ts): three open reports hide it until an
  // admin looks (Admin › Public reviews)
  reviewReports: defineTable({
    reviewId: v.id("marketplaceReviews"),
    reporterId: v.id("users"),
    reason: v.string(),
    status: v.union(v.literal("open"), v.literal("closed")),
    createdAt: v.number(),
    closedAt: v.optional(v.number()),
    closedBy: v.optional(v.id("users")),
  })
    .index("by_review", ["reviewId"])
    .index("by_status", ["status"]),

  // A clinician's private calendar feed (calendarFeeds.ts): a secret link Outlook, Apple Calendar
  // or Google subscribe to, served at /api/calendar/<token>
  calendarFeeds: defineTable({
    userId: v.id("users"),
    token: v.string(),
    // Off: events show initials only (the calendar may be on a shared or locked-screen device)
    showNames: v.boolean(),
    createdAt: v.number(),
    lastFetchedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_token", ["token"]),
};
