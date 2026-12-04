/**
 * Patient forms for clinics (owner, 4 Dec 2026): a new-patient intake form and consent forms the
 * patient signs before their first visit. The clinic builds its forms (or starts from ready-made
 * ones), sends them as a link (/f/<token>, no sign-in) by WhatsApp, email and the patient app,
 * and keeps exactly what was sent, the answers and the signature, with a fingerprint (SHA-256).
 * Forms marked "send before the first visit" go by themselves when a first visit is booked.
 */
import { ConvexError, v, type Infer } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertPatientInClinic, canUseArea, getClinicMemberOrNull, requireClinicWrite, type ClinicMember } from "./clinicTools";
import { formAnswerValidator, formFieldValidator } from "./schema/clinicBusiness";
import { FORM_STARTERS, NONE_OF_THESE } from "./helpers/formStarters";
import { sha256Hex } from "./helpers/exerciseCrypto";
import { insertNotification } from "./helpers/pushNotify";
import { logClinicActivity } from "./helpers/clinicActivity";
import { emailForms, formLink, sendOne } from "./helpers/clinicFormSend";

type Field = Infer<typeof formFieldValidator>;
type Answer = Infer<typeof formAnswerValidator>;


function assertFormsAccess(member: ClinicMember) {
  if (!canUseArea(member, "patients")) throw new ConvexError("Your role doesn't include Patients. Ask the clinic owner for access.");
}

function cleanFields(fields: Field[]): Field[] {
  if (fields.length > 60) throw new ConvexError("A form can have up to 60 questions.");
  const ids = new Set<string>();
  return fields.map((field, index) => {
    const label = field.label.trim();
    if (!label) throw new ConvexError(`Question ${index + 1} needs a label.`);
    if (label.length > 300) throw new ConvexError(`Question ${index + 1} is too long.`);
    let id = (field.id || `q${index + 1}`).replace(/[^a-z0-9_]/gi, "_").slice(0, 40) || `q${index + 1}`;
    while (ids.has(id)) id = `${id}_${index}`;
    ids.add(id);
    const needsOptions = field.type === "choice" || field.type === "multi_choice";
    const options = needsOptions
      ? [...new Set((field.options ?? []).map((o) => o.trim()).filter(Boolean))].slice(0, 30)
      : undefined;
    if (needsOptions && (!options || options.length < 2)) throw new ConvexError(`"${label}" needs at least two choices.`);
    return {
      id,
      type: field.type,
      label,
      help: field.help?.trim().slice(0, 300) || undefined,
      required: field.required,
      options,
      purpose: field.purpose,
    };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// The clinic's forms
// ─────────────────────────────────────────────────────────────────────────────

export const listForms = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const forms = await ctx.db.query("clinicForms").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    return forms
      .sort((a, b) => Number(b.active) - Number(a.active) || a.createdAt - b.createdAt)
      .map((f) => ({
        _id: f._id,
        title: f.title,
        kind: f.kind,
        intro: f.intro ?? null,
        fields: f.fields,
        consentText: f.consentText ?? null,
        requireSignature: f.requireSignature,
        autoSend: f.autoSend,
        active: f.active,
        updatedAt: f.updatedAt,
      }));
  },
});

export const saveForm = mutation({
  args: {
    formId: v.optional(v.id("clinicForms")),
    title: v.string(),
    kind: v.union(v.literal("intake"), v.literal("consent"), v.literal("other")),
    intro: v.optional(v.string()),
    fields: v.array(formFieldValidator),
    consentText: v.optional(v.string()),
    requireSignature: v.boolean(),
    autoSend: v.boolean(),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "patients");
    const title = args.title.trim();
    if (!title || title.length > 120) throw new ConvexError("Give the form a title (up to 120 characters).");
    const consentText = args.consentText?.trim() || undefined;
    if (consentText && consentText.length > 8000) throw new ConvexError("The consent wording is too long.");
    const fields = cleanFields(args.fields);
    if (fields.length === 0 && !consentText) throw new ConvexError("Add at least one question, or the consent wording.");
    const values = {
      title,
      kind: args.kind,
      intro: args.intro?.trim().slice(0, 1000) || undefined,
      fields,
      consentText,
      requireSignature: args.requireSignature,
      autoSend: args.autoSend,
      updatedAt: Date.now(),
    };
    if (args.formId) {
      const form = await ctx.db.get(args.formId);
      if (!form || form.clinicId !== member.clinic._id) throw new ConvexError("Form not found.");
      // Forms already sent keep the copy they were sent with
      await ctx.db.patch(form._id, { ...values, active: args.active ?? form.active });
      return { formId: form._id };
    }
    const count = (await ctx.db.query("clinicForms").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect()).length;
    if (count >= 40) throw new ConvexError("You can keep up to 40 forms.");
    const formId = await ctx.db.insert("clinicForms", { clinicId: member.clinic._id, ...values, active: true, createdAt: Date.now() });
    await logClinicActivity(ctx, { clinicId: member.clinic._id, actorUserId: member.user._id, action: "clinic_form_created", entityType: "clinicForm", entityId: formId, details: { title } });
    return { formId };
  },
});

