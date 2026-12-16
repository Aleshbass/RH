/**
 * Joy says hello to a clinic's new patients by itself (owner, 1 Dec 2026).
 *
 * When a clinic adds a patient (clinic dashboard, a clinic physio's Add patient, or the patient
 * joining from a clinic physio's link), Joy messages them on WhatsApp from its own number a few
 * minutes later: "<Clinic> added you … reply YES to start". The patient replies YES and is
 * connected (joyConnect.connectWithCode); NO tells the clinic the number may be wrong, and that
 * number isn't messaged again. Nobody has to send a "Connect to Joy" link by hand.
 *
 * Why it's safe: the invite carries a one-time connect code bound to the number it went to
 * (joyConnectCodes.sentToPhone), so it only works from that WhatsApp number, and Joy asks
 * "Is that you, <first name>?" before anything about their care is shown. A phone number on
 * its own still never connects anyone.
 *
 * The smart bits: a 10-minute pause after adding (a mistyped number can be fixed, or the invite
 * stopped), never at night (08:00 to 20:00 Lagos), a daily cap that keeps Joy's WhatsApp number
 * in good standing, nobody invited twice in 30 days, and no invite to a number that already uses
 * Joy for someone else or asked not to be messaged. Clinics can switch it off in Settings.
 */
import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { normalizePhone } from "./helpers/partnerShared";
import { sha256Hex } from "./helpers/exerciseCrypto";
import { requireCareTeam } from "./helpers/exerciseAccess";
import { insertNotification } from "./helpers/pushNotify";
import { getClinicMemberOrNull, isClinicAdmin, requireClinicWrite } from "./clinicTools";
import { CONNECT_CODE_DAYS, cleanConnectCode, connectCode } from "./joyConnect";
import { isRecordOnly } from "./helpers/patientJoinStatus";

const MINUTE = 60_000;
const DAY = 86_400_000;
/** Time to fix a mistyped number (or stop the invite) before Joy writes */
export const SEND_DELAY_MS = 10 * MINUTE;
/** Joy only writes between these hours, Lagos time */
const SEND_FROM_HOUR = 8;
const SEND_UNTIL_HOUR = 20;
const LAGOS_OFFSET_MS = 3_600_000; // WAT is UTC+1 all year
/** Nobody is invited twice within this time */
const REINVITE_MS = 30 * DAY;
const DEFAULT_DAILY_CAP = 150;

type InviteStatus = Doc<"joyAutoInvites">["status"];
/** Invites that count as "already invited" for the 30-day rule */
const LIVE_STATUSES: InviteStatus[] = ["scheduled", "sent", "connected", "declined"];

function dailyCap() {
  const raw = Number(process.env.JOY_AUTO_INVITE_DAILY_CAP);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_DAILY_CAP;
}

function switchedOff() {
  return (process.env.JOY_AUTO_INVITES ?? "").trim().toLowerCase() === "off";
}

/** Joy may say hello to this clinic's patients (not switched off for Rehabify or in the clinic's settings). */
export function joyAutoInvitesOn(clinic: Doc<"clinics">) {
  return !switchedOff() && clinic.joyAutoInvite !== false && clinic.status !== "suspended";
}

/** 08:00 Lagos time: later today when it's still early, otherwise tomorrow. */
export function nextMorning(t: number) {
  const local = new Date(t + LAGOS_OFFSET_MS);
  const today = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), SEND_FROM_HOUR) - LAGOS_OFFSET_MS;
  return today > t ? today : today + DAY;
}

/** `t` itself during the day, else the next morning. */
export function nextSendTime(t: number) {
  const hour = new Date(t + LAGOS_OFFSET_MS).getUTCHours();
  return hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR ? t : nextMorning(t);
}

function firstNameOf(patient: Doc<"users">) {
  const name = (patient.firstName ?? "").trim();
  return name && name !== "Patient" ? name : null;
}

async function activeClinicCare(ctx: QueryCtx, patientId: Id<"users">, clinicId: Id<"clinics">) {
  const rels = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .collect();
  return rels.find((r) => r.status === "active" && r.clinicId === clinicId) ?? null;
}

