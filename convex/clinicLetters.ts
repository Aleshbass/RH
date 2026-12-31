/**
 * Letters and sick notes (owner, 4 Dec 2026): templates with {{placeholders}} the practice fills
 * from a patient's record (name, condition, visits, HMO…), edits, and prints on its letterhead.
 * Each letter is kept as printed on the patient's record. A practice is a clinic or an
 * independent physio (helpers/practiceScope.ts): a solo physio's letterhead is their own name,
 * licence and contacts, and they sign their own letters.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Id } from "./_generated/dataModel";
import { getClinicStaffUserIds } from "./clinicTools";
import {
  assertPatientInPractice,
  fullName,
  getPractice,
  getPracticeOrNull,
  inPractice,
  logPracticeActivity,
  practiceKey,
  type Practice,
} from "./helpers/practiceScope";

/** Ready-made letters. `solo`: an independent physio writes in the first person, not "the clinic". */
const STARTERS = (solo: boolean) => [
  {
    title: "Sick note (fitness for work)",
    body: `To whom it may concern,

{{patient_name}} is under physiotherapy care ${solo ? "with me" : "at {{clinic_name}}"} for {{condition}}.

In my opinion they are not fit for work from ............ to ............ / fit for work with these changes: ............

They have attended {{visits_count}} sessions since {{first_visit}}. Please contact ${solo ? "me" : "the clinic"} on {{clinic_phone}} if you need more information.

Yours faithfully,`,
  },
  {
    title: "Letter to the referring doctor",
    body: `Dear Dr ............,

Re: {{patient_name}}, born {{date_of_birth}}

Thank you for referring {{patient_first_name}}, who ${solo ? "I" : "we"} first saw on {{first_visit}} for {{condition}}.

Assessment findings: ............

Treatment so far ({{visits_count}} sessions): ............

Plan: ............

Please don't hesitate to contact me on {{clinic_phone}}.

Yours sincerely,`,
  },
  {
    title: "Referral to another professional",
    body: `Dear ............,

Re: {{patient_name}}, born {{date_of_birth}}

I would be grateful if you could see {{patient_first_name}}, who I have been treating since {{first_visit}} for {{condition}}.

Reason for referral: ............

Findings so far: ............

Treatment given ({{visits_count}} sessions): ............

Please contact me on {{clinic_phone}} if you need anything more.

Yours sincerely,`,
  },
  {
    title: "Attendance letter",
    body: `To whom it may concern,

This is to confirm that {{patient_name}} attended a physiotherapy appointment ${solo ? "with me" : "at {{clinic_name}}"} on {{last_visit}}.

Yours faithfully,`,
  },
  {
    title: "Treatment report for the HMO",
    body: `To: {{hmo}}

Enrollee: {{patient_name}} (ID {{enrollee_id}})

Condition: {{condition}}
Sessions attended: {{visits_count}} (from {{first_visit}} to {{last_visit}})

Treatment given: ............

Progress: ............

Recommendation: ............

Yours faithfully,`,
  },
];

const fmtDate = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" }) : "............";

async function practiceTemplates(ctx: QueryCtx, practice: Practice) {
  if (practice.clinicId) {
    const clinicId = practice.clinicId;
    return await ctx.db.query("clinicLetterTemplates").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).collect();
  }
  const physioId = practice.physioId!;
  return (await ctx.db.query("clinicLetterTemplates").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).filter((t) => !t.clinicId);
}

/** Who may sign: the clinic's team, or the solo physio themselves. */
async function signerIds(ctx: QueryCtx, practice: Practice): Promise<Set<Id<"users">>> {
  if (practice.clinic) return await getClinicStaffUserIds(ctx, practice.clinic);
  return new Set([practice.physioId!]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Templates
// ─────────────────────────────────────────────────────────────────────────────

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx, "patients");
    if (!practice) return null;
    const rows = await practiceTemplates(ctx, practice);
    return rows.sort((a, b) => a.createdAt - b.createdAt).map((t) => ({ _id: t._id, title: t.title, body: t.body, active: t.active }));
  },
});

