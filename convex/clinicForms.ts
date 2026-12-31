/**
 * Patient forms for clinics and independent physios (owner, 4 Dec 2026): a new-patient intake
 * form and consent forms the patient signs before their first visit. The practice builds its
 * forms (or starts from ready-made ones), sends them as a link (/f/<token>, no sign-in) by
 * WhatsApp, email and the patient app, and keeps exactly what was sent, the answers and the
 * signature, with a fingerprint (SHA-256). Forms marked "send before the first visit" go by
 * themselves when a first visit is booked. A practice is a clinic or a solo physio
 * (helpers/practiceScope.ts).
 */
import { ConvexError, v, type Infer } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import {
  assertPatientInPractice,
  getPractice,
  getPracticeOrNull,
  inPractice,
  logPracticeActivity,
  practiceCan,
  practiceKey,
  practiceOfRecord,
  type Practice,
} from "./helpers/practiceScope";
import { formAnswerValidator, formFieldValidator } from "./schema/clinicBusiness";
import { FORM_STARTERS, NONE_OF_THESE } from "./helpers/formStarters";
import { sha256Hex } from "./helpers/exerciseCrypto";
import { insertNotification } from "./helpers/pushNotify";
import { emailForms, formLink, practiceForms, sendOne } from "./helpers/clinicFormSend";

type Field = Infer<typeof formFieldValidator>;
type Answer = Infer<typeof formAnswerValidator>;


function assertFormsAccess(practice: Practice) {
  if (!practiceCan(practice, "patients")) throw new ConvexError("Your role doesn't include Patients. Ask the clinic owner for access.");
}

/** The practice's requests in one status, newest first. */
async function requestsByStatus(ctx: QueryCtx, practice: Practice, status: "sent" | "completed", take: number) {
  if (practice.clinicId) {
    const clinicId = practice.clinicId;
    return await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_status", (q) => q.eq("clinicId", clinicId).eq("status", status))
      .order("desc")
      .take(take);
  }
  const physioId = practice.physioId!;
  return (
    await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_physio_and_status", (q) => q.eq("physioId", physioId).eq("status", status))
      .order("desc")
      .take(take)
  ).filter((r) => !r.clinicId);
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
    const practice = await getPracticeOrNull(ctx, "patients");
    if (!practice) return null;
    const forms = await practiceForms(ctx, practice);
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
    const practice = await getPractice(ctx, "patients", { write: true });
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
      if (!form || !inPractice(practice, form)) throw new ConvexError("Form not found.");
      // Forms already sent keep the copy they were sent with
      await ctx.db.patch(form._id, { ...values, active: args.active ?? form.active });
      return { formId: form._id };
    }
    const count = (await practiceForms(ctx, practice)).length;
    if (count >= 40) throw new ConvexError("You can keep up to 40 forms.");
    const formId = await ctx.db.insert("clinicForms", { ...practiceKey(practice), ...values, active: true, createdAt: Date.now() });
    await logPracticeActivity(ctx, practice, { action: "clinic_form_created", entityType: "clinicForm", entityId: formId, details: { title } });
    return { formId };
  },
});

