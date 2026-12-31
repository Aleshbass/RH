/**
 * Opening a clinic physio's private practice (helpers/physioSpace.ts has what it means).
 * The clinic vetted people who joined by its invitation, for clinic work only, so they open one after
 * Rehabify has checked their licence (Admin › Licences). Physios Rehabify already approved open it at once.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { isClinicInviteApproval } from "./clinicApproval";
import { insertNotification } from "./pushNotify";

export async function approvalOf(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", userId)).first();
}

export async function openPrivatePractice(ctx: MutationCtx, user: Doc<"users">) {
  const now = Date.now();
  await ctx.db.patch(user._id, { ownPractice: { status: "on", since: user.ownPractice?.since ?? now, answeredAt: now } });
  // How they work if they ever leave the clinic; a choice they made before stays
  const profile = user.physiotherapistProfileId ? await ctx.db.get(user.physiotherapistProfileId) : null;
  if (profile && !profile.practiceMode) await ctx.db.patch(profile._id, { practiceMode: "independent" });

  const clinic = user.clinicId ? await ctx.db.get(user.clinicId) : null;
  if (!clinic) return;
  if (!clinic.hasPrivatePractices) await ctx.db.patch(clinic._id, { hasPrivatePractices: true });
  // Told once, the first time it opens
  if (user.ownPractice?.since) return;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim() || "One of your clinicians";
  await insertNotification(ctx, {
    userId: clinic.ownerId,
    type: "clinician_private_practice",
    priority: "low",
    status: "pending",
    createdAt: now,
    payload: {
      title: `${name} also has a private practice`,
      body: `It's separate from ${clinic.name}: your patients and records stay with the clinic. You'll see their private visits only as busy times.`,
      data: { entityId: user._id, entityType: "user", actionUrl: "/dashboard/clinic/staff" },
    },
  });
}

/** Their licence was checked: opens a practice that was waiting for it, or says what to fix. True if it opened. */
export async function settlePrivatePractice(ctx: MutationCtx, userId: Id<"users">, approved: boolean, note?: string): Promise<boolean> {
  const user = await ctx.db.get(userId);
  if (!user?.clinicId || user.ownPractice?.status !== "review") return false;
  if (!approved) {
    await ctx.db.patch(user._id, { ownPractice: { ...user.ownPractice, declinedNote: note } });
    return false;
  }
  // Rehabify has now vetted them itself, so they keep their approval if they leave the clinic
  const approval = await approvalOf(ctx, userId);
  // Not approved on Rehabify at all: that decision comes first, then they can open it themselves
  if (approval?.status !== "approved") return false;
  if (isClinicInviteApproval(approval)) {
    await ctx.db.patch(approval._id, { comments: "Licence checked by Rehabify for private practice", reviewedAt: Date.now() });
  }
  await openPrivatePractice(ctx, user);
  return true;
}
