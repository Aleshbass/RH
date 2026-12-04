/**
 * Package sessions (clinicPackages.ts): an attended clinic visit uses one session of the
 * patient's package. Kept apart from clinicPackages so the visit status mutations
 * (clinicTools, appointments) can call it without importing each other.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

const DAY = 24 * 60 * 60 * 1000;

export function isUsablePackage(pkg: Doc<"patientPackages">, at: number) {
  return pkg.status === "active" && pkg.sessionsUsed < pkg.sessionsTotal && (pkg.expiresAt === undefined || pkg.expiresAt >= at);
}

/**
 * Uses one session of the patient's package for an attended visit: a clinic visit uses the
 * clinic's packages, a visit with an independent physio (no clinic) that physio's own packages.
 * Nothing happens for record-only entries, visits billed to an HMO, visits already counted, or
 * patients without a usable package. The package ending soonest is used first.
 */
export async function usePackageForVisit(ctx: MutationCtx, appointment: Doc<"appointments">, how: "auto" | "manual", by?: Id<"users">) {
  if (appointment.isRecordOnly) return null;
  const counted = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", appointment._id)).first();
  if (counted) return null;
  const hmo = await ctx.db.query("hmoClaimLines").withIndex("by_appointment", (q) => q.eq("appointmentId", appointment._id)).first();
  if (hmo) return null;
  const clinicId = appointment.clinicId;
  const physioId = appointment.physiotherapistId;
  const packages = clinicId
    ? await ctx.db
        .query("patientPackages")
        .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", appointment.patientId))
        .collect()
    : (
        await ctx.db
          .query("patientPackages")
          .withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", appointment.patientId))
          .collect()
      ).filter((p) => !p.clinicId);
  const usable = packages
    .filter((p) => isUsablePackage(p, appointment.startTime) && p.soldAt <= appointment.endTime + 7 * DAY)
    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.soldAt - b.soldAt);
  const pkg = usable[0];
  if (!pkg) return null;
  await ctx.db.insert("packageUses", {
    ...(clinicId ? { clinicId } : { physioId }),
    patientPackageId: pkg._id,
    appointmentId: appointment._id,
    usedAt: Date.now(),
    how,
    by,
  });
  const used = pkg.sessionsUsed + 1;
  await ctx.db.patch(pkg._id, { sessionsUsed: used, status: used >= pkg.sessionsTotal ? "used_up" : "active" });
  return { patientPackageId: pkg._id, sessionsLeft: pkg.sessionsTotal - used };
}

/**
 * Gives a visit's session back to its package. "unattended": the visit wasn't attended after all
 * (only automatic counts are undone). "clinic": the clinic took it off by hand, so it is kept as
 * skipped and never counted again automatically.
 */
export async function releasePackageUse(ctx: MutationCtx, appointmentId: Id<"appointments">, why: "unattended" | "clinic") {
  const use = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", appointmentId)).first();
  if (!use || use.skipped || (why === "unattended" && use.how !== "auto")) return false;
  const pkg = await ctx.db.get(use.patientPackageId);
  if (why === "clinic") await ctx.db.patch(use._id, { skipped: true, how: "manual" });
  else await ctx.db.delete(use._id);
  if (pkg) {
    const used = Math.max(0, pkg.sessionsUsed - 1);
    await ctx.db.patch(pkg._id, { sessionsUsed: used, status: pkg.status === "used_up" ? "active" : pkg.status });
  }
  return true;
}

