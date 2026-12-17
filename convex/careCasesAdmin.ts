/**
 * Admin › Care cases (Rehabify Care, build prompt P7): the clinician cases members' checks open
 * (urgent outcomes, clinician outcomes, "Talk to a clinician", "I need urgent help"), so the alerts
 * admins get lead somewhere and someone can call the member. The full clinician console (accept,
 * assign, schedule, prefill the SOAP note) is build prompt P9.
 *
 * Opening a case shows the member's number and the handover (health answers), so it's a mutation
 * that writes a careAuditLogs row for every view (invariant 7).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { logCareAudit } from "./helpers/careOrg";

const OPEN_STATUSES = ["open", "accepted", "contacted", "scheduled"] as const;
const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 } as const;

/** The case list: no names, numbers or answers, just what's needed to triage. */
export const adminListCases = query({
  args: { view: v.union(v.literal("open"), v.literal("closed")), includeDemo: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "careCasesAdmin:adminListCases");
    const statuses: Doc<"careCases">["status"][] = args.view === "open" ? [...OPEN_STATUSES] : ["resolved", "cancelled"];
    const rows: Doc<"careCases">[] = [];
    for (const status of statuses) {
      rows.push(...(await ctx.db.query("careCases").withIndex("by_status_sla", (q) => q.eq("status", status)).take(200)));
    }
    const shown = rows.filter((c) => args.includeDemo || !c.isDemo);
    shown.sort((a, b) =>
      args.view === "open"
        ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.slaDueAt ?? Infinity) - (b.slaDueAt ?? Infinity)
        : b.updatedAt - a.updatedAt
    );
    const orgs = new Map<string, Doc<"organisations"> | null>();
    const out = [];
    for (const c of shown.slice(0, 200)) {
      const key = c.orgId ?? "";
      if (c.orgId && !orgs.has(key)) orgs.set(key, await ctx.db.get(c.orgId));
      const org = c.orgId ? orgs.get(key) : null;
      out.push({
        caseRef: c.caseRef,
        org: org ? { name: org.name, orgNumber: org.orgNumber } : null,
        trigger: c.trigger,
        priority: c.priority,
        mode: c.mode,
        status: c.status,
        slaDueAt: c.slaDueAt ?? null,
        createdAt: c.createdAt,
        isDemo: c.isDemo,
      });
    }
    return out;
  },
});

/** One case, with the member's number and the structured handover. Every view is audit-logged. */
export const adminOpenCase = mutation({
  args: { caseRef: v.string() },
  handler: async (ctx, { caseRef }) => {
    const admin = (await requireAdmin(ctx, "careCasesAdmin:adminOpenCase")).user;
    const c = await ctx.db.query("careCases").withIndex("by_case_ref", (q) => q.eq("caseRef", caseRef)).first();
    if (!c) throw new ConvexError("Case not found.");
    const org = c.orgId ? await ctx.db.get(c.orgId) : null;
    const patient = c.patientId ? await ctx.db.get(c.patientId) : null;
    const session = c.sessionId ? await ctx.db.get(c.sessionId) : null;
    const enrolee = session?.enroleeId ? await ctx.db.get(session.enroleeId) : null;
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", orgId: c.orgId, action: "case_viewed", entity: "careCase", entityId: c._id }, Date.now());
    return {
      caseRef: c.caseRef,
      status: c.status,
      priority: c.priority,
      trigger: c.trigger,
      mode: c.mode,
      isDemo: c.isDemo,
      slaDueAt: c.slaDueAt ?? null,
      createdAt: c.createdAt,
      org: org ? { name: org.name, orgNumber: org.orgNumber, emergencyNumber: org.emergencyNumber ?? null } : null,
      patientNumber: patient?.patientNumber ?? null,
      enroleeRef: enrolee?.enroleeRef ?? null,
      phone: c.contactPhoneE164 ?? enrolee?.phoneE164 ?? patient?.phoneNumber ?? null,
      contactPreference: c.contactPreference ?? null,
      summary: (c.summary ?? null) as {
        subjective?: string[];
        objective?: string[];
        assessment?: string[];
        plan?: string[];
        reasonCodes?: string[];
        pathway?: { id: string; version: string };
      } | null,
      disposition: c.disposition ?? null,
    };
  },
});

/** Mark a case contacted, or close it with what happened. */
export const adminUpdateCase = mutation({
  args: {
    caseRef: v.string(),
    status: v.union(v.literal("contacted"), v.literal("resolved"), v.literal("cancelled")),
    disposition: v.optional(v.union(v.literal("resolved"), v.literal("sent_to_autonomous_plan"), v.literal("referred"), v.literal("unable_to_contact"))),
  },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careCasesAdmin:adminUpdateCase")).user;
    const c = await ctx.db.query("careCases").withIndex("by_case_ref", (q) => q.eq("caseRef", args.caseRef)).first();
    if (!c) throw new ConvexError("Case not found.");
    if (c.status === "resolved" || c.status === "cancelled") throw new ConvexError("This case is already closed.");
    if (args.status === "resolved" && !args.disposition) throw new ConvexError("Choose what happened.");
    const now = Date.now();
    await ctx.db.patch(c._id, {
      status: args.status,
      disposition: args.status === "resolved" ? args.disposition : c.disposition,
      resolvedAt: args.status === "contacted" ? c.resolvedAt : now,
      assignedClinicianId: c.assignedClinicianId ?? admin._id,
      updatedAt: now,
    });
    await logCareAudit(
      ctx,
      { actorUserId: admin._id, actorKind: "admin", orgId: c.orgId, action: `case_${args.status}`, entity: "careCase", entityId: c._id, metadata: { disposition: args.disposition } },
      now
    );
    return { ok: true };
  },
});
