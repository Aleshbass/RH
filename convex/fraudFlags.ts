/**
 * Admin › Fraud & abuse (owner, 4 Dec 2026: no duplicate-account checks, suspicious-payment flags
 * or chat scanning). Four kinds of signal, for a person to judge (nothing is blocked
 * automatically):
 * - Messages where a physio asks a Rehabify patient to pay outside Rehabify (flagged as sent:
 *   helpers/fraudSignals.ts), with dismiss / actioned.
 * - Patients who said, after a visit, that they paid the physio or clinic directly.
 * - Possible duplicate accounts: several patient accounts on one phone number.
 * - Several failed payments by one person in the last week.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";

const DAY = 24 * 60 * 60 * 1000;
const nameOf = (u: Doc<"users"> | null) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Someone" : "Someone");

export const getOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "fraudFlags:getOverview");
    const now = Date.now();
    // A clinic's own patients by their ID only (helpers/clinicPatientPrivacy.ts)
    const privacy = adminPatientPrivacy(ctx);
    const people = new Map<string, Doc<"users"> | null>();
    const person = async (id: Id<"users"> | undefined) => {
      if (!id) return null;
      if (!people.has(id)) people.set(id, await privacy.get(id));
      return people.get(id) ?? null;
    };

    // 1. Off-platform payment messages
    const open = await ctx.db.query("fraudFlags").withIndex("by_status", (q) => q.eq("status", "open")).order("desc").take(200);
    const messages = [];
    for (const f of open) {
      messages.push({
        _id: f._id,
        kind: f.kind,
        physio: nameOf(await person(f.subjectUserId)),
        physioId: f.subjectUserId ?? null,
        patient: nameOf(await person(f.otherUserId)),
        patientId: f.otherUserId ?? null,
        excerpt: f.excerpt ?? "",
        at: f.createdAt,
      });
    }

    // 2. Patients who said they paid directly (last 90 days)
    const answered = await ctx.db
      .query("visitPaymentCheckIns")
      .withIndex("by_answered", (q) => q.gte("answeredAt", now - 90 * DAY))
      .order("desc")
      .take(500);
    const paidDirectly = [];
    for (const c of answered.filter((x) => x.paidDirectly)) {
      paidDirectly.push({
        _id: c._id,
        physio: nameOf(await person(c.physiotherapistId)),
        physioId: c.physiotherapistId,
        patient: nameOf(await person(c.patientId)),
        patientId: c.patientId,
        amountNaira: c.amountKobo !== undefined ? Math.round(c.amountKobo) / 100 : null,
        method: c.method ?? null,
        visitAt: c.visitAt,
        kind: c.kind,
      });
    }

    // 3. Several patient accounts sharing a phone number
    const patients = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "patient")).take(8000);
    const byPhone = new Map<string, Doc<"users">[]>();
    for (const u of patients) {
      if (!u.phoneNumber || u.deletedAt) continue;
      const list = byPhone.get(u.phoneNumber) ?? [];
      list.push(u);
      byPhone.set(u.phoneNumber, list);
    }
    const duplicates = [];
    for (const [phone, list] of [...byPhone.entries()].filter(([, l]) => l.length > 1).slice(0, 100)) {
      const accounts = [];
      for (const raw of list) {
        const u = await privacy.user(raw);
        accounts.push({ id: u._id, name: nameOf(u), number: u.patientNumber ?? null, joinedAt: u.joinedAt ?? u._creationTime });
      }
      duplicates.push({ phoneEnding: phone.slice(-4), accounts });
    }

    // 4. Repeated failed payments in the last 7 days
    const failed = (await ctx.db.query("payments").withIndex("by_status", (q) => q.eq("status", "failed")).order("desc").take(1000)).filter(
      (p) => (p.failedAt ?? p.createdAt) > now - 7 * DAY
    );
    const failedBy = new Map<string, number>();
    for (const p of failed) failedBy.set(p.userId, (failedBy.get(p.userId) ?? 0) + 1);
    const failedPayments = [];
    for (const [userId, count] of failedBy) {
      if (count < 3) continue;
      failedPayments.push({ userId: userId as Id<"users">, name: nameOf(await person(userId as Id<"users">)), count });
    }

    return {
      messages,
      paidDirectly,
      duplicates,
      failedPayments: failedPayments.sort((a, b) => b.count - a.count),
      scanned: { patients: patients.length, failedPayments: failed.length },
    };
  },
});

/** Close a flag: dismissed (nothing wrong) or actioned (spoken to, suspended…), with a note. */
export const decideFlag = mutation({
  args: { flagId: v.id("fraudFlags"), outcome: v.union(v.literal("dismissed"), v.literal("actioned")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "fraudFlags:decideFlag");
    const flag = await ctx.db.get(args.flagId);
    if (!flag || flag.status !== "open") throw new ConvexError("This flag was already closed.");
    const note = args.note?.trim().slice(0, 500) || undefined;
    await ctx.db.patch(flag._id, { status: args.outcome, decidedAt: Date.now(), decidedBy: admin._id, note });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: `fraud_flag_${args.outcome}`,
      targetEntityType: "user",
      targetEntityId: flag.subjectUserId ?? "",
      details: { kind: flag.kind, note },
      timestamp: Date.now(),
    });
    return { success: true };
  },
});
