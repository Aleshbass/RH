/**
 * Public reviews of physiotherapists (owner, 4 Dec 2026: public reviews were built but never
 * reachable, so ratings never built up). Rules:
 * - Only a patient who attended a visit with the physio can review them, once (they can edit it).
 * - A review with a link, phone number or email waits for an admin; others show straight away.
 * - Anyone signed in can report a review; three open reports hide it until an admin decides
 *   (Admin › Public reviews). The physio can answer once, publicly.
 * - Reviewers are shown by first name and initial only.
 * Shown on /find-a-physio/<id> and an independent physio's /p/<slug>.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { currentUser } from "../helpers/careAccess";
import { requireAdmin } from "../helpers/partnerAccess";
import { adminPatientPrivacy } from "../helpers/clinicPatientPrivacy";
import { insertNotification } from "../helpers/pushNotify";

const HIDE_AFTER_REPORTS = 3;
const NEEDS_CHECK = /(https?:\/\/|www\.|\.com\b|\.ng\b|@[a-z0-9-]+\.[a-z]|(?:\+?234|0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4})/i;

const displayName = (u: Doc<"users"> | null) => {
  if (!u) return "A patient";
  const first = (u.firstName ?? "").trim();
  const last = (u.lastName ?? "").trim();
  return first ? `${first}${last ? ` ${last[0].toUpperCase()}.` : ""}` : "A patient";
};

function checkRating(value: number | undefined, label: string) {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 1 || value > 5) throw new ConvexError(`${label} must be 1 to 5 stars.`);
  return value;
}

/** Keeps the physio's profile average and count (search sorting, profile cards) in step. */
async function updatePhysiotherapistRating(ctx: MutationCtx, physiotherapistId: Id<"users">) {
  const reviews = await ctx.db
    .query("marketplaceReviews")
    .withIndex("by_physio_and_status", (q) => q.eq("physiotherapistId", physiotherapistId).eq("status", "approved"))
    .collect();
  const profile = await ctx.db
    .query("physiotherapistProfiles")
    .withIndex("by_user_id", (q) => q.eq("userId", physiotherapistId))
    .first();
  if (!profile) return;
  const average = reviews.length ? reviews.reduce((s, r) => s + r.overallRating, 0) / reviews.length : undefined;
  await ctx.db.patch(profile._id, {
    averageRating: average === undefined ? undefined : Math.round(average * 10) / 10,
    reviewCount: reviews.length,
  });
}

/** The patient's attended visits with the physio (record-only entries don't count). */
async function attendedVisits(ctx: QueryCtx, patientId: Id<"users">, physiotherapistId: Id<"users">) {
  const visits = await ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId)).collect();
  return visits.filter((a) => a.physiotherapistId === physiotherapistId && a.status === "completed" && !a.isRecordOnly);
}

