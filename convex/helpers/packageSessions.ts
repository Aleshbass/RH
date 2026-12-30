/**
 * Package sessions (clinicPackages.ts): an attended clinic visit uses one session of the
 * patient's package. Kept apart from clinicPackages so the visit status mutations
 * (clinicTools, appointments) can call it without importing each other.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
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

/** Recent attended visits the 15-minute check would count by itself (clinicPackages.countRecentPackageVisits). */
const AUTO_WINDOW = 3 * DAY;

/** A practice's attended visits with a patient that no package or HMO has counted, newest first. */
export async function uncountedVisits(
  ctx: Pick<QueryCtx, "db">,
  owner: { clinicId?: Id<"clinics">; physioId?: Id<"users"> },
  patientId: Id<"users">,
  now: number
) {
  const visits = await ctx.db
    .query("appointments")
    .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId).gte("startTime", now - 366 * DAY).lte("startTime", now))
    .order("desc")
    .take(300);
  const out: Doc<"appointments">[] = [];
  for (const visit of visits) {
    const ours = owner.clinicId ? visit.clinicId === owner.clinicId : !visit.clinicId && visit.physiotherapistId === owner.physioId;
    if (!ours || visit.status !== "completed" || visit.isRecordOnly) continue;
    const use = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (use && !use.skipped) continue;
    const hmo = await ctx.db.query("hmoClaimLines").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (hmo) continue;
    out.push(visit);
  }
  return out;
}

/**
 * Sets where a package stands when it's put on Rehabify part-way, or corrects it later: the past
 * visits it paid for (counted by the clinic), plus sessions with no visit here (`usedBefore`).
 * A visit from the last days the clinic leaves out is kept as skipped, so the automatic check
 * doesn't count it on top.
 */
export async function setPackageStart(
  ctx: MutationCtx,
  pkg: Doc<"patientPackages">,
  start: { usedBefore: number; visitIds: Id<"appointments">[] },
  by: Id<"users">
) {
  if (!Number.isInteger(start.usedBefore) || start.usedBefore < 0) throw new ConvexError("Sessions already used must be a whole number.");
  const now = Date.now();
  const chosen = new Set<string>(start.visitIds);
  const open = await uncountedVisits(ctx, pkg, pkg.patientId, now);
  const adding = open.filter((visit) => chosen.has(visit._id));
  if (adding.length !== chosen.size) {
    throw new ConvexError("One of those visits is already counted, or isn't an attended visit with this patient. Check the list and try again.");
  }
  const counted = (await ctx.db.query("packageUses").withIndex("by_package", (q) => q.eq("patientPackageId", pkg._id)).collect()).filter((u) => !u.skipped);
  const used = start.usedBefore + counted.length + adding.length;
  if (used > pkg.sessionsTotal) {
    throw new ConvexError(`That makes ${used} sessions used, but the package has ${pkg.sessionsTotal}.`);
  }
  const owner = pkg.clinicId ? { clinicId: pkg.clinicId } : { physioId: pkg.physioId };
  for (const visit of open) {
    const add = chosen.has(visit._id);
    if (!add && visit.startTime < now - AUTO_WINDOW) continue;
    const skipped = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (skipped && !add) continue;
    if (skipped) await ctx.db.delete(skipped._id);
    await ctx.db.insert("packageUses", {
      ...owner,
      patientPackageId: pkg._id,
      appointmentId: visit._id,
      usedAt: now,
      how: "manual",
      by,
      ...(add ? {} : { skipped: true }),
    });
  }
  await ctx.db.patch(pkg._id, {
    usedBefore: start.usedBefore || undefined,
    sessionsUsed: used,
    status: pkg.status === "active" || pkg.status === "used_up" ? (used >= pkg.sessionsTotal ? "used_up" : "active") : pkg.status,
  });
  return { sessionsUsed: used, sessionsLeft: pkg.sessionsTotal - used };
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

