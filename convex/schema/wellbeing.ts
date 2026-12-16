import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Joy Wellbeing (owner, 11 Dec 2026): everyday health support on WhatsApp for people who came to
 * Rehabify directly (prospects and Rehabify Care patients). Clinic and independent-physio patients
 * never get it (helpers/wellbeingRules.ts). RH decides who gets what and when (wellbeing.ts,
 * wellbeingEngine.ts); Joy runs the conversation and sends.
 *
 * Settings live in opsSettings key "wellbeing" (helpers/wellbeingRules.ts).
 */

const audience = v.union(v.literal("direct_patient"), v.literal("prospect"), v.literal("clinic"), v.literal("independent"));

const profileStatus = v.union(
  v.literal("invited"), // asked once (one-time invite), no answer yet
  v.literal("onboarding"), // said yes, still answering the questions
  v.literal("active"),
  v.literal("paused"), // the person paused (pausedUntil) or Joy paused after many ignored messages
  v.literal("paused_care"), // a clinic or independent physio now looks after them: silent, automatic
  v.literal("opted_out")
);

export const wellbeingTables = {
  // One row per person (RH patient user). Health answers (screening) live in their own table.
  wellbeingProfiles: defineTable({
    userId: v.id("users"),
    phone: v.optional(v.string()), // E.164 digits as Joy sees it, for the per-phone checks
    audience,
    status: profileStatus,
    statusReason: v.optional(v.string()), // e.g. "ignored", "care_link", "user"
    consentAt: v.optional(v.number()),
    consentVersion: v.optional(v.string()),
    consentChannel: v.optional(v.string()), // "whatsapp" | "web"
    optedOutAt: v.optional(v.number()),
    pausedUntil: v.optional(v.number()),
    invitedAt: v.optional(v.number()),
    source: v.optional(v.string()), // where they joined: after_booking, keyword, website, invite, discharge…

    // Where and when
    timezone: v.optional(v.string()), // IANA, default Africa/Lagos
    city: v.optional(v.string()),
    state: v.optional(v.string()),
    country: v.optional(v.string()),
    lat: v.optional(v.number()),
    lng: v.optional(v.number()),

    // Their day
    occupation: v.optional(v.string()),
    dayPattern: v.optional(v.string()), // sitting | standing | walking | manual | mixed
    workSetting: v.optional(v.string()), // indoors | outdoors | commuting | mixed
    activityLevel: v.optional(v.string()), // low | some | active | very_active
    goals: v.optional(v.array(v.string())),

    // What they want
    supportTypes: v.optional(v.array(v.string())), // weather, heat, movement, hydration, sleep, checkins, programmes
    frequency: v.optional(v.string()), // daily | 3_week | weekly
    sendTime: v.optional(v.string()), // HH:MM local; default 08:00
    language: v.optional(v.string()),

    // Engine bookkeeping
    lastInboundAt: v.optional(v.number()), // last time they wrote to Joy (free 24h window)
    lastSentAt: v.optional(v.number()),
    ignoredInARow: v.optional(v.number()),
    lastCountedSendId: v.optional(v.id("wellbeingSends")), // the unanswered send last counted in ignoredInARow
    weekKey: v.optional(v.string()), // ISO week the counters below belong to
    sentThisWeek: v.optional(v.number()),
    paidThisWeek: v.optional(v.number()),
    nextDueAt: v.optional(v.number()), // the engine's next look at this person
    holdout: v.optional(v.boolean()), // measurement group: no routine tips (alerts and replies still work)

    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_phone", ["phone"])
    .index("by_status", ["status"])
    .index("by_status_and_next", ["status", "nextDueAt"]),

  // Every message the engine decided to send, and what happened to it. It is also the outbox to
  // Joy (wellbeingEngine.dispatch posts them in signed batches).
  wellbeingSends: defineTable({
    userId: v.optional(v.id("users")), // cleared when the person's data is erased
    profileId: v.optional(v.id("wellbeingProfiles")),
    kind: v.string(), // tip | checkin | weather | alert | programme_day | campaign | invite | reengage
    campaignId: v.optional(v.id("wellbeingCampaigns")),
    contentId: v.optional(v.id("wellbeingContent")),
    variantKey: v.optional(v.string()),
    dedupeKey: v.string(),
    text: v.optional(v.string()), // what Joy sends (cleared on erasure)
    // { buttons: [{ id, title }], replies: { [buttonId]: text }, media: { url, type, caption? }, allowPaid, templateKind, templateParams }
    payload: v.optional(v.any()),
    status: v.union(
      v.literal("queued"),
      v.literal("handed"), // given to Joy
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("read"),
      v.literal("failed"),
      v.literal("skipped"),
      v.literal("cancelled")
    ),
    skipReason: v.optional(v.string()),
    path: v.optional(v.string()), // free_form | template
    templateName: v.optional(v.string()),
    wamid: v.optional(v.string()),
    country: v.optional(v.string()), // for the rate card
    pricingCategory: v.optional(v.string()), // from Meta's status webhook
    billable: v.optional(v.boolean()),
    costUsd: v.optional(v.number()),
    errorCode: v.optional(v.string()),
    tappedAt: v.optional(v.number()),
    repliedAt: v.optional(v.number()),
    conversionBookingId: v.optional(v.id("marketplaceBookings")),
    queuedAt: v.number(),
    handedAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    deliveredAt: v.optional(v.number()),
    readAt: v.optional(v.number()),
    attempts: v.optional(v.number()),
  })
    .index("by_dedupe", ["dedupeKey"])
    .index("by_status_and_queued", ["status", "queuedAt"])
    .index("by_user_and_queued", ["userId", "queuedAt"])
    .index("by_wamid", ["wamid"])
    .index("by_campaign", ["campaignId"])
    .index("by_queued", ["queuedAt"]),

  // Admin-made messages to a segment at a time (Admin › Joy Wellbeing › Campaigns)
  wellbeingCampaigns: defineTable({
    name: v.string(),
    segmentId: v.optional(v.id("wellbeingSegments")),
    contentId: v.optional(v.id("wellbeingContent")),
    text: v.string(), // the message; {name} and {city} are filled in
    status: v.union(v.literal("draft"), v.literal("scheduled"), v.literal("running"), v.literal("paused"), v.literal("done")),
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
    // Approved before it can run (health wording); the admin who approved it
    approvedBy: v.optional(v.id("users")),
    approvedAt: v.optional(v.number()),
    queuedCount: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_status", ["status"]),

  // A saved group of people, as rules over profile fields (wellbeingSegments.matches)
  wellbeingSegments: defineTable({
    name: v.string(),
    rules: v.any(), // { audience?, cities?, states?, dayPattern?, workSetting?, activityLevel?, goals?, supportTypes?, status? }
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }),

  // Preventive content: what Joy may recommend. Nothing goes out until a clinician signs off the
  // current version (same rule as self-guided programmes).
  wellbeingContent: defineTable({
    title: v.string(),
    kind: v.union(v.literal("text"), v.literal("image"), v.literal("video"), v.literal("audio")),
    body: v.string(), // the WhatsApp text (English); other languages in translations
    translations: v.optional(v.any()), // { yo: { body, reviewedBy, reviewedAt }, ... }
    mediaKey: v.optional(v.string()), // R2 key under wellbeing/
    mediaUrl: v.optional(v.string()), // public URL Joy sends
    mediaMime: v.optional(v.string()),
    topic: v.string(), // movement | sitting | posture | hydration | sleep | heat | weather | stress | checkin | general
    // Up to 3 quick answers under the message, each with Joy's reply when tapped (check-ins)
    buttons: v.optional(v.array(v.object({ action: v.string(), title: v.string(), reply: v.optional(v.string()) }))),
    seedKey: v.optional(v.string()), // starter drafts (lib/wellbeing/contentSeed.ts), so seeding twice adds nothing
    tags: v.optional(v.array(v.string())), // who it suits: sitting, manual, outdoors, low, active…
    contraindications: v.optional(v.array(v.string())), // screening tags that rule it out
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")),
    version: v.number(),
    signedOffVersion: v.optional(v.number()),
    signedOffBy: v.optional(v.id("users")),
    signedOffByName: v.optional(v.string()),
    signedOffAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_status", ["status"])
    .index("by_topic", ["topic"])
    .index("by_seed_key", ["seedKey"]),

  // Structured programmes and challenges: day N → content
  wellbeingProgrammes: defineTable({
    title: v.string(),
    kind: v.union(v.literal("programme"), v.literal("challenge")),
    summary: v.string(),
    days: v.array(v.object({ day: v.number(), contentId: v.id("wellbeingContent"), note: v.optional(v.string()) })),
    screeningFormId: v.optional(v.id("wellbeingScreeningForms")),
    tags: v.optional(v.array(v.string())),
    contraindications: v.optional(v.array(v.string())),
    startsAt: v.optional(v.number()), // a challenge's fixed start
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")),
    version: v.number(),
    signedOffVersion: v.optional(v.number()),
    signedOffBy: v.optional(v.id("users")),
    signedOffByName: v.optional(v.string()),
    signedOffAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_status", ["status"]),

  wellbeingEnrolments: defineTable({
    userId: v.id("users"),
    programmeId: v.id("wellbeingProgrammes"),
    status: v.union(v.literal("active"), v.literal("paused"), v.literal("stopped"), v.literal("completed"), v.literal("referred")),
    day: v.number(), // the next day to send
    startedAt: v.number(),
    lastSentAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    stoppedAt: v.optional(v.number()),
    stopReason: v.optional(v.string()),
  })
    .index("by_user", ["userId"])
    .index("by_programme", ["programmeId"])
    .index("by_status", ["status"]),

  wellbeingActivityLogs: defineTable({
    userId: v.id("users"),
    enrolmentId: v.optional(v.id("wellbeingEnrolments")),
    sendId: v.optional(v.id("wellbeingSends")),
    day: v.optional(v.number()),
    result: v.union(v.literal("done"), v.literal("some"), v.literal("skipped")),
    pain: v.optional(v.boolean()),
    at: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_enrolment", ["enrolmentId"]),

  // Screening questions before a programme. Each answer has a rule; a clinician signs off each version.
  wellbeingScreeningForms: defineTable({
    name: v.string(),
    // [{ key, text, answers: [{ key, label, rule: "pass"|"restrict"|"refer"|"urgent", tags?: string[] }] }]
    questions: v.any(),
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")),
    version: v.number(),
    signedOffVersion: v.optional(v.number()),
    signedOffBy: v.optional(v.id("users")),
    signedOffByName: v.optional(v.string()),
    signedOffAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_status", ["status"]),

  wellbeingScreeningResults: defineTable({
    userId: v.id("users"),
    formId: v.id("wellbeingScreeningForms"),
    formVersion: v.number(),
    answers: v.any(), // { questionKey: answerKey }
    outcome: v.union(v.literal("pass"), v.literal("restrict"), v.literal("refer"), v.literal("urgent")),
    restrictTags: v.optional(v.array(v.string())),
    at: v.number(),
    expiresAt: v.number(),
  }).index("by_user", ["userId"]),

  // Weather by grid cell (0.1° ≈ 11 km) or city, refreshed every few hours (wellbeingEngine.ts)
  weatherCache: defineTable({
    cell: v.string(), // "6.5,3.4" or "city:lagos"
    lat: v.number(),
    lng: v.number(),
    provider: v.string(),
    // { days: [{ date, tMaxC, tMinC, heatIndexMaxC, rainMm, rainChance, uvMax, aqi?, dust? }], now: {...} }
    forecast: v.any(),
    fetchedAt: v.number(),
  }).index("by_cell", ["cell"]),
};