async function myReviewOf(ctx: QueryCtx, patientId: Id<"users">, physiotherapistId: Id<"users">) {
  const mine = await ctx.db.query("marketplaceReviews").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
  return mine.find((r) => r.physiotherapistId === physiotherapistId) ?? null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Patients
// ─────────────────────────────────────────────────────────────────────────────

/** Write (or change) a review of a physio the patient has seen. */
export const submitReview = mutation({
  args: {
    physiotherapistId: v.id("users"),
    bookingId: v.optional(v.id("marketplaceBookings")),
    appointmentId: v.optional(v.id("appointments")),
    overallRating: v.number(),
    communicationRating: v.optional(v.number()),
    treatmentEffectivenessRating: v.optional(v.number()),
    professionalismRating: v.optional(v.number()),
    valueForMoneyRating: v.optional(v.number()),
    reviewTitle: v.optional(v.string()),
    reviewText: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError("Please sign in to write a review.");
    if (user.role !== "patient") throw new ConvexError("Only patients can review a physiotherapist.");
    const visits = await attendedVisits(ctx, user._id, args.physiotherapistId);
    if (visits.length === 0) throw new ConvexError("You can review a physiotherapist after a visit with them.");
    const text = args.reviewText.trim().replace(/\s+\n/g, "\n");
    if (text.length < 10) throw new ConvexError("Tell others a little about your care (at least 10 characters).");
    if (text.length > 2000) throw new ConvexError("Keep your review under 2,000 characters.");
    const title = args.reviewTitle?.trim().slice(0, 100) || undefined;
    const fields = {
      overallRating: checkRating(args.overallRating, "Your rating")!,
      communicationRating: checkRating(args.communicationRating, "Communication"),
      treatmentEffectivenessRating: checkRating(args.treatmentEffectivenessRating, "Treatment"),
      professionalismRating: checkRating(args.professionalismRating, "Professionalism"),
      valueForMoneyRating: checkRating(args.valueForMoneyRating, "Value"),
      reviewTitle: title,
      reviewText: text,
      // Contact details or links wait for an admin, so reviews can't be used to advertise or poach
      status: NEEDS_CHECK.test(`${title ?? ""} ${text}`) ? ("pending" as const) : ("approved" as const),
    };
    const appointmentId = args.appointmentId && visits.some((a) => a._id === args.appointmentId) ? args.appointmentId : visits[visits.length - 1]._id;

    const existing = await myReviewOf(ctx, user._id, args.physiotherapistId);
    let reviewId: Id<"marketplaceReviews">;
    if (existing) {
      // An admin's decision to hide or reject stands until they look again
      const status = existing.status === "hidden" || existing.status === "rejected" ? existing.status : fields.status;
      await ctx.db.patch(existing._id, { ...fields, status, updatedAt: Date.now() });
      reviewId = existing._id;
    } else {
      reviewId = await ctx.db.insert("marketplaceReviews", {
        physiotherapistId: args.physiotherapistId,
        patientId: user._id,
        appointmentId,
        bookingId: args.bookingId,
        ...fields,
        isVerifiedBooking: true,
        helpfulCount: 0,
        reportedCount: 0,
        createdAt: Date.now(),
      });
      await insertNotification(ctx, {
        userId: args.physiotherapistId,
        type: "review_received" as never,
        priority: "medium",
        status: "pending",
        createdAt: Date.now(),
        payload: {
          title: `${displayName(user)} left you a ${fields.overallRating}-star review`,
          body: fields.status === "pending" ? "It will show once Rehabify has checked it." : "You can answer it publicly from Me › Feedback.",
          data: { entityId: String(reviewId), entityType: "review" },
          link: "/dashboard/physiotherapist/me/feedback",
        },
      });
    }
    await updatePhysiotherapistRating(ctx, args.physiotherapistId);
    return { reviewId, success: true, status: fields.status };
  },
});

/** Physios the patient has seen and can review, with their review if they wrote one. */
export const getMyReviewable = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return [];
    const visits = await ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", user._id)).collect();
    const lastVisit = new Map<string, number>();
    for (const a of visits) {
      if (a.status !== "completed" || a.isRecordOnly) continue;
      lastVisit.set(a.physiotherapistId, Math.max(lastVisit.get(a.physiotherapistId) ?? 0, a.startTime));
    }
    const mine = await ctx.db.query("marketplaceReviews").withIndex("by_patient", (q) => q.eq("patientId", user._id)).collect();
    const rows = [];
    for (const [physioId, last] of lastVisit) {
      const physio = await ctx.db.get(physioId as Id<"users">);
      if (!physio || physio.role !== "physiotherapist") continue;
      const review = mine.find((r) => r.physiotherapistId === physioId) ?? null;
      rows.push({
        physiotherapistId: physio._id,
        name: `${physio.firstName ?? ""} ${physio.lastName ?? ""}`.trim() || "Your physiotherapist",
        imageUrl: physio.imageUrl ?? null,
        lastVisit: last,
        review: review
          ? { overallRating: review.overallRating, reviewTitle: review.reviewTitle ?? null, reviewText: review.reviewText, status: review.status }
          : null,
      });
    }
    return rows.sort((a, b) => b.lastVisit - a.lastVisit);
  },
});

