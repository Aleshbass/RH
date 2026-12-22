/**
 * The Rehabify Care clinician console (build prompt P9), in the physio workspace
 * (/dashboard/physiotherapist/care-cases) for physios an admin made Care clinicians.
 *
 * - The queue: open cases, urgent first, then by response deadline, with who has them. Demo
 *   clinicians (Admin › Demo) see demo cases and the cases of test organisations; everyone else
 *   sees real cases only.
 * - A case shows the structured handover (S/O/A/P), the answers already collected (members never
 *   repeat them), the reasons and rules, the pathway version, the timeline, the plan if there is
 *   one, and notes. Opening it writes an audit row, because it shows health answers and a number.
 * - Actions: accept, mark contacted, schedule, add a note, resolve with a disposition, or release
 *   to a self-guided plan.
 * - Every 10 minutes, a case still unaccepted past its deadline alerts the admins once.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { appendCareEvent, logCareAudit, requireCareClinician } from "./helpers/careOrg";
import { loadSessionState } from "./helpers/careSessionState";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { assertServerCaller } from "./helpers/serverSecret";
import { getMemberSessionFromToken } from "./helpers/careOrg";
import { createCarePlan } from "./carePlans";
import { raiseCareSignal } from "./helpers/careSignals";
import { buildClinicianSummary, selectCarePlan, type PathwayNode } from "../lib/care/engine";

type Ctx = QueryCtx | MutationCtx;

const OPEN_STATUSES = ["open", "accepted", "contacted", "scheduled"] as const;
const PRIORITY_RANK = { urgent: 0, high: 1, normal: 2, low: 3 } as const;
const DISPOSITIONS = ["resolved", "sent_to_autonomous_plan", "referred", "unable_to_contact"] as const;

async function visibleTo(ctx: Ctx, user: Doc<"users">, c: Doc<"careCases">): Promise<boolean> {
  if (c.isDemo) return user.isDemo === true;
  if (user.isDemo !== true) return true;
  // A demo clinician also works a test organisation's cases (organisations.isTest)
  const org = c.orgId ? await ctx.db.get(c.orgId) : null;
  return org?.isTest === true;
}

async function caseOrThrow(ctx: Ctx, user: Doc<"users">, caseRef: string) {
  const c = await ctx.db.query("careCases").withIndex("by_case_ref", (q) => q.eq("caseRef", caseRef)).first();
  if (!c || !(await visibleTo(ctx, user, c))) throw new ConvexError("Case not found.");
  if (c.assignedClinicianId && c.assignedClinicianId !== user._id && c.status !== "open") {
    throw new ConvexError("Another clinician has this case.");
  }
  return c;
}

const firstName = (u: Doc<"users"> | null) => (u?.firstName ? `${u.firstName}${u.lastName ? ` ${u.lastName[0]}.` : ""}` : "A clinician");

/** Am I a Care clinician? (the workspace shows the menu item only then) */
export const amCareClinician = query({
  args: {},
  handler: async (ctx) => {
    try {
      await requireCareClinician(ctx);
      return true;
    } catch {
      return false;
    }
  },
});

