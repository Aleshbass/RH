/**
 * Recall and reviews (owner, 4 Dec 2026): patients the clinic hasn't seen for a while, to invite
 * back; recent patients to ask for a review or feedback; and what patients said in the feedback
 * form (the "would you recommend us" score).
 */
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { getClinicMemberOrNull, requireClinicWrite, assertPatientInClinic } from "./clinicTools";

const DAY = 24 * 60 * 60 * 1000;
const BOOKED = new Set(["scheduled", "confirmed"]);

/**
 * Each clinic patient's latest attended visit, how many they've had, and whether one is booked:
 * from the clinic's visits of the last two years (newest first, up to 12,000).
 */
async function visitHistory(ctx: QueryCtx, clinic: Doc<"clinics">) {
  const now = Date.now();
  const [visits, rels] = await Promise.all([
    ctx.db
      .query("appointments")
      .withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinic._id).gte("startTime", now - 2 * 365 * DAY))
      .order("desc")
      .take(12000),
    ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect(),
  ]);
  const active = new Set(rels.filter((r) => r.status === "active").map((r) => r.patientId as string));
  const byPatient = new Map<string, { patientId: Id<"users">; last: Doc<"appointments"> | null; attended: number; upcoming: boolean; active: boolean }>();
  for (const visit of visits) {
    if (visit.isRecordOnly) continue;
    const row = byPatient.get(visit.patientId) ?? { patientId: visit.patientId, last: null, attended: 0, upcoming: false, active: active.has(visit.patientId) };
    if (visit.status === "completed") {
      row.attended++;
      if (!row.last || visit.startTime > row.last.startTime) row.last = visit;
    } else if (BOOKED.has(visit.status) && visit.startTime > now) row.upcoming = true;
    byPatient.set(visit.patientId, row);
  }
  return [...byPatient.values()];
}

async function lastOutreach(ctx: QueryCtx, clinicId: Id<"clinics">, patientId: Id<"users">, kind: "recall" | "review") {
  const logs = await ctx.db
    .query("clinicOutreachLog")
    .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId))
    .collect();
  return logs.filter((l) => l.kind === kind).reduce((max, l) => Math.max(max, l.at), 0) || null;
}

/** Patients not seen for `weeks` weeks with nothing booked, oldest visit first. */
export const getRecallList = query({
  args: { weeks: v.number() },
  handler: async (ctx, { weeks }) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const { clinic } = member;
    const cutoff = Date.now() - Math.max(2, Math.min(104, weeks)) * 7 * DAY;
    const history = await visitHistory(ctx, clinic);
    const due = history.filter((h) => h.last && h.last.startTime < cutoff && !h.upcoming).sort((a, b) => a.last!.startTime - b.last!.startTime);
    const rows = [];
    for (const h of due.slice(0, 200)) {
      const [patient, clinician] = await Promise.all([ctx.db.get(h.patientId), ctx.db.get(h.last!.physiotherapistId)]);
      if (!patient) continue;
      rows.push({
        patientId: h.patientId,
        name: `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "Patient",
        firstName: patient.firstName ?? null,
        phone: patient.phoneNumber ?? null,
        lastVisit: h.last!.startTime,
        lastService: h.last!.serviceType,
        clinicianName: clinician ? `${clinician.firstName ?? ""} ${clinician.lastName ?? ""}`.trim() : null,
        visits: h.attended,
        inCare: h.active,
        lastContacted: await lastOutreach(ctx, clinic._id, h.patientId, "recall"),
      });
    }
    return { rows, total: due.length };
  },
});

/** Patients seen in the last three weeks, with a few visits behind them, to ask for a review. */
export const getReviewCandidates = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const { clinic } = member;
    const page = await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).first();
    const since = Date.now() - 21 * DAY;
    const history = await visitHistory(ctx, clinic);
    const recent = history.filter((h) => h.last && h.last.startTime >= since && h.attended >= 2);
    const rows = [];
    for (const h of recent.slice(0, 150)) {
      const asked = await lastOutreach(ctx, clinic._id, h.patientId, "review");
      if (asked && asked > Date.now() - 180 * DAY) continue;
      const patient = await ctx.db.get(h.patientId);
      if (!patient) continue;
      rows.push({
        patientId: h.patientId,
        name: `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "Patient",
        firstName: patient.firstName ?? null,
        phone: patient.phoneNumber ?? null,
        lastVisit: h.last!.startTime,
        visits: h.attended,
      });
    }
    return { reviewLink: page?.reviewLink ?? null, publicSlug: page?.enabled ? page.slug : null, rows: rows.sort((a, b) => b.lastVisit - a.lastVisit) };
  },
});

/** The recommend score (promoters 9-10 less detractors 0-6) and recent comments, last 90 days. */
export const getFeedbackSummary = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const since = Date.now() - 90 * DAY;
    const done = await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", member.clinic._id).eq("status", "completed"))
      .order("desc")
      .take(500);
    const scores: number[] = [];
    const comments: { at: number; score: number | null; text: string; patientId: Id<"users"> }[] = [];
    for (const r of done) {
      if (!r.completedAt || r.completedAt < since) continue;
      const field = r.snapshot.fields.find((f) => f.purpose === "recommend");
      if (!field) continue;
      const answer = r.answers?.find((a) => a.fieldId === field.id)?.value;
      const score = typeof answer === "number" ? answer : null;
      if (score !== null) scores.push(score);
      const texts = (r.answers ?? [])
        .filter((a) => a.fieldId !== field.id && typeof a.value === "string" && a.value.trim())
        .map((a) => String(a.value).trim());
      if (texts.length) comments.push({ at: r.completedAt, score, text: texts.join(" · ").slice(0, 500), patientId: r.patientId });
    }
    const promoters = scores.filter((s) => s >= 9).length;
    const detractors = scores.filter((s) => s <= 6).length;
    return {
      responses: scores.length,
      score: scores.length ? Math.round(((promoters - detractors) / scores.length) * 100) : null,
      average: scores.length ? Math.round((scores.reduce((s, x) => s + x, 0) / scores.length) * 10) / 10 : null,
      comments: comments.slice(0, 20),
    };
  },
});

/** The clinic contacted a patient to come back or for a review (WhatsApp, a form, a call). */
export const logOutreach = mutation({
  args: {
    patientId: v.id("users"),
    kind: v.union(v.literal("recall"), v.literal("review")),
    channel: v.union(v.literal("whatsapp"), v.literal("form"), v.literal("call"), v.literal("other")),
  },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "patients");
    await assertPatientInClinic(ctx, member.clinic, args.patientId);
    await ctx.db.insert("clinicOutreachLog", { clinicId: member.clinic._id, ...args, at: Date.now(), by: member.user._id });
    return { success: true };
  },
});
