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

  // Platform promo codes for Rehabify Care bookings (promoCodes.ts). Rehabify gives the discount
  // out of its own share; the physio's payout never changes. A referral reward is a code too.
  promoCodes: defineTable({
    code: v.string(), // upper case, e.g. "WELCOME10"
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(), // percent (1-100) or naira
    maxUses: v.optional(v.number()),
    uses: v.number(), // paid bookings that used it
    newPatientsOnly: v.boolean(), // only for someone who hasn't paid for a Care booking before
    expiresAt: v.optional(v.number()),
    active: v.boolean(),
    source: v.union(v.literal("admin"), v.literal("referral_reward")),
    ownerUserId: v.optional(v.id("users")), // a reward code: only this patient can use it
    note: v.optional(v.string()),
    createdBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_code", ["code"])
    .index("by_owner", ["ownerUserId"]),

  // A patient's own invite code (promoCodes.ts): a friend gets money off their first Care booking,
  // and the patient gets a reward code once the friend has paid
  patientReferralCodes: defineTable({
    userId: v.id("users"),
    code: v.string(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_code", ["code"]),

  // A code used on a booking: applied at checkout, "paid" once the booking is paid
  promoRedemptions: defineTable({
    bookingId: v.id("marketplaceBookings"),
    patientId: v.id("users"),
    code: v.string(),
    promoCodeId: v.optional(v.id("promoCodes")),
    referrerUserId: v.optional(v.id("users")), // an invite code's owner
    discountKobo: v.number(),
    status: v.union(v.literal("applied"), v.literal("paid"), v.literal("removed")),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_booking", ["bookingId"])
    .index("by_patient", ["patientId"])
    .index("by_code", ["code", "status"]),

  // Who opened a patient's record, when (recordAccess.ts): physios, clinic teams and admins.
  // The patient can see it; admins see it per patient. At most one row per viewer, patient and hour.
  recordAccessLog: defineTable({
    patientId: v.id("users"),
    viewerId: v.id("users"),
    viewerRole: v.string(),
    clinicId: v.optional(v.id("clinics")),
    context: v.string(), // "physio_workspace", "clinic_record", "admin_patient"…
    at: v.number(),
  })
    .index("by_patient", ["patientId", "at"])
    .index("by_viewer", ["viewerId", "at"]),

  // The incident register (incidents.ts): personal-data breaches (NDPA: the regulator within 72
  // hours of becoming aware, people affected without delay when the risk is high) and clinical
  // incidents physios report (a fall, a bad reaction, a near miss). Kept 6 years after closing.
  incidents: defineTable({
    kind: v.union(v.literal("data_breach"), v.literal("clinical"), v.literal("security"), v.literal("other")),
    title: v.string(),
    description: v.string(),
    severity: v.union(v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("critical")),
    status: v.union(v.literal("open"), v.literal("investigating"), v.literal("closed")),
    occurredAt: v.optional(v.number()),
    awareAt: v.number(), // when Rehabify became aware (starts the 72-hour clock for breaches)
    reportedBy: v.id("users"),
    reporterRole: v.string(),
    patientId: v.optional(v.id("users")),
    physiotherapistId: v.optional(v.id("users")),
    appointmentId: v.optional(v.id("appointments")),
    peopleAffected: v.optional(v.number()),
    regulatorNotifiedAt: v.optional(v.number()),
    peopleNotifiedAt: v.optional(v.number()),
    actions: v.optional(v.array(v.object({ at: v.number(), by: v.id("users"), text: v.string() }))),
    closedAt: v.optional(v.number()),
    closedBy: v.optional(v.id("users")),
    outcome: v.optional(v.string()),
  })
    .index("by_status", ["status", "awareAt"])
    .index("by_reporter", ["reportedBy"]),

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
    // The admin confirmed the number on the licensing board's own register (MRTB in Nigeria)
    // before approving (owner, 8 Dec 2026)
    registerCheckedAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),

  // Company-paid care (convex/employers.ts, owner 8 Dec 2026): an employer pays for its staff's
  // Rehabify Care visits from a balance. Staff enter the company code at checkout.
  employerAccounts: defineTable({
    name: v.string(),
    /** What staff type at checkout, upper case */
    code: v.string(),
    active: v.boolean(),
    /** Staff must book with an email on one of these domains (empty: anyone with the code) */
    emailDomains: v.optional(v.array(v.string())),
    /** Most the employer pays for one employee in a year, in naira (unset: no limit) */
    perEmployeeYearlyNaira: v.optional(v.number()),
    /** Invoiced monthly: the balance may go below zero down to this, in naira (unset: prepaid only) */
    creditLimitNaira: v.optional(v.number()),
    /** Money left, in kobo; below zero when invoiced monthly */
    balanceKobo: v.number(),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    createdBy: v.id("users"),
  })
    .index("by_code", ["code"]),

  // Every change to an employer's balance: top-ups (+), visits (-), refunds (+), adjustments
  employerLedger: defineTable({
    employerId: v.id("employerAccounts"),
    kind: v.union(v.literal("top_up"), v.literal("visit"), v.literal("refund"), v.literal("adjustment")),
    /** Signed, in kobo: + adds to the balance, - takes from it */
    amountKobo: v.number(),
    bookingId: v.optional(v.id("marketplaceBookings")),
    patientId: v.optional(v.id("users")),
    note: v.optional(v.string()),
    at: v.number(),
    by: v.optional(v.id("users")),
  })
    .index("by_employer", ["employerId", "at"])
    .index("by_booking", ["bookingId"])
    .index("by_patient_and_employer", ["patientId", "employerId"]),

  // A patient following a self-guided programme on their own (selfGuided.ts, selfGuidedData.ts).
  // Their exercises live in an ordinary exercisePrograms row (created by the patient themselves),
  // swapped for harder ones every 2 weeks, so the player, 3D, logs and reminders all work.
  selfGuidedEnrolments: defineTable({
    patientId: v.id("users"),
    programmeKey: v.string(),
    /** The programme version they started (its sign-off) */
    version: v.string(),
    programId: v.id("exercisePrograms"),
    phase: v.number(),
    status: v.union(
      v.literal("active"),
      v.literal("completed"),
      // Stopped by the rules: pain up, not improving, red flag in a check-in
      v.literal("referred"),
      // Stopped by the patient, or paused after 3 weeks without a check-in
      v.literal("stopped")
    ),
    baselinePain: v.number(),
    latestPain: v.optional(v.number()),
    /** Safety questions answered "no" to at the start (ids from selfGuidedData.ts) */
    checksCleared: v.array(v.string()),
    startedAt: v.number(),
    phaseStartedAt: v.number(),
    lastCheckInAt: v.optional(v.number()),
    /** The weekly reminder sent for the current check-in (so it goes once) */
    remindedFor: v.optional(v.number()),
    endedAt: v.optional(v.number()),
    endReason: v.optional(v.string()),
    /** The care queue item raised when the rules sent them to a physio */
    careSignalId: v.optional(v.id("careSignals")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_program", ["programId"]),

  // A weekly check-in, a "my pain is worse" report, or a start the safety check refused
  selfGuidedCheckIns: defineTable({
    enrolmentId: v.optional(v.id("selfGuidedEnrolments")),
    patientId: v.id("users"),
    programmeKey: v.string(),
    kind: v.union(v.literal("weekly"), v.literal("flare"), v.literal("refused_start")),
    week: v.number(),
    pain: v.number(),
    change: v.optional(v.union(v.literal("better"), v.literal("same"), v.literal("worse"))),
    adherence: v.optional(v.union(v.literal("most"), v.literal("some"), v.literal("few"))),
    note: v.optional(v.string()),
    /** Safety questions answered "yes" (refused_start) */
    flags: v.optional(v.array(v.string())),
    outcome: v.union(
      v.literal("continue"),
      v.literal("moved_up"),
      v.literal("completed"),
      v.literal("referred"),
      v.literal("refused")
    ),
    reason: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_enrolment", ["enrolmentId", "createdAt"])
    .index("by_patient", ["patientId", "createdAt"]),
};