export const queue = query({
  args: { view: v.union(v.literal("open"), v.literal("mine"), v.literal("closed")) },
  handler: async (ctx, args) => {
    const user = await requireCareClinician(ctx);
    const statuses: Doc<"careCases">["status"][] = args.view === "closed" ? ["resolved", "cancelled"] : [...OPEN_STATUSES];
    const rows: Doc<"careCases">[] = [];
    for (const status of statuses) rows.push(...(await ctx.db.query("careCases").withIndex("by_status_sla", (q) => q.eq("status", status)).order(args.view === "closed" ? "desc" : "asc").take(150)));
    const out = [];
    const orgs = new Map<string, Doc<"organisations"> | null>();
    for (const c of rows) {
      if (!(await visibleTo(ctx, user, c))) continue;
      if (args.view === "mine" && c.assignedClinicianId !== user._id) continue;
      if (args.view === "open" && c.assignedClinicianId && c.assignedClinicianId !== user._id) {
        // Someone else's: still listed (so nobody calls twice), marked as theirs
      }
      const key = c.orgId ?? "";
      if (c.orgId && !orgs.has(key)) orgs.set(key, await ctx.db.get(c.orgId));
      const org = c.orgId ? orgs.get(key) : null;
      const assignee = c.assignedClinicianId ? await ctx.db.get(c.assignedClinicianId) : null;
      const summary = (c.summary ?? {}) as { reasonCodes?: string[] };
      out.push({
        caseRef: c.caseRef,
        priority: c.priority,
        status: c.status,
        trigger: c.trigger,
        mode: c.mode,
        reasonCodes: summary.reasonCodes ?? [],
        orgName: org?.name ?? (c.isDemo ? "Public demo" : "Rehabify"),
        slaDueAt: c.slaDueAt ?? null,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
        mine: c.assignedClinicianId === user._id,
        assignee: assignee ? firstName(assignee) : null,
        channel: c.contactPreference?.channel ?? null,
        bestTime: c.contactPreference?.bestTime ?? null,
        fromPlan: !!c.planId,
        isDemo: c.isDemo,
      });
    }
    out.sort((a, b) =>
      args.view === "closed" ? b.updatedAt - a.updatedAt : PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || (a.slaDueAt ?? Infinity) - (b.slaDueAt ?? Infinity)
    );
    return out.slice(0, 200);
  },
});

function answerLabel(node: PathwayNode, answer: unknown): string {
  if (node.kind === "multi_select" && Array.isArray(answer)) return answer.map((a) => node.options.find((o) => o.id === a)?.label ?? String(a)).join("; ");
  if (typeof answer === "string") return node.options.find((o) => o.id === answer)?.label ?? answer;
  if (typeof answer === "number") return node.kind === "scale" ? `${answer} / ${node.max ?? 10}` : String(answer);
  if (typeof answer === "boolean") return answer ? "Yes" : "No";
  return "";
}

const TIMELINE_LABELS: Record<string, string> = {
  consent_given: "Consented",
  verified: "Phone confirmed",
  engine_started: "Check started",
  decision: "Outcome",
  human_requested: "Asked for a person",
  urgent_shown: "Urgent screen shown",
  plan_created: "Self-guided plan made",
  checkin_sent: "Check-in sent",
  checkin_completed: "Check-in answered",
  checkin_missed: "Check-in missed",
  plan_completed: "Plan finished",
  whatsapp_opt_out: "Stopped WhatsApp messages",
  case_accepted: "Clinician accepted",
  case_contacted: "Clinician contacted the member",
  case_scheduled: "Appointment scheduled",
  case_resolved: "Case closed",
};

