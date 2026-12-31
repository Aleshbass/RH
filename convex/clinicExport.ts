/**
 * The clinic's full record and its activity log (owner, 4 Dec 2026).
 * - exportMore: clinical notes, forms, letters, HMO claims, packages and expenses as spreadsheet
 *   rows (patients, visits and invoices are in clinicTools.exportClinicData).
 * - Activity: who did what, and who opened which patient's record (Clinic › Activity).
 * Both are for the owner and team members with full access.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { assertPatientInClinic, getClinicMember, getClinicMemberOrNull, getClinicStaffUserIds, isClinicAdmin } from "./clinicTools";
import { isLiveNote } from "./helpers/liveNotes";
import { logClinicActivity } from "./helpers/clinicActivity";
import { noteRecordView } from "./recordAccess";

const CAP = 5000;
const HOUR = 60 * 60 * 1000;
const day = (ms: number | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");
const naira = (kobo: number | undefined) => (kobo === undefined ? "" : String(Math.round(kobo) / 100));

function people(ctx: QueryCtx) {
  const cache = new Map<string, Doc<"users"> | null>();
  return async (id: Id<"users"> | undefined) => {
    if (!id) return "";
    if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
    const u = cache.get(id);
    return u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "" : "";
  };
}

export const exportMore = query({
  args: {
    kind: v.union(v.literal("notes"), v.literal("forms"), v.literal("letters"), v.literal("hmo"), v.literal("packages"), v.literal("expenses")),
  },
  handler: async (ctx, { kind }): Promise<{ rows: Record<string, string>[]; capped: boolean }> => {
    const member = await getClinicMember(ctx);
    if (!isClinicAdmin(member)) throw new ConvexError("Data export is for the clinic owner and team members with full access.");
    const { clinic } = member;
    const nameOf = people(ctx);
    const rows: Record<string, string>[] = [];

    if (kind === "notes") {
      // Notes on the clinic's patients written by the clinic's team (deleted notes are left out)
      const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect();
      const staff = await getClinicStaffUserIds(ctx, clinic);
      for (const patientId of [...new Set(rels.map((r) => r.patientId))]) {
        const notes = await ctx.db.query("sessionLogs").withIndex("by_patient_id_and_date", (q) => q.eq("patientId", patientId)).collect();
        for (const note of notes) {
          if (!isLiveNote(note) || (note.clinicId !== clinic._id && !staff.has(note.physiotherapistId))) continue;
          rows.push({
            Date: day(note.sessionDate),
            Patient: await nameOf(note.patientId),
            Clinician: await nameOf(note.physiotherapistId),
            Type: note.noteType ?? "",
            Diagnosis: note.diagnosis ?? "",
            Goals: note.goals ?? "",
            Subjective: note.subjectiveAssessment ?? "",
            Objective: note.objectiveAssessment ?? "",
            Treatment: note.treatmentAdministered ?? "",
            Plan: note.planForNextSession ?? "",
            Measures: (note.measures ?? []).map((m) => JSON.stringify(m)).join("; "),
            Signed: note.signedAt ? day(note.signedAt) : "",
          });
          if (rows.length >= CAP) return { rows, capped: true };
        }
      }
    } else if (kind === "forms") {
      const done = await ctx.db.query("clinicFormRequests").withIndex("by_clinic_and_status", (q) => q.eq("clinicId", clinic._id).eq("status", "completed")).take(CAP);
      for (const r of done) {
        const answers = new Map((r.answers ?? []).map((a) => [a.fieldId, a.value]));
        rows.push({
          Completed: day(r.completedAt),
          Patient: await nameOf(r.patientId),
          Form: r.snapshot.title,
          Answers: r.snapshot.fields
            .map((f) => {
              const value = answers.get(f.id);
              return `${f.label}: ${value === null || value === undefined ? "" : Array.isArray(value) ? value.join(", ") : String(value)}`;
            })
            .join(" | "),
          "Signed by": r.signatureName ?? "",
          Fingerprint: r.documentHash ?? "",
        });
      }
    } else if (kind === "letters") {
      const patients = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect();
      for (const patientId of [...new Set(patients.map((p) => p.patientId))]) {
        const letters = await ctx.db.query("clinicLetters").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id).eq("patientId", patientId)).collect();
        for (const l of letters) {
          rows.push({ Date: day(l.createdAt), Patient: await nameOf(l.patientId), Title: l.title, To: l.recipient ?? "", Letter: l.body, "Signed by": l.signedByName ?? "", Withdrawn: l.voidedAt ? "Yes" : "" });
        }
        if (rows.length >= CAP) return { rows, capped: true };
      }
    } else if (kind === "hmo") {
      const [lines, hmos] = await Promise.all([
        ctx.db.query("hmoClaimLines").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id)).take(CAP),
        ctx.db.query("clinicHmos").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect(),
      ]);
      const hmoName = new Map(hmos.map((h) => [h._id as string, h.name]));
      const batches = new Map<string, Doc<"hmoClaimBatches"> | null>();
      for (const line of lines) {
        if (line.batchId && !batches.has(line.batchId)) batches.set(line.batchId, await ctx.db.get(line.batchId));
        const batch = line.batchId ? batches.get(line.batchId) : null;
        const cover = await ctx.db.get(line.coverId);
        rows.push({
          "Visit date": day(line.serviceDate),
          Patient: await nameOf(line.patientId),
          HMO: hmoName.get(line.hmoId) ?? "",
          "Enrollee ID": cover?.enrolleeId ?? "",
          Service: line.serviceName,
          "Amount (NGN)": naira(line.amountKobo),
          "Co-pay (NGN)": naira(line.copayKobo),
          "Claimed (NGN)": naira(line.claimKobo),
          Claim: batch?.claimNumber ?? "Not claimed",
          "Claim status": batch?.status ?? "",
          Refused: line.rejected ? "Yes" : "",
        });
      }
    } else if (kind === "packages") {
      const packages = await ctx.db.query("patientPackages").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id)).take(CAP);
      for (const p of packages) {
        rows.push({
          Sold: day(p.soldAt),
          Patient: await nameOf(p.patientId),
          Package: p.name,
          Sessions: String(p.sessionsTotal),
          Used: String(p.sessionsUsed),
          "Price (NGN)": naira(p.priceKobo),
          Ends: day(p.expiresAt),
          Status: p.status,
        });
      }
    } else if (kind === "expenses") {
      const expenses = await ctx.db.query("clinicExpenses").withIndex("by_clinic_and_date", (q) => q.eq("clinicId", clinic._id)).take(CAP);
      for (const e of expenses) {
        rows.push({ Date: day(e.spentAt), Category: e.category, "Amount (NGN)": naira(e.amountKobo), "Paid to": e.paidTo ?? "", Note: e.note ?? "" });
      }
    }
    return { rows, capped: rows.length >= CAP };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Activity
// ─────────────────────────────────────────────────────────────────────────────

/** The clinic's activity, newest first, 50 at a time. */
export const listActivity = query({
  args: { before: v.optional(v.number()), patientId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member || !isClinicAdmin(member)) return null;
    const logs = await ctx.db
      .query("systemLogs")
      .withIndex("by_clinic_id", (q) => q.eq("clinicId", member.clinic._id))
      .order("desc")
      .filter((q) => (args.before ? q.lt(q.field("timestamp"), args.before) : q.gt(q.field("timestamp"), 0)))
      .take(args.patientId ? 400 : 50);
    const nameOf = people(ctx);
    const rows = [];
    for (const log of logs) {
      const details = (log.details ?? {}) as Record<string, unknown>;
      const patientId = (details.patientId as Id<"users"> | undefined) ?? (log.targetEntityType === "user" ? (log.targetEntityId as Id<"users">) : undefined);
      if (args.patientId && patientId !== args.patientId) continue;
      rows.push({
        _id: log._id,
        at: log.timestamp,
        action: log.action,
        actor: await nameOf((log.actorUserId ?? log.userId) as Id<"users"> | undefined),
        patientId: patientId ?? null,
        patientName: patientId ? await nameOf(patientId) : null,
        details: Object.fromEntries(Object.entries(details).filter(([k, value]) => k !== "patientId" && (typeof value === "string" || typeof value === "number" || typeof value === "boolean"))) as Record<string, string | number | boolean>,
      });
      if (rows.length >= 50) break;
    }
    return { rows, oldest: logs.length ? logs[logs.length - 1].timestamp : null, more: logs.length >= (args.patientId ? 400 : 50) };
  },
});

/** A team member opened a patient's record: noted once an hour per person and patient. */
export const recordViewed = mutation({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    // A clinic that's read-only (suspended, or an unpaid Rehabify invoice) still has its views noted
    // when it can; a failure here must never get in the way of opening the record
    let member;
    try {
      member = await getClinicMemberOrNull(ctx);
      if (!member) return { logged: false };
      await assertPatientInClinic(ctx, member.clinic, patientId);
    } catch {
      return { logged: false };
    }
    const recent = await ctx.db
      .query("systemLogs")
      .withIndex("by_user_id", (q) => q.eq("userId", member.user._id))
      .order("desc")
      .take(30);
    if (recent.some((l) => l.action === "clinic_record_viewed" && l.timestamp > Date.now() - HOUR && (l.details as { patientId?: string } | undefined)?.patientId === patientId)) {
      return { logged: false };
    }
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "clinic_record_viewed",
      entityType: "user",
      entityId: patientId,
      patientId,
    });
    // The patient's own "who opened my record" list (recordAccess.ts)
    await noteRecordView(ctx, member.user, patientId, "clinic_record");
    return { logged: true };
  },
});