/** Adds the ready-made forms the clinic doesn't have yet (by title). */
export const addStarterForms = mutation({
  args: {},
  handler: async (ctx) => {
    const member = await requireClinicWrite(ctx, "patients");
    const existing = await ctx.db.query("clinicForms").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    const titles = new Set(existing.map((f) => f.title.toLowerCase()));
    let added = 0;
    for (const starter of FORM_STARTERS(member.clinic.name)) {
      if (titles.has(starter.title.toLowerCase())) continue;
      await ctx.db.insert("clinicForms", {
        clinicId: member.clinic._id,
        title: starter.title,
        kind: starter.kind,
        intro: starter.intro,
        fields: starter.fields,
        consentText: starter.consentText,
        requireSignature: starter.requireSignature,
        autoSend: starter.autoSend,
        active: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      added++;
    }
    return { added };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Sending
// ─────────────────────────────────────────────────────────────────────────────

/** Send forms to a patient now. Returns the links, to share on WhatsApp. */
export const sendForms = mutation({
  args: { patientId: v.id("users"), formIds: v.array(v.id("clinicForms")), email: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "patients");
    const { clinic } = member;
    await assertPatientInClinic(ctx, clinic, args.patientId);
    if (args.formIds.length === 0) throw new ConvexError("Choose a form to send.");
    const links: { title: string; token: string; url: string }[] = [];
    for (const formId of [...new Set(args.formIds)].slice(0, 10)) {
      const form = await ctx.db.get(formId);
      if (!form || form.clinicId !== clinic._id) throw new ConvexError("Form not found.");
      const sent = await sendOne(ctx, clinic, form, args.patientId, { sentBy: member.user._id, skipIfCompleted: false });
      if (sent) links.push({ title: sent.title, token: sent.token, url: formLink(sent.token) });
    }
    const patient = await ctx.db.get(args.patientId);
    const emailed = args.email !== false ? await emailForms(ctx, clinic, patient, links) : false;
    await logClinicActivity(ctx, {
      clinicId: clinic._id,
      actorUserId: member.user._id,
      action: "clinic_forms_sent",
      entityType: "user",
      entityId: args.patientId,
      patientId: args.patientId,
      details: { forms: links.map((l) => l.title) },
    });
    return { links, emailed, phone: patient?.phoneNumber ?? null, firstName: patient?.firstName ?? null };
  },
});

export const cancelFormRequest = mutation({
  args: { requestId: v.id("clinicFormRequests") },
  handler: async (ctx, { requestId }) => {
    const member = await requireClinicWrite(ctx, "patients");
    const request = await ctx.db.get(requestId);
    if (!request || request.clinicId !== member.clinic._id) throw new ConvexError("Form not found.");
    if (request.status !== "sent") throw new ConvexError("Only a form that hasn't been filled in can be withdrawn.");
    await ctx.db.patch(request._id, { status: "cancelled" });
    return { success: true };
  },
});

/** A patient's forms on their clinic record: waiting, done (with answers) and withdrawn. */
export const getPatientForms = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return null;
    assertFormsAccess(member);
    const requests = await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", member.clinic._id).eq("patientId", patientId))
      .collect();
    return requests
      .sort((a, b) => b.sentAt - a.sentAt)
      .map((r) => ({
        _id: r._id,
        title: r.snapshot.title,
        kind: r.snapshot.kind,
        status: r.status,
        sentAt: r.sentAt,
        completedAt: r.completedAt ?? null,
        link: r.status === "sent" ? formLink(r.token) : null,
        snapshot: r.snapshot,
        answers: r.answers ?? [],
        signatureName: r.signatureName ?? null,
        signatureDrawing: r.signatureDrawing ?? null,
        documentHash: r.documentHash ?? null,
        redFlags: r.redFlags ?? [],
        auto: !r.sentBy,
      }));
  },
});

/** Forms waiting across the clinic, for Patients › Forms. */
export const getWaitingForms = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "patients");
    if (!member) return null;
    const waiting = await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", member.clinic._id).eq("status", "sent"))
      .order("desc")
      .take(200);
    const done = await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", member.clinic._id).eq("status", "completed"))
      .order("desc")
      .take(30);
    const names = new Map<string, string>();
    const nameOf = async (id: Id<"users">) => {
      if (!names.has(id)) {
        const u = await ctx.db.get(id);
        names.set(id, u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "Patient" : "Patient");
      }
      return names.get(id)!;
    };
    const row = async (r: Doc<"clinicFormRequests">) => ({
      _id: r._id,
      patientId: r.patientId,
      patientName: await nameOf(r.patientId),
      title: r.snapshot.title,
      sentAt: r.sentAt,
      completedAt: r.completedAt ?? null,
      link: r.status === "sent" ? formLink(r.token) : null,
      redFlags: r.redFlags ?? [],
    });
    return { waiting: await Promise.all(waiting.map(row)), recentlyDone: await Promise.all(done.map(row)) };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// The patient's side (/f/<token>, no sign-in)
