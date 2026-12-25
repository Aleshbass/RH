/**
 * Rehabify Care organisations: what an HMO's staff can see of their own organisation, and the
 * admin kill switches and care-clinician flags (P1). Access rules: helpers/careOrg.ts.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { getCareFlags, logCareAudit, requireOrgAccess } from "./helpers/careOrg";
import { requireAdmin } from "./helpers/partnerAccess";
import { isApproved } from "./helpers/careAccess";
import { OPS_KEYS, getOpsSetting, setOpsSetting } from "./helpers/opsSettings";
import { auditAdminCall } from "./helpers/adminAudit";

/** The organisations the signed-in person belongs to, for the /hmo portal switcher. */
export const myOrganisations = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user || user.adminSuspendedAt) return [];
    const memberships = await ctx.db
      .query("orgMemberships")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .collect();
    const out = [];
    for (const m of memberships) {
      if (m.status !== "active") continue;
      const org = await ctx.db.get(m.orgId);
      if (!org) continue;
      out.push({ orgId: org._id, orgNumber: org.orgNumber, name: org.name, status: org.status, role: m.role });
    }
    return out;
  },
});

/** One organisation, for its own staff. */
export const getOrganisation = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const { org, membership } = await requireOrgAccess(ctx, orgId);
    const flags = await getCareFlags(ctx, org);
    return {
      orgId: org._id,
      orgNumber: org.orgNumber,
      name: org.name,
      type: org.type,
      status: org.status,
      careEnabled: org.careEnabled,
      orgOpen: flags.orgOpen,
      goLiveRequestedAt: org.goLiveRequestedAt,
      goLiveApprovedAt: org.goLiveApprovedAt,
      primaryColor: org.branding?.primaryColor,
      emergencyNumber: org.emergencyNumber,
      memberContact: org.memberContact,
      pilot: org.commercial
        ? {
            pilotMemberCap: org.commercial.pilotMemberCap,
            startDate: org.commercial.startDate,
            endDate: org.commercial.endDate,
          }
        : null,
      dpaAccepted: !!org.dpaAcceptedAt,
      onboarding: org.onboarding ?? [],
      enabledPathwayIds: org.enabledPathwayIds,
      myRole: membership.role,
    };
  },
});

/** Admin › Rehabify Care switches. */
export const adminCareFlags = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "careOrgs:adminCareFlags");
    return {
      careSafeMode: (await getOpsSetting<boolean>(ctx, OPS_KEYS.careSafeMode, false)) === true,
      careDisabled: (await getOpsSetting<boolean>(ctx, OPS_KEYS.careDisabled, false)) === true,
    };
  },
});

/**
 * Global kill switches: care_safe_mode sends every non-urgent outcome to a clinician;
 * care_disabled shows members only the safe static page.
 */
export const adminSetCareFlag = mutation({
  args: { flag: v.union(v.literal("care_safe_mode"), v.literal("care_disabled")), value: v.boolean() },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careOrgs:adminSetCareFlag")).user;
    await auditAdminCall(ctx, "careOrgs:adminSetCareFlag", args);
    const key = args.flag === "care_safe_mode" ? OPS_KEYS.careSafeMode : OPS_KEYS.careDisabled;
    await setOpsSetting(ctx, key, args.value, admin._id);
    await logCareAudit(ctx, {
      actorUserId: admin._id,
      actorKind: "admin",
      action: "flag_set",
      entity: "care_flag",
      entityId: args.flag,
      metadata: { value: args.value },
    });
    return null;
  },
});

/** For the switch on a physiotherapist's admin record: are they a Care clinician, and could they be? */
export const adminCareClinicianStatus = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "careOrgs:adminCareClinicianStatus");
    const row = await ctx.db
      .query("careClinicians")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    const physio = await ctx.db.get(args.userId);
    const eligible = !!physio && physio.role === "physiotherapist" && (await isApproved(ctx, args.userId));
    const activeCount = (await ctx.db.query("careClinicians").take(500)).filter((c) => c.active).length;
    return { active: !!row?.active, eligible, activeCount };
  },
});

/** Lets an approved Rehabify physio work Care cases, or stops them. */
export const adminSetCareClinician = mutation({
  args: { userId: v.id("users"), active: v.boolean() },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careOrgs:adminSetCareClinician")).user;
    await auditAdminCall(ctx, "careOrgs:adminSetCareClinician", args);
    const physio = await ctx.db.get(args.userId);
    if (args.active && (!physio || physio.role !== "physiotherapist" || !(await isApproved(ctx, args.userId)))) {
      throw new ConvexError("Only approved Rehabify physiotherapists can be Care clinicians.");
    }
    const now = Date.now();
    const row = await ctx.db
      .query("careClinicians")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    if (row) {
      await ctx.db.patch(row._id, args.active
        ? { active: true, addedBy: admin._id, addedAt: now, removedAt: undefined, removedBy: undefined }
        : { active: false, removedAt: now, removedBy: admin._id });
    } else if (args.active) {
      await ctx.db.insert("careClinicians", { userId: args.userId, active: true, addedBy: admin._id, addedAt: now });
    }
    await logCareAudit(ctx, {
      actorUserId: admin._id,
      actorKind: "admin",
      action: args.active ? "care_clinician_added" : "care_clinician_removed",
      entity: "user",
      entityId: args.userId,
    }, now);
    return null;
  },
});