/** One case. A mutation, because every view is audit-logged (it shows health answers and a number). */
export const openCase = mutation({
  args: { caseRef: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCareClinician(ctx);
    const c = await ctx.db.query("careCases").withIndex("by_case_ref", (q) => q.eq("caseRef", args.caseRef)).first();
    if (!c || !(await visibleTo(ctx, user, c))) throw new ConvexError("Case not found.");
    const now = Date.now();
    const org = c.orgId ? await ctx.db.get(c.orgId) : null;
    const session = c.sessionId ? await ctx.db.get(c.sessionId) : null;
    const enrolee = session?.enroleeId ? await ctx.db.get(session.enroleeId) : null;
    const patient = c.patientId ? await ctx.db.get(c.patientId) : null;
    const loaded = session ? await loadSessionState(ctx, session) : null;
    const def = loaded?.def ?? null;
    const state = loaded?.state ?? null;
    const summary = def && state ? buildClinicianSummary(def, state) : null;
    const answers =
      def && state
        ? state.history
            .map((nodeId) => {
              const node = def.nodes.find((n) => n.id === nodeId);
              const answer = state.answers[nodeId];
              if (!node || answer === undefined || node.kind === "info" || node.kind === "consent") return null;
              return { nodeId, question: node.prompt, answer: answerLabel(node, answer) };
            })
            .filter((a): a is { nodeId: string; question: string; answer: string } => a !== null)
        : [];
    const plan = c.planId ? await ctx.db.get(c.planId) : session ? await ctx.db.query("carePlans").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first() : null;
    const checkIns = plan ? await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", plan._id)).collect() : [];
    const notes = await ctx.db.query("careCaseNotes").withIndex("by_case", (q) => q.eq("caseId", c._id)).collect();
    const noteAuthors = new Map<string, string>();
    for (const n of notes) if (n.authorId && !noteAuthors.has(n.authorId)) noteAuthors.set(n.authorId, firstName(await ctx.db.get(n.authorId)));
    const assignee = c.assignedClinicianId ? await ctx.db.get(c.assignedClinicianId) : null;
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: "case_viewed", entity: "careCase", entityId: c.caseRef }, now);
    const extra = (c.summary ?? {}) as { reasonCodes?: string[]; ruleIds?: string[]; followUp?: unknown };
    return {
      caseRef: c.caseRef,
      status: c.status,
      priority: c.priority,
      trigger: c.trigger,
      mode: c.mode,
      isDemo: c.isDemo,
      slaDueAt: c.slaDueAt ?? null,
      createdAt: c.createdAt,
      acceptedAt: c.acceptedAt ?? null,
      contactedAt: c.contactedAt ?? null,
      scheduledFor: c.scheduledFor ?? null,
      disposition: c.disposition ?? null,
      resolutionNote: c.resolutionNote ?? null,
      mine: c.assignedClinicianId === user._id,
      assignee: assignee ? firstName(assignee) : null,
      org: org ? { name: org.name, emergencyNumber: org.emergencyNumber ?? null, memberWhatsapp: org.memberContact?.whatsapp ?? null } : null,
      member: {
        name: enrolee?.name ?? null,
        rhId: patient?.patientNumber ?? null,
        enroleeRef: enrolee?.enroleeRef ?? null,
        age: session?.birthYear ? new Date(now).getUTCFullYear() - session.birthYear : null,
        phone: c.contactPhoneE164 ?? enrolee?.phoneE164 ?? null,
        locale: session?.locale ?? "en",
      },
      contactPreference: c.contactPreference ?? null,
      handover: summary
        ? { subjective: summary.subjective, objective: summary.objective, assessment: summary.assessment, plan: summary.plan }
        : null,
      reasonCodes: extra.reasonCodes ?? summary?.reasonCodes ?? [],
      ruleIds: extra.ruleIds ?? summary?.ruleIds ?? [],
      followUp: extra.followUp ?? null,
      pathway: loaded?.version ? { title: def?.meta.title ?? "Pathway", version: loaded.version.version, status: loaded.version.status } : null,
      answers,
      timeline: (loaded?.rows ?? [])
        .filter((r) => TIMELINE_LABELS[r.type])
        .map((r) => ({ at: r.at, label: TIMELINE_LABELS[r.type], detail: r.type === "decision" ? String((r.payload as { level?: string })?.level ?? "") : r.type.startsWith("checkin") ? `Day ${(r.payload as { day?: number })?.day ?? "?"}` : "" })),
      plan: plan
        ? {
            status: plan.status,
            weeks: plan.weeks,
            startedAt: plan.startedAt,
            baselinePain: plan.baselinePain ?? null,
            latestPain: plan.latestPain ?? null,
            painLog: plan.painLog ?? [],
            checkIns: checkIns.map((f) => ({ day: f.day, status: f.status, pain: f.pain ?? null, level: f.level ?? null })),
            whatsapp: plan.whatsappOptIn === true && !plan.optedOutAt,
          }
        : null,
      notes: notes.map((n) => ({ author: n.author, by: n.authorId ? noteAuthors.get(n.authorId) ?? null : null, text: n.text, at: n.createdAt })),
      canRelease: !plan && !!def?.carePlanTemplates.length && c.priority !== "urgent",
      soapNote: c.soapNote ? { subjective: c.soapNote.subjective, objective: c.soapNote.objective, assessment: c.soapNote.assessment, plan: c.soapNote.plan, at: c.soapNote.at } : null,
      canRefer: !!c.patientId,
    };
  },
});