// ─────────────────────────────────────────────────────────────────────────────

export const getFormByToken = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const request = await ctx.db.query("clinicFormRequests").withIndex("by_token", (q) => q.eq("token", token.trim())).first();
    if (!request) return null;
    const [clinic, patient] = await Promise.all([ctx.db.get(request.clinicId), ctx.db.get(request.patientId)]);
    if (!clinic) return null;
    // Offered after a 9 or 10 on "would you recommend us"
    const page = request.snapshot.fields.some((f) => f.purpose === "recommend")
      ? await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).first()
      : null;
    return {
      reviewLink: page?.reviewLink ?? null,
      status: request.status,
      clinicName: clinic.name,
      clinicLogoUrl: clinic.logoUrl ?? null,
      clinicPhone: clinic.contactPhone ?? null,
      firstName: patient?.firstName ?? null,
      // A patient's own name to sign with, so a typed signature can be checked against it
      fullName: patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() : null,
      snapshot: request.snapshot,
      completedAt: request.completedAt ?? null,
    };
  },
});

function answerProblem(field: Field, value: Answer["value"] | undefined): string | null {
  const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);
  if (empty) return field.required ? `Please answer: ${field.label}` : null;
  switch (field.type) {
    case "short_text":
    case "long_text":
      return typeof value === "string" && value.length <= (field.type === "short_text" ? 300 : 5000) ? null : `"${field.label}" is too long.`;
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? null : `Pick a date for "${field.label}".`;
    case "yes_no":
      return typeof value === "boolean" ? null : `Answer yes or no: ${field.label}`;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? null : `Enter a number for "${field.label}".`;
    case "scale":
      return typeof value === "number" && value >= 0 && value <= 10 ? null : `Pick 0 to 10 for "${field.label}".`;
    case "choice":
      return typeof value === "string" && (field.options ?? []).includes(value) ? null : `Pick an answer for "${field.label}".`;
    case "multi_choice":
      return Array.isArray(value) && value.every((x) => (field.options ?? []).includes(x)) ? null : `Pick answers for "${field.label}".`;
    case "body_map":
      return Array.isArray(value) && value.length <= 60 && value.every((x) => typeof x === "string" && x.length < 40) ? null : `Mark the areas again.`;
  }
}

