/**
 * Who opened a patient's record (owner, 4 Dec 2026: the Privacy Policy says access to clinical
 * records is logged, but only clinic views were). A physio's patient workspace, a clinic's
 * patient record and an admin's patient page note the view; the patient can see who looked
 * (Settings › Privacy) and full admins can see it per patient. One row per viewer, patient and
 * hour, so opening the same record repeatedly doesn't flood it.
 */
import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUser } from "./helpers/careAccess";
import { requireFullAdmin } from "./helpers/adminAccess";

const HOUR = 60 * 60 * 1000;
const STAFF = new Set(["physiotherapist", "admin", "clinic_owner", "clinic_staff"]);

/** Notes a view (best effort: never stops the record opening). */
export async function noteRecordView(ctx: MutationCtx, viewer: Doc<"users">, patientId: Id<"users">, context: string) {
  if (!STAFF.has(viewer.role ?? "") || viewer._id === patientId) return false;
  const recent = await ctx.db
    .query("recordAccessLog")
    .withIndex("by_viewer", (q) => q.eq("viewerId", viewer._id).gte("at", Date.now() - HOUR))
    .take(200);
  if (recent.some((r) => r.patientId === patientId)) return false;
  await ctx.db.insert("recordAccessLog", {
    patientId,
    viewerId: viewer._id,
    viewerRole: viewer.role ?? "unknown",
    clinicId: viewer.clinicId ?? undefined,
    context: context.slice(0, 40),
    at: Date.now(),
  });
  return true;
}

/** Called when a physio's workspace or an admin's patient page opens a patient's record. */
export const recordViewed = mutation({
  args: { patientId: v.id("users"), context: v.string() },
  handler: async (ctx, args) => {
    const viewer = await currentUser(ctx);
    if (!viewer) return { logged: false };
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient") return { logged: false };
    return { logged: await noteRecordView(ctx, viewer, args.patientId, args.context) };
  },
});

const ROLE_LABEL: Record<string, string> = {
  physiotherapist: "Physiotherapist",
  admin: "Rehabify team",
  clinic_owner: "Clinic",
  clinic_staff: "Clinic team",
};

/** The patient: who opened their record in the last 6 months. */
export const myRecordAccess = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return null;
    const rows = await ctx.db
      .query("recordAccessLog")
      .withIndex("by_patient", (q) => q.eq("patientId", user._id).gte("at", Date.now() - 183 * 24 * HOUR))
      .order("desc")
      .take(200);
    const out = [];
    for (const r of rows) {
      const viewer = await ctx.db.get(r.viewerId);
      const clinic = r.clinicId ? await ctx.db.get(r.clinicId) : null;
      out.push({
        at: r.at,
        // The Rehabify team shows as a team, not by name
        who: r.viewerRole === "admin" ? "Rehabify team" : viewer ? `${viewer.firstName ?? ""} ${viewer.lastName ?? ""}`.trim() || "A clinician" : "A clinician",
        role: ROLE_LABEL[r.viewerRole] ?? "Care team",
        clinic: clinic?.name ?? null,
      });
    }
    return out;
  },
});

/** Full admins: who opened one patient's record. */
export const forPatient = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    await requireFullAdmin(ctx);
    const rows = await ctx.db.query("recordAccessLog").withIndex("by_patient", (q) => q.eq("patientId", args.patientId)).order("desc").take(300);
    const out = [];
    for (const r of rows) {
      const viewer = await ctx.db.get(r.viewerId);
      out.push({
        at: r.at,
        who: viewer ? `${viewer.firstName ?? ""} ${viewer.lastName ?? ""}`.trim() || viewer.email || "Someone" : "Deleted user",
        role: r.viewerRole,
        context: r.context,
      });
    }
    return out;
  },
});
