/**
 * Rehabify Care cases (P9): response times by organisation and priority, who is told about a new
 * case, and the billable events an HMO is charged for (P11). Shared by the guided check
 * (careSession.ts), follow-ups (careFollowUps.ts) and the clinician console (careClinician.ts).
 *
 * Alerts never carry names, answers or phone numbers: they can show on a lock screen.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { notifyAllAdmins } from "./adminAlerts";
import { insertNotification } from "./pushNotify";
import { allocateRehabifyId } from "./rehabifyIds";
import { logCareAudit } from "./careOrg";

type Ctx = QueryCtx | MutationCtx;
type Priority = Doc<"careCases">["priority"];

const HOUR = 60 * 60 * 1000;

/** Rehabify's default hours to first contact; an organisation can set its own (organisations.slaHours). */
export const DEFAULT_SLA_HOURS: Record<Priority, number> = { urgent: 1, high: 8, normal: 24, low: 48 };

export function slaHoursFor(org: Doc<"organisations"> | null | undefined, priority: Priority): number {
  const own = org?.slaHours?.[priority];
  return typeof own === "number" && own > 0 && own <= 24 * 14 ? own : DEFAULT_SLA_HOURS[priority];
}

export function slaDueAtFor(org: Doc<"organisations"> | null | undefined, priority: Priority, now: number): number {
  return now + slaHoursFor(org, priority) * HOUR;
}

/** The active Care clinicians who should hear about cases (demo clinicians for demo cases). */
export async function careClinicianIds(ctx: Ctx, isDemo: boolean): Promise<Id<"users">[]> {
  const rows = await ctx.db.query("careClinicians").collect();
  const out: Id<"users">[] = [];
  for (const row of rows) {
    if (!row.active) continue;
    const user = await ctx.db.get(row.userId);
    if (user && (user.isDemo === true) === isDemo) out.push(user._id);
  }
  return out;
}

/** Tells admins (real cases only) and Care clinicians about a new or newly urgent case. */
export async function alertNewCase(ctx: MutationCtx, c: { caseRef: string; urgent: boolean; isDemo: boolean; why: string }) {
  const title = c.urgent ? "Urgent Rehabify Care case" : "New Rehabify Care case";
  const body = c.urgent ? `${c.caseRef}: a member needs urgent help. Open the case and call them now.` : `${c.caseRef}: ${c.why}`;
  if (!c.isDemo) {
    await notifyAllAdmins(ctx, { title, body, link: "/dashboard/admin/care-cases", priority: c.urgent ? "urgent" : "high" });
  }
  const now = Date.now();
  for (const userId of await careClinicianIds(ctx, c.isDemo)) {
    await insertNotification(ctx, {
      userId,
      type: "system_alert",
      priority: c.urgent ? "urgent" : "high",
      status: "pending",
      payload: { title, body, link: "/dashboard/physiotherapist/care-cases", data: { actionUrl: "/dashboard/physiotherapist/care-cases" } },
      createdAt: now,
    });
  }
}

/** One billable event per session and kind (P11). Kept out of payouts and clinic fees. */
export async function recordBillable(
  ctx: MutationCtx,
  e: { orgId?: Id<"organisations">; kind: Doc<"careBillableEvents">["kind"]; sessionId?: Id<"careSessions">; patientId?: Id<"users">; caseRef?: string; isDemo: boolean },
  now: number
) {
  if (!e.orgId) return;
  if (e.sessionId) {
    const sessionId = e.sessionId;
    const existing = await ctx.db.query("careBillableEvents").withIndex("by_session_kind", (q) => q.eq("sessionId", sessionId).eq("kind", e.kind)).first();
    if (existing && e.kind !== "clinician_case_opened") return;
  }
  const patient = e.patientId ? await ctx.db.get(e.patientId) : null;
  await ctx.db.insert("careBillableEvents", {
    orgId: e.orgId,
    kind: e.kind,
    patientRhId: patient?.patientNumber ?? undefined,
    caseRef: e.caseRef,
    sessionId: e.sessionId,
    isDemo: e.isDemo,
    at: now,
  });
}

/**
 * Opens a case outside the guided check: a follow-up rule, two missed check-ins, or "Talk to a
 * clinician" from a plan. One open case per plan: a second trigger updates it instead.
 */
export async function openFollowUpCase(
  ctx: MutationCtx,
  opts: {
    plan: Doc<"carePlans">;
    trigger: "followup_rule" | "member_request" | "urgent";
    priority: Priority;
    reasonCodes: string[];
    ruleIds?: string[];
    summary: Record<string, unknown>;
    why: string;
    now: number;
  }
): Promise<{ caseId: Id<"careCases">; caseRef: string }> {
  const { plan, now } = opts;
  const org = plan.orgId ? await ctx.db.get(plan.orgId) : null;
  const urgent = opts.priority === "urgent";
  const open = (await ctx.db.query("careCases").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect()).find(
    (c) => c.status !== "resolved" && c.status !== "cancelled"
  );
  const summary = { reasonCodes: opts.reasonCodes, ruleIds: opts.ruleIds ?? [], ...opts.summary };
  if (open) {
    const rank = { urgent: 4, high: 3, normal: 2, low: 1 } as const;
    const priority = rank[opts.priority] > rank[open.priority] ? opts.priority : open.priority;
    await ctx.db.patch(open._id, {
      priority,
      trigger: urgent ? "urgent" : open.trigger,
      mode: urgent ? "urgent_medical" : open.mode,
      summary: { ...(open.summary ?? {}), followUp: summary },
      slaDueAt: Math.min(open.slaDueAt ?? Infinity, slaDueAtFor(org, priority, now)),
      updatedAt: now,
    });
    if (urgent && open.priority !== "urgent") await alertNewCase(ctx, { caseRef: open.caseRef, urgent: true, isDemo: open.isDemo, why: opts.why });
    return { caseId: open._id, caseRef: open.caseRef };
  }
  const caseRef = await allocateRehabifyId(ctx, "case");
  const isDemo = plan.isDemo === true;
  const caseId = await ctx.db.insert("careCases", {
    caseRef,
    sessionId: plan.sessionId,
    orgId: plan.orgId,
    patientId: plan.patientId,
    trigger: opts.trigger,
    mode: urgent ? "urgent_medical" : "video",
    priority: opts.priority,
    status: "open",
    summary,
    slaDueAt: slaDueAtFor(org, opts.priority, now),
    planId: plan._id,
    isDemo,
    createdAt: now,
    updatedAt: now,
  });
  await recordBillable(ctx, { orgId: plan.orgId, kind: "clinician_case_opened", sessionId: plan.sessionId, patientId: plan.patientId, caseRef, isDemo }, now);
  await logCareAudit(ctx, { actorKind: "system", orgId: plan.orgId, action: "care_case_opened", entity: "careCase", entityId: caseRef, metadata: { trigger: opts.trigger, reasonCodes: opts.reasonCodes } }, now);
  await alertNewCase(ctx, { caseRef, urgent, isDemo, why: opts.why });
  return { caseId, caseRef };
}