export const submitFormByToken = mutation({
  args: {
    token: v.string(),
    answers: v.array(formAnswerValidator),
    agreed: v.boolean(),
    signatureName: v.optional(v.string()),
    signatureDrawing: v.optional(v.string()),
    userAgent: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const request = await ctx.db.query("clinicFormRequests").withIndex("by_token", (q) => q.eq("token", args.token.trim())).first();
    if (!request) throw new ConvexError("This form link isn't valid. Ask the clinic to send it again.");
    if (request.status === "completed") throw new ConvexError("This form is already filled in. Thank you.");
    if (request.status === "cancelled") throw new ConvexError("The clinic withdrew this form. Ask them for the current one.");
    const { snapshot } = request;
    const byId = new Map(args.answers.map((a) => [a.fieldId, a.value]));
    const answers: Answer[] = [];
    for (const field of snapshot.fields) {
      const value = byId.get(field.id);
      const problem = answerProblem(field, value);
      if (problem) throw new ConvexError(problem);
      answers.push({ fieldId: field.id, value: value === undefined || value === "" ? null : value });
    }
    if (snapshot.consentText && !args.agreed) throw new ConvexError("Please tick that you agree, or speak to the clinic first.");
    const signatureName = args.signatureName?.trim().replace(/\s+/g, " ");
    const drawing = args.signatureDrawing?.trim();
    if (snapshot.requireSignature) {
      if (!signatureName || signatureName.length < 3) throw new ConvexError("Type your full name to sign.");
      if (signatureName.length > 100) throw new ConvexError("Your name is too long.");
    }
    if (drawing && drawing.length > 60_000) throw new ConvexError("The drawn signature is too detailed. Please clear it and sign again.");

    const completedAt = Date.now();
    const redFlags = snapshot.fields
      .filter((f) => f.purpose === "red_flags")
      .flatMap((f) => {
        const value = byId.get(f.id);
        return Array.isArray(value) ? value.filter((x) => x !== NONE_OF_THESE) : [];
      });
    const documentHash = await sha256Hex(
      JSON.stringify({ snapshot, answers, agreed: Boolean(snapshot.consentText) && args.agreed, signatureName: signatureName ?? null, signatureDrawing: drawing ?? null, completedAt })
    );
    await ctx.db.patch(request._id, {
      status: "completed",
      answers,
      completedAt,
      signatureName: signatureName || undefined,
      signatureDrawing: drawing || undefined,
      userAgent: args.userAgent?.slice(0, 300),
      documentHash,
      redFlags: redFlags.length ? redFlags : undefined,
    });

    // How they heard about the clinic: kept on their profile for the clinic's referral reports
    const source = snapshot.fields.find((f) => f.purpose === "referral_source");
    const heard = source ? byId.get(source.id) : undefined;
    if (typeof heard === "string" && heard) {
      const profile = await ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", request.patientId)).first();
      if (profile && !profile.referralSource) await ctx.db.patch(profile._id, { referralSource: heard.slice(0, 120) });
    }

    // The clinic hears it's done; red flags go to the treating clinician too
    const clinic = await ctx.db.get(request.clinicId);
    const patient = await ctx.db.get(request.patientId);
    const name = patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "A patient" : "A patient";
    const recipients = new Set<Id<"users">>(clinic ? [clinic.ownerId] : []);
    if (redFlags.length) {
      const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", request.patientId)).collect();
      for (const rel of rels) if (rel.clinicId === request.clinicId && rel.status === "active") recipients.add(rel.physiotherapistId);
    }
    for (const userId of recipients) {
      await insertNotification(ctx, {
        userId,
        type: "form_completed",
        priority: redFlags.length ? "high" : "medium",
        status: "pending",
        createdAt: completedAt,
        payload: {
          title: redFlags.length ? `${name} ticked warning signs on their form` : `${name} filled in ${snapshot.title}`,
          body: redFlags.length ? `${redFlags.slice(0, 3).join("; ")}. Please review before their visit.` : "It's on their record, under Forms.",
          data: { entityId: String(request._id), entityType: "clinic_form_request" },
          link: userId === clinic?.ownerId ? `/dashboard/clinic/patients/${request.patientId}?tab=forms` : `/dashboard/physiotherapist/patients/${request.patientId}`,
        },
      });
    }
    return { ok: true };
  },
});