/** Adds the ready-made forms the clinic doesn't have yet (by title). */
export const addStarterForms = mutation({
  args: {},
  handler: async (ctx) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    const existing = await practiceForms(ctx, practice);
    const titles = new Set(existing.map((f) => f.title.toLowerCase()));
    let added = 0;
    for (const starter of FORM_STARTERS(practice.name, practice.kind === "solo")) {
      if (titles.has(starter.title.toLowerCase())) continue;
      await ctx.db.insert("clinicForms", {
        ...practiceKey(practice),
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
    const practice = await getPractice(ctx, "patients", { write: true });
    await assertPatientInPractice(ctx, practice, args.patientId);
    if (args.formIds.length === 0) throw new ConvexError("Choose a form to send.");
    const links: { title: string; token: string; url: string }[] = [];
    for (const formId of [...new Set(args.formIds)].slice(0, 10)) {
      const form = await ctx.db.get(formId);
      if (!form || !inPractice(practice, form)) throw new ConvexError("Form not found.");
      const sent = await sendOne(ctx, practice, form, args.patientId, { sentBy: practice.user._id, skipIfCompleted: false });
      if (sent) links.push({ title: sent.title, token: sent.token, url: formLink(sent.token) });
    }
    const patient = await ctx.db.get(args.patientId);
    const emailed = args.email !== false ? await emailForms(ctx, practice, patient, links) : false;
    await logPracticeActivity(ctx, practice, {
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
    const practice = await getPractice(ctx, "patients", { write: true });
    const request = await ctx.db.get(requestId);
    if (!request || !inPractice(practice, request)) throw new ConvexError("Form not found.");
    if (request.status !== "sent") throw new ConvexError("Only a form that hasn't been filled in can be withdrawn.");
    await ctx.db.patch(request._id, { status: "cancelled" });
    return { success: true };
  },
});

/** A patient's forms on their clinic record: waiting, done (with answers) and withdrawn. */
export const getPatientForms = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice) return null;
    assertFormsAccess(practice);
    const requests = practice.clinicId
      ? await ctx.db
          .query("clinicFormRequests")
          .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", practice.clinicId!).eq("patientId", patientId))
          .collect()
      : (
          await ctx.db
            .query("clinicFormRequests")
            .withIndex("by_physio_and_patient", (q) => q.eq("physioId", practice.physioId!).eq("patientId", patientId))
            .collect()
        ).filter((r) => !r.clinicId);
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
    const practice = await getPracticeOrNull(ctx, "patients");
    if (!practice) return null;
    const waiting = await requestsByStatus(ctx, practice, "sent", 200);
    const done = await requestsByStatus(ctx, practice, "completed", 30);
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
    const [practice, patient] = await Promise.all([practiceOfRecord(ctx, request), ctx.db.get(request.patientId)]);
    if (!practice) return null;
    // Offered after a 9 or 10 on "would you recommend us"
    const page =
      practice.clinicId && request.snapshot.fields.some((f) => f.purpose === "recommend")
        ? await ctx.db.query("clinicPublicPages").withIndex("by_clinic", (q) => q.eq("clinicId", practice.clinicId!)).first()
        : null;
    return {
      reviewLink: page?.reviewLink ?? null,
      status: request.status,
      clinicName: practice.name,
      clinicLogoUrl: practice.logoUrl,
      clinicPhone: practice.phone,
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
    if (!request) throw new ConvexError("This form link isn't valid. Ask your physiotherapist or clinic to send it again.");
    if (request.status === "completed") throw new ConvexError("This form is already filled in. Thank you.");
    if (request.status === "cancelled") throw new ConvexError("This form was withdrawn. Ask your physiotherapist or clinic for the current one.");
    const { snapshot } = request;
    const byId = new Map(args.answers.map((a) => [a.fieldId, a.value]));
    const answers: Answer[] = [];
    for (const field of snapshot.fields) {
      const value = byId.get(field.id);
      const problem = answerProblem(field, value);
      if (problem) throw new ConvexError(problem);
      answers.push({ fieldId: field.id, value: value === undefined || value === "" ? null : value });
    }
    if (snapshot.consentText && !args.agreed) throw new ConvexError("Please tick that you agree, or speak to your physiotherapist first.");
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

    // The practice hears it's done (the clinic owner, or the independent physio); red flags go
    // to the clinic's treating clinician too
    const clinic = request.clinicId ? await ctx.db.get(request.clinicId) : null;
    const patient = await ctx.db.get(request.patientId);
    const name = patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "A patient" : "A patient";
    const recipients = new Set<Id<"users">>(clinic ? [clinic.ownerId] : request.physioId ? [request.physioId] : []);
    if (redFlags.length && request.clinicId) {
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
          link: clinic && userId === clinic.ownerId ? `/dashboard/clinic/patients/${request.patientId}?tab=forms` : `/dashboard/physiotherapist/patients/${request.patientId}?tab=forms`,
        },
      });
    }
    return { ok: true };
  },
});
