/**
 * HMO analytics and billing (build prompt P11).
 *
 * - An hourly cron rolls each organisation's raw rows up into one orgMetricsDaily row per Lagos day
 *   (today and yesterday, so late events land). Pages read only these rollups.
 * - Sessions are counted by the day they started; cases, check-ins and plans by their own day.
 * - The portal shows totals only. Any figure about fewer than 10 members is hidden ("fewer than
 *   10"). Members appear by RH ID only, and only those who agreed to share their outcome with the HMO.
 * - Billing: careBillableEvents (member activated, assessment completed, clinician case opened) per
 *   organisation and month, for Admin › Finance › HMO billing and the portal's usage statement.
 *   Kept apart from payouts and clinic fees.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireOrgAccess } from "./helpers/careOrg";
import { requireAdmin } from "./helpers/partnerAccess";
import { startOfZonedDay, timeZoneOffsetMs } from "./helpers/lagosTime";

type Ctx = QueryCtx | MutationCtx;

const DAY = 24 * 60 * 60 * 1000;
export const MIN_GROUP = 10;

export type DayMetrics = {
  linksCreated: number;
  opened: number; // sessions begun from a link (consent given)
  verified: number;
  started: number; // the guided check started
  completed: number; // reached an outcome
  minutesToComplete: number[]; // per completed session, capped list
  outcomes: { AUTONOMOUS: number; CLINICIAN: number; URGENT_MEDICAL: number };
  humanRequests: number;
  casesOpened: number;
  hoursToContact: number[]; // cases first contacted this day
  checkInsDone: number;
  checkInsMissed: number;
  painChange14: number[]; // day-14 check-in pain minus starting pain
  painChange28: number[];
  satisfaction: number[]; // 1-5 at the last check-in
  plansStarted: number;
  plansCompleted: number;
  adherenceDays: number; // plan days with at least one exercise done (plans active this day)
  planDays: number; // plan days counted
  dropOff: Record<string, number>; // abandoned sessions by the question they stopped at
  byLink: Record<string, { opened: number; completed: number }>;
};

export function emptyMetrics(): DayMetrics {
  return {
    linksCreated: 0,
    opened: 0,
    verified: 0,
    started: 0,
    completed: 0,
    minutesToComplete: [],
    outcomes: { AUTONOMOUS: 0, CLINICIAN: 0, URGENT_MEDICAL: 0 },
    humanRequests: 0,
    casesOpened: 0,
    hoursToContact: [],
    checkInsDone: 0,
    checkInsMissed: 0,
    painChange14: [],
    painChange28: [],
    satisfaction: [],
    plansStarted: 0,
    plansCompleted: 0,
    adherenceDays: 0,
    planDays: 0,
    dropOff: {},
    byLink: {},
  };
}

export function dayKey(utcMs: number) {
  return new Date(utcMs + timeZoneOffsetMs(utcMs, "Africa/Lagos")).toISOString().slice(0, 10);
}

function dayStart(key: string) {
  // Noon UTC on that date is always inside the Lagos day (UTC+1)
  return startOfZonedDay(Date.parse(`${key}T12:00:00Z`), "Africa/Lagos");
}

/** One organisation's totals for one Lagos day, from the raw rows. */
export async function computeDay(ctx: Ctx, orgId: Id<"organisations">, key: string): Promise<DayMetrics> {
  const from = dayStart(key);
  const to = from + DAY;
  const m = emptyMetrics();

  m.linksCreated = (await ctx.db.query("accessLinks").withIndex("by_org", (q) => q.eq("orgId", orgId).gte("createdAt", from).lt("createdAt", to)).collect()).length;

  const sessions = await ctx.db.query("careSessions").withIndex("by_org_started", (q) => q.eq("orgId", orgId).gte("startedAt", from).lt("startedAt", to)).collect();
  for (const s of sessions) {
    m.opened++;
    const link = s.accessLinkId ? String(s.accessLinkId) : "none";
    m.byLink[link] = m.byLink[link] ?? { opened: 0, completed: 0 };
    m.byLink[link].opened++;
    if (s.verifiedAt) m.verified++;
    const reached = s.outcome || ["screening", "assessing", "completed", "escalated_human", "escalated_urgent"].includes(s.status);
    if (reached) m.started++;
    if (s.outcome) {
      m.completed++;
      m.byLink[link].completed++;
      m.outcomes[s.outcome.level]++;
      if (s.completedAt && m.minutesToComplete.length < 500) m.minutesToComplete.push(Math.round((s.completedAt - s.startedAt) / 60000));
    } else if (s.status === "abandoned" || (s.sessionExpiresAt < Date.now() && s.currentNodeId)) {
      const node = s.currentNodeId ?? "before_start";
      m.dropOff[node] = (m.dropOff[node] ?? 0) + 1;
    }
  }

  const cases = await ctx.db.query("careCases").withIndex("by_org_created", (q) => q.eq("orgId", orgId).gte("createdAt", from).lt("createdAt", to)).collect();
  m.casesOpened = cases.length;
  m.humanRequests = cases.filter((c) => c.trigger === "member_request").length;
  // First contact is counted on the day the case was opened (contactedAt may come later)
  for (const c of cases) if (c.contactedAt && m.hoursToContact.length < 500) m.hoursToContact.push(Math.round(((c.contactedAt - c.createdAt) / 3_600_000) * 10) / 10);

  const plans = await ctx.db.query("carePlans").withIndex("by_org_started", (q) => q.eq("orgId", orgId).gte("startedAt", from).lt("startedAt", to)).collect();
  m.plansStarted = plans.length;
  // Check-ins answered and missed this day, with the pain change on day 14 and 28
  const activePlans = await ctx.db.query("carePlans").withIndex("by_org_started", (q) => q.eq("orgId", orgId).gte("startedAt", from - 60 * DAY).lt("startedAt", to)).collect();
  for (const p of activePlans) {
    if (p.completedAt && p.completedAt >= from && p.completedAt < to && p.status === "completed") m.plansCompleted++;
    const followUps = await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", p._id)).collect();
    for (const f of followUps) {
      if (f.status === "completed" && f.completedAt && f.completedAt >= from && f.completedAt < to) {
        m.checkInsDone++;
        if (f.pain !== undefined && p.baselinePain !== undefined) {
          if (f.day === 14) m.painChange14.push(f.pain - p.baselinePain);
          if (f.day === 28) m.painChange28.push(f.pain - p.baselinePain);
        }
        const sat = (f.answers as { satisfaction?: number } | undefined)?.satisfaction;
        if (typeof sat === "number") m.satisfaction.push(sat);
      }
      if (f.status === "missed" && f.sentAt && f.sentAt >= from - 2 * DAY && f.sentAt < to - 2 * DAY) m.checkInsMissed++;
    }
    // Adherence: was the plan running this day, and was anything done?
    const end = p.completedAt ?? p.startedAt + p.weeks * 7 * DAY;
    if (p.startedAt < to && end >= from && p.exerciseProgramId) {
      const programId = p.exerciseProgramId;
      m.planDays++;
      const done = await ctx.db.query("exerciseProgramLogs").withIndex("by_program", (q) => q.eq("programId", programId).gte("createdAt", from).lt("createdAt", to)).first();
      if (done) m.adherenceDays++;
    }
  }
  return m;
}