export const saveTemplate = mutation({
  args: { templateId: v.optional(v.id("clinicLetterTemplates")), title: v.string(), body: v.string(), active: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    const title = args.title.trim();
    const body = args.body.trim();
    if (!title || title.length > 120) throw new ConvexError("Give the letter a title.");
    if (!body || body.length > 12000) throw new ConvexError("Write the letter (up to 12,000 characters).");
    if (args.templateId) {
      const t = await ctx.db.get(args.templateId);
      if (!t || !inPractice(practice, t)) throw new ConvexError("Template not found.");
      await ctx.db.patch(t._id, { title, body, active: args.active ?? t.active, updatedAt: Date.now() });
      return { templateId: t._id };
    }
    if ((await practiceTemplates(ctx, practice)).length >= 60) throw new ConvexError("You can keep up to 60 letter templates.");
    const templateId = await ctx.db.insert("clinicLetterTemplates", { ...practiceKey(practice), title, body, active: true, createdAt: Date.now(), updatedAt: Date.now() });
    return { templateId };
  },
});

export const addStarterTemplates = mutation({
  args: {},
  handler: async (ctx) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    const existing = await practiceTemplates(ctx, practice);
    const titles = new Set(existing.map((t) => t.title.toLowerCase()));
    let added = 0;
    for (const s of STARTERS(practice.kind === "solo")) {
      if (titles.has(s.title.toLowerCase())) continue;
      await ctx.db.insert("clinicLetterTemplates", { ...practiceKey(practice), title: s.title, body: s.body, active: true, createdAt: Date.now(), updatedAt: Date.now() });
      added++;
    }
    return { added };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// A patient's letters
// ─────────────────────────────────────────────────────────────────────────────

/** The values {{placeholders}} are filled with, from the patient's record at this practice. */
export const getLetterContext = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const practice = await getPracticeOrNull(ctx, "patients");
    if (!practice) return null;
    const clinicId = practice.clinicId;
    const physioId = practice.physioId;
    const [patient, profile, visits, episodes, covers] = await Promise.all([
      ctx.db.get(patientId),
      ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", patientId)).first(),
      ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId)).collect(),
      ctx.db.query("careEpisodes").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect(),
      clinicId
        ? ctx.db.query("hmoCovers").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId)).collect()
        : ctx.db
            .query("hmoCovers")
            .withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId!).eq("patientId", patientId))
            .collect()
            .then((rows) => rows.filter((c) => !c.clinicId)),
    ]);
    if (!patient) return null;
    // This practice's visits: the clinic's, or the solo physio's own (no clinic)
    const ours = (row: { clinicId?: Id<"clinics">; physiotherapistId?: Id<"users"> }) =>
      clinicId ? row.clinicId === clinicId : !row.clinicId && row.physiotherapistId === physioId;
    const attended = visits.filter((a) => ours(a) && a.status === "completed" && !a.isRecordOnly).sort((a, b) => a.startTime - b.startTime);
    const episode = episodes.filter((e) => ours(e)).sort((a, b) => b.startedAt - a.startedAt)[0];
    const cover = covers.find((c) => c.active);
    const hmo = cover ? await ctx.db.get(cover.hmoId) : null;
    // Who can sign: the clinic's clinicians (the lead first) and the owner, or the physio
    const signers = [];
    for (const id of await signerIds(ctx, practice)) {
      const u = await ctx.db.get(id);
      if (u && (!u.status || u.status === "active")) signers.push({ id, name: fullName(u, "Clinician"), isOwner: id === practice.ownerId });
    }
    const lead = episode?.physiotherapistId ?? attended[attended.length - 1]?.physiotherapistId ?? null;
    const name = fullName(patient);
    // A solo physio's letterhead shows their licence; a clinic's its registration number
    let registrationNumber: string | null = practice.clinic?.registrationNumber ?? null;
    if (practice.kind === "solo") {
      const physioProfile = practice.user.physiotherapistProfileId ? await ctx.db.get(practice.user.physiotherapistProfileId) : null;
      registrationNumber = physioProfile?.licenseNumber ? `Licence no. ${physioProfile.licenseNumber}` : null;
    }
    return {
      values: {
        patient_name: name || "the patient",
        patient_first_name: patient.firstName ?? name,
        date: fmtDate(Date.now()),
        date_of_birth: profile?.dateOfBirth ? fmtDate(new Date(`${profile.dateOfBirth}T12:00:00Z`).getTime()) : "............",
        clinic_name: practice.name,
        clinic_address: practice.clinic ? (practice.clinic.address ?? practice.clinic.location ?? "") : (practice.address ?? ""),
        clinic_phone: practice.phone ?? "",
        condition: episode?.condition ?? profile?.medicalHistorySummary ?? "............",
        first_visit: fmtDate(attended[0]?.startTime),
        last_visit: fmtDate(attended[attended.length - 1]?.startTime),
        visits_count: String(attended.length),
        hmo: hmo?.name ?? "............",
        enrollee_id: cover?.enrolleeId ?? "............",
      } as Record<string, string>,
      signers: signers.sort((a, b) => Number(b.id === lead) - Number(a.id === lead) || Number(a.isOwner) - Number(b.isOwner)),
      letterhead: {
        name: practice.kind === "solo" ? `${practice.name}, Physiotherapist` : practice.name,
        address: practice.clinic ? (practice.clinic.address ?? practice.clinic.location ?? null) : practice.address,
        phone: practice.phone,
        email: practice.email,
        logoUrl: practice.kind === "solo" ? null : practice.logoUrl,
        registrationNumber,
      },
    };
  },
});

