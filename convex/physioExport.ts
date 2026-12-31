/**
 * An independent physio's own records as spreadsheets (owner, 4 Dec 2026: "export own data" like
 * clinics have): their own patients, visits, clinical notes, invoices, forms, letters, HMO bills
 * and packages. Only their own practice (no clinic), and Rehabify-sent patients' records they
 * wrote. Settings › Account & privacy.
 */
import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { getPractice, soloPatientIds } from "./helpers/practiceScope";
import { isLiveNote } from "./helpers/liveNotes";

const CAP = 5000;
const day = (ms: number | undefined) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");
const time = (ms: number | undefined) =>
  ms ? new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";
const money = (kobo: number | undefined) => (kobo === undefined ? "" : String(Math.round(kobo) / 100));

function names(ctx: QueryCtx) {
  const cache = new Map<string, Doc<"users"> | null>();
  return async (id: Id<"users"> | undefined) => {
    if (!id) return null;
    if (!cache.has(id)) cache.set(id, await ctx.db.get(id));
    return cache.get(id) ?? null;
  };
}
const nameOfUser = (u: Doc<"users"> | null) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "" : "");

export const exportMyPractice = query({
  args: {
    kind: v.union(
      v.literal("patients"),
      v.literal("visits"),
      v.literal("notes"),
      v.literal("invoices"),
      v.literal("forms"),
      v.literal("letters"),
      v.literal("hmo"),
      v.literal("packages")
    ),
  },
  handler: async (ctx, { kind }): Promise<{ rows: Record<string, string>[]; capped: boolean }> => {
    const practice = await getPractice(ctx);
    if (practice.kind !== "solo") throw new ConvexError("Your clinic exports its records from the clinic's Plan page.");
    const physioId = practice.physioId!;
    const person = names(ctx);
    const rows: Record<string, string>[] = [];

    if (kind === "patients") {
      const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", physioId)).collect();
      for (const rel of rels.filter((r) => !r.clinicId).slice(0, CAP)) {
        const p = await person(rel.patientId);
        if (!p) continue;
        const profile = p.patientProfileId ? await ctx.db.get(p.patientProfileId) : null;
        rows.push({
          "Rehabify ID": p.patientNumber ?? "",
          Name: nameOfUser(p),
          Phone: p.phoneNumber ?? "",
          Email: p.email ?? "",
          "Date of birth": profile?.dateOfBirth ?? "",
          Gender: profile?.gender ?? "",
          City: profile?.city ?? "",
          Address: profile?.address ?? "",
          "Main complaint": profile?.mainComplaint ?? "",
          "Medical history": profile?.medicalHistorySummary ?? "",
          Status: rel.status,
          "With you since": day(rel.startDate),
          Ended: day(rel.endDate),
          "How they came": rel.source ?? "",
          "Referred by": rel.referredBy ?? "",
        });
      }
    }

    if (kind === "visits") {
      const visits = await ctx.db
        .query("appointments")
        .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", physioId))
        .order("desc")
        .take(CAP + 1);
      for (const a of visits.filter((x) => !x.clinicId).slice(0, CAP)) {
        rows.push({
          Date: day(a.startTime),
          Start: time(a.startTime),
          End: time(a.endTime),
          Patient: nameOfUser(await person(a.patientId)),
          Service: a.serviceType,
          Type: a.appointmentType ?? "",
          Status: a.status,
          Place: a.location ?? "",
          "Added afterwards": a.isRecordOnly ? "yes" : "",
        });
      }
      return { rows, capped: visits.length > CAP };
    }

    if (kind === "notes") {
      for (const patientId of await soloPatientIds(ctx, physioId, true)) {
        const notes = await ctx.db.query("sessionLogs").withIndex("by_patient_id_and_date", (q) => q.eq("patientId", patientId)).collect();
        for (const note of notes) {
          if (!isLiveNote(note) || note.physiotherapistId !== physioId || note.clinicId) continue;
          rows.push({
            Date: day(note.sessionDate),
            Patient: nameOfUser(await person(note.patientId)),
            Type: note.noteType ?? "",
            Diagnosis: note.diagnosis ?? "",
            Goals: note.goals ?? "",
            Subjective: note.subjectiveAssessment ?? "",
            Objective: note.objectiveAssessment ?? "",
            Treatment: note.treatmentAdministered ?? "",
            Plan: note.planForNextSession ?? "",
            Measures: (note.measures ?? []).map((m) => JSON.stringify(m)).join("; "),
          });
          if (rows.length >= CAP) return { rows, capped: true };
        }
      }
    }

    if (kind === "invoices") {
      const invoices = await ctx.db.query("invoices").withIndex("by_physiotherapist_id", (q) => q.eq("physiotherapistId", physioId)).collect();
      for (const inv of invoices.filter((i) => !i.clinicId).sort((a, b) => b.issueDate - a.issueDate).slice(0, CAP)) {
        rows.push({
          Number: inv.invoiceNumber,
          Issued: day(inv.issueDate),
          Due: day(inv.dueDate),
          Patient: nameOfUser(await person(inv.patientId)),
          Items: inv.items.map((i) => `${i.description} x${i.quantity}`).join("; "),
          Currency: inv.currency ?? "NGN",
          Total: money(inv.totalAmount),
          Discount: money(inv.discountAmount),
          Paid: money(inv.paidAmount ?? (inv.status === "paid" ? inv.totalAmount : 0)),
          Status: inv.status,
          "Paid on": day(inv.paymentDate),
          Method: inv.paymentMethod ?? "",
        });
      }
    }

    if (kind === "forms") {
      const done = (await ctx.db.query("clinicFormRequests").withIndex("by_physio_and_status", (q) => q.eq("physioId", physioId).eq("status", "completed")).take(CAP)).filter(
        (r) => !r.clinicId
      );
      for (const r of done) {
        const answers = new Map((r.answers ?? []).map((a) => [a.fieldId, a.value]));
        rows.push({
          Completed: day(r.completedAt),
          Patient: nameOfUser(await person(r.patientId)),
          Form: r.snapshot.title,
          "Signed as": r.signatureName ?? "",
          "Warning signs": (r.redFlags ?? []).join("; "),
          Answers: r.snapshot.fields
            .map((f) => {
              const value = answers.get(f.id)
              return `${f.label}: ${Array.isArray(value) ? value.join(", ") : value === null || value === undefined ? "" : String(value)}`;
            })
            .join(" | "),
          Fingerprint: r.documentHash ?? "",
        });
      }
    }

    if (kind === "letters") {
      for (const patientId of await soloPatientIds(ctx, physioId, true)) {
        const letters = (
          await ctx.db.query("clinicLetters").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", patientId)).collect()
        ).filter((l) => !l.clinicId);
        for (const l of letters) {
          rows.push({
            Date: day(l.createdAt),
            Patient: nameOfUser(await person(l.patientId)),
            Title: l.title,
            To: l.recipient ?? "",
            Letter: l.body,
            Voided: l.voidedAt ? day(l.voidedAt) : "",
          });
        }
      }
    }

    if (kind === "hmo") {
      const lines = (await ctx.db.query("hmoClaimLines").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId)).take(CAP)).filter((l) => !l.clinicId);
      for (const line of lines) {
        const [hmo, cover, batch] = await Promise.all([ctx.db.get(line.hmoId), ctx.db.get(line.coverId), line.batchId ? ctx.db.get(line.batchId) : null]);
        rows.push({
          Date: day(line.serviceDate),
          Patient: nameOfUser(await person(line.patientId)),
          HMO: hmo?.name ?? "",
          "Enrollee ID": cover?.enrolleeId ?? "",
          Service: line.serviceName,
          Price: money(line.amountKobo),
          "Co-pay": money(line.copayKobo),
          Claimed: money(line.claimKobo),
          Claim: batch?.claimNumber ?? "",
          "Claim status": batch?.status ?? "not claimed",
          Refused: line.rejected ? line.rejectionReason ?? "yes" : "",
        });
      }
    }

    if (kind === "packages") {
      const sold = (await ctx.db.query("patientPackages").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId)).take(CAP)).filter((p) => !p.clinicId);
      for (const p of sold) {
        rows.push({
          Sold: day(p.soldAt),
          Patient: nameOfUser(await person(p.patientId)),
          Package: p.name,
          Sessions: String(p.sessionsTotal),
          Used: String(p.sessionsUsed),
          Price: money(p.priceKobo),
          Ends: day(p.expiresAt),
          Status: p.status,
        });
      }
    }

    return { rows: rows.slice(0, CAP), capped: rows.length > CAP };
  },
});
