/**
 * Clinic settings › Privacy (owner, 10 Dec 2026): what Rehabify's admin team sees about the
 * clinic's own patients. By default only their Rehabify ID (RH-P-…). The clinic can choose to
 * share names, or names and contact details, and can share one patient for a while (a support
 * case) from that patient's record. The rule itself is in helpers/clinicPatientPrivacy.ts.
 *
 * Only the owner or a full-access admin of the clinic changes these. Every change is in the
 * clinic's Activity log, and the Rehabify team is told when a patient is shared with them.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { getClinicMemberOrNull, isClinicAdmin, requireClinicWrite, type ClinicMember } from "./clinicTools";
import { logClinicActivity } from "./helpers/clinicActivity";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { isShareActive, rehabifyLink, sharingOf } from "./helpers/clinicPatientPrivacy";

const DAY = 24 * 60 * 60 * 1000;
const SHARE_DAYS = new Set([1, 7, 30]);
const level = v.union(v.literal("ids"), v.literal("names"), v.literal("full"));
const LEVEL_LABEL = { ids: "IDs only", names: "Names", full: "Names and contact details" } as const;

const fullName = (u: Doc<"users"> | null) => [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim();

function requireClinicAdmin(member: ClinicMember) {
  if (!isClinicAdmin(member)) throw new ConvexError("Only the clinic owner or a full-access admin can change this.");
}

/** The patient is this clinic's: added by it, or seen by its team. */
async function isClinicPatient(ctx: QueryCtx, clinicId: Id<"clinics">, patient: Doc<"users">) {
  if (patient.role !== "patient") return false;
  if (patient.clinicId === clinicId) return true;
  const rels = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
    .take(50);
  return rels.some((r) => r.clinicId === clinicId);
}

async function activeShares(ctx: QueryCtx, clinicId: Id<"clinics">) {
  const now = Date.now();
  const rows = await ctx.db
    .query("clinicPatientShares")
    .withIndex("by_clinic", (q) => q.eq("clinicId", clinicId))
    .order("desc")
    .take(200);
  return rows.filter((s) => isShareActive(s, now));
}

/** Clinic settings › Privacy. */
export const clinicSharing = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return null;
    const clinic = member.clinic;
    const updatedBy = clinic.patientSharingUpdatedBy ? await ctx.db.get(clinic.patientSharingUpdatedBy) : null;
    const shares = [];
    for (const s of (await activeShares(ctx, clinic._id)).slice(0, 50)) {
      const [patient, by] = await Promise.all([ctx.db.get(s.patientId), ctx.db.get(s.sharedById)]);
      shares.push({
        id: s._id,
        patientId: s.patientId,
        patientName: fullName(patient) || "Patient",
        rehabifyId: patient?.patientNumber ?? null,
        sharedAt: s.sharedAt,
        until: s.until ?? null,
        reason: s.reason ?? null,
        sharedBy: fullName(by) || null,
      });
    }
    return {
      level: sharingOf(clinic),
      canEdit: isClinicAdmin(member),
      updatedAt: clinic.patientSharingUpdatedAt ?? null,
      updatedBy: fullName(updatedBy) || null,
      shares,
    };
  },
});

export const setClinicSharing = mutation({
  args: { level },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "settings");
    requireClinicAdmin(member);
    const before = sharingOf(member.clinic);
    if (before === args.level) return { level: before };
    await ctx.db.patch(member.clinic._id, {
      patientSharing: args.level,
      patientSharingUpdatedAt: Date.now(),
      patientSharingUpdatedBy: member.user._id,
    });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "rehabify_sharing_changed",
      entityType: "clinic",
      entityId: member.clinic._id,
      details: { from: before, to: args.level, name: `${LEVEL_LABEL[before]} → ${LEVEL_LABEL[args.level]}` },
    });
    return { level: args.level };
  },
});

/** On a patient's record: what Rehabify's team sees of them, and any share that's on. */
export const patientSharing = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return null;
    const patient = await ctx.db.get(args.patientId);
    if (!patient || !(await isClinicPatient(ctx, member.clinic._id, patient))) return null;
    const link = await rehabifyLink(ctx, patient);
    const now = Date.now();
    const share = (
      await ctx.db
        .query("clinicPatientShares")
        .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
        .take(20)
    ).find((s) => s.clinicId === member.clinic._id && isShareActive(s, now));
    return {
      clinicLevel: sharingOf(member.clinic),
      // Came through Rehabify (Find a Physio, Joy, a Rehabify referral): the team already knows them
      rehabifyOwn: link.own,
      share: share ? { id: share._id, until: share.until ?? null, reason: share.reason ?? null, sharedAt: share.sharedAt } : null,
      canEdit: isClinicAdmin(member),
    };
  },
});

/** Share one patient's details with Rehabify's team, for 1, 7 or 30 days (or until stopped). */
export const sharePatient = mutation({
  args: { patientId: v.id("users"), days: v.optional(v.number()), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "settings");
    requireClinicAdmin(member);
    const patient = await ctx.db.get(args.patientId);
    if (!patient || !(await isClinicPatient(ctx, member.clinic._id, patient))) throw new ConvexError("That patient isn't one of your clinic's.");
    if (args.days !== undefined && !SHARE_DAYS.has(args.days)) throw new ConvexError("Share for 1, 7 or 30 days, or until you stop it.");
    const reason = args.reason?.trim().replace(/\s+/g, " ").slice(0, 200) || undefined;
    const now = Date.now();

    // One share per patient at a time: a new one replaces the old
    const existing = await ctx.db
      .query("clinicPatientShares")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .take(20);
    for (const s of existing) if (s.clinicId === member.clinic._id && isShareActive(s, now)) await ctx.db.patch(s._id, { revokedAt: now });

    const until = args.days ? now + args.days * DAY : undefined;
    const shareId = await ctx.db.insert("clinicPatientShares", {
      clinicId: member.clinic._id,
      patientId: patient._id,
      sharedById: member.user._id,
      sharedAt: now,
      until,
      reason,
    });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "patient_shared_with_rehabify",
      entityType: "patient",
      entityId: patient._id,
      patientId: patient._id,
      details: { days: args.days ?? null, reason: reason ?? null },
    });
    // The team sees the ID here; the name shows in Admin once they open the record
    await notifyAllAdmins(ctx, {
      title: `${member.clinic.name} shared a patient with you`,
      body: `${patient.patientNumber ?? "A patient"}${args.days ? ` for ${args.days === 1 ? "1 day" : `${args.days} days`}` : ""}${reason ? `: ${reason}` : ""}.`,
      link: `/dashboard/admin/users?role=patient&patient=${patient._id}`,
      priority: "medium",
    });
    return { shareId, until: until ?? null };
  },
});

export const stopSharingPatient = mutation({
  args: { shareId: v.id("clinicPatientShares") },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "settings");
    requireClinicAdmin(member);
    const share = await ctx.db.get(args.shareId);
    if (!share || share.clinicId !== member.clinic._id) throw new ConvexError("That share isn't your clinic's.");
    if (share.revokedAt) return { stopped: true };
    await ctx.db.patch(share._id, { revokedAt: Date.now() });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "patient_sharing_stopped",
      entityType: "patient",
      entityId: share.patientId,
      patientId: share.patientId,
    });
    return { stopped: true };
  },
});