async function act(ctx: MutationCtx, caseRef: string, event: string, patch: Partial<Doc<"careCases">>, note?: string) {
  const user = await requireCareClinician(ctx);
  const c = await caseOrThrow(ctx, user, caseRef);
  if (c.status === "resolved" || c.status === "cancelled") throw new ConvexError("This case is closed.");
  const now = Date.now();
  await ctx.db.patch(c._id, { ...patch, assignedClinicianId: c.assignedClinicianId ?? user._id, acceptedAt: c.acceptedAt ?? now, updatedAt: now });
  if (note?.trim()) await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "clinician", authorId: user._id, text: note.trim().slice(0, 2000), createdAt: now });
  if (c.sessionId) await appendCareEvent(ctx, c.sessionId, { type: event, actor: "clinician", payload: { caseRef: c.caseRef } }, now);
  await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: event, entity: "careCase", entityId: c.caseRef }, now);
  return { c, user, now };
}

export const accept = mutation({
  args: { caseRef: v.string() },
  handler: async (ctx, args) => {
    await act(ctx, args.caseRef, "case_accepted", { status: "accepted" });
    return { ok: true };
  },
});

export const markContacted = mutation({
  args: { caseRef: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await act(ctx, args.caseRef, "case_contacted", { status: "contacted", contactedAt: Date.now() }, args.note);
    return { ok: true };
  },
});

export const schedule = mutation({
  args: { caseRef: v.string(), at: v.number(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    if (!Number.isFinite(args.at) || args.at < Date.now() - 60 * 60 * 1000) throw new ConvexError("Pick a time from now on.");
    await act(ctx, args.caseRef, "case_scheduled", { status: "scheduled", scheduledFor: args.at }, args.note);
    return { ok: true };
  },
});

export const addNote = mutation({
  args: { caseRef: v.string(), note: v.string() },
  handler: async (ctx, args) => {
    if (!args.note.trim()) throw new ConvexError("Write a note first.");
    const user = await requireCareClinician(ctx);
    const c = await caseOrThrow(ctx, user, args.caseRef);
    const now = Date.now();
    await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "clinician", authorId: user._id, text: args.note.trim().slice(0, 2000), createdAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: "case_note_added", entity: "careCase", entityId: c.caseRef }, now);
    return { ok: true };
  },
});

