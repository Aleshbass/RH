/**
 * Admin account security (owner, 4 Dec 2026):
 * - Two-step sign-in: our server checks Clerk and records whether each person has it on
 *   (recordTwoFactor, from /api/security/two-factor-sync); a full admin can require it for every
 *   admin (helpers/adminTwoFactor.ts enforces it in the admin checks).
 * - Sign-out after no activity: minutes for the admin console and for clinician/clinic
 *   dashboards (0 = never), read by the dashboards' idle timer.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertServerCaller } from "./helpers/serverSecret";
import { currentUser } from "./helpers/careAccess";
import { getOpsSetting, OPS_KEYS, setOpsSetting } from "./helpers/opsSettings";
import { adminTwoFactorRequired, hasTwoFactor } from "./helpers/adminTwoFactor";
import { requireFullAdmin } from "./helpers/adminAccess";

/** The signed-in person's security state, for the admin console's gate (never refuses). */
export const myStatus = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return null;
    const row = await ctx.db.query("adminSecurity").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const staff = user.role === "admin" || user.role === "physiotherapist" || user.role === "clinic_owner" || user.role === "clinic_staff";
    return {
      isAdmin: user.role === "admin",
      twoFactorEnabled: Boolean(row?.twoFactorEnabled),
      checkedAt: row?.checkedAt ?? null,
      twoFactorRequired: user.role === "admin" ? await adminTwoFactorRequired(ctx) : false,
      idleMinutes: user.role === "admin"
        ? await getOpsSetting(ctx, OPS_KEYS.adminIdleMinutes, 30)
        : staff
          ? await getOpsSetting(ctx, OPS_KEYS.staffIdleMinutes, 0)
          : 0,
    };
  },
});

/** From our Next.js server, after it asked Clerk: does this person have two-step sign-in on? */
export const recordTwoFactor = mutation({
  args: { serverSecret: v.string(), clerkId: v.string(), enabled: v.boolean() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", args.clerkId)).unique();
    if (!user) return { recorded: false };
    const row = await ctx.db.query("adminSecurity").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (row) await ctx.db.patch(row._id, { twoFactorEnabled: args.enabled, checkedAt: Date.now() });
    else await ctx.db.insert("adminSecurity", { userId: user._id, twoFactorEnabled: args.enabled, checkedAt: Date.now() });
    return { recorded: true };
  },
});

/** Admin › Admin access: who has two-step sign-in, and the security switches. */
export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireFullAdmin(ctx);
    const admins = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "admin")).take(100);
    const rows = [];
    for (const a of admins) {
      const sec = await ctx.db.query("adminSecurity").withIndex("by_user", (q) => q.eq("userId", a._id)).first();
      rows.push({
        userId: a._id,
        name: `${a.firstName ?? ""} ${a.lastName ?? ""}`.trim() || a.email || "Admin",
        email: a.email ?? null,
        twoFactorEnabled: Boolean(sec?.twoFactorEnabled),
        checkedAt: sec?.checkedAt ?? null,
      });
    }
    return {
      twoFactorRequired: await adminTwoFactorRequired(ctx),
      adminIdleMinutes: await getOpsSetting(ctx, OPS_KEYS.adminIdleMinutes, 30),
      staffIdleMinutes: await getOpsSetting(ctx, OPS_KEYS.staffIdleMinutes, 0),
      admins: rows.sort((a, b) => Number(a.twoFactorEnabled) - Number(b.twoFactorEnabled) || a.name.localeCompare(b.name)),
    };
  },
});

export const setSecuritySettings = mutation({
  args: {
    twoFactorRequired: v.optional(v.boolean()),
    adminIdleMinutes: v.optional(v.number()),
    staffIdleMinutes: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    if (args.twoFactorRequired === true && !(await hasTwoFactor(ctx, admin._id))) {
      throw new ConvexError("Turn on two-step sign-in for your own account first, so you aren't locked out.");
    }
    for (const [value, label] of [
      [args.adminIdleMinutes, "Admin sign-out"],
      [args.staffIdleMinutes, "Dashboard sign-out"],
    ] as const) {
      if (value !== undefined && (!Number.isInteger(value) || value < 0 || value > 24 * 60)) throw new ConvexError(`${label} must be 0 to 1440 minutes.`);
    }
    const changes: Record<string, unknown> = {};
    if (args.twoFactorRequired !== undefined) {
      await setOpsSetting(ctx, OPS_KEYS.adminTwoFactorRequired, args.twoFactorRequired, admin._id);
      changes.twoFactorRequired = args.twoFactorRequired;
    }
    if (args.adminIdleMinutes !== undefined) {
      // Never below 5 minutes for admins (0 = off is allowed but discouraged in the UI)
      await setOpsSetting(ctx, OPS_KEYS.adminIdleMinutes, args.adminIdleMinutes === 0 ? 0 : Math.max(5, args.adminIdleMinutes), admin._id);
      changes.adminIdleMinutes = args.adminIdleMinutes;
    }
    if (args.staffIdleMinutes !== undefined) {
      await setOpsSetting(ctx, OPS_KEYS.staffIdleMinutes, args.staffIdleMinutes === 0 ? 0 : Math.max(15, args.staffIdleMinutes), admin._id);
      changes.staffIdleMinutes = args.staffIdleMinutes;
    }
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "security_settings_changed",
      targetEntityType: "opsSettings",
      targetEntityId: "security",
      details: changes,
      timestamp: Date.now(),
    });
    return { success: true };
  },
});