async function upsertDay(ctx: MutationCtx, orgId: Id<"organisations">, key: string, metrics: DayMetrics, now: number) {
  const existing = await ctx.db.query("orgMetricsDaily").withIndex("by_org_day", (q) => q.eq("orgId", orgId).eq("day", key)).first();
  if (existing?.isSynthetic) return; // the demo HMO's made-up history is left alone
  if (existing) await ctx.db.patch(existing._id, { metrics, computedAt: now });
  else await ctx.db.insert("orgMetricsDaily", { orgId, day: key, metrics, computedAt: now });
}

/** Hourly (crons.ts): today's and yesterday's totals for every organisation. */
export const rollupRecent = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const keys = [dayKey(now - DAY), dayKey(now)];
    let n = 0;
    for (const org of await ctx.db.query("organisations").take(200)) {
      for (const key of keys) {
        await upsertDay(ctx, org._id, key, await computeDay(ctx, org._id, key), now);
        n++;
      }
    }
    return { days: n };
  },
});

/** Rebuilds a range of days for one organisation (command line, after a backfill). */
export const rollupRange = internalMutation({
  args: { orgId: v.id("organisations"), from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    let key = args.from;
    let n = 0;
    while (key <= args.to && n < 120) {
      await upsertDay(ctx, args.orgId, key, await computeDay(ctx, args.orgId, key), now);
      key = dayKey(dayStart(key) + DAY + 12 * 60 * 60 * 1000);
      n++;
    }
    return { days: n };
  },
});

// ── What the HMO sees ───────────────────────────────────────────────────────────────────────────

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round(((s[mid - 1] + s[mid]) / 2) * 10) / 10;
}
function mean(xs: number[]): number | null {
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null;
}
/** A figure about fewer than 10 members is hidden */
function shown<T>(count: number, value: T): T | null {
  return count >= MIN_GROUP ? value : null;
}