export const resolve = mutation({
  args: { caseRef: v.string(), disposition: v.string(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const disposition = DISPOSITIONS.find((d) => d === args.disposition);
    if (!disposition || disposition === "sent_to_autonomous_plan") throw new ConvexError("Choose how the case ended.");
    if (!args.note?.trim()) throw new ConvexError("Add a short closing note.");
    const now = Date.now();
    const { c } = await act(ctx, args.caseRef, "case_resolved", { status: "resolved", disposition, resolvedAt: now, resolutionNote: args.note.trim().slice(0, 2000) }, args.note);
    // A plan that was waiting on this case carries on
    if (c.planId) {
      const plan = await ctx.db.get(c.planId);
      if (plan?.status === "escalated") await ctx.db.patch(plan._id, { status: "active" });
    }
    return { ok: true };
  },
});

/** "Release to a self-guided plan": the pathway's plan for the member's answers, and the case closes. */
export const releaseToPlan = mutation({
  args: { caseRef: v.string(), note: v.string() },
  handler: async (ctx, args) => {
    if (!args.note.trim()) throw new ConvexError("Say why a self-guided plan is right for this member.");
    const user = await requireCareClinician(ctx);
    const c = await caseOrThrow(ctx, user, args.caseRef);
    if (c.priority === "urgent") throw new ConvexError("An urgent case can't be released to a self-guided plan.");
    const session = c.sessionId ? await ctx.db.get(c.sessionId) : null;
    if (!session?.patientId) throw new ConvexError("This member hasn't confirmed their number, so a plan can't be made.");
    const { def, state } = await loadSessionState(ctx, session);
    if (!def || !state) throw new ConvexError("The member's check can't be read, so a plan can't be made.");
    const template = selectCarePlan(def, state) ?? def.carePlanTemplates[0];
    if (!template) throw new ConvexError("This pathway has no self-guided plan.");
    const now = Date.now();
    const painNode = def.nodes.find((n) => n.kind === "scale" && n.stage !== "followup");
    const baseline = painNode ? state.answers[painNode.id] : undefined;
    const planId = await createCarePlan(ctx, { session, def, template, baselinePain: typeof baseline === "number" ? baseline : null, now });
    if (!planId) throw new ConvexError("A plan couldn't be made for this member.");
    await ctx.db.patch(c._id, {
      status: "resolved",
      disposition: "sent_to_autonomous_plan",
      resolvedAt: now,
      resolutionNote: args.note.trim().slice(0, 2000),
      planId,
      assignedClinicianId: c.assignedClinicianId ?? user._id,
      acceptedAt: c.acceptedAt ?? now,
      updatedAt: now,
    });
    await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "clinician", authorId: user._id, text: args.note.trim().slice(0, 2000), createdAt: now });
    await appendCareEvent(ctx, session._id, { type: "case_resolved", actor: "clinician", payload: { caseRef: c.caseRef, disposition: "sent_to_autonomous_plan" } }, now);
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: "case_released_to_plan", entity: "careCase", entityId: c.caseRef }, now);
    return { ok: true, planId };
  },
});

/**
 * "Start SOAP note": the clinician's SOAP note for this case, started from the handover and edited
 * in the console. Saved on the case (and kept with it for the member's record).
 */
export const saveSoapNote = mutation({
  args: { caseRef: v.string(), subjective: v.string(), objective: v.string(), assessment: v.string(), plan: v.string() },
  handler: async (ctx, args) => {
    const user = await requireCareClinician(ctx);
    const c = await caseOrThrow(ctx, user, args.caseRef);
    const clean = (s: string) => s.trim().slice(0, 4000);
    if (![args.subjective, args.objective, args.assessment, args.plan].some((s) => s.trim())) throw new ConvexError("Write at least one part of the note.");
    const now = Date.now();
    await ctx.db.patch(c._id, {
      soapNote: { subjective: clean(args.subjective), objective: clean(args.objective), assessment: clean(args.assessment), plan: clean(args.plan), by: user._id, at: now },
      assignedClinicianId: c.assignedClinicianId ?? user._id,
      acceptedAt: c.acceptedAt ?? now,
      status: c.status === "open" ? "accepted" : c.status,
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: "case_soap_saved", entity: "careCase", entityId: c.caseRef }, now);
    return { ok: true };
  },
});

/**
 * "Refer for a visit": hands the member to Rehabify's care team (Admin › Care queue), who pair a
 * nearby physio and book a video, clinic or home visit (the same flow as any patient who needs a
 * physio). The case closes as referred. Demo cases close without alerting the real team.
 */