/** Report a review that's false, abusive or not about care. */
export const reportReview = mutation({
  args: { reviewId: v.id("marketplaceReviews"), reason: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user) throw new ConvexError("Please sign in to report a review.");
    const review = await ctx.db.get(args.reviewId);
    if (!review) throw new ConvexError("Review not found.");
    const reason = args.reason.trim().slice(0, 500);
    if (reason.length < 3) throw new ConvexError("Tell us what's wrong with it.");
    const earlier = await ctx.db.query("reviewReports").withIndex("by_review", (q) => q.eq("reviewId", review._id)).collect();
    if (earlier.some((r) => r.reporterId === user._id && r.status === "open")) return { success: true };
    await ctx.db.insert("reviewReports", { reviewId: review._id, reporterId: user._id, reason, status: "open", createdAt: Date.now() });
    const open = earlier.filter((r) => r.status === "open").length + 1;
    await ctx.db.patch(review._id, {
      reportedCount: (review.reportedCount ?? 0) + 1,
      // Enough reports: out of sight until an admin decides
      ...(open >= HIDE_AFTER_REPORTS && review.status === "approved" ? { status: "hidden" as const } : {}),
      updatedAt: Date.now(),
    });
    if (open >= HIDE_AFTER_REPORTS) await updatePhysiotherapistRating(ctx, review.physiotherapistId);
    return { success: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Physiotherapists
// ─────────────────────────────────────────────────────────────────────────────

/** Answer a review publicly (or change the answer). */
export const respondToReview = mutation({
  args: { reviewId: v.id("marketplaceReviews"), responseText: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist") throw new ConvexError("Only physiotherapists can answer reviews.");
    const review = await ctx.db.get(args.reviewId);
    if (!review || review.physiotherapistId !== user._id) throw new ConvexError("You can only answer reviews of you.");
    const text = args.responseText.trim();
    if (text.length < 2 || text.length > 1000) throw new ConvexError("Write your answer (up to 1,000 characters).");
    await ctx.db.patch(args.reviewId, { response: { text, respondedAt: Date.now() }, updatedAt: Date.now() });
    return { success: true };
  },
});

/** The physio's own reviews, including ones waiting for a check or hidden. */
export const getMyReviewsAsPhysio = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist") return null;
    const reviews = await ctx.db
      .query("marketplaceReviews")
      .withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", user._id))
      .order("desc")
      .take(200);
    const rows = [];
    for (const r of reviews) {
      if (r.status === "rejected") continue;
      rows.push({
        _id: r._id,
        overallRating: r.overallRating,
        reviewTitle: r.reviewTitle ?? null,
        reviewText: r.reviewText,
        reviewer: displayName(await ctx.db.get(r.patientId)),
        status: r.status,
        response: r.response ?? null,
        createdAt: r.createdAt,
      });
    }
    const shown = rows.filter((r) => r.status === "approved");
    return {
      average: shown.length ? Math.round((shown.reduce((s, r) => s + r.overallRating, 0) / shown.length) * 10) / 10 : null,
      count: shown.length,
      reviews: rows,
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Public
// ─────────────────────────────────────────────────────────────────────────────

export const markReviewHelpful = internalMutation({
  args: { reviewId: v.id("marketplaceReviews") },
  handler: async (ctx, args) => {
    const review = await ctx.db.get(args.reviewId);
    if (!review) throw new ConvexError("Review not found");
    await ctx.db.patch(args.reviewId, { helpfulCount: (review.helpfulCount || 0) + 1 });
    return { success: true };
  },
});

/** A physio's shown reviews, newest first. Reviewers by first name and initial. */
export const getPhysiotherapistReviews = query({
  args: { physiotherapistId: v.id("users"), limit: v.optional(v.number()), offset: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const limit = Math.min(50, Math.max(1, args.limit || 10));
    const offset = Math.max(0, args.offset || 0);
    const reviews = await ctx.db
      .query("marketplaceReviews")
      .withIndex("by_physio_and_status", (q) => q.eq("physiotherapistId", args.physiotherapistId).eq("status", "approved"))
      .order("desc")
      .take(500);
    const page = reviews.slice(offset, offset + limit);
    const withPatients = await Promise.all(
      page.map(async (review) => {
        const patient = await ctx.db.get(review.patientId);
        return {
          _id: review._id,
          _creationTime: review._creationTime,
          overallRating: review.overallRating,
          communicationRating: review.communicationRating,
          treatmentEffectivenessRating: review.treatmentEffectivenessRating,
          professionalismRating: review.professionalismRating,
          valueForMoneyRating: review.valueForMoneyRating,
          reviewTitle: review.reviewTitle,
          reviewText: review.reviewText,
          response: review.response,
          isVerifiedBooking: review.isVerifiedBooking,
          helpfulCount: review.helpfulCount ?? 0,
          createdAt: review.createdAt,
          patient: { fullName: displayName(patient), firstName: patient?.firstName ?? null, imageUrl: null as string | null },
        };
      })
    );
    return { reviews: withPatients, total: reviews.length, offset, limit, hasMore: offset + limit < reviews.length };
  },
});

/** Star counts and category averages for a physio's shown reviews. */
export const getRatingBreakdown = query({
  args: { physiotherapistId: v.id("users") },
  handler: async (ctx, args) => {
    const reviews = await ctx.db
      .query("marketplaceReviews")
      .withIndex("by_physio_and_status", (q) => q.eq("physiotherapistId", args.physiotherapistId).eq("status", "approved"))
      .take(1000);
    const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    for (const r of reviews) {
      const star = Math.round(r.overallRating) as 1 | 2 | 3 | 4 | 5;
      if (star >= 1 && star <= 5) breakdown[star]++;
    }
    const avg = (pick: (r: Doc<"marketplaceReviews">) => number | undefined) => {
      const values = reviews.map(pick).filter((x): x is number => typeof x === "number");
      return values.length ? values.reduce((s, x) => s + x, 0) / values.length : 0;
    };
    return {
      totalReviews: reviews.length,
      averageRating: reviews.length ? Math.round(avg((r) => r.overallRating) * 10) / 10 : 0,
      breakdown,
      categoryAverages: {
        communication: avg((r) => r.communicationRating),
        treatmentEffectiveness: avg((r) => r.treatmentEffectivenessRating),
        professionalism: avg((r) => r.professionalismRating),
        valueForMoney: avg((r) => r.valueForMoneyRating),
      },
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Public reviews
// ─────────────────────────────────────────────────────────────────────────────

/** Reviews waiting for a check, hidden by reports, or with open reports. */
export const listReviewsForModeration = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "marketplace/reviews:listReviewsForModeration");
    const pending = await ctx.db.query("marketplaceReviews").withIndex("by_status", (q) => q.eq("status", "pending")).take(200);
    const hidden = await ctx.db.query("marketplaceReviews").withIndex("by_status", (q) => q.eq("status", "hidden")).take(200);
    const openReports = await ctx.db.query("reviewReports").withIndex("by_status", (q) => q.eq("status", "open")).take(500);
    const ids = new Set<string>([...pending, ...hidden].map((r) => r._id));
    const reported: Doc<"marketplaceReviews">[] = [];
    for (const id of new Set(openReports.map((r) => r.reviewId))) {
      if (ids.has(id)) continue;
      const review = await ctx.db.get(id);
      if (review) reported.push(review);
    }
    // A clinic's private patient by their ID only (helpers/clinicPatientPrivacy.ts)
    const privacy = adminPatientPrivacy(ctx);
    const rows = [];
    for (const r of [...pending, ...hidden, ...reported]) {
      const [patient, physio] = await Promise.all([privacy.get(r.patientId), ctx.db.get(r.physiotherapistId)]);
      rows.push({
        _id: r._id,
        status: r.status,
        overallRating: r.overallRating,
        reviewTitle: r.reviewTitle ?? null,
        reviewText: r.reviewText,
        patientName: patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() : "",
        physioName: physio ? `${physio.firstName ?? ""} ${physio.lastName ?? ""}`.trim() : "",
        physiotherapistId: r.physiotherapistId,
        reports: openReports.filter((x) => x.reviewId === r._id).map((x) => ({ reason: x.reason, at: x.createdAt })),
        createdAt: r.createdAt,
      });
    }
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  },
});

/** Show, hide or reject a review; its open reports are closed. Logged. */
export const setReviewStatus = mutation({
  args: { reviewId: v.id("marketplaceReviews"), status: v.union(v.literal("approved"), v.literal("hidden"), v.literal("rejected")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "marketplace/reviews:setReviewStatus");
    const review = await ctx.db.get(args.reviewId);
    if (!review) throw new ConvexError("Review not found.");
    await ctx.db.patch(review._id, { status: args.status, updatedAt: Date.now() });
    const reports = await ctx.db.query("reviewReports").withIndex("by_review", (q) => q.eq("reviewId", review._id)).collect();
    for (const r of reports) if (r.status === "open") await ctx.db.patch(r._id, { status: "closed", closedAt: Date.now(), closedBy: admin._id });
    await updatePhysiotherapistRating(ctx, review.physiotherapistId);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: `review_${args.status}`,
      targetEntityType: "marketplaceReview",
      targetEntityId: review._id,
      details: { physiotherapistId: review.physiotherapistId, note: args.note?.slice(0, 300) },
      timestamp: Date.now(),
    });
    return { success: true };
  },
});
