/**
 * Giving a clinic back to its owner after their account was deleted by mistake (owner, 2 Dec 2026:
 * Eloise Paul's account was deleted from Admin on 24 Nov while testing "suspend"; King's Clinic,
 * RH-CL-100010, was reactivated but had no owner left; she signed up again with the same email and
 * got a new, empty clinic). Run from the CLI by Rehabify only, never from the website:
 *
 *   1. preview: read-only. The clinic, its deleted owner, the new account with that email, and any
 *      other clinic the new account owns (it must be empty, and is removed first with
 *      `adminClinicWipe:wipeClinicStep`, which never touches people).
 *   2. restore: the clinic's owner becomes the new account, which is marked onboarded and gets the
 *      old account's approval (and its clinic owner profile), so the clinic dashboard opens as before.
 *
 *   npx convex run --prod adminClinicRepair:preview '{"clinicNumber":"RH-CL-100010","email":"…"}'
 *   npx convex run --prod adminClinicRepair:restore '{"clinicNumber":"RH-CL-100010","email":"…","confirm":"RESTORE RH-CL-100010"}'
 */
import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { clinicByNumber } from "./adminClinicWipe";
import { insertNotification } from "./helpers/pushNotify";

const mask = (email: string | undefined) => (email ? email.replace(/^(.).*?(@.*)$/, "$1***$2") : null);

async function plan(ctx: QueryCtx, clinicNumber: string, email: string) {
  const clinic = await clinicByNumber(ctx, clinicNumber);
  if (!clinic) return { ok: false as const, problem: `No clinic ${clinicNumber}` };
  const oldOwner = await ctx.db.get(clinic.ownerId);
  const wanted = email.trim().toLowerCase();
  const sameEmail = (
    await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", wanted))
      .collect()
  ).filter((u) => !u.deletedAt && u.clerkId?.startsWith("user_"));
  const newOwner: Doc<"users"> | null = sameEmail.length === 1 ? sameEmail[0] : null;
  const otherClinics = newOwner
    ? (await ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", newOwner._id)).collect()).filter((c) => c._id !== clinic._id)
    : [];
  const oldApproval = oldOwner
    ? await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", oldOwner._id)).first()
    : null;
  const newApproval = newOwner
    ? await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", newOwner._id)).first()
    : null;
  const oldProfile = oldOwner?.clinicOwnerProfileId ? await ctx.db.get(oldOwner.clinicOwnerProfileId) : null;

  let problem: string | null = null;
  if (!oldOwner?.deletedAt) problem = "The clinic's owner account wasn't deleted: nothing to restore";
  else if (sameEmail.length === 0) problem = "No current account with that email has signed up";
  else if (sameEmail.length > 1) problem = "More than one current account has that email";
  else if (newOwner && newOwner.role && newOwner.role !== "clinic_owner") problem = `The new account is a ${newOwner.role}, not a clinic owner`;
  else if (otherClinics.length > 0) problem = `The new account still owns ${otherClinics.map((c) => c.clinicNumber ?? c.name).join(", ")}: remove it first (adminClinicWipe:wipeClinicStep, after checking it's empty)`;

  return {
    ok: problem === null,
    problem,
    clinic: { id: clinic._id, number: clinic.clinicNumber, name: clinic.name, status: clinic.status ?? "active" },
    oldOwner: oldOwner ? { id: oldOwner._id, deletedAt: oldOwner.deletedAt ? new Date(oldOwner.deletedAt).toISOString() : null, approval: oldApproval?.status ?? null } : null,
    newOwner: newOwner
      ? { id: newOwner._id, email: mask(newOwner.email), role: newOwner.role ?? null, onboarded: Boolean(newOwner.onboarded), approval: newApproval?.status ?? null }
      : null,
    otherClinics: otherClinics.map((c) => ({ id: c._id, number: c.clinicNumber, name: c.name })),
    oldProfile: oldProfile ? { id: oldProfile._id, forThisClinic: oldProfile.clinicId === clinic._id } : null,
  };
}

export const preview = internalQuery({
  args: { clinicNumber: v.string(), email: v.string() },
  handler: async (ctx, args) => plan(ctx, args.clinicNumber, args.email),
});

export const restore = internalMutation({
  args: { clinicNumber: v.string(), email: v.string(), confirm: v.string() },
  handler: async (ctx, args) => {
    const p = await plan(ctx, args.clinicNumber, args.email);
    if (!p.ok || !p.clinic || !p.oldOwner || !p.newOwner) throw new Error(p.problem ?? "Can't restore");
    if (args.confirm !== `RESTORE ${p.clinic.number}`) throw new Error(`Type "RESTORE ${p.clinic.number}" to confirm`);
    const now = Date.now();
    const clinic = (await ctx.db.get(p.clinic.id))!;
    const newOwner = (await ctx.db.get(p.newOwner.id))!;

    // The clinic is theirs again (and live, if closing the old account had suspended it)
    await ctx.db.patch(clinic._id, {
      ownerId: newOwner._id,
      ...(clinic.status === "suspended" ? { status: "active" as const, suspendedReason: undefined, suspendedAt: undefined, suspendedBy: undefined } : {}),
    });

    // The clinic owner profile made when they first onboarded comes with it
    const oldProfile = p.oldProfile?.forThisClinic ? await ctx.db.get(p.oldProfile.id) : null;
    if (oldProfile) await ctx.db.patch(oldProfile._id, { userId: newOwner._id });

    // Onboarded, as the old account was: the dashboard opens instead of "Finish setting up"
    await ctx.db.patch(newOwner._id, {
      role: "clinic_owner",
      onboarded: true,
      hasCompletedOnboarding: true,
      onboardingSkipped: undefined,
      ...(oldProfile ? { clinicOwnerProfileId: oldProfile._id } : {}),
    });

    // The old account's approval carries over (a clinic goes live once its owner is approved)
    const oldApproval = await ctx.db
      .query("accountApprovalStatus")
      .withIndex("by_user_id", (q) => q.eq("userId", p.oldOwner!.id))
      .first();
    const newApproval = await ctx.db
      .query("accountApprovalStatus")
      .withIndex("by_user_id", (q) => q.eq("userId", newOwner._id))
      .first();
    if (oldApproval && !newApproval) {
      await ctx.db.insert("accountApprovalStatus", {
        userId: newOwner._id,
        status: oldApproval.status,
        submittedAt: oldApproval.submittedAt,
        reviewedAt: now,
        reviewedBy: oldApproval.reviewedBy,
        comments: "Carried over from the account deleted on 24 Nov 2026 (clinic restored to its owner).",
        requiredDocuments: oldApproval.requiredDocuments,
      });
    }

    await ctx.db.insert("systemLogs", {
      type: "admin",
      action: "clinic_owner_restored",
      timestamp: now,
      clinicId: clinic._id,
      targetEntityType: "clinic",
      targetEntityId: String(clinic._id),
      details: { clinicNumber: p.clinic.number, from: String(p.oldOwner.id), to: String(newOwner._id), approval: oldApproval?.status ?? null },
    });
    await insertNotification(ctx, {
      userId: newOwner._id,
      type: "clinic_reactivated",
      priority: "high",
      status: "pending",
      createdAt: now,
      payload: {
        title: `${clinic.name} is yours again`,
        body: "Your clinic, its team and its records are back on your account. Everything in your dashboard works as before.",
        data: { entityId: clinic._id, entityType: "clinic", actionUrl: "/dashboard/clinic" },
      },
    });
    return { restored: true, clinic: p.clinic.number, owner: p.newOwner.email };
  },
});
