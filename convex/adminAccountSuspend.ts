/**
 * Rehabify pausing someone's account, reversibly (owner, 2 Dec 2026: "Delete account" had been used
 * to pause a clinic owner, which erased her). Unlike Delete, nothing is erased:
 * - Suspend: they can't sign in (Clerk bans the login and ends its sessions; Convex refuses them
 *   too, auth.ts getAuthenticatedUser). A physio leaves search and booking. A clinic owner's clinic
 *   is suspended with them: the team can still sign in and look, but changes are refused. Their
 *   clinic owner can't undo it (clinics.updateStaffStatus).
 * - Reinstate: all of that undone. Only clinics suspended with them are reactivated; a clinic an
 *   admin suspended on its own stays as it is.
 * Their `status` (the clinic owner's own switch for staff) is never touched here.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { ensureUserRole } from "./auth";
import { insertNotification } from "./helpers/pushNotify";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";

/** What the clinic's team sees on a clinic suspended with its owner (the admin's reason stays private). */
const CLINIC_REASON = "The clinic owner's account is paused by Rehabify.";

const setClerkBanRef = makeFunctionReference<"action", { clerkId: string; banned: boolean }, null>("adminAccountSuspend:setClerkBan");

const nameOf = (user: Doc<"users">) => [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "This account";

async function ownedClinics(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  return await ctx.db
    .query("clinics")
    .withIndex("by_owner_id", (q) => q.eq("ownerId", userId))
    .take(10);
}

/** For the Suspend / Reinstate dialogs: who this is and what it would change. */
export const adminSuspendInfo = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const admin = await ensureUserRole(ctx, ["admin"], "adminAccountSuspend:adminSuspendInfo");
    const user = await ctx.db.get(args.userId);
    if (!user) return null;
    const by = user.adminSuspendedBy ? await ctx.db.get(user.adminSuspendedBy) : null;
    const clinics = [];
    for (const clinic of await ownedClinics(ctx, user._id)) {
      const team = await ctx.db
        .query("users")
        .withIndex("by_clinic_id", (q) => q.eq("clinicId", clinic._id))
        .take(200);
      clinics.push({
        id: clinic._id,
        name: clinic.name,
        suspended: clinic.status === "suspended",
        suspendedWithOwner: Boolean(clinic.suspendedWithOwner),
        teamCount: team.filter((m) => m._id !== user._id && !m.deletedAt).length,
      });
    }
    return {
      // A clinic's private patient by their ID only (helpers/clinicPatientPrivacy.ts)
      name: await adminPatientPrivacy(ctx).name(user, nameOf(user)),
      role: user.role ?? null,
      isMe: admin._id === user._id,
      isAdmin: user.role === "admin",
      deleted: Boolean(user.deletedAt),
      hasLogin: Boolean(user.clerkId?.startsWith("user_")),
      suspended: user.adminSuspendedAt
        ? { at: user.adminSuspendedAt, reason: user.adminSuspendedReason ?? null, by: by ? nameOf(by) : null }
        : null,
      clinics,
    };
  },
});

export const adminSuspendAccount = mutation({
  args: { userId: v.id("users"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await ensureUserRole(ctx, ["admin"], "adminAccountSuspend:adminSuspendAccount");
    if (admin._id === args.userId) throw new ConvexError("You can't suspend your own account.");
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("Account not found.");
    if (user.deletedAt) throw new ConvexError("This account has been deleted.");
    if (user.role === "admin") throw new ConvexError("Admin accounts can't be suspended here. Change their role first.");
    if (user.adminSuspendedAt) throw new ConvexError("This account is already suspended.");

    const now = Date.now();
    const reason = args.reason?.trim().slice(0, 500) || undefined;
    await ctx.db.patch(user._id, { adminSuspendedAt: now, adminSuspendedBy: admin._id, adminSuspendedReason: reason });

    // Their clinic pauses with them: the team keeps read-only access
    const clinicsSuspended: string[] = [];
    for (const clinic of await ownedClinics(ctx, user._id)) {
      if (clinic.status === "suspended") continue;
      await ctx.db.patch(clinic._id, {
        status: "suspended",
        suspendedReason: CLINIC_REASON,
        suspendedAt: now,
        suspendedBy: admin._id,
        suspendedWithOwner: true,
      });
      await ctx.db.insert("auditLogs", {
        actorUserId: admin._id,
        action: "clinic_suspended",
        targetEntityType: "clinic",
        targetEntityId: clinic._id,
        timestamp: now,
        details: { clinicName: clinic.name, reason: "Owner account suspended" },
      });
      clinicsSuspended.push(clinic.name);
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      action: "admin_account_suspended",
      targetEntityType: "user",
      targetEntityId: user._id,
      timestamp: now,
      details: { name: await adminPatientPrivacy(ctx).name(user, nameOf(user)), role: user.role, reason, clinicsSuspended },
    });

    // The login is blocked and its sessions end (the Convex check above holds meanwhile)
    if (user.clerkId?.startsWith("user_")) {
      await ctx.scheduler.runAfter(0, setClerkBanRef, { clerkId: user.clerkId, banned: true });
    }
    return { clinicsSuspended };
  },
});

