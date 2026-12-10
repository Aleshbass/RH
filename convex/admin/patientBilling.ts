/**
 * Admin: who bills a patient seen by a physio. Rehabify patients keep their tag when another
 * provider adds them (helpers/rehabifySources.ts); a genuine walk-in can be switched to the
 * provider's own patient here, or the other way round. Every change is in the audit log.
 */
import { ConvexError, v } from "convex/values";
import { mutation } from "../_generated/server";
import { requireAdmin } from "../helpers/partnerAccess";
import { adminPatientPrivacy } from "../helpers/clinicPatientPrivacy";

export const setPatientBillingSource = mutation({
  args: {
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    /** true: Rehabify patient (Rehabify Care, or a referral at a clinic). false: the provider's own. */
    rehabify: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "admin/patientBilling:setPatientBillingSource");
    const rows = await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient_and_physiotherapist", (q) => q.eq("patientId", args.patientId).eq("physiotherapistId", args.physiotherapistId))
      .take(10);
    if (rows.length === 0) throw new ConvexError("This physio doesn't see this patient.");
    // Making a clinic's private patient Rehabify's would also show the team their details: the
    // clinic shares them first (Clinic settings › Privacy), then this can be changed
    if (args.rehabify && rows.some((row) => row.clinicId) && (await adminPatientPrivacy(ctx).isPrivate(args.patientId))) {
      throw new ConvexError("This is a clinic's private patient. Ask the clinic to share them with Rehabify first (Clinic settings › Privacy), then change it.");
    }

    const now = Date.now();
    for (const row of rows) {
      const source = args.rehabify
        ? row.clinicId
          ? ("rehabify_referral" as const)
          : ("marketplace" as const)
        : row.clinicId
          ? ("clinic_direct" as const)
          : ("existing_patient" as const);
      if (row.source === source) continue;
      await ctx.db.patch(row._id, { source });
      await ctx.db.insert("auditLogs", {
        actorUserId: admin._id,
        action: "patient_billing_source_changed",
        targetEntityType: "patientPhysiotherapistRelationship",
        targetEntityId: row._id,
        timestamp: now,
        details: { patientId: args.patientId, physiotherapistId: args.physiotherapistId, from: row.source ?? null, to: source },
      });
    }
    return { rehabify: args.rehabify };
  },
});
