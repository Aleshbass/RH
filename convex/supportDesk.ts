/**
 * Admin › Support desk (owner, 4 Dec 2026: about ten separate queues, with no assignment or
 * deadlines, and patients' visit-problem reports had no admin view and never closed).
 * - One list of everything waiting for a person, from every queue, oldest first, each with a
 *   target time (overdue shows), who's on it and a note (deskAssignments). The work itself is
 *   still done on each queue's own page; the desk links there.
 * - Visit problems (sessionConcerns): the patient's report, the payouts held for it, and closing
 *   it (release the payout, or keep it held for a refund).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { insertNotification } from "./helpers/pushNotify";
import { adminPatientPrivacy, scrubText } from "./helpers/clinicPatientPrivacy";

const HOUR = 60 * 60 * 1000;
const CAP = 100;

/** How long each kind of item should wait at most (the desk shows it overdue after). */
const TARGET_HOURS: Record<string, number> = {
  safety: 0.25,
  care: 24,
  visit_problem: 48,
  physio_report: 48,
  refund: 72,
  bank_transfer: 24,
  access: 72,
  inquiry: 48,
  agreement: 72,
  licence: 24,
  review: 72,
  data_request: 24 * 7,
  incident: 24,
};

const KIND_LABELS: Record<string, string> = {
  safety: "Home-visit safety",
  care: "Care queue",
  visit_problem: "Visit problem",
  physio_report: "Report about a physio",
  refund: "Refund to decide",
  bank_transfer: "Bank transfer to confirm",
  access: "Rehabify Access application",
  inquiry: "Inquiry to answer",
  agreement: "Agreement to countersign",
  licence: "Licence renewal",
  review: "Review to check",
  data_request: "Data request",
  incident: "Incident",
};

type DeskItem = { kind: string; refId: string; title: string; detail: string; createdAt: number; link: string };

const nameOf = (u: Doc<"users"> | null, fallback = "Someone") => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || fallback : fallback);