export const adminReinstateAccount = mutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const admin = await ensureUserRole(ctx, ["admin"], "adminAccountSuspend:adminReinstateAccount");
    const user = await ctx.db.get(args.userId);
    if (!user) throw new ConvexError("Account not found.");
    if (!user.adminSuspendedAt) throw new ConvexError("This account isn't suspended.");

    const now = Date.now();
    await ctx.db.patch(user._id, { adminSuspendedAt: undefined, adminSuspendedBy: undefined, adminSuspendedReason: undefined });

    // Only clinics that were suspended with them come back; one an admin suspended on its own stays
    const clinicsReactivated: string[] = [];
    for (const clinic of await ownedClinics(ctx, user._id)) {
      if (clinic.status !== "suspended" || !clinic.suspendedWithOwner) continue;
      await ctx.db.patch(clinic._id, {
        status: "active",
        suspendedReason: undefined,
        suspendedAt: undefined,
        suspendedBy: undefined,
        suspendedWithOwner: undefined,
      });
      await ctx.db.insert("auditLogs", {
        actorUserId: admin._id,
        action: "clinic_reactivated",
        targetEntityType: "clinic",
        targetEntityId: clinic._id,
        timestamp: now,
        details: { clinicName: clinic.name, previousReason: "Owner account suspended" },
      });
      clinicsReactivated.push(clinic.name);
    }

    await ctx.db.insert("auditLogs", {
      actorUserId: admin._id,
      action: "admin_account_reinstated",
      targetEntityType: "user",
      targetEntityId: user._id,
      timestamp: now,
      details: { name: await adminPatientPrivacy(ctx).name(user, nameOf(user)), role: user.role, previousReason: user.adminSuspendedReason, clinicsReactivated },
    });
    await insertNotification(ctx, {
      userId: user._id,
      type: "account_reinstated",
      priority: "high",
      status: "pending",
      createdAt: now,
      payload: {
        title: "Your account is active again",
        body: clinicsReactivated.length
          ? `Rehabify has reinstated your account, and ${clinicsReactivated.join(", ")} works as before.`
          : "Rehabify has reinstated your account. Everything works as before.",
        data: { entityId: user._id, entityType: "user", actionUrl: "/dashboard" },
      },
    });

    if (user.clerkId?.startsWith("user_")) {
      await ctx.scheduler.runAfter(0, setClerkBanRef, { clerkId: user.clerkId, banned: false });
    }
    return { clinicsReactivated };
  },
});

/** Blocks or unblocks a Clerk login (ban ends its sessions). A login that's gone is fine. */
export const setClerkBan = internalAction({
  args: { clerkId: v.string(), banned: v.boolean() },
  handler: async (_ctx, args) => {
    const secret = process.env.CLERK_SECRET_KEY;
    if (!secret) throw new Error("CLERK_SECRET_KEY is not set");
    const res = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(args.clerkId)}/${args.banned ? "ban" : "unban"}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    });
    if (!res.ok && res.status !== 404) throw new Error(`Clerk ${args.banned ? "ban" : "unban"} failed: ${res.status}`);
    return null;
  },
});
