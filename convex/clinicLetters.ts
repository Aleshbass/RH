/**
 * Letters and sick notes (owner, 4 Dec 2026): templates with {{placeholders}} the clinic fills
 * from a patient's record (name, condition, visits, HMO…), edits, and prints on its letterhead.
 * Each letter is kept as printed on the patient's record.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { assertPatientInClinic, getClinicMemberOrNull, getClinicStaffUserIds, requireClinicWrite } from "./clinicTools";
import { logClinicActivity } from "./helpers/clinicActivity";

const STARTERS = [
  {
    title: "Sick note (fitness for work)",
    body: `To whom it may concern,

{{patient_name}} is under physiotherapy care at {{clinic_name}} for {{condition}}.

In my opinion they are not fit for work from ............ to ............ / fit for work with these changes: ............

They have attended {{visits_count}} sessions since {{first_visit}}. Please contact the clinic on {{clinic_phone}} if you need more information.

Yours faithfully,`,
  },
  {
    title: "Letter to the referring doctor",
    body: `Dear Dr ............,

Re: {{patient_name}}, born {{date_of_birth}}

Thank you for referring {{patient_first_name}}, who we first saw on {{first_visit}} for {{condition}}.

Assessment findings: ............

Treatment so far ({{visits_count}} sessions): ............

Plan: ............

Please don't hesitate to contact me on {{clinic_phone}}.

Yours sincerely,`,
  },
  {
    title: "Attendance letter",
    body: `To whom it may concern,

This is to confirm that {{patient_name}} attended a physiotherapy appointment at {{clinic_name}} on {{last_visit}}.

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

// ─────────────────────────────────────────────────────────────────────────────
// Templates
// ─────────────────────────────────────────────────────────────────────────────

export const listTemplates = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const rows = await ctx.db.query("clinicLetterTemplates").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    return rows.sort((a, b) => a.createdAt - b.createdAt).map((t) => ({ _id: t._id, title: t.title, body: t.body, active: t.active }));
  },
});

export const saveTemplate = mutation({
  args: { templateId: v.optional(v.id("clinicLetterTemplates")), title: v.string(), body: v.string(), active: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "patients");
    const title = args.title.trim();
    const body = args.body.trim();
    if (!title || title.length > 120) throw new ConvexError("Give the letter a title.");
    if (!body || body.length > 12000) throw new ConvexError("Write the letter (up to 12,000 characters).");
    if (args.templateId) {
      const t = await ctx.db.get(args.templateId);
      if (!t || t.clinicId !== member.clinic._id) throw new ConvexError("Template not found.");
      await ctx.db.patch(t._id, { title, body, active: args.active ?? t.active, updatedAt: Date.now() });
      return { templateId: t._id };
    }
    const templateId = await ctx.db.insert("clinicLetterTemplates", { clinicId: member.clinic._id, title, body, active: true, createdAt: Date.now(), updatedAt: Date.now() });
    return { templateId };
  },
});

export const addStarterTemplates = mutation({
  args: {},
  handler: async (ctx) => {
    const member = await requireClinicWrite(ctx, "patients");
    const existing = await ctx.db.query("clinicLetterTemplates").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    const titles = new Set(existing.map((t) => t.title.toLowerCase()));
    let added = 0;
    for (const s of STARTERS) {
      if (titles.has(s.title.toLowerCase())) continue;
      await ctx.db.insert("clinicLetterTemplates", { clinicId: member.clinic._id, title: s.title, body: s.body, active: true, createdAt: Date.now(), updatedAt: Date.now() });
      added++;
    }
    return { added };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// A patient's letters
// ─────────────────────────────────────────────────────────────────────────────

/** The values {{placeholders}} are filled with, from the patient's record at this clinic. */
export const getLetterContext = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const { clinic } = member;
    const [patient, profile, visits, episodes, covers] = await Promise.all([
      ctx.db.get(patientId),
      ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", patientId)).first(),
      ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId)).collect(),
      ctx.db.query("careEpisodes").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect(),
      ctx.db.query("hmoCovers").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id).eq("patientId", patientId)).collect(),
    ]);
    if (!patient) return null;
    const attended = visits.filter((a) => a.clinicId === clinic._id && a.status === "completed" && !a.isRecordOnly).sort((a, b) => a.startTime - b.startTime);
    const episode = episodes.filter((e) => e.clinicId === clinic._id).sort((a, b) => b.startedAt - a.startedAt)[0];
    const cover = covers.find((c) => c.active);
    const hmo = cover ? await ctx.db.get(cover.hmoId) : null;
    // Who can sign: the clinic's clinicians (the lead first) and the owner
    const staffIds = [...(await getClinicStaffUserIds(ctx, clinic))];
    const signers = [];
    for (const id of staffIds) {
      const u = await ctx.db.get(id);
      if (u && (!u.status || u.status === "active")) signers.push({ id, name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "Clinician", isOwner: id === clinic.ownerId });
    }
    const lead = episode?.physiotherapistId ?? attended[attended.length - 1]?.physiotherapistId ?? null;
    const name = `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim();
    return {
      values: {
        patient_name: name || "the patient",
        patient_first_name: patient.firstName ?? name,
        date: fmtDate(Date.now()),
        date_of_birth: profile?.dateOfBirth ? fmtDate(new Date(`${profile.dateOfBirth}T12:00:00Z`).getTime()) : "............",
        clinic_name: clinic.name,
        clinic_address: clinic.address ?? clinic.location ?? "",
        clinic_phone: clinic.contactPhone ?? "",
        condition: episode?.condition ?? profile?.medicalHistorySummary ?? "............",
        first_visit: fmtDate(attended[0]?.startTime),
        last_visit: fmtDate(attended[attended.length - 1]?.startTime),
        visits_count: String(attended.length),
        hmo: hmo?.name ?? "............",
        enrollee_id: cover?.enrolleeId ?? "............",
      } as Record<string, string>,
      signers: signers.sort((a, b) => Number(b.id === lead) - Number(a.id === lead) || Number(a.isOwner) - Number(b.isOwner)),
      letterhead: {
        name: clinic.name,
        address: clinic.address ?? clinic.location ?? null,
        phone: clinic.contactPhone ?? null,
        email: clinic.contactEmail ?? null,
        logoUrl: clinic.logoUrl ?? null,
        registrationNumber: clinic.registrationNumber ?? null,
      },
    };
  },
});

export const listLetters = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const rows = await ctx.db
      .query("clinicLetters")
      .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", member.clinic._id).eq("patientId", patientId))
      .collect();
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
    const member = await requireClinicWrite(ctx, "patients");
    await assertPatientInClinic(ctx, member.clinic, args.patientId);
    const title = args.title.trim();
    const body = args.body.trim();
    if (!title || title.length > 120) throw new ConvexError("Give the letter a title.");
    if (!body || body.length > 12000) throw new ConvexError("Write the letter (up to 12,000 characters).");
    let signedByName: string | undefined;
    if (args.signedById) {
      if (!(await getClinicStaffUserIds(ctx, member.clinic)).has(args.signedById)) throw new ConvexError("Choose someone on your team to sign.");
      const signer = await ctx.db.get(args.signedById);
      signedByName = signer ? `${signer.firstName ?? ""} ${signer.lastName ?? ""}`.trim() : undefined;
    }
    const letterId = await ctx.db.insert("clinicLetters", {
      clinicId: member.clinic._id,
      patientId: args.patientId,
      templateId: args.templateId,
      title,
      recipient: args.recipient?.trim().slice(0, 200) || undefined,
      body,
      signedById: args.signedById,
      signedByName,
      createdAt: Date.now(),
      createdBy: member.user._id,
    });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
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
    const member = await requireClinicWrite(ctx, "patients");
    const letter = await ctx.db.get(letterId);
    if (!letter || letter.clinicId !== member.clinic._id) throw new ConvexError("Letter not found.");
    await ctx.db.patch(letterId, { voidedAt: Date.now() });
    return { success: true };
  },
});

