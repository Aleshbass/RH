/**
 * Missed visits and the waitlist for clinics and independent physios (owner, 4 Dec 2026): a
 * late-cancellation and no-show policy (fees asked for by themselves or by hand, or a package
 * session used instead), an optional deposit when booking, and a waitlist that's matched to times
 * freed by cancellations. A practice is a clinic or a solo physio (helpers/practiceScope.ts);
 * Rehabify's patients are never charged a practice's own fees.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./helpers/spaceServer";
import type { Id } from "./_generated/dataModel";
import { getClinicStaffUserIds } from "./clinicTools";
import { applyMissedVisit, practicePolicyOf, practiceWaitlist, slotStillFree, visitInPractice, waitlistFits } from "./helpers/visitPolicy";
import { assertPatientInPractice, fullName, getPractice, getPracticeOrNull, inPractice, logPracticeActivity, practiceKey } from "./helpers/practiceScope";
import { smsConfigured } from "./clinicSms";

const DAY = 24 * 60 * 60 * 1000;
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

// ─────────────────────────────────────────────────────────────────────────────
// The policy
// ─────────────────────────────────────────────────────────────────────────────

export const getPolicy = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice) return null;
    const policy = await practicePolicyOf(ctx, practice);
    return {
      lateCancelHours: policy?.lateCancelHours ?? 24,
      lateCancelFeeNaira: policy?.lateCancelFeeNaira ?? null,
      noShowFeeNaira: policy?.noShowFeeNaira ?? null,
      autoCharge: policy?.autoCharge ?? false,
      missedUsesPackage: policy?.missedUsesPackage ?? false,
      depositNaira: policy?.depositNaira ?? null,
      smsReminders: policy?.smsReminders ?? false,
      // Rehabify has a texting service set up (Twilio); without it no text can be sent
      // Texts are a clinic tool for now; an independent physio's patients hear on WhatsApp (Joy)
      smsAvailable: practice.kind === "clinic" && smsConfigured(),
      saved: Boolean(policy),
      solo: practice.kind === "solo",
    };
  },
});

export const savePolicy = mutation({
  args: {
    lateCancelHours: v.number(),
    lateCancelFeeNaira: v.optional(v.number()),
    noShowFeeNaira: v.optional(v.number()),
    autoCharge: v.boolean(),
    missedUsesPackage: v.boolean(),
    depositNaira: v.optional(v.number()),
    smsReminders: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "settings", { write: true });
    if (!Number.isInteger(args.lateCancelHours) || args.lateCancelHours < 0 || args.lateCancelHours > 168) {
      throw new ConvexError("The notice must be 0 to 168 hours.");
    }
    for (const [value, label] of [
      [args.lateCancelFeeNaira, "late cancellation fee"],
      [args.noShowFeeNaira, "no-show fee"],
      [args.depositNaira, "deposit"],
    ] as const) {
      if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 5_000_000)) throw new ConvexError(`Check the ${label}.`);
    }
    const fields = { ...args, smsReminders: practice.kind === "clinic" ? args.smsReminders : undefined, updatedAt: Date.now() };
    const existing = await practicePolicyOf(ctx, practice);
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("clinicPolicies", { ...practiceKey(practice), ...fields });
    await logPracticeActivity(ctx, practice, {
      action: "clinic_visit_policy_saved",
      entityType: "clinicPolicy",
      entityId: String(practice.clinicId ?? practice.physioId),
      details: { autoCharge: args.autoCharge },
    });
    return { success: true };
  },
});

/** The clinic charges a missed visit by hand (or a fee it didn't charge automatically). */
export const chargeVisitFee = mutation({
  args: {
    appointmentId: v.id("appointments"),
    kind: v.union(v.literal("no_show"), v.literal("late_cancel")),
    amountNaira: v.number(),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const visit = await ctx.db.get(args.appointmentId);
    if (!visit || !visitInPractice(practice, visit)) throw new ConvexError("Visit not found.");
    if (args.kind === "no_show" && visit.status !== "no_show") throw new ConvexError("Mark the visit as a no-show first.");
    if (args.kind === "late_cancel" && visit.status !== "cancelled_by_patient") throw new ConvexError("Only a visit the patient cancelled can have a late-cancellation fee.");
    if (!(args.amountNaira > 0)) throw new ConvexError("Enter the fee.");
    const already = await ctx.db.query("clinicVisitFees").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (already) throw new ConvexError(already.packageUsed ? "A package session was already used for this visit." : "A fee was already asked for this visit.");
    const result = await applyMissedVisit(ctx, practice, visit, args.kind, { by: practice.user._id, manual: true, amountNaira: args.amountNaira });
    if (!result?.invoiceId) throw new ConvexError(practice.kind === "solo" ? "No fee can be charged for this visit (Rehabify's patients pay under Rehabify's terms)." : "Could not create the fee.");
    return { invoiceId: result.invoiceId };
  },
});