export function summarise(rows: { day: string; metrics: DayMetrics }[], linkId?: string) {
  const t = emptyMetrics();
  const series: { day: string; opened: number; completed: number; autonomous: number; clinician: number; urgent: number }[] = [];
  for (const { day, metrics: m } of rows) {
    const opened = linkId ? m.byLink[linkId]?.opened ?? 0 : m.opened;
    const completed = linkId ? m.byLink[linkId]?.completed ?? 0 : m.completed;
    t.opened += opened;
    t.completed += completed;
    t.linksCreated += m.linksCreated;
    t.verified += m.verified;
    t.started += m.started;
    t.minutesToComplete.push(...m.minutesToComplete);
    t.outcomes.AUTONOMOUS += m.outcomes.AUTONOMOUS;
    t.outcomes.CLINICIAN += m.outcomes.CLINICIAN;
    t.outcomes.URGENT_MEDICAL += m.outcomes.URGENT_MEDICAL;
    t.humanRequests += m.humanRequests;
    t.casesOpened += m.casesOpened;
    t.hoursToContact.push(...m.hoursToContact);
    t.checkInsDone += m.checkInsDone;
    t.checkInsMissed += m.checkInsMissed;
    t.painChange14.push(...m.painChange14);
    t.painChange28.push(...m.painChange28);
    t.satisfaction.push(...m.satisfaction);
    t.plansStarted += m.plansStarted;
    t.plansCompleted += m.plansCompleted;
    t.adherenceDays += m.adherenceDays;
    t.planDays += m.planDays;
    for (const [node, c] of Object.entries(m.dropOff)) t.dropOff[node] = (t.dropOff[node] ?? 0) + c;
    series.push({ day, opened, completed, autonomous: m.outcomes.AUTONOMOUS, clinician: m.outcomes.CLINICIAN, urgent: m.outcomes.URGENT_MEDICAL });
  }
  const completed = t.completed;
  const dropOffTotal = Object.values(t.dropOff).reduce((a, b) => a + b, 0);
  return {
    funnel: {
      linksCreated: t.linksCreated,
      opened: shown(t.opened, t.opened),
      verified: shown(t.verified, t.verified),
      started: shown(t.started, t.started),
      completed: shown(completed, completed),
    },
    completionRate: shown(t.opened, t.opened ? Math.round((completed / t.opened) * 100) : null),
    medianMinutes: shown(t.minutesToComplete.length, median(t.minutesToComplete)),
    outcomeMix: shown(completed, {
      AUTONOMOUS: completed ? Math.round((t.outcomes.AUTONOMOUS / completed) * 100) : 0,
      CLINICIAN: completed ? Math.round((t.outcomes.CLINICIAN / completed) * 100) : 0,
      URGENT_MEDICAL: completed ? Math.round((t.outcomes.URGENT_MEDICAL / completed) * 100) : 0,
    }),
    humanRequests: shown(t.casesOpened, t.humanRequests),
    medianHoursToContact: shown(t.hoursToContact.length, median(t.hoursToContact)),
    adherencePct: shown(t.planDays >= MIN_GROUP * 7 ? MIN_GROUP : 0, t.planDays ? Math.round((t.adherenceDays / t.planDays) * 100) : null),
    painChange14: shown(t.painChange14.length, mean(t.painChange14)),
    painChange28: shown(t.painChange28.length, mean(t.painChange28)),
    satisfaction: shown(t.satisfaction.length, mean(t.satisfaction)),
    checkIns: { done: shown(t.checkInsDone, t.checkInsDone), missed: shown(t.checkInsDone + t.checkInsMissed, t.checkInsMissed) },
    plans: { started: shown(t.plansStarted, t.plansStarted), completed: shown(t.plansStarted, t.plansCompleted) },
    dropOff: shown(
      dropOffTotal,
      Object.entries(t.dropOff)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([node, count]) => ({ node, pct: Math.round((count / dropOffTotal) * 100) }))
    ),
    // Days are shown as a trend only when the whole range has at least 10 members
    series: t.opened >= MIN_GROUP ? series : [],
  };
}

const KEY = /^\d{4}-\d{2}-\d{2}$/;

