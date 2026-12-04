/**
 * Missed visits and the waitlist (clinicPolicies.ts), used where a clinic visit is marked a
 * no-show or cancelled: by the clinic (clinicTools), the clinician or the patient (appointments).
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { insertClinicInvoice } from "../clinicTools";
import { usePackageForVisit } from "./packageSessions";
import { insertNotification } from "./pushNotify";
import { lagosDateTime } from "./lagosTime";

export type MissedKind = "no_show" | "late_cancel";
const HOUR = 60 * 60 * 1000;

export async function clinicPolicyOf(ctx: QueryCtx, clinicId: Id<"clinics">) {
  return await ctx.db.query("clinicPolicies").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).first();
}

/** A cancellation inside the clinic's notice window. */
export function isLateCancel(policy: Doc<"clinicPolicies"> | null, appointment: Doc<"appointments">, at = Date.now()) {
  return Boolean(policy && policy.lateCancelHours > 0 && appointment.startTime - at <= policy.lateCancelHours * HOUR && appointment.startTime > at - HOUR);
}

const feeLabel = (kind: MissedKind, appointment: Doc<"appointments">) =>
  `${kind === "no_show" ? "Missed visit fee" : "Late cancellation fee"} (${lagosDateTime(appointment.startTime)})`;

/**
 * The clinic's rule for a missed visit: a package session is used, or the fee is asked for.
 * `manual`: the clinic pressed "Charge fee" (the amount can differ from the policy).
 * Returns what happened, or null when nothing applies.
 */
export async function applyMissedVisit(
  ctx: MutationCtx,
  clinic: Doc<"clinics">,
  appointment: Doc<"appointments">,
  kind: MissedKind,
  options: { by?: Id<"users">; manual?: boolean; amountNaira?: number }
): Promise<{ invoiceId?: Id<"invoices">; packageUsed?: boolean } | null> {
  if (appointment.clinicId !== clinic._id || appointment.isRecordOnly) return null;
  const policy = await clinicPolicyOf(ctx, clinic._id);
  if (!options.manual && (!policy || !policy.autoCharge)) return null;
  const already = await ctx.db.query("clinicVisitFees").withIndex("by_appointment", (q) => q.eq("appointmentId", appointment._id)).first();
  if (already) return null;

  if (!options.manual && policy?.missedUsesPackage) {
    const used = await usePackageForVisit(ctx, appointment, "auto", options.by);
    if (used) {
      await ctx.db.insert("clinicVisitFees", { clinicId: clinic._id, appointmentId: appointment._id, kind, packageUsed: true, createdAt: Date.now(), createdBy: options.by });
      return { packageUsed: true };
    }
  }

  const amountNaira = options.amountNaira ?? (kind === "no_show" ? policy?.noShowFeeNaira : policy?.lateCancelFeeNaira);
  if (!amountNaira || amountNaira <= 0) return null;
  // Patients Rehabify referred are billed under Rehabify's terms: no automatic fees for them
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", appointment.patientId)).collect();
  if (!options.manual && rels.some((r) => r.clinicId === clinic._id && r.source === "rehabify_referral")) return null;

  const kobo = Math.round(amountNaira * 100);
  const created = await insertClinicInvoice(ctx, clinic, {
    patientId: appointment.patientId,
    items: [{ description: feeLabel(kind, appointment), quantity: 1, unitPrice: kobo, totalPrice: kobo }],
    appointmentIds: [appointment._id],
    issuedById: options.by,
    notes: kind === "no_show" ? "The visit was missed without notice." : `Cancelled less than ${policy?.lateCancelHours ?? 24} hours before the visit.`,
  });
  await ctx.db.insert("clinicVisitFees", { clinicId: clinic._id, appointmentId: appointment._id, kind, invoiceId: created.invoiceId, createdAt: Date.now(), createdBy: options.by });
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
  const around = await ctx.db
    .query("appointments")
    .withIndex("by_physiotherapist_id_and_time", (q) =>
      q.eq("physiotherapistId", appointment.physiotherapistId).gte("startTime", appointment.startTime - 4 * HOUR).lt("startTime", appointment.endTime)
    )
    .collect();
  return !around.some((a) => a._id !== appointment._id && BUSY.has(a.status) && a.startTime < appointment.endTime && appointment.startTime < a.endTime);
}

/** A future clinic visit was cancelled: tell the clinic if someone on the waitlist fits the time. */
export async function notifyWaitlistOpening(ctx: MutationCtx, clinic: Doc<"clinics">, appointment: Doc<"appointments">) {
  if (appointment.clinicId !== clinic._id || appointment.startTime < Date.now() + HOUR) return 0;
  const waiting = await ctx.db
    .query("clinicWaitlist")
    .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", clinic._id).eq("status", "waiting"))
    .take(300);
  const fits = waiting.filter((e) => e.patientId !== appointment.patientId && waitlistFits(e, { clinicianId: appointment.physiotherapistId, start: appointment.startTime }));
  if (fits.length === 0) return 0;
  await insertNotification(ctx, {
    userId: clinic.ownerId,
    type: "clinic_booking_request",
    priority: "high",
    status: "pending",
    createdAt: Date.now(),
    payload: {
      title: "A time opened up",
      body: `${lagosDateTime(appointment.startTime)} is free after a cancellation. ${fits.length} patient${fits.length === 1 ? " on your waitlist fits" : "s on your waitlist fit"}.`,
      data: { entityId: String(appointment._id), entityType: "appointment" },
      link: "/dashboard/clinic/appointments?waitlist=1",
    },
  });
  return fits.length;
}
