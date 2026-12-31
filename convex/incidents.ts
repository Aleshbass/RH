/**
 * The incident register (owner, 4 Dec 2026: no breach procedure in the product and no clinical
 * incident reporting).
 * - Physios (and clinic teams) report clinical incidents: a fall, a bad reaction, a near miss.
 * - Admins log personal-data breaches and security incidents. A breach shows the NDPA clock:
 *   the regulator (NDPC) within 72 hours of becoming aware, the people affected without delay
 *   when the risk to them is high; marking each as done records when.
 * - Each incident keeps a running list of actions and is closed with the outcome. Admins are
 *   alerted to every new one; open ones are on the support desk.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./helpers/spaceServer";
import type { Id } from "./_generated/dataModel";
import { currentUser } from "./helpers/careAccess";
import { requireAdmin } from "./helpers/partnerAccess";
import { notifyAllAdmins } from "./helpers/adminAlerts";

const HOUR = 60 * 60 * 1000;
const severityValidator = v.union(v.literal("low"), v.literal("medium"), v.literal("high"), v.literal("critical"));
const REPORTERS = new Set(["physiotherapist", "clinic_owner", "clinic_staff", "admin"]);

/** A clinician (or clinic team) reports a clinical incident. */
export const reportClinical = mutation({
  args: {
    title: v.string(),
    description: v.string(),
    severity: severityValidator,
    occurredAt: v.optional(v.number()),
    appointmentId: v.optional(v.id("appointments")),
  },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || !REPORTERS.has(user.role ?? "")) throw new ConvexError("Only clinicians and clinic teams report clinical incidents here.");
    const title = args.title.trim().slice(0, 140);
    const description = args.description.trim().slice(0, 5000);
    if (title.length < 3 || description.length < 10) throw new ConvexError("Give it a short title and say what happened.");
    if (args.occurredAt !== undefined && (!Number.isFinite(args.occurredAt) || args.occurredAt > Date.now() + HOUR)) throw new ConvexError("Check when it happened.");
    // The patient comes from the visit, and only a visit the reporter (or their clinic) had
    let patientId: Id<"users"> | undefined;
    if (args.appointmentId) {
      const a = await ctx.db.get(args.appointmentId);
      const ours = a && (a.physiotherapistId === user._id || (user.role !== "physiotherapist" && !!user.clinicId && a.clinicId === user.clinicId));
      if (!a || !ours) throw new ConvexError("That visit isn't one of yours.");
      patientId = a.patientId;
    }
    const id = await ctx.db.insert("incidents", {
      kind: "clinical",
      title,
      description,
      severity: args.severity,
      status: "open",
      occurredAt: args.occurredAt,
      awareAt: Date.now(),
      reportedBy: user._id,
      reporterRole: user.role ?? "unknown",
      patientId,
      physiotherapistId: user.role === "physiotherapist" ? user._id : undefined,
      appointmentId: args.appointmentId,
    });
    await notifyAllAdmins(ctx, {
      title: `Clinical incident reported (${args.severity}): ${title}`,
      body: `${`${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "A clinician"} reported it.`,
      link: "/dashboard/admin/incidents",
      priority: args.severity === "high" || args.severity === "critical" ? "high" : "medium",
    });
    return { id };
  },
});

/** The reporter's visits in the last 30 days, to link a report to one. */
export const myRecentVisits = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || !REPORTERS.has(user.role ?? "")) return [];
    const now = Date.now();
    const from = now - 30 * 24 * HOUR;
    const clinicId = user.clinicId;
    const visits =
      user.role === "physiotherapist"
        ? await ctx.db.query("appointments").withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", user._id).gte("startTime", from).lte("startTime", now + HOUR)).order("desc").take(80)
        : clinicId
          ? await ctx.db.query("appointments").withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinicId).gte("startTime", from).lte("startTime", now + HOUR)).order("desc").take(80)
          : [];
    const rows = [];
    for (const a of visits) {
      const p = a.patientId ? await ctx.db.get(a.patientId) : null;
      rows.push({ _id: a._id, startTime: a.startTime, patient: p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || "Patient" : "Patient" });
    }
    return rows;
  },
});

/** What the reporter can see of their own reports. */
export const myReports = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const rows = await ctx.db.query("incidents").withIndex("by_reporter", (q) => q.eq("reportedBy", user._id)).order("desc").take(50);
    return rows.map((r) => ({ _id: r._id, title: r.title, severity: r.severity, status: r.status, awareAt: r.awareAt, outcome: r.outcome ?? null }));
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Incidents
// ─────────────────────────────────────────────────────────────────────────────

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "incidents:list");
    const open = [
      ...(await ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", "open")).take(200)),
      ...(await ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", "investigating")).take(200)),
    ];
    const closed = await ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", "closed")).order("desc").take(30);
    const now = Date.now();
    const name = async (id: Id<"users"> | undefined) => {
      if (!id) return null;
      const u = await ctx.db.get(id);
      return u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Someone" : "Deleted user";
    };
    const rows = [];
    for (const r of [...open, ...closed]) {
      const breach = r.kind === "data_breach";
      rows.push({
        ...r,
        reporterName: await name(r.reportedBy),
        patientName: await name(r.patientId),
        actionsView: await Promise.all((r.actions ?? []).map(async (a) => ({ at: a.at, by: (await name(a.by)) ?? "Admin", text: a.text }))),
        // The NDPA 72 hours to tell the regulator, for a breach not yet reported
        regulatorDueAt: breach ? r.awareAt + 72 * HOUR : null,
        regulatorOverdue: breach && !r.regulatorNotifiedAt && r.status !== "closed" && now > r.awareAt + 72 * HOUR,
      });
    }
    return rows;
  },
});

export const logIncident = mutation({
  args: {
    kind: v.union(v.literal("data_breach"), v.literal("clinical"), v.literal("security"), v.literal("other")),
    title: v.string(),
    description: v.string(),
    severity: severityValidator,
    awareAt: v.optional(v.number()),
    occurredAt: v.optional(v.number()),
    peopleAffected: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "incidents:logIncident");
    const title = args.title.trim().slice(0, 140);
    if (title.length < 3) throw new ConvexError("Give it a short title.");
    const awareAt = args.awareAt && Number.isFinite(args.awareAt) && args.awareAt <= Date.now() + HOUR ? args.awareAt : Date.now();
    const id = await ctx.db.insert("incidents", {
      kind: args.kind,
      title,
      description: args.description.trim().slice(0, 5000),
      severity: args.severity,
      status: "open",
      awareAt,
      occurredAt: args.occurredAt,
      reportedBy: admin._id,
      reporterRole: "admin",
      peopleAffected: args.peopleAffected,
    });
    await notifyAllAdmins(ctx, {
      title: `${args.kind === "data_breach" ? "Data breach" : "Incident"} logged (${args.severity}): ${title}`,
      body: args.kind === "data_breach" ? "The regulator must be told within 72 hours of becoming aware." : "See the incident register.",
      link: "/dashboard/admin/incidents",
      priority: "high",
    });
    return { id };
  },
});

export const updateIncident = mutation({
  args: {
    id: v.id("incidents"),
    status: v.optional(v.union(v.literal("open"), v.literal("investigating"), v.literal("closed"))),
    action: v.optional(v.string()),
    regulatorNotified: v.optional(v.boolean()),
    peopleNotified: v.optional(v.boolean()),
    outcome: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "incidents:updateIncident");
    const r = await ctx.db.get(args.id);
    if (!r) throw new ConvexError("Incident not found.");
    const now = Date.now();
    const patch: Record<string, unknown> = {};
    if (args.action?.trim()) patch.actions = [...(r.actions ?? []), { at: now, by: admin._id, text: args.action.trim().slice(0, 1000) }];
    if (args.regulatorNotified !== undefined) patch.regulatorNotifiedAt = args.regulatorNotified ? now : undefined;
    if (args.peopleNotified !== undefined) patch.peopleNotifiedAt = args.peopleNotified ? now : undefined;
    if (args.status) {
      if (args.status === "closed") {
        const outcome = args.outcome?.trim() ?? "";
        if (outcome.length < 3) throw new ConvexError("Write the outcome to close it.");
        patch.outcome = outcome.slice(0, 2000);
        patch.closedAt = now;
        patch.closedBy = admin._id;
      }
      patch.status = args.status;
    }
    await ctx.db.patch(r._id, patch);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "incident_updated",
      targetEntityType: "incident",
      targetEntityId: r._id,
      details: { status: args.status, regulatorNotified: args.regulatorNotified, peopleNotified: args.peopleNotified },
      timestamp: now,
    });
    return { success: true };
  },
});
