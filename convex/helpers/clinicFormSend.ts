/**
 * Sending clinic forms (clinicForms.ts), kept apart so booking a first visit
 * (clinicTools.bookClinicAppointment) can send the clinic's forms without the two files
 * importing each other.
 */
import { internal } from "../_generated/api";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { randomToken } from "./exerciseCrypto";
import { insertNotification } from "./pushNotify";
import { publicAppUrl } from "./appUrl";

export const formLink = (token: string) => `${publicAppUrl()}/f/${token}`;

/** Creates the request (unless one is already waiting or done), and tells the patient in the app. */
export async function sendOne(
  ctx: MutationCtx,
  clinic: Doc<"clinics">,
  form: Doc<"clinicForms">,
  patientId: Id<"users">,
  options: { sentBy?: Id<"users">; appointmentId?: Id<"appointments">; skipIfCompleted: boolean }
) {
  const earlier = await ctx.db
    .query("clinicFormRequests")
    .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id).eq("patientId", patientId))
    .collect();
  const same = earlier.filter((r) => r.formId === form._id);
  const waiting = same.find((r) => r.status === "sent");
  if (waiting) return { requestId: waiting._id, token: waiting.token, title: form.title, fresh: false };
  if (options.skipIfCompleted && same.some((r) => r.status === "completed")) return null;
  const token = randomToken(28);
  const requestId = await ctx.db.insert("clinicFormRequests", {
    clinicId: clinic._id,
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
      title: `${clinic.name}: ${form.title}`,
      body: form.kind === "consent" ? "Please read and sign before your visit." : "Please fill this in before your visit.",
      data: { entityId: String(requestId), entityType: "clinic_form_request" },
      link: `/f/${token}`,
    },
  });
  return { requestId, token, title: form.title, fresh: true };
}

export async function emailForms(ctx: MutationCtx, clinic: Doc<"clinics">, patient: Doc<"users"> | null, links: { title: string; token: string }[]) {
  // Patients the clinic added without an account get it too: the link needs no sign-in
  if (!patient?.email || links.length === 0) return false;
  await ctx.scheduler.runAfter(0, internal.actions.emails.sendPatientCareEmail.sendPatientCareEmail, {
    to: patient.email,
    subject: `${clinic.name}: ${links.length === 1 ? links[0].title : "forms to fill in"} before your visit`,
    greetingName: patient.firstName,
    heading: links.length === 1 ? links[0].title : "A few forms before your visit",
    paragraphs: [
      `${clinic.name} would like you to fill in ${links.length === 1 ? "this form" : `${links.length} short forms`} before your visit. You don't need to sign in.`,
      ...(links.length > 1 ? links.map((l) => `${l.title}: ${formLink(l.token)}`) : []),
    ],
    buttonLabel: links.length === 1 ? "Open the form" : "Open the first form",
    buttonUrl: formLink(links[0].token),
  });
  return true;
}


/**
 * The clinic's "before the first visit" forms, sent when a patient's first visit is booked
 * (clinicTools.bookClinicAppointment). Forms they already completed aren't sent again.
 */
export async function sendFirstVisitForms(ctx: MutationCtx, clinic: Doc<"clinics">, patientId: Id<"users">, appointmentId: Id<"appointments">) {
  const forms = (await ctx.db.query("clinicForms").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect()).filter(
    (f) => f.active && f.autoSend
  );
  if (forms.length === 0) return 0;
  // Only before a first visit: an earlier visit at this clinic means they've been seen
  const visits = await ctx.db
    .query("appointments")
    .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId))
    .collect();
  const earlier = visits.filter((a) => a.clinicId === clinic._id && a._id !== appointmentId && !a.isRecordOnly && (a.status === "completed" || a.status === "confirmed" || a.status === "scheduled"));
  if (earlier.length > 0) return 0;
  const links: { title: string; token: string }[] = [];
  for (const form of forms) {
    const sent = await sendOne(ctx, clinic, form, patientId, { appointmentId, skipIfCompleted: true });
    if (sent?.fresh) links.push({ title: sent.title, token: sent.token });
  }
  await emailForms(ctx, clinic, await ctx.db.get(patientId), links);
  return links.length;
}