async function collect(ctx: QueryCtx): Promise<DeskItem[]> {
  const items: DeskItem[] = [];
  const person = async (id: Id<"users"> | undefined) => (id ? await ctx.db.get(id) : null);

  for (const a of await ctx.db.query("safetyAlerts").withIndex("by_status", (q) => q.eq("status", "open")).take(CAP)) {
    items.push({ kind: "safety", refId: a._id, title: `${a.kind === "panic" ? "Help button pressed" : "Visit overdue"}: ${nameOf(await person(a.physiotherapistId), "a physio")}`, detail: "", createdAt: a._creationTime, link: "/dashboard/admin/safety" });
  }
  // A clinic's own patients by their ID only (helpers/clinicPatientPrivacy.ts). Visit problems and
  // Rehabify Access below come from the patient themselves, so they keep the name.
  const privacy = adminPatientPrivacy(ctx);
  for (const s of await ctx.db.query("careSignals").withIndex("by_status", (q) => q.eq("status", "open")).take(CAP)) {
    const patient = s.patientId ? await person(s.patientId) : null;
    const hidden = patient ? await privacy.of(patient) : null;
    const who = patient ? await privacy.name(patient, "A patient") : s.guestName ?? "A guest";
    const detail = patient && hidden ? scrubText(s.detail, patient, hidden) : s.detail;
    items.push({ kind: "care", refId: s._id, title: `${who}: ${String(s.kind).replace(/_/g, " ")}`, detail: detail.slice(0, 160), createdAt: s.createdAt, link: "/dashboard/admin/care-queue" });
  }
  for (const c of await ctx.db.query("sessionConcerns").withIndex("by_status", (q) => q.eq("status", "open")).take(CAP)) {
    items.push({ kind: "visit_problem", refId: c._id, title: `${nameOf(await person(c.patientId), "A patient")} reported a problem with a visit`, detail: c.message.slice(0, 160), createdAt: c.createdAt, link: "/dashboard/admin/desk#visit-problems" });
  }
  for (const status of ["pending", "under_review"] as const) {
    for (const r of await ctx.db.query("physiotherapistReports").withIndex("by_status", (q) => q.eq("status", status)).take(CAP)) {
      items.push({ kind: "physio_report", refId: r._id, title: `Report about ${nameOf(await person(r.physiotherapistId), "a physio")} (${r.severity})`, detail: r.description.slice(0, 160), createdAt: r.createdAt, link: "/dashboard/admin/marketplace-reports" });
    }
  }
  for (const r of await ctx.db.query("refundRequests").withIndex("by_status", (q) => q.eq("status", "pending")).take(CAP)) {
    items.push({ kind: "refund", refId: r._id, title: `Refund of ₦${(r.amountKobo / 100).toLocaleString("en-NG")}`, detail: r.reasonText.slice(0, 160), createdAt: r._creationTime, link: "/dashboard/admin/refunds" });
  }
  for (const status of ["submitted", "under_review"] as const) {
    for (const a of await ctx.db.query("assistedCareApplications").withIndex("by_status", (q) => q.eq("status", status)).take(CAP)) {
      items.push({ kind: "access", refId: a._id, title: `Rehabify Access: ${nameOf(await person(a.patientId), "a patient")}`, detail: a.clinicalNeed.slice(0, 160), createdAt: a._creationTime, link: "/dashboard/admin/rehabify-access" });
    }
  }
  for (const i of await ctx.db.query("partnershipInquiries").withIndex("by_status", (q) => q.eq("status", "new")).take(CAP)) {
    items.push({ kind: "inquiry", refId: i._id, title: `${i.kind === "demo" ? "Demo request" : "Inquiry"}: ${i.name}, ${i.organization}`, detail: i.message.slice(0, 160), createdAt: i._creationTime, link: "/dashboard/admin/partnerships" });
  }
  for (const s of await ctx.db.query("agreementSignatures").withIndex("by_status", (q) => q.eq("status", "awaiting_countersign")).take(CAP)) {
    items.push({ kind: "agreement", refId: s._id, title: `Countersign ${s.agreementId.replace(/[-_]/g, " ")}: ${s.signatureName}`, detail: "", createdAt: s.signedAt, link: "/dashboard/admin/agreements" });
  }
  for (const r of await ctx.db.query("licenceRenewals").withIndex("by_status", (q) => q.eq("status", "pending")).take(CAP)) {
    items.push({ kind: "licence", refId: r._id, title: `Licence renewal: ${nameOf(await person(r.userId), "a physio")}`, detail: `Valid to ${r.expiryDate}`, createdAt: r.submittedAt, link: "/dashboard/admin/licences" });
  }
  for (const status of ["pending", "hidden"] as const) {
    for (const r of await ctx.db.query("marketplaceReviews").withIndex("by_status", (q) => q.eq("status", status)).take(CAP)) {
      items.push({ kind: "review", refId: r._id, title: `${status === "pending" ? "Review to check" : "Review hidden by reports"} (${r.overallRating}★)`, detail: r.reviewText.slice(0, 160), createdAt: r.createdAt, link: "/dashboard/admin/reviews" });
    }
  }
  for (const status of ["open", "investigating"] as const) {
    for (const r of await ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", status)).take(CAP)) {
      items.push({ kind: "incident", refId: r._id, title: `${r.kind === "data_breach" ? "Data breach" : r.kind === "clinical" ? "Clinical incident" : "Incident"} (${r.severity}): ${r.title}`, detail: r.description.slice(0, 160), createdAt: r.awareAt, link: "/dashboard/admin/incidents" });
    }
  }
  for (const r of await ctx.db.query("dataRequests").withIndex("by_status", (q) => q.eq("status", "open")).take(CAP)) {
    items.push({ kind: "data_request", refId: r._id, title: `Data request (${r.kind}): ${r.name}`, detail: r.details.slice(0, 160), createdAt: r.receivedAt, link: "/dashboard/admin/data-requests" });
  }
  // Bank transfers: bookings waiting for an admin to confirm the money arrived
  for (const b of await ctx.db.query("marketplaceBookings").withIndex("by_payment_status", (q) => q.eq("paymentStatus", "pending")).order("desc").take(CAP)) {
    if (!b.physiotherapistId || b.bookingStatus === "cancelled") continue;
    items.push({ kind: "bank_transfer", refId: b._id, title: `Bank transfer to confirm: ${nameOf(await person(b.patientId), "a patient")}`, detail: "", createdAt: b._creationTime, link: "/dashboard/admin/bank-transfers" });
  }
  return items;
}