async function invitesFor(ctx: QueryCtx, patientId: Id<"users">) {
  return await ctx.db
    .query("joyAutoInvites")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .order("desc")
    .take(20);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Scheduling: called where a clinic patient is added
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Plans Joy's hello for a patient a clinic just added. Returns when it will go (for "Joy will
 * message them at 10:42"), or null when nothing is planned: the clinic switched it off, they
 * have no usable number, they're already on Joy, or they were invited in the last 30 days.
 * Every rule is checked again when it's time to send.
 */
export async function scheduleJoyAutoInvite(
  ctx: MutationCtx,
  args: { patientId: Id<"users">; clinicId: Id<"clinics">; createdBy: Id<"users"> }
): Promise<{ sendAt: number } | null> {
  if (switchedOff()) return null;
  const clinic = await ctx.db.get(args.clinicId);
  if (!clinic || clinic.joyAutoInvite === false || clinic.status === "suspended") return null;
  const patient = await ctx.db.get(args.patientId);
  if (!patient || patient.role !== "patient") return null;
  if (patient.whatsappLinkedAt || patient.clerkId.startsWith("joy-whatsapp:")) return null;
  // "Add record only": nothing goes to them until the clinic sends the invite (clinicTools.releaseRecordOnly)
  if (isRecordOnly(patient)) return null;
  const phone = normalizePhone(patient.phoneNumber ?? "");
  if (!phone) return null;

  const now = Date.now();
  // Invited at this number in the last 30 days (a corrected number gets its own invite)
  const recent = (await invitesFor(ctx, patient._id)).filter(
    (i) => i.phone === phone && i.createdAt > now - REINVITE_MS && LIVE_STATUSES.includes(i.status)
  );
  if (recent.length > 0) {
    const planned = recent.find((i) => i.status === "scheduled");
    return planned ? { sendAt: planned.sendAt } : null;
  }

  const sendAt = nextSendTime(now + SEND_DELAY_MS);
  const inviteId = await ctx.db.insert("joyAutoInvites", {
    patientId: patient._id,
    clinicId: clinic._id,
    createdBy: args.createdBy,
    phone,
    status: "scheduled",
    sendAt,
    createdAt: now,
    updatedAt: now,
  });
  const scheduledFnId = await ctx.scheduler.runAt(sendAt, internal.joyAutoInvite.sendInvite, { inviteId });
  await ctx.db.patch(inviteId, { scheduledFnId });
  return { sendAt };
}

/**
 * The patient's number was changed on their record. An invite already sent to the old number
 * stops working (its code is bound to that number), and the new number gets one instead.
 */
export async function afterPatientPhoneChanged(ctx: MutationCtx, patientId: Id<"users">, oldPhone: string | undefined, changedBy: Id<"users">) {
  const patient = await ctx.db.get(patientId);
  if (!patient) return;
  const before = normalizePhone(oldPhone ?? "");
  const after = normalizePhone(patient.phoneNumber ?? "");
  if (before === after) return;
  const now = Date.now();
  const invites = await invitesFor(ctx, patientId);
  if (invites.length === 0) return; // never invited (e.g. added before this existed): nothing to redo
  let clinicId: Id<"clinics"> | null = null;
  for (const invite of invites) {
    if (invite.status === "scheduled") {
      // Reads the number when it goes, so it will use the new one
      clinicId ??= invite.clinicId;
      continue;
    }
    if (invite.status === "sent") {
      await ctx.db.patch(invite._id, { status: "cancelled", reason: "number_changed", updatedAt: now });
      clinicId ??= invite.clinicId;
    }
    // A "not me" stays as it is: that number isn't invited again, but the new one is
    if (invite.status === "declined") clinicId ??= invite.clinicId;
  }
  for (const code of await ctx.db.query("joyConnectCodes").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect()) {
    if (code.sentToPhone && code.sentToPhone !== after && !code.usedAt && code.expiresAt > now) {
      await ctx.db.patch(code._id, { expiresAt: now });
    }
  }
  if (clinicId && after && !patient.whatsappLinkedAt) {
    await scheduleJoyAutoInvite(ctx, { patientId, clinicId, createdBy: changedBy });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Sending (when the pause is over)
// ─────────────────────────────────────────────────────────────────────────────

/** The connect code is made here, in an action, where randomness is real. */
export const sendInvite = internalAction({
  args: { inviteId: v.id("joyAutoInvites") },
  handler: async (ctx, args) => {
    const code = connectCode();
    await ctx.runMutation(internal.joyAutoInvite.sendInviteWithCode, { inviteId: args.inviteId, code, codeHash: await sha256Hex(code) });
  },
});

export const sendInviteWithCode = internalMutation({
  args: { inviteId: v.id("joyAutoInvites"), code: v.string(), codeHash: v.string() },
  handler: async (ctx, args) => {
    const invite = await ctx.db.get(args.inviteId);
    if (!invite || invite.status !== "scheduled") return { sent: false, reason: "not_scheduled" };
    const now = Date.now();
    const skip = async (reason: string) => {
      await ctx.db.patch(invite._id, { status: "skipped", reason, updatedAt: now });
      return { sent: false, reason };
    };
    const later = async (at: number, reason: string) => {
      const scheduledFnId = await ctx.scheduler.runAt(at, internal.joyAutoInvite.sendInvite, { inviteId: invite._id });
      await ctx.db.patch(invite._id, { sendAt: at, scheduledFnId, reason, updatedAt: now });
      return { sent: false, reason };
    };

    if (switchedOff()) return await skip("switched_off");
    const clinic = await ctx.db.get(invite.clinicId);
    if (!clinic || clinic.joyAutoInvite === false || clinic.status === "suspended") return await skip("clinic_off");
    const patient = await ctx.db.get(invite.patientId);
    if (!patient || patient.role !== "patient") return await skip("not_found");
    if (patient.whatsappLinkedAt || patient.clerkId.startsWith("joy-whatsapp:")) return await skip("already_on_joy");
    if (isRecordOnly(patient)) return await skip("record_only");
    // The number on the record now (it may have been corrected during the pause)
    const phone = normalizePhone(patient.phoneNumber ?? "");
    if (!phone) return await skip("no_phone");
    if (!(await activeClinicCare(ctx, patient._id, clinic._id))) return await skip("not_in_care");

    // A number Joy already uses for someone else (often a parent's, shared by the family): the
    // clinic adds them under Family and caregivers instead
    const linked = await ctx.db.query("users").withIndex("by_whatsapp_linked_phone", (q) => q.eq("whatsappLinkedPhone", phone)).first();
    if (linked && linked._id !== patient._id) return await skip("number_in_use");
    const sameNumber = await ctx.db
      .query("joyAutoInvites")
      .withIndex("by_phone", (q) => q.eq("phone", phone).gt("createdAt", now - REINVITE_MS))
      .collect();
    if (sameNumber.some((i) => i.status === "declined")) return await skip("declined_before");
    if (sameNumber.some((i) => i.patientId !== patient._id && (i.status === "sent" || i.status === "connected"))) {
      return await skip("number_in_use");
    }

    // Never at night, and no more than the daily cap (WhatsApp watches new conversations)
    const at = nextSendTime(now);
    if (at > now) return await later(at, "night");
    const sentToday = await ctx.db.query("joyAutoInvites").withIndex("by_sent_at", (q) => q.gt("sentAt", now - DAY)).take(dailyCap());
    if (sentToday.length >= dailyCap()) return await later(nextMorning(now), "daily_cap");

    // One live invite code per patient (a "Connect to Joy" link sent by hand keeps working)
    for (const old of await ctx.db.query("joyConnectCodes").withIndex("by_patient", (q) => q.eq("patientId", patient._id)).collect()) {
      if (old.sentToPhone && !old.usedAt && old.expiresAt > now) await ctx.db.patch(old._id, { expiresAt: now });
    }
    const expiresAt = now + CONNECT_CODE_DAYS * DAY;
    const codeId = await ctx.db.insert("joyConnectCodes", {
      patientId: patient._id,
      createdBy: invite.createdBy,
      codeHash: args.codeHash,
      expiresAt,
      sentToPhone: phone,
      autoInviteId: invite._id,
      createdAt: now,
    });

    // Joy sends it (outbox, retried by the retry-joy-event-outbox cron). The code only works from
    // this number, so having it in the outbox doesn't let anyone else connect.
    const eventId = `connect-invite-${invite._id}`;
    const existing = await ctx.db.query("joyEventOutbox").withIndex("by_event_id", (q) => q.eq("eventId", eventId)).first();
    if (!existing) {
      const data = {
        patient_id: patient._id,
        phone,
        code: args.code,
        first_name: firstNameOf(patient),
        sender_name: clinic.name.slice(0, 120),
        expires_at: expiresAt,
      };
      const payload = { event_id: eventId, event_type: "patient.connect_invite", api_version: "1", occurred_at: new Date(now).toISOString(), data };
      await ctx.db.insert("joyEventOutbox", { eventId, eventType: "patient.connect_invite", payload, status: "pending", attempts: 0, createdAt: now, updatedAt: now });
    }
    await ctx.db.patch(invite._id, { status: "sent", phone, sentAt: now, codeId, reason: undefined, updatedAt: now });
    return { sent: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. The patient's answer (YES is joyConnect.connectWithCode; NO is here)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * "No, that's not me" to Joy's invite (joyOperations patient_invite_declined). The code stops
 * working, that number isn't invited again, and the clinic is told to check the number.
 */
export async function declineInvite(ctx: MutationCtx, args: { code: string; phone: string }) {
  const code = cleanConnectCode(args.code);
  if (code.length < 6 || code.length > 12) return { declined: false as const, reason: "invalid" as const };
  const codeHash = await sha256Hex(code);
  const row = await ctx.db.query("joyConnectCodes").withIndex("by_code_hash", (q) => q.eq("codeHash", codeHash)).first();
  // Only the number the invite went to can answer it
  if (!row || !row.sentToPhone || row.sentToPhone !== args.phone) return { declined: false as const, reason: "invalid" as const };
  if (row.usedAt) return { declined: false as const, reason: "used" as const };
  const now = Date.now();
  if (row.declinedAt) return { declined: true as const };
  await ctx.db.patch(row._id, { declinedAt: now, expiresAt: Math.min(row.expiresAt, now) });
  const invite = row.autoInviteId ? await ctx.db.get(row.autoInviteId) : null;
  if (invite) await ctx.db.patch(invite._id, { status: "declined", answeredAt: now, updatedAt: now });

  // Tell the clinic (owner) and the treating clinician to check the number
  const patient = await ctx.db.get(row.patientId);
  const clinic = invite ? await ctx.db.get(invite.clinicId) : null;
  if (patient && clinic) {
    const name = [patient.firstName, patient.lastName].filter(Boolean).join(" ") || "A patient";
    const first = firstNameOf(patient) ?? "them";
    const care = await activeClinicCare(ctx, patient._id, clinic._id);
    const body = `Joy sent ${name} a WhatsApp invite, but the person on the number ending ${args.phone.slice(-4)} said they're not ${first}. Check the number on their record.`;
    const recipients = new Map<string, string>([[String(clinic.ownerId), `/dashboard/clinic/patients/${patient._id}`]]);
    if (care && !recipients.has(String(care.physiotherapistId))) {
      recipients.set(String(care.physiotherapistId), `/dashboard/physiotherapist/patients/${patient._id}`);
    }
    for (const [userId, link] of recipients) {
      await insertNotification(ctx, {
        userId: userId as Id<"users">,
        type: "joy_invite_declined",
        priority: "high",
        status: "pending",
        createdAt: now,
        payload: {
          title: `Check ${first}'s WhatsApp number`,
          body,
          data: { entityId: String(patient._id), entityType: "patient" },
          link,
        },
      });
    }
  }
  return { declined: true as const };
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. What the care team sees, and the clinic's switch
// ─────────────────────────────────────────────────────────────────────────────

export type JoyInviteStatus =
  | { state: "connected" }
  | { state: "scheduled"; sendAt: number }
  | { state: "sent"; sentAt: number }
  | { state: "declined"; at: number }
  | { state: "number_in_use" }
  | { state: "declined_before" }
  | { state: "none" };

/** For the patient's record: whether they're on Joy, and how the invite is going. */
export const patientJoyStatus = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args): Promise<JoyInviteStatus | null> => {
    try {
      await requireCareTeam(ctx, args.patientId, { write: false });
    } catch {
      return null;
    }
    const patient = await ctx.db.get(args.patientId);
    if (!patient) return null;
    if (patient.whatsappLinkedAt || patient.clerkId.startsWith("joy-whatsapp:")) return { state: "connected" };
    const latest = (await invitesFor(ctx, args.patientId)).find((i) => i.status !== "cancelled");
    if (!latest) return { state: "none" };
    switch (latest.status) {
      case "connected":
        return { state: "connected" };
      case "scheduled":
        return { state: "scheduled", sendAt: latest.sendAt };
      case "sent":
        return { state: "sent", sentAt: latest.sentAt ?? latest.sendAt };
      case "declined":
        return { state: "declined", at: latest.answeredAt ?? latest.updatedAt };
      default:
        if (latest.reason === "number_in_use") return { state: "number_in_use" };
        if (latest.reason === "declined_before") return { state: "declined_before" };
        return { state: "none" };
    }
  },
});

/** "Don't send": stops a planned invite during the pause. */
export const cancelJoyInvite = mutation({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    await requireCareTeam(ctx, args.patientId, { write: false });
    const now = Date.now();
    let cancelled = 0;
    for (const invite of await invitesFor(ctx, args.patientId)) {
      if (invite.status !== "scheduled") continue;
      if (invite.scheduledFnId) {
        try {
          await ctx.scheduler.cancel(invite.scheduledFnId);
        } catch {
          // Already started: sendInviteWithCode sees the status and stops
        }
      }
      await ctx.db.patch(invite._id, { status: "cancelled", reason: "stopped_by_team", updatedAt: now });
      cancelled += 1;
    }
    return { cancelled };
  },
});

/** Clinic Settings: is Joy's hello to new patients on (it is unless switched off)? */
export const clinicJoySettings = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return null;
    return { autoInvite: member.clinic.joyAutoInvite !== false, canEdit: isClinicAdmin(member) };
  },
});

export const setClinicJoyAutoInvite = mutation({
  args: { on: v.boolean() },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "settings");
    if (!isClinicAdmin(member)) throw new ConvexError("Only the clinic owner or a full-access admin can change this.");
    // Switching it off also stops invites still waiting to go (sendInviteWithCode checks again)
    await ctx.db.patch(member.clinic._id, { joyAutoInvite: args.on });
    return { autoInvite: args.on };
  },
});
