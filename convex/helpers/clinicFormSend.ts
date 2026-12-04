/**
 * Sending practice forms (clinicForms.ts), kept apart so booking a first visit
 * (clinicTools.bookClinicAppointment, appointments.createAppointment for independents) can send
 * the practice's forms without the files importing each other.
 *
 * A practice is a clinic (clinicId) or an independent physio (physioId): helpers/practiceScope.ts.
 */
import { internal } from "../_generated/api";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { randomToken } from "./exerciseCrypto";
import { insertNotification } from "./pushNotify";
import { publicAppUrl } from "./appUrl";

export const formLink = (token: string) => `${publicAppUrl()}/f/${token}`;

/** Enough of a practice to send its forms: which one, and the name patients know it by. */
export type FormPractice = { clinicId?: Id<"clinics">; physioId?: Id<"users">; name: string };

export const clinicFormPractice = (clinic: Doc<"clinics">): FormPractice => ({ clinicId: clinic._id, name: clinic.name });

/** The practice's requests for one patient. */
export async function practiceFormRequests(ctx: MutationCtx, practice: FormPractice, patientId: Id<"users">) {
  if (practice.clinicId) {
    const clinicId = practice.clinicId;
    return await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId))
      .collect();
  }
  const physioId = practice.physioId!;
  return (
    await ctx.db
      .query("clinicFormRequests")
      .withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", patientId))
      .collect()
  ).filter((r) => !r.clinicId);
}

/** Creates the request (unless one is already waiting or done), and tells the patient in the app. */
export async function sendOne(
  ctx: MutationCtx,
  practice: FormPractice,
  form: Doc<"clinicForms">,
  patientId: Id<"users">,
  options: { sentBy?: Id<"users">; appointmentId?: Id<"appointments">; skipIfCompleted: boolean }
) {
  const earlier = await practiceFormRequests(ctx, practice, patientId);
  const same = earlier.filter((r) => r.formId === form._id);
  const waiting = same.find((r) => r.status === "sent");
  if (waiting) return { requestId: waiting._id, token: waiting.token, title: form.title, fresh: false };
  if (options.skipIfCompleted && same.some((r) => r.status === "completed")) return null;
  const token = randomToken(28);
  const requestId = await ctx.db.insert("clinicFormRequests", {
    ...(practice.clinicId ? { clinicId: practice.clinicId } : { physioId: practice.physioId }),
    formId: form._id,
    patientId,
    token,
    status: "sent",
    snapshot: {
      title: form.title,
      kind: form.kind,
      intro: form.intro,
      fields: form.fields,
      consentText: form.consentText,
      requireSignature: form.requireSignature,
    },
    appointmentId: options.appointmentId,
    sentAt: Date.now(),
    sentBy: options.sentBy,
  });
  await insertNotification(ctx, {
    userId: patientId,
    type: "form_request",
    priority: "high",
    status: "pending",
    createdAt: Date.now(),
    payload: {
      title: `${practice.name}: ${form.title}`,
      body: form.kind === "consent" ? "Please read and sign before your visit." : "Please fill this in before your visit.",
      data: { entityId: String(requestId), entityType: "clinic_form_request" },
      link: `/f/${token}`,
    },
  });
  return { requestId, token, title: form.title, fresh: true };
}

export async function emailForms(ctx: MutationCtx, practice: FormPractice, patient: Doc<"users"> | null, links: { title: string; token: string }[]) {
  // Patients added without an account get it too: the link needs no sign-in
  if (!patient?.email || links.length === 0) return false;
  await ctx.scheduler.runAfter(0, internal.actions.emails.sendPatientCareEmail.sendPatientCareEmail, {
    to: patient.email,
    subject: `${practice.name}: ${links.length === 1 ? links[0].title : "forms to fill in"} before your visit`,
    greetingName: patient.firstName,
    heading: links.length === 1 ? links[0].title : "A few forms before your visit",
    paragraphs: [
      `${practice.name} would like you to fill in ${links.length === 1 ? "this form" : `${links.length} short forms`} before your visit. You don't need to sign in.`,
      ...(links.length > 1 ? links.map((l) => `${l.title}: ${formLink(l.token)}`) : []),
    ],
    buttonLabel: links.length === 1 ? "Open the form" : "Open the first form",
    buttonUrl: formLink(links[0].token),
  });
  return true;
}

/** The practice's forms. */
export async function practiceForms(ctx: QueryCtx | MutationCtx, practice: Pick<FormPractice, "clinicId" | "physioId">) {
  if (practice.clinicId) {
    const clinicId = practice.clinicId;
    return await ctx.db.query("clinicForms").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).collect();
  }
  const physioId = practice.physioId!;
  return (await ctx.db.query("clinicForms").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).filter((f) => !f.clinicId);
}

/**
 * The practice's "before the first visit" forms, sent when a patient's first visit is booked
 * (clinicTools.bookClinicAppointment; appointments.createAppointment for an independent physio's
 * own patient). Forms they already completed aren't sent again.
 */
export async function sendFirstVisitForms(ctx: MutationCtx, practice: FormPractice, patientId: Id<"users">, appointmentId: Id<"appointments">) {
  const forms = (await practiceForms(ctx, practice)).filter((f) => f.active && f.autoSend);
  if (forms.length === 0) return 0;
  // Only before a first visit: an earlier visit with this practice means they've been seen
  const visits = await ctx.db
    .query("appointments")
    .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId))
    .collect();
  const ours = (a: Doc<"appointments">) =>
    practice.clinicId ? a.clinicId === practice.clinicId : !a.clinicId && a.physiotherapistId === practice.physioId;
  const earlier = visits.filter(
    (a) => ours(a) && a._id !== appointmentId && !a.isRecordOnly && (a.status === "completed" || a.status === "confirmed" || a.status === "scheduled")
  );
  if (earlier.length > 0) return 0;
  const links: { title: string; token: string }[] = [];
  for (const form of forms) {
    const sent = await sendOne(ctx, practice, form, patientId, { appointmentId, skipIfCompleted: true });
    if (sent?.fresh) links.push({ title: sent.title, token: sent.token });
  }
  await emailForms(ctx, practice, await ctx.db.get(patientId), links);
  return links.length;
}
