/**
 * "Patients looking for care": moments when a patient wants a physio and the team can help
 * (careQueue.ts). Each raises one open signal (per booking, or per patient and kind a day) and
 * tells every admin at once by bell and phone push, and the team inboxes by email (ADMIN_EMAIL,
 * helpers/adminRecipients.ts). Signals close themselves when the booking moves on
 * (careQueue.sweep) or when an admin marks them handled.
 */
import { makeFunctionReference } from "convex/server";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { platformAdminEmails } from "./adminRecipients";
import { appLink } from "./appUrl";
import { insertNotification } from "./pushNotify";

const sendEmail = makeFunctionReference<
  "action",
  { to: string; subject: string; skipGreeting?: boolean; heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string }
>("actions/emails/sendPatientCareEmail:sendPatientCareEmail");

/** What the team should do next, per kind (the email's second line). */
const NEXT_STEP: Record<CareSignalKind, string> = {
  awaiting_physio: "They've paid. If the physio doesn't accept in time, reassign them from the care queue.",
  unpaid_checkout: "A quick call or WhatsApp often helps them finish paying.",
  joy_matching: "Joy is still with them. Step in from the care queue if they need help choosing.",
  browsing: "They may need help choosing. Their details are in the care queue.",
  no_physio: "Nobody is looking after them yet. Pair them with a physio or reach out.",
  help_choosing: "They asked for help choosing a physio. Their answers are in the care queue.",
  self_guided: "Their self-guided programme says a physio should see them. Help them book.",
  wellbeing: "Joy Wellbeing's screening says a physio should see them before a movement programme. Help them book.",
  care_referral: "A Rehabify Care clinician referred this HMO member for a visit. Pair them with a nearby physio and book it.",
};

export type CareSignalKind = "awaiting_physio" | "unpaid_checkout" | "joy_matching" | "browsing" | "no_physio" | "help_choosing" | "self_guided" | "wellbeing" | "care_referral";

const DAY = 24 * 60 * 60 * 1000;
export const CARE_QUEUE_PATH = "/dashboard/admin/care-queue";

const TITLES: Record<CareSignalKind, string> = {
  awaiting_physio: "Paid patient waiting for a physio",
  unpaid_checkout: "Patient started booking but hasn't paid",
  joy_matching: "Patient looking for a physio on Joy",
  browsing: "Patient browsing Find a Physio",
  no_physio: "New patient with no physio yet",
  help_choosing: "Patient asked for help choosing a physio",
  self_guided: "Self-guided patient needs a physio",
  wellbeing: "Wellbeing user needs a physio",
  care_referral: "Rehabify Care member referred for a visit",
};

const PRIORITY: Record<CareSignalKind, "urgent" | "high" | "medium" | "low"> = {
  awaiting_physio: "high",
  unpaid_checkout: "medium",
  joy_matching: "medium",
  browsing: "low",
  no_physio: "medium",
  help_choosing: "high",
  self_guided: "high",
  wellbeing: "high",
  care_referral: "high",
};

export type CareSignalInput = {
  kind: CareSignalKind;
  patientId?: Id<"users">;
  bookingId?: Id<"marketplaceBookings">;
  physiotherapistId?: Id<"users">;
  guestName?: string;
  guestPhone?: string;
  /** One line: what they're looking for */
  detail: string;
  /** When the physio must answer by (awaiting_physio) */
  dueAt?: number;
  /** "Help me choose a physio" answers (help_choosing) */
  request?: Doc<"careSignals">["request"];
};

async function openSignalFor(ctx: MutationCtx, input: CareSignalInput): Promise<Doc<"careSignals"> | null> {
  if (input.bookingId) {
    return await ctx.db
      .query("careSignals")
      .withIndex("by_booking", (q) => q.eq("bookingId", input.bookingId))
      .filter((q) => q.eq(q.field("status"), "open"))
      .first();
  }
  if (input.patientId) {
    // Still open from an earlier day: refresh that one rather than list the patient twice
    const open = await ctx.db
      .query("careSignals")
      .withIndex("by_patient_kind", (q) => q.eq("patientId", input.patientId).eq("kind", input.kind))
      .filter((q) => q.eq(q.field("status"), "open"))
      .first();
    if (open) return open;
    const since = Date.now() - DAY;
    return await ctx.db
      .query("careSignals")
      .withIndex("by_patient_kind", (q) => q.eq("patientId", input.patientId).eq("kind", input.kind))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .first();
  }
  // A guest (no account) asking twice: the same phone number is the same person
  const phone = phoneKey(input.guestPhone);
  if (phone) {
    const open = await ctx.db
      .query("careSignals")
      .withIndex("by_status", (q) => q.eq("status", "open"))
      .order("desc")
      .take(300);
    return open.find((s) => !s.patientId && s.kind === input.kind && phoneKey(s.guestPhone) === phone) ?? null;
  }
  return null;
}