/** Everything waiting, oldest first, with who's on it, by when, and whether it's overdue. */
export const getDesk = query({
  args: {},
  handler: async (ctx) => {
    const { user: me } = await requireAdmin(ctx, "supportDesk:getDesk");
    const items = await collect(ctx);
    const now = Date.now();
    const admins = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "admin")).take(50);
    const adminName = new Map(admins.map((a) => [a._id as string, nameOf(a, "Admin")]));
    const rows = [];
    for (const item of items) {
      const assignment = await ctx.db.query("deskAssignments").withIndex("by_ref", (q) => q.eq("kind", item.kind).eq("refId", item.refId)).first();
      const dueAt = assignment?.dueAt ?? item.createdAt + (TARGET_HOURS[item.kind] ?? 48) * HOUR;
      rows.push({
        ...item,
        kindLabel: KIND_LABELS[item.kind] ?? item.kind,
        assigneeId: assignment?.assigneeId ?? null,
        assigneeName: assignment?.assigneeId ? adminName.get(assignment.assigneeId) ?? "Admin" : null,
        mine: assignment?.assigneeId === me._id,
        note: assignment?.note ?? null,
        dueAt,
        overdue: dueAt < now,
      });
    }
    rows.sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueAt - b.dueAt);
    return {
      me: me._id,
      admins: admins.map((a) => ({ id: a._id, name: adminName.get(a._id) ?? "Admin" })),
      items: rows,
    };
  },
});

/** Take an item, give it to someone, set when it's due, or leave a note. */
export const assign = mutation({
  args: {
    kind: v.string(),
    refId: v.string(),
    assigneeId: v.optional(v.union(v.id("users"), v.null())),
    dueAt: v.optional(v.union(v.number(), v.null())),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: me } = await requireAdmin(ctx, "supportDesk:assign");
    if (!(args.kind in KIND_LABELS)) throw new ConvexError("Unknown kind of item.");
    if (args.assigneeId) {
      const assignee = await ctx.db.get(args.assigneeId);
      if (!assignee || assignee.role !== "admin") throw new ConvexError("Choose an admin.");
    }
    if (typeof args.dueAt === "number" && !Number.isFinite(args.dueAt)) throw new ConvexError("Pick a valid time.");
    const existing = await ctx.db.query("deskAssignments").withIndex("by_ref", (q) => q.eq("kind", args.kind).eq("refId", args.refId)).first();
    const patch = {
      ...(args.assigneeId !== undefined ? { assigneeId: args.assigneeId ?? undefined } : {}),
      ...(args.dueAt !== undefined ? { dueAt: args.dueAt ?? undefined } : {}),
      ...(args.note !== undefined ? { note: args.note.trim().slice(0, 500) || undefined } : {}),
      updatedAt: Date.now(),
      updatedBy: me._id,
    };
    if (existing) await ctx.db.patch(existing._id, patch);
    else await ctx.db.insert("deskAssignments", { kind: args.kind, refId: args.refId, ...patch });
    if (args.assigneeId && args.assigneeId !== me._id) {
      await insertNotification(ctx, {
        userId: args.assigneeId,
        type: "system_alert",
        priority: "medium",
        status: "pending",
        createdAt: Date.now(),
        payload: {
          title: `${nameOf(me, "An admin")} gave you an item on the support desk`,
          body: KIND_LABELS[args.kind] ?? "Support desk",
          link: "/dashboard/admin/desk",
          data: { actionUrl: "/dashboard/admin/desk" },
        },
      });
    }
    return { success: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Visit problems (sessionConcerns)
// ─────────────────────────────────────────────────────────────────────────────

export const listVisitProblems = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "supportDesk:listVisitProblems");
    const open = await ctx.db.query("sessionConcerns").withIndex("by_status", (q) => q.eq("status", "open")).take(CAP);
    const resolved = await ctx.db.query("sessionConcerns").withIndex("by_status", (q) => q.eq("status", "resolved")).order("desc").take(20);
    const rows = [];
    for (const c of [...open, ...resolved]) {
      const [patient, physio, appointment] = await Promise.all([
        ctx.db.get(c.patientId),
        c.physiotherapistId ? ctx.db.get(c.physiotherapistId) : null,
        ctx.db.get(c.appointmentId),
      ]);
      const payouts = (await ctx.db.query("payouts").withIndex("by_appointment", (q) => q.eq("appointmentId", c.appointmentId)).take(10)).filter(
        (p) => p.type === "physiotherapist_earning"
      );
      rows.push({
        _id: c._id,
        status: c.status,
        message: c.message,
        patientId: c.patientId,
        patientName: nameOf(patient, "Patient"),
        physioName: nameOf(physio, "Physio"),
        visitAt: appointment?.startTime ?? null,
        createdAt: c.createdAt,
        resolution: c.resolution ?? null,
        resolvedAt: c.resolvedAt ?? null,
        payouts: payouts.map((p) => ({ status: p.status, amountKobo: p.amount, held: p.heldAt !== undefined })),
      });
    }
    return rows;
  },
});

