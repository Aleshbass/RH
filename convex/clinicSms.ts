/**
 * SMS visit reminders for clinics (owner, 4 Dec 2026): a text the day before each clinic visit to
 * patients Joy can't reach on WhatsApp (no WhatsApp linked), when the clinic switches it on in
 * Clinic settings › Missed visits. Sent through Twilio (the TWILIO_* settings the home-visit
 * safety texts use); without them nothing is sent and the log says so.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation } from "./helpers/spaceServer";
import type { Doc } from "./_generated/dataModel";

const HOUR = 60 * 60 * 1000;

export function smsConfigured() {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM_NUMBER));
}

const reachableOnJoy = (patient: Doc<"users">) => patient.clerkId.startsWith("joy-whatsapp:") || Boolean(patient.whatsappLinkedAt);

/** Hourly: visits 20 to 28 hours away at clinics with SMS reminders on get one text each. */
export const queueReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    const policies = await ctx.db.query("clinicPolicies").withIndex("by_sms_reminders", (q) => q.eq("smsReminders", true)).collect();
    if (policies.length === 0) return { queued: 0 };
    const clinics = new Set(policies.map((p) => p.clinicId as string));
    const now = Date.now();
    const visits = await ctx.db
      .query("appointments")
      .withIndex("by_start_time", (q) => q.gte("startTime", now + 20 * HOUR).lt("startTime", now + 28 * HOUR))
      .take(3000);
    let queued = 0;
    for (const visit of visits) {
      if (!visit.clinicId || !clinics.has(visit.clinicId) || visit.isRecordOnly) continue;
      if (visit.status !== "scheduled" && visit.status !== "confirmed") continue;
      const already = await ctx.db.query("clinicSmsLog").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
      if (already) continue;
      const patient = await ctx.db.get(visit.patientId);
      if (!patient?.phoneNumber || !patient.phoneNumber.startsWith("+") || reachableOnJoy(patient)) continue;
      const [clinic, clinician] = await Promise.all([ctx.db.get(visit.clinicId), ctx.db.get(visit.physiotherapistId)]);
      if (!clinic || clinic.status === "suspended" || clinic.isDemo) continue;
      const when = new Date(visit.startTime).toLocaleString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
        timeZone: "Africa/Lagos",
      });
      const text = [
        `Reminder: your physio visit at ${clinic.name} is ${when}`,
        clinician?.firstName ? ` with ${clinician.firstName}` : "",
        ".",
        clinic.contactPhone ? ` To change it, call ${clinic.contactPhone}.` : "",
      ].join("");
      const logId = await ctx.db.insert("clinicSmsLog", {
        clinicId: clinic._id,
        appointmentId: visit._id,
        patientId: patient._id,
        to: patient.phoneNumber,
        status: smsConfigured() ? "queued" : "not_set_up",
        createdAt: now,
      });
      if (smsConfigured()) {
        await ctx.scheduler.runAfter(0, internal.clinicSms.send, { logId, to: patient.phoneNumber, text: text.slice(0, 320) });
        queued++;
      }
    }
    return { queued };
  },
});

export const send = internalAction({
  args: { logId: v.id("clinicSmsLog"), to: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const service = process.env.TWILIO_MESSAGING_SERVICE_SID;
    const from = process.env.TWILIO_FROM_NUMBER;
    let ok = false;
    if (sid && token && (service || from)) {
      const body = new URLSearchParams({ To: args.to, Body: args.text });
      if (service) body.set("MessagingServiceSid", service);
      else if (from) body.set("From", from);
      try {
        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
          method: "POST",
          headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
          body,
        });
        ok = res.ok;
        // Status only: never log the number or the text
        if (!res.ok) console.error("clinic sms: Twilio refused", res.status);
      } catch {
        console.error("clinic sms: could not reach Twilio");
      }
    }
    await ctx.runMutation(internal.clinicSms.markSent, { logId: args.logId, ok });
    return null;
  },
});

export const markSent = internalMutation({
  args: { logId: v.id("clinicSmsLog"), ok: v.boolean() },
  handler: async (ctx, { logId, ok }) => {
    await ctx.db.patch(logId, { status: ok ? "sent" : "failed", sentAt: Date.now() });
  },
});
