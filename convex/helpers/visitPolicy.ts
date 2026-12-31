/**
 * Missed visits and the waitlist (clinicPolicies.ts), used where a visit is marked a no-show or
 * cancelled: by the clinic (clinicTools), the clinician or the patient (appointments). A practice
 * is a clinic, or an independent physio for their own patients (helpers/practiceScope.ts).
 */
import { unguarded } from "./physioSpace";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { usePackageForVisit } from "./packageSessions";
import { insertNotification } from "./pushNotify";
import { lagosDateTime } from "./lagosTime";
import { insertPracticeInvoice } from "./practiceInvoices";
import { practiceKey, practiceOfRecord, type Practice } from "./practiceScope";
import { isRehabifyCare } from "../rehabifyFollowUps";

export type MissedKind = "no_show" | "late_cancel";
const HOUR = 60 * 60 * 1000;

export async function clinicPolicyOf(ctx: QueryCtx, clinicId: Id<"clinics">) {
  return await ctx.db.query("clinicPolicies").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).first();
}

/** The practice's missed-visit rules: the clinic's, or an independent physio's own. */
export async function practicePolicyOf(ctx: QueryCtx, owner: { clinicId?: Id<"clinics">; physioId?: Id<"users"> }) {
  if (owner.clinicId) return await clinicPolicyOf(ctx, owner.clinicId);
  if (!owner.physioId) return null;
  const physioId = owner.physioId;
  const rows = await ctx.db.query("clinicPolicies").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect();
  return rows.find((p) => !p.clinicId) ?? null;
}

/** Whose visit this is: its clinic's, or (no clinic) its physio's own practice. */
export async function practiceForVisit(ctx: QueryCtx, appointment: Doc<"appointments">): Promise<Practice | null> {
  return await practiceOfRecord(ctx, appointment.clinicId ? { clinicId: appointment.clinicId } : { physioId: appointment.physiotherapistId });
}

/** The visit belongs to this practice. */
export function visitInPractice(practice: { clinicId?: Id<"clinics">; physioId?: Id<"users"> }, appointment: Doc<"appointments">) {
  return practice.clinicId ? appointment.clinicId === practice.clinicId : !appointment.clinicId && appointment.physiotherapistId === practice.physioId;
}

/** A cancellation inside the practice's notice window. */
export function isLateCancel(policy: Doc<"clinicPolicies"> | null, appointment: Doc<"appointments">, at = Date.now()) {
  return Boolean(policy && policy.lateCancelHours > 0 && appointment.startTime - at <= policy.lateCancelHours * HOUR && appointment.startTime > at - HOUR);
}

const feeLabel = (kind: MissedKind, appointment: Doc<"appointments">) =>
  `${kind === "no_show" ? "Missed visit fee" : "Late cancellation fee"} (${lagosDateTime(appointment.startTime)})`;

/** Patients Rehabify sent pay under Rehabify's terms: never a practice's own fees. */
async function isRehabifyPatient(ctx: QueryCtx, practice: Practice, patientId: Id<"users">) {
  if (practice.clinicId) {
    const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
    return rels.some((r) => r.clinicId === practice.clinicId && r.source === "rehabify_referral");
  }
  return await isRehabifyCare(ctx, patientId, practice.physioId!);
}

/**
 * The practice's rule for a missed visit: a package session is used, or the fee is asked for.
 * `manual`: the practice pressed "Charge fee" (the amount can differ from the policy).
 * Returns what happened, or null when nothing applies.
 */
export async function applyMissedVisit(
  ctx: MutationCtx,
  practice: Practice,
  appointment: Doc<"appointments">,
  kind: MissedKind,
  options: { by?: Id<"users">; manual?: boolean; amountNaira?: number }
): Promise<{ invoiceId?: Id<"invoices">; packageUsed?: boolean } | null> {
  if (!visitInPractice(practice, appointment) || appointment.isRecordOnly) return null;
  const policy = await practicePolicyOf(ctx, practice);
  if (!options.manual && (!policy || !policy.autoCharge)) return null;
  const already = await ctx.db.query("clinicVisitFees").withIndex("by_appointment", (q) => q.eq("appointmentId", appointment._id)).first();
  if (already) return null;
  // Rehabify's patients: no automatic fee or package session (a solo physio can't bill them at all)
  const rehabify = await isRehabifyPatient(ctx, practice, appointment.patientId);
  if (rehabify && (!options.manual || practice.kind === "solo")) return null;

  if (!options.manual && policy?.missedUsesPackage) {
    const used = await usePackageForVisit(ctx, appointment, "auto", options.by);
    if (used) {
      await ctx.db.insert("clinicVisitFees", { ...practiceKey(practice), appointmentId: appointment._id, kind, packageUsed: true, createdAt: Date.now(), createdBy: options.by });
      return { packageUsed: true };
    }
  }

  const amountNaira = options.amountNaira ?? (kind === "no_show" ? policy?.noShowFeeNaira : policy?.lateCancelFeeNaira);
  if (!amountNaira || amountNaira <= 0) return null;

  const kobo = Math.round(amountNaira * 100);
  const created = await insertPracticeInvoice(ctx, practice, {
    patientId: appointment.patientId,
    items: [{ description: feeLabel(kind, appointment), quantity: 1, unitPrice: kobo, totalPrice: kobo }],
    appointmentIds: [appointment._id],
    issuedById: options.by,
    notes: kind === "no_show" ? "The visit was missed without notice." : `Cancelled less than ${policy?.lateCancelHours ?? 24} hours before the visit.`,
  });
  await ctx.db.insert("clinicVisitFees", { ...practiceKey(practice), appointmentId: appointment._id, kind, invoiceId: created.invoiceId, createdAt: Date.now(), createdBy: options.by });
  return { invoiceId: created.invoiceId };
}