export const listLetters = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const practice = await getPracticeOrNull(ctx, "patients");
    if (!practice) return null;
    const rows = practice.clinicId
      ? await ctx.db
          .query("clinicLetters")
          .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", practice.clinicId!).eq("patientId", patientId))
          .collect()
      : (
          await ctx.db
            .query("clinicLetters")
            .withIndex("by_physio_and_patient", (q) => q.eq("physioId", practice.physioId!).eq("patientId", patientId))
            .collect()
        ).filter((l) => !l.clinicId);
    return rows
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((l) => ({
        _id: l._id,
        title: l.title,
        recipient: l.recipient ?? null,
        body: l.body,
        signedByName: l.signedByName ?? null,
        createdAt: l.createdAt,
        voided: Boolean(l.voidedAt),
      }));
  },
});

export const saveLetter = mutation({
  args: {
    patientId: v.id("users"),
    templateId: v.optional(v.id("clinicLetterTemplates")),
    title: v.string(),
    recipient: v.optional(v.string()),
    body: v.string(),
    signedById: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    await assertPatientInPractice(ctx, practice, args.patientId);
    const title = args.title.trim();
    const body = args.body.trim();
    if (!title || title.length > 120) throw new ConvexError("Give the letter a title.");
    if (!body || body.length > 12000) throw new ConvexError("Write the letter (up to 12,000 characters).");
    if (args.templateId && !inPractice(practice, await ctx.db.get(args.templateId))) throw new ConvexError("Template not found.");
    let signedByName: string | undefined;
    if (args.signedById) {
      if (!(await signerIds(ctx, practice)).has(args.signedById)) throw new ConvexError("Choose someone on your team to sign.");
      const signer = await ctx.db.get(args.signedById);
      signedByName = fullName(signer) || undefined;
    }
    const letterId = await ctx.db.insert("clinicLetters", {
      ...practiceKey(practice),
      patientId: args.patientId,
      templateId: args.templateId,
      title,
      recipient: args.recipient?.trim().slice(0, 200) || undefined,
      body,
      signedById: args.signedById,
      signedByName,
      createdAt: Date.now(),
      createdBy: practice.user._id,
    });
    await logPracticeActivity(ctx, practice, {
      action: "clinic_letter_written",
      entityType: "clinicLetter",
      entityId: letterId,
      patientId: args.patientId,
      details: { title },
    });
    return { letterId };
  },
});

export const voidLetter = mutation({
  args: { letterId: v.id("clinicLetters") },
  handler: async (ctx, { letterId }) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    const letter = await ctx.db.get(letterId);
    if (!letter || !inPractice(practice, letter)) throw new ConvexError("Letter not found.");
    await ctx.db.patch(letterId, { voidedAt: Date.now() });
    return { success: true };
  },
});