/** The last 10 digits of a phone number, so 0803…, +234803… and 234 803… match. */
export function phoneKey(phone: string | null | undefined): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-10) : null;
}

/** Who the alert names: the Rehabify ID, else the guest's name. */
async function whoLabel(ctx: MutationCtx, input: CareSignalInput) {
  const patient = input.patientId ? await ctx.db.get(input.patientId) : null;
  return patient?.patientNumber ?? input.guestName?.trim() ?? "A patient";
}

export async function alertAdmins(ctx: MutationCtx, kind: CareSignalKind, body: string) {
  const admins = await ctx.db
    .query("users")
    .withIndex("by_role", (q) => q.eq("role", "admin"))
    .take(25);
  const now = Date.now();
  for (const admin of admins) {
    await insertNotification(ctx, {
      userId: admin._id,
      type: "care_queue",
      priority: PRIORITY[kind],
      status: "pending",
      payload: { title: TITLES[kind], body, link: CARE_QUEUE_PATH, data: { actionUrl: CARE_QUEUE_PATH } },
      createdAt: now,
    });
  }
  // The team inboxes too, so nobody looking for care is missed when no one is in the dashboard.
  // Rehabify IDs only: names and phone numbers stay in the care queue.
  for (const to of platformAdminEmails()) {
    await ctx.scheduler.runAfter(0, sendEmail, {
      to,
      subject: `${TITLES[kind]}: ${body}`.slice(0, 150),
      skipGreeting: true,
      heading: TITLES[kind],
      paragraphs: [body, NEXT_STEP[kind]],
      buttonLabel: "Open the care queue",
      buttonUrl: appLink(CARE_QUEUE_PATH),
    });
  }
}

/** Raise (or refresh) the signal and alert the team the first time, or when the situation changes. */
export async function raiseCareSignal(ctx: MutationCtx, input: CareSignalInput) {
  const now = Date.now();
  const existing = await openSignalFor(ctx, input);
  const who = await whoLabel(ctx, input);
  if (existing) {
    const changed = existing.kind !== input.kind;
    await ctx.db.patch(existing._id, {
      kind: input.kind,
      detail: input.detail.slice(0, 240),
      lastSeenAt: now,
      ...(input.dueAt !== undefined ? { dueAt: input.dueAt } : {}),
      ...(input.physiotherapistId ? { physiotherapistId: input.physiotherapistId } : {}),
      ...(input.request ? { request: input.request } : {}),
    });
    // A checkout that's now paid and waiting on the physio is new news for the team
    if (changed) await alertAdmins(ctx, input.kind, `${who}: ${input.detail}`);
    return existing._id;
  }
  if (input.patientId && !input.bookingId) {
    // Already handled today for this patient and kind: don't alert again
    const since = now - DAY;
    const recent = await ctx.db
      .query("careSignals")
      .withIndex("by_patient_kind", (q) => q.eq("patientId", input.patientId).eq("kind", input.kind))
      .filter((q) => q.gte(q.field("createdAt"), since))
      .first();
    if (recent) return recent._id;
  }
  const id = await ctx.db.insert("careSignals", {
    kind: input.kind,
    status: "open",
    patientId: input.patientId,
    bookingId: input.bookingId,
    physiotherapistId: input.physiotherapistId,
    guestName: input.guestName?.slice(0, 120),
    guestPhone: input.guestPhone?.slice(0, 40),
    detail: input.detail.slice(0, 240),
    dueAt: input.dueAt,
    request: input.request,
    createdAt: now,
    lastSeenAt: now,
  });
  await alertAdmins(ctx, input.kind, `${who}: ${input.detail}`);
  return id;
}

/** Close a signal (automatically when the booking moves on, or by an admin). */
export async function closeCareSignal(ctx: MutationCtx, signal: Doc<"careSignals">, note: string, by?: Id<"users">, resolution?: string) {
  if (signal.status !== "open") return;
  await ctx.db.patch(signal._id, {
    status: "handled",
    handledAt: Date.now(),
    handledNote: note.slice(0, 300),
    ...(by ? { handledBy: by } : {}),
    ...(resolution ? { resolution } : {}),
  });
}