export const orgAnalytics = query({
  args: { orgId: v.id("organisations"), from: v.string(), to: v.string(), linkId: v.optional(v.id("accessLinks")) },
  handler: async (ctx, args) => {
    const { org } = await requireOrgAccess(ctx, args.orgId, "hmo_viewer");
    if (!KEY.test(args.from) || !KEY.test(args.to) || args.from > args.to) throw new ConvexError("Choose a date range.");
    const rows = await ctx.db.query("orgMetricsDaily").withIndex("by_org_day", (q) => q.eq("orgId", args.orgId).gte("day", args.from).lte("day", args.to)).take(400);
    if (args.linkId) {
      const link = await ctx.db.get(args.linkId);
      if (!link || link.orgId !== args.orgId) throw new ConvexError("That link isn't yours.");
    }
    const summary = summarise(rows.map((r) => ({ day: r.day, metrics: r.metrics as DayMetrics })), args.linkId ? String(args.linkId) : undefined);
    // Drill-down: RH IDs only, only members who agreed to share their outcome with their HMO
    const from = dayStart(args.from);
    const to = dayStart(args.to) + DAY;
    const sessions = await ctx.db.query("careSessions").withIndex("by_org_started", (q) => q.eq("orgId", args.orgId).gte("startedAt", from).lt("startedAt", to)).take(1000);
    const shared: { rhId: string; outcome: string; day: string }[] = [];
    for (const s of sessions) {
      if (!s.outcome || !s.patientId || shared.length >= 100) continue;
      const consents = await ctx.db.query("careConsents").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect();
      if (!consents.some((c) => c.type === "share_outcome_with_hmo" && !c.withdrawnAt)) continue;
      const patient = await ctx.db.get(s.patientId);
      if (patient?.patientNumber) shared.push({ rhId: patient.patientNumber, outcome: s.outcome.level, day: dayKey(s.startedAt) });
    }
    const links = await ctx.db.query("accessLinks").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).order("desc").take(100);
    return {
      ...summary,
      sharedOutcomes: shared,
      links: links.filter((l) => l.kind !== "member").map((l) => ({ id: l._id, label: l.label ?? (l.kind === "demo" ? "Sales demo link" : "Cohort link") })),
      isSynthetic: rows.some((r) => r.isSynthetic),
      lastComputedAt: rows.reduce((max, r) => Math.max(max, r.computedAt), 0) || null,
      orgName: org.name,
    };
  },
});

// ── Billing ─────────────────────────────────────────────────────────────────────────────────────

const BILLABLE_KINDS = ["member_activated", "assessment_completed", "clinician_case_opened"] as const;

async function usageFor(ctx: Ctx, org: Doc<"organisations">, from: number, to: number) {
  const events = await ctx.db.query("careBillableEvents").withIndex("by_org_at", (q) => q.eq("orgId", org._id).gte("at", from).lt("at", to)).take(20000);
  const counts = { member_activated: 0, assessment_completed: 0, clinician_case_opened: 0 };
  for (const e of events) if (!e.isDemo || org.isDemo) counts[e.kind]++;
  return {
    counts,
    pilotCap: org.commercial?.pilotMemberCap ?? null,
    seatsUsed: org.linkSeats ?? 0,
    activatedAllTime: (await ctx.db.query("careBillableEvents").withIndex("by_org_at", (q) => q.eq("orgId", org._id)).take(20000)).filter((e) => e.kind === "member_activated").length,
  };
}

function monthRange(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new ConvexError("Choose a month.");
  const from = dayStart(`${month}-01`);
  const [y, m] = month.split("-").map(Number);
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
  return { from, to: dayStart(next) };
}

/** The portal's read-only usage statement for a month. */
export const orgUsage = query({
  args: { orgId: v.id("organisations"), month: v.string() },
  handler: async (ctx, args) => {
    const { org } = await requireOrgAccess(ctx, args.orgId, "hmo_viewer");
    const { from, to } = monthRange(args.month);
    return { month: args.month, pricingModel: org.commercial?.pricingModel ?? null, ...(await usageFor(ctx, org, from, to)) };
  },
});

/** Admin › Finance › HMO billing: usage per organisation for a month, with a read-only invoice draft. */
export const adminHmoBilling = query({
  args: { month: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "careAnalytics:adminHmoBilling");
    const { from, to } = monthRange(args.month);
    const out = [];
    for (const org of await ctx.db.query("organisations").take(200)) {
      const usage = await usageFor(ctx, org, from, to);
      out.push({
        orgId: org._id,
        name: org.name,
        orgNumber: org.orgNumber,
        status: org.status,
        isDemo: org.isDemo === true,
        isTest: org.isTest === true,
        pricingModel: org.commercial?.pricingModel ?? null,
        notes: org.commercial?.notes ?? null,
        ...usage,
        lines: BILLABLE_KINDS.map((kind) => ({ kind, units: usage.counts[kind] })),
      });
    }
    return out.sort((a, b) => Number(a.isDemo) - Number(b.isDemo) || a.name.localeCompare(b.name));
  },
});
