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

  // Whether a person has two-step sign-in on in Clerk, as our server last checked it
  // (adminSecurity.ts). Admins need it when the switch is on.
  adminSecurity: defineTable({
    userId: v.id("users"),
    twoFactorEnabled: v.boolean(),
    checkedAt: v.number(),
  }).index("by_user", ["userId"]),

  // Admin › Support desk (supportDesk.ts): who is handling an item from any queue, by when, and a
  // note. The item itself stays in its own table; this only adds the desk's assignment.
  deskAssignments: defineTable({
    kind: v.string(), // "care", "inquiry", "physio_report", "refund", "bank_transfer", "access", "safety", "agreement", "licence", "review", "visit_problem", ...
    refId: v.string(),
    assigneeId: v.optional(v.id("users")),
    dueAt: v.optional(v.number()),
    note: v.optional(v.string()),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  })
    .index("by_ref", ["kind", "refId"])
    .index("by_assignee", ["assigneeId"]),

  // Possible fraud or abuse for an admin to look at (fraudFlags.ts): a chat message that asks a
  // Rehabify patient to pay outside Rehabify, and similar. One row per thing flagged.
  fraudFlags: defineTable({
    kind: v.string(), // "off_platform_message", ...
    subjectUserId: v.optional(v.id("users")), // whose behaviour (e.g. the physio)
    otherUserId: v.optional(v.id("users")), // e.g. the patient
    refId: v.optional(v.string()), // the message, payment…
    excerpt: v.optional(v.string()),
    status: v.union(v.literal("open"), v.literal("dismissed"), v.literal("actioned")),
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    decidedBy: v.optional(v.id("users")),
    note: v.optional(v.string()),
  })
    .index("by_status", ["status", "createdAt"])
    .index("by_ref", ["kind", "refId"]),

  // A person's request about their personal data under the NDPA (dataRequests.ts): to see it,
  // correct it, delete it, or object to a use. Answered within 30 days.
  dataRequests: defineTable({
    kind: v.union(v.literal("access"), v.literal("correction"), v.literal("deletion"), v.literal("objection"), v.literal("other")),
    personUserId: v.optional(v.id("users")),
    name: v.string(),
    contact: v.string(), // email or phone it came from
    channel: v.optional(v.string()), // "email", "whatsapp", "phone", "in app"
    details: v.string(),
    receivedAt: v.number(),
    dueAt: v.number(),
    status: v.union(v.literal("open"), v.literal("done"), v.literal("refused")),
    outcome: v.optional(v.string()),
    loggedBy: v.id("users"),
    closedAt: v.optional(v.number()),
    closedBy: v.optional(v.id("users")),
  })
    .index("by_status", ["status", "dueAt"])
    .index("by_person", ["personUserId"]),

  // Small admin switches and values for operations (helpers/opsSettings.ts), one row per key
  opsSettings: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.id("users")),
  }).index("by_key", ["key"]),

  // A physio's renewed licence, waiting for an admin to check it (licences.ts). Approving sets the
  // new expiry on their profile and lifts a listing paused for the lapsed licence.
  licenceRenewals: defineTable({
    userId: v.id("users"),
    profileId: v.id("physiotherapistProfiles"),
    licenseNumber: v.string(),
    expiryDate: v.string(), // YYYY-MM-DD
    documentId: v.optional(v.id("physiotherapistDocuments")),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("rejected")),
    submittedAt: v.number(),
    decidedAt: v.optional(v.number()),
    decidedBy: v.optional(v.id("users")),
    note: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),
};