const BUSY = new Set(["scheduled", "confirmed", "completed"]);
const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** "morning" before noon, "afternoon" to 4pm, "evening" after, in Lagos. */
export function timeOfDayAt(ms: number): "morning" | "afternoon" | "evening" {
  const hour = Number(new Date(ms).toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Africa/Lagos" }));
  return hour < 12 ? "morning" : hour < 16 ? "afternoon" : "evening";
}

export function dayNameAt(ms: number) {
  const day = new Date(ms).toLocaleDateString("en-GB", { weekday: "long", timeZone: "Africa/Lagos" }).toLowerCase();
  return DAY_NAMES.includes(day) ? day : "monday";
}

/** Waitlist entries that would take a freed visit time. */
export function waitlistFits(entry: Doc<"clinicWaitlist">, slot: { clinicianId: Id<"users">; start: number }) {
  if (entry.clinicianId && entry.clinicianId !== slot.clinicianId) return false;
  if (entry.days.length > 0 && !entry.days.includes(dayNameAt(slot.start))) return false;
  if (entry.timeOfDay !== "any" && entry.timeOfDay !== timeOfDayAt(slot.start)) return false;
  return true;
}

/** Whether a cancelled visit's time is still free with its clinician (nobody else booked in). */
export async function slotStillFree(ctx: QueryCtx, appointment: Doc<"appointments">) {
  const around = await unguarded(ctx).db
    .query("appointments")
    .withIndex("by_physiotherapist_id_and_time", (q) =>
      q.eq("physiotherapistId", appointment.physiotherapistId).gte("startTime", appointment.startTime - 4 * HOUR).lt("startTime", appointment.endTime)
    )
    .collect();
  return !around.some((a) => a._id !== appointment._id && BUSY.has(a.status) && a.startTime < appointment.endTime && appointment.startTime < a.endTime);
}

/** The practice's waiting patients. */
export async function practiceWaitlist(ctx: QueryCtx, owner: { clinicId?: Id<"clinics">; physioId?: Id<"users"> }, status: Doc<"clinicWaitlist">["status"], take = 300) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db.query("clinicWaitlist").withIndex("by_clinic_and_status", (q) => q.eq("clinicId", clinicId).eq("status", status)).take(take);
  }
  const physioId = owner.physioId!;
  return (await ctx.db.query("clinicWaitlist").withIndex("by_physio_and_status", (q) => q.eq("physioId", physioId).eq("status", status)).take(take)).filter(
    (e) => !e.clinicId
  );
}

/** A future visit was cancelled: tell the practice if someone on its waitlist fits the time. */
export async function notifyWaitlistOpening(ctx: MutationCtx, practice: Practice, appointment: Doc<"appointments">) {
  if (!visitInPractice(practice, appointment) || appointment.startTime < Date.now() + HOUR) return 0;
  const waiting = await practiceWaitlist(ctx, practice, "waiting");
  const fits = waiting.filter((e) => e.patientId !== appointment.patientId && waitlistFits(e, { clinicianId: appointment.physiotherapistId, start: appointment.startTime }));
  if (fits.length === 0) return 0;
  await insertNotification(ctx, {
    userId: practice.ownerId,
    type: "clinic_booking_request",
    priority: "high",
    status: "pending",
    createdAt: Date.now(),
    payload: {
      title: "A time opened up",
      body: `${lagosDateTime(appointment.startTime)} is free after a cancellation. ${fits.length} patient${fits.length === 1 ? " on your waitlist fits" : "s on your waitlist fit"}.`,
      data: { entityId: String(appointment._id), entityType: "appointment" },
      link: practice.clinicId ? "/dashboard/clinic/appointments?waitlist=1" : "/dashboard/physiotherapist/settings/missed-visits?waitlist=1",
    },
  });
  return fits.length;
}