/**
 * Close a visit problem. "release": the physio is paid as normal (the held payout goes back into
 * the Friday runs). "keep_held": the payout stays on hold while a refund is handled on the
 * Payouts and Refunds pages. Both tell the patient it was looked at.
 */
export const resolveVisitProblem = mutation({
  args: { concernId: v.id("sessionConcerns"), outcome: v.union(v.literal("release"), v.literal("keep_held")), note: v.string() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "supportDesk:resolveVisitProblem");
    const concern = await ctx.db.get(args.concernId);
    if (!concern || concern.status !== "open") throw new ConvexError("This report is already closed.");
    const note = args.note.trim().slice(0, 500);
    if (note.length < 3) throw new ConvexError("Write what was decided (the patient sees a short version).");
    const now = Date.now();
    await ctx.db.patch(concern._id, { status: "resolved", resolution: `${args.outcome === "release" ? "Released" : "Payout kept on hold"}: ${note}`, resolvedAt: now, resolvedBy: admin._id });
    if (args.outcome === "release") {
      const payouts = await ctx.db.query("payouts").withIndex("by_appointment", (q) => q.eq("appointmentId", concern.appointmentId)).take(10);
      for (const p of payouts) {
        if (p.status === "pending" && p.heldSource === "patient_concern") {
          await ctx.db.patch(p._id, { heldAt: undefined, heldReason: undefined, heldBy: undefined, heldSource: undefined, releasedAt: now, releasedBy: admin._id, updatedAt: now });
        }
      }
    }
    await insertNotification(ctx, {
      userId: concern.patientId,
      type: "system_alert",
      priority: "medium",
      status: "pending",
      createdAt: now,
      payload: {
        title: "We looked into the problem you reported",
        body: note.slice(0, 200),
        link: "/dashboard/patient/appointments",
        data: { actionUrl: "/dashboard/patient/appointments" },
      },
    });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.outcome === "release" ? "visit_problem_resolved_released" : "visit_problem_resolved_held",
      targetEntityType: "sessionConcern",
      targetEntityId: concern._id,
      details: { note },
      timestamp: now,
    });
    return { success: true };
  },
});