/** Fees already asked for, for the visits on screen (so "Charge fee" isn't offered twice). */
export const getVisitFees = query({
  args: { appointmentIds: v.array(v.id("appointments")) },
  handler: async (ctx, { appointmentIds }) => {
    const practice = await getPracticeOrNull(ctx, "appointments");
    if (!practice) return [];
    const out: { appointmentId: Id<"appointments">; kind: string; packageUsed: boolean }[] = [];
    for (const id of appointmentIds.slice(0, 300)) {
      const fee = await ctx.db.query("clinicVisitFees").withIndex("by_appointment", (q) => q.eq("appointmentId", id)).first();
      if (fee && inPractice(practice, fee)) out.push({ appointmentId: id, kind: fee.kind, packageUsed: Boolean(fee.packageUsed) });
    }
    return out;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// The waitlist
// ─────────────────────────────────────────────────────────────────────────────

/** Patients waiting, and future times freed by cancellations with the patients who fit them. */
export const getWaitlist = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx, "appointments");
    if (!practice) return null;
    const entries = await practiceWaitlist(ctx, practice, "waiting");
    const names = new Map<string, { name: string; phone: string | null }>();
    const who = async (id: Id<"users">) => {
      if (!names.has(id)) {
        const u = await ctx.db.get(id);
        names.set(id, { name: fullName(u, "Patient"), phone: u?.phoneNumber ?? null });
      }
      return names.get(id)!;
    };

    const now = Date.now();
    const upcoming = practice.clinicId
      ? await ctx.db
          .query("appointments")
          .withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", practice.clinicId!).gte("startTime", now + 60 * 60 * 1000).lt("startTime", now + 21 * DAY))
          .collect()
      : (
          await ctx.db
            .query("appointments")
            .withIndex("by_physiotherapist_id_and_time", (q) =>
              q.eq("physiotherapistId", practice.physioId!).gte("startTime", now + 60 * 60 * 1000).lt("startTime", now + 21 * DAY)
            )
            .collect()
        ).filter((a) => !a.clinicId);
    const freed = upcoming.filter((a) => a.status === "cancelled_by_patient" || a.status === "cancelled_by_therapist");
    const openings = [];
    for (const visit of freed.slice(0, 60)) {
      if (!(await slotStillFree(ctx, visit))) continue;
      const fits = entries.filter((e) => e.patientId !== visit.patientId && waitlistFits(e, { clinicianId: visit.physiotherapistId, start: visit.startTime }));
      if (fits.length === 0) continue;
      openings.push({
        appointmentId: visit._id,
        clinicianId: visit.physiotherapistId,
        clinicianName: (await who(visit.physiotherapistId)).name,
        start: visit.startTime,
        end: visit.endTime,
        fits: fits.map((e) => e._id),
      });
    }

    return {
      entries: await Promise.all(
        entries
          .sort((a, b) => a.createdAt - b.createdAt)
          .map(async (e) => {
            const patient = await who(e.patientId);
            return {
              _id: e._id,
              patientId: e.patientId,
              patientName: patient.name,
              phone: patient.phone,
              clinicianId: e.clinicianId ?? null,
              clinicianName: e.clinicianId ? (await who(e.clinicianId)).name : null,
              days: e.days,
              timeOfDay: e.timeOfDay,
              note: e.note ?? null,
              createdAt: e.createdAt,
            };
          })
      ),
      openings: openings.sort((a, b) => a.start - b.start),
    };
  },
});

export const addToWaitlist = mutation({
  args: {
    patientId: v.id("users"),
    clinicianId: v.optional(v.id("users")),
    days: v.array(v.string()),
    timeOfDay: v.union(v.literal("any"), v.literal("morning"), v.literal("afternoon"), v.literal("evening")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "appointments", { write: true });
    await assertPatientInPractice(ctx, practice, args.patientId);
    if (args.clinicianId) {
      const team = practice.clinic ? await getClinicStaffUserIds(ctx, practice.clinic) : new Set([practice.physioId!]);
      if (!team.has(args.clinicianId)) throw new ConvexError("Choose a clinician on your team.");
    }
    const days = [...new Set(args.days.map((d) => d.toLowerCase()))].filter((d) => DAYS.includes(d));
    const waiting = await practiceWaitlist(ctx, practice, "waiting", 1000);
    if (waiting.some((e) => e.patientId === args.patientId)) throw new ConvexError("They're already on the waitlist. Remove the old entry to change it.");
    const entryId = await ctx.db.insert("clinicWaitlist", {
      ...practiceKey(practice),
      patientId: args.patientId,
      clinicianId: args.clinicianId ?? (practice.kind === "solo" ? practice.physioId : undefined),
      days,
      timeOfDay: args.timeOfDay,
      note: args.note?.trim().slice(0, 300) || undefined,
      status: "waiting",
      createdAt: Date.now(),
      createdBy: practice.user._id,
    });
    return { entryId };
  },
});

export const closeWaitlistEntry = mutation({
  args: { entryId: v.id("clinicWaitlist"), outcome: v.union(v.literal("booked"), v.literal("removed")) },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "appointments", { write: true });
    const entry = await ctx.db.get(args.entryId);
    if (!entry || !inPractice(practice, entry)) throw new ConvexError("Not on the waitlist.");
    await ctx.db.patch(entry._id, { status: args.outcome, handledAt: Date.now() });
    return { success: true };
  },
});