export const referForVisit = mutation({
  args: { caseRef: v.string(), mode: v.union(v.literal("video"), v.literal("in_person"), v.literal("home")), note: v.string() },
  handler: async (ctx, args) => {
    if (!args.note.trim()) throw new ConvexError("Say what the visit is for, for the physio who takes it.");
    const user = await requireCareClinician(ctx);
    const c = await caseOrThrow(ctx, user, args.caseRef);
    if (c.status === "resolved" || c.status === "cancelled") throw new ConvexError("This case is closed.");
    if (!c.patientId) throw new ConvexError("This member hasn't confirmed their number yet, so they can't be booked.");
    const now = Date.now();
    const org = c.orgId ? await ctx.db.get(c.orgId) : null;
    const where = args.mode === "home" ? "home visit" : args.mode === "in_person" ? "clinic visit" : "video visit";
    const note = args.note.trim().slice(0, 2000);
    if (!c.isDemo) {
      await raiseCareSignal(ctx, {
        kind: "care_referral",
        patientId: c.patientId,
        detail: `${c.caseRef} (${org?.name ?? "Rehabify Care"}): ${where}. ${note}`.slice(0, 240),
      });
    }
    await ctx.db.patch(c._id, {
      status: "resolved",
      disposition: "referred",
      resolvedAt: now,
      resolutionNote: `Referred for a ${where}: ${note}`,
      mode: args.mode,
      assignedClinicianId: c.assignedClinicianId ?? user._id,
      acceptedAt: c.acceptedAt ?? now,
      updatedAt: now,
    });
    await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "clinician", authorId: user._id, text: `Referred for a ${where}: ${note}`, createdAt: now });
    if (c.sessionId) await appendCareEvent(ctx, c.sessionId, { type: "case_resolved", actor: "clinician", payload: { caseRef: c.caseRef, disposition: "referred", mode: args.mode } }, now);
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "clinician", orgId: c.orgId, action: "case_referred", entity: "careCase", entityId: c.caseRef, metadata: { mode: args.mode } }, now);
    return { ok: true };
  },
});

// ── Response deadlines ──────────────────────────────────────────────────────────────────────────

/** Every 10 minutes (crons.ts): a case nobody accepted by its deadline alerts the admins, once. */
export const slaSweep = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const late = await ctx.db.query("careCases").withIndex("by_status_sla", (q) => q.eq("status", "open").lte("slaDueAt", now)).take(50);
    let alerted = 0;
    for (const c of late) {
      if (c.breachAlertedAt) continue;
      await ctx.db.patch(c._id, { breachAlertedAt: now });
      if (c.isDemo) continue;
      await notifyAllAdmins(ctx, {
        title: c.priority === "urgent" ? "Urgent Care case not picked up" : "Care case past its response time",
        body: `${c.caseRef}: nobody has accepted this ${c.priority} case yet. Open it and call the member.`,
        link: "/dashboard/admin/care-cases",
        priority: c.priority === "urgent" ? "urgent" : "high",
      });
      alerted++;
    }
    return { alerted };
  },
});

// ── The member's side (result screen) ───────────────────────────────────────────────────────────

/** The member cancels their request, or adds a note for the clinician (from the result screen). */
export const memberCaseUpdate = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), action: v.union(v.literal("cancel"), v.literal("note")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, now);
    if (!session) throw new ConvexError("This session has ended. Message Joy on WhatsApp if you need help.");
    const c = (await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", session._id)).collect()).find(
      (row) => row.status !== "resolved" && row.status !== "cancelled"
    );
    if (!c) throw new ConvexError("There's no open request to change.");
    if (args.action === "cancel") {
      if (c.priority === "urgent") throw new ConvexError("An urgent request can't be cancelled here. Please call Rehabify on 0806 152 5811.");
      await ctx.db.patch(c._id, { status: "cancelled", memberCancelledAt: now, updatedAt: now });
      await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "member", text: args.note?.trim().slice(0, 500) || "The member cancelled their request.", createdAt: now });
    } else {
      const note = args.note?.trim();
      if (!note) throw new ConvexError("Write your note first.");
      await ctx.db.insert("careCaseNotes", { caseId: c._id, author: "member", text: note.slice(0, 1000), createdAt: now });
    }
    await appendCareEvent(ctx, session._id, { type: args.action === "cancel" ? "member_cancelled" : "member_note", actor: "member" }, now);
    await logCareAudit(ctx, { actorKind: "member", orgId: c.orgId, action: args.action === "cancel" ? "case_cancelled_by_member" : "case_note_by_member", entity: "careCase", entityId: c.caseRef }, now);
    return { ok: true };
  },
});
