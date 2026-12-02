/**
 * Public status page (status.physioaroundme.com, /status).
 *
 * - A cron runs synthetic checks every 5 minutes (runChecks): the Partner API health endpoint,
 *   the website, Partner Portal, docs and Joy, plus the webhook queue (overdue deliveries mean our
 *   sender is stuck; partners' own endpoint failures don't count).
 * - One failed check shows "degraded"; two in a row show "outage" (no flapping on a single blip).
 * - Daily rollups give 90-day uptime bars. Admins post incidents and maintenance (Admin › Status);
 *   an open incident overrides the automatic status of the components it names.
 * Everything public here is non-personal: component names, timings and admin-written notices.
 */
import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin, adminDisplayName } from "./helpers/partnerAccess";

const STATUS_COMPONENTS = [
  { id: "api", name: "Partner API", description: "api.physioaroundme.com: referrals, sessions, reports and links" },
  { id: "webhooks", name: "Webhook delivery", description: "Signed referral events to partner endpoints" },
  { id: "portal", name: "Partner Portal", description: "partners.physioaroundme.com" },
  { id: "website", name: "Website and patient app", description: "physioaroundme.com, bookings and video visits" },
  { id: "joy", name: "Joy on WhatsApp", description: "Patient intake and booking on WhatsApp" },
  { id: "docs", name: "Developer docs", description: "docs.physioaroundme.com" },
] as const;
const COMPONENT_IDS = new Set<string>(STATUS_COMPONENTS.map((c) => c.id));

type CheckStatus = "operational" | "degraded" | "outage";
type DisplayStatus = CheckStatus | "maintenance";
const SLOW_MS = 4_000;
const DAYS_SHOWN = 90;
const RANK: Record<DisplayStatus, number> = { operational: 0, maintenance: 1, degraded: 2, outage: 3 };

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const impactV = v.union(v.literal("maintenance"), v.literal("minor"), v.literal("major"), v.literal("critical"));
const incidentStatusV = v.union(
  v.literal("scheduled"),
  v.literal("investigating"),
  v.literal("identified"),
  v.literal("monitoring"),
  v.literal("resolved")
);

// ─── Synthetic checks ────────────────────────────────────────────────────────

function joyHealthUrl(): string | null {
  const raw = process.env.JOY_EVENT_URL;
  if (!raw) return null;
  try {
    return `${new URL(raw).origin}/api/health`;
  } catch {
    return null;
  }
}

async function probe(url: string, expectHealthOk: boolean): Promise<{ ok: boolean; slow: boolean; latencyMs: number; detail?: string }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { method: "GET", redirect: "follow", signal: controller.signal, headers: { "User-Agent": "RehabifyStatus/1.0" } });
    const latencyMs = Date.now() - started;
    if (res.status >= 500 || res.status === 404) return { ok: false, slow: false, latencyMs, detail: `HTTP ${res.status}` };
    if (expectHealthOk) {
      const body = (await res.json().catch(() => null)) as { status?: string } | null;
      if (body?.status !== "ok") return { ok: false, slow: false, latencyMs, detail: "Health check reported degraded" };
    } else {
      await res.arrayBuffer().catch(() => null);
    }
    return { ok: true, slow: latencyMs > SLOW_MS, latencyMs };
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError";
    return { ok: false, slow: false, latencyMs: Date.now() - started, detail: aborted ? "Timed out after 10 s" : "Unreachable" };
  } finally {
    clearTimeout(timer);
  }
}

/** Cron (every 5 minutes). Set STATUS_CHECKS=off on a deployment to skip it. */
export const runChecks = internalAction({
  args: {},
  handler: async (ctx) => {
    if (process.env.STATUS_CHECKS === "off") return { skipped: true };
    const domain = (process.env.STATUS_CHECK_DOMAIN || "physioaroundme.com").replace(/^https?:\/\//, "").replace(/\/$/, "");
    const targets: Array<{ component: string; url: string; health: boolean }> = [
      { component: "api", url: `https://api.${domain}/v1/health`, health: true },
      { component: "website", url: `https://${domain}/`, health: false },
      { component: "portal", url: `https://partners.${domain}/`, health: false },
      { component: "docs", url: `https://docs.${domain}/`, health: false },
    ];
    const joy = joyHealthUrl();
    if (joy) targets.push({ component: "joy", url: joy, health: false });

    const results = await Promise.all(
      targets.map(async (t) => {
        const r = await probe(t.url, t.health);
        return { component: t.component, ok: r.ok, slow: r.slow, latencyMs: r.latencyMs, detail: r.detail };
      })
    );
    const queue: { overdue: number } = await ctx.runQuery(internal.statusPage.webhookQueueHealth, {});
    results.push({
      component: "webhooks",
      ok: queue.overdue < 10,
      slow: queue.overdue > 0 && queue.overdue < 10,
      latencyMs: 0,
      detail: queue.overdue > 0 ? `${queue.overdue} deliveries overdue` : undefined,
    });
    await ctx.runMutation(internal.statusPage.recordChecks, { results });
    return { checked: results.length };
  },
});

/** Deliveries our sender should have attempted more than 10 minutes ago (a stuck queue). */
export const webhookQueueHealth = internalQuery({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 10 * 60_000;
    const pending = await ctx.db
      .query("partnerWebhookDeliveries")
      .withIndex("by_status_next_attempt", (q) => q.eq("status", "pending").lte("nextAttemptAt", cutoff))
      .take(50);
    const delivering = await ctx.db
      .query("partnerWebhookDeliveries")
      .withIndex("by_status_next_attempt", (q) => q.eq("status", "delivering"))
      .take(50);
    const stuck = delivering.filter((d) => (d.updatedAt ?? d.createdAt) < cutoff);
    return { overdue: pending.length + stuck.length };
  },
});

export const recordChecks = internalMutation({
  args: {
    results: v.array(
      v.object({ component: v.string(), ok: v.boolean(), slow: v.boolean(), latencyMs: v.number(), detail: v.optional(v.string()) })
    ),
  },
  handler: async (ctx, { results }) => {
    const now = Date.now();
    const day = dayKey(now);
    for (const r of results) {
      if (!COMPONENT_IDS.has(r.component)) continue;
      const current = await ctx.db
        .query("statusComponents")
        .withIndex("by_component", (q) => q.eq("component", r.component))
        .unique();
      const failStreak = r.ok ? 0 : (current?.failStreak ?? 0) + 1;
      const status: CheckStatus = !r.ok ? (failStreak >= 2 ? "outage" : "degraded") : r.slow ? "degraded" : "operational";
      const row = {
        component: r.component,
        status,
        latencyMs: r.latencyMs > 0 ? r.latencyMs : undefined,
        detail: r.detail?.slice(0, 120),
        checkedAt: now,
        changedAt: current && current.status === status ? current.changedAt : now,
        failStreak,
      };
      if (current) await ctx.db.replace(current._id, row);
      else await ctx.db.insert("statusComponents", row);

      const daily = await ctx.db
        .query("statusDaily")
        .withIndex("by_component_day", (q) => q.eq("component", r.component).eq("day", day))
        .unique();
      const add = { checks: 1, degraded: status === "degraded" ? 1 : 0, outages: status === "outage" ? 1 : 0, latency: r.latencyMs };
      if (daily) {
        await ctx.db.patch(daily._id, {
          checks: daily.checks + add.checks,
          degraded: daily.degraded + add.degraded,
          outages: daily.outages + add.outages,
          latencyTotalMs: daily.latencyTotalMs + add.latency,
        });
      } else {
        await ctx.db.insert("statusDaily", {
          component: r.component,
          day,
          checks: add.checks,
          degraded: add.degraded,
          outages: add.outages,
          latencyTotalMs: add.latency,
        });
      }
    }
  },
});

/** Daily cron: keep 95 days of rollups. */
export const purgeOldDaily = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = dayKey(Date.now() - 95 * 86_400_000);
    const old = await ctx.db
      .query("statusDaily")
      .withIndex("by_day", (q) => q.lt("day", cutoff))
      .take(500);
    for (const row of old) await ctx.db.delete(row._id);
    return { deleted: old.length };
  },
});

// ─── Public read ─────────────────────────────────────────────────────────────

function incidentView(i: Doc<"statusIncidents">) {
  return {
    id: i._id,
    title: i.title,
    impact: i.impact,
    status: i.status,
    components: i.components,
    startedAt: i.startedAt,
    scheduledFor: i.scheduledFor ?? null,
    scheduledUntil: i.scheduledUntil ?? null,
    resolvedAt: i.resolvedAt ?? null,
    updates: [...i.updates].sort((a, b) => b.at - a.at),
  };
}

/** Is this incident affecting things right now (not resolved, and any maintenance window has started)? */
function isActive(i: Doc<"statusIncidents">, now: number): boolean {
  if (i.status === "resolved") return false;
  if (i.status === "scheduled") return Boolean(i.scheduledFor && i.scheduledFor <= now && (!i.scheduledUntil || i.scheduledUntil > now));
  return true;
}

function impactStatus(impact: Doc<"statusIncidents">["impact"]): DisplayStatus {
  if (impact === "maintenance") return "maintenance";
  if (impact === "minor") return "degraded";
  return "outage";
}

export const getPublicStatus = query({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const firstDay = dayKey(now - (DAYS_SHOWN - 1) * 86_400_000);
    const incidents = await ctx.db.query("statusIncidents").withIndex("by_started").order("desc").take(100);
    const active = incidents.filter((i) => isActive(i, now));

    const components = [];
    for (const c of STATUS_COMPONENTS) {
      const latest = await ctx.db
        .query("statusComponents")
        .withIndex("by_component", (q) => q.eq("component", c.id))
        .unique();
      const days = await ctx.db
        .query("statusDaily")
        .withIndex("by_component_day", (q) => q.eq("component", c.id).gte("day", firstDay))
        .collect();
      let status: DisplayStatus = latest && latest.checkedAt > now - 20 * 60_000 ? latest.status : "operational";
      for (const i of active) {
        if (!i.components.includes(c.id)) continue;
        const forced = impactStatus(i.impact);
        if (RANK[forced] > RANK[status]) status = forced;
      }
      const checks = days.reduce((s, d) => s + d.checks, 0);
      const outages = days.reduce((s, d) => s + d.outages, 0);
      components.push({
        id: c.id,
        name: c.name,
        description: c.description,
        status,
        latencyMs: latest?.latencyMs ?? null,
        checkedAt: latest?.checkedAt ?? null,
        uptime: checks > 0 ? Math.round(((checks - outages) / checks) * 100_000) / 1000 : null,
        days: days.map((d) => ({
          day: d.day,
          checks: d.checks,
          degraded: d.degraded,
          outages: d.outages,
          avgLatencyMs: d.checks > 0 ? Math.round(d.latencyTotalMs / d.checks) : null,
        })),
      });
    }

    const worst = components.reduce<DisplayStatus>((acc, c) => (RANK[c.status] > RANK[acc] ? c.status : acc), "operational");
    const outageCount = components.filter((c) => c.status === "outage").length;
    const overall =
      worst === "outage" ? (outageCount >= 3 ? "major_outage" : "partial_outage") : worst === "degraded" ? "degraded" : worst === "maintenance" ? "maintenance" : "operational";
    const twoWeeks = now - 14 * 86_400_000;
    return {
      overall,
      firstDay,
      generatedAt: now,
      lastCheckedAt: components.reduce((m, c) => Math.max(m, c.checkedAt ?? 0), 0) || null,
      components,
      activeIncidents: active.map(incidentView),
      scheduled: incidents
        .filter((i) => i.status === "scheduled" && !isActive(i, now) && (i.scheduledUntil ?? i.scheduledFor ?? 0) > now)
        .map(incidentView)
        .reverse(),
      recentIncidents: incidents.filter((i) => i.status === "resolved" && (i.resolvedAt ?? i.startedAt) > twoWeeks).map(incidentView),
    };
  },
});

export const getPublicIncident = query({
  args: { incidentId: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("statusIncidents", args.incidentId);
    if (!id) return null;
    const incident = await ctx.db.get(id);
    return incident ? incidentView(incident) : null;
  },
});

/** Incidents for the RSS feed (newest first, last 90 days). */
export const listIncidentsForFeed = query({
  args: {},
  handler: async (ctx) => {
    const since = Date.now() - 90 * 86_400_000;
    const rows = await ctx.db.query("statusIncidents").withIndex("by_started", (q) => q.gte("startedAt", since)).order("desc").take(50);
    return rows.map(incidentView);
  },
});

// ─── Admin › Status ──────────────────────────────────────────────────────────

function cleanComponents(list: string[]): string[] {
  const out = [...new Set(list.filter((c) => COMPONENT_IDS.has(c)))];
  if (out.length === 0) throw new ConvexError("Pick at least one affected component.");
  return out;
}

export const adminListIncidents = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "statusPage:adminListIncidents");
    const rows = await ctx.db.query("statusIncidents").withIndex("by_started").order("desc").take(100);
    const latest = await ctx.db.query("statusComponents").collect();
    return {
      components: STATUS_COMPONENTS.map((c) => {
        const row = latest.find((l) => l.component === c.id);
        return { id: c.id, name: c.name, status: row?.status ?? null, checkedAt: row?.checkedAt ?? null, detail: row?.detail ?? null, latencyMs: row?.latencyMs ?? null };
      }),
      incidents: rows.map((i) => ({ ...incidentView(i), notifyPartners: Boolean(i.notifyPartners), createdBy: i.createdBy ?? null })),
    };
  },
});

export const adminCreateIncident = mutation({
  args: {
    title: v.string(),
    impact: impactV,
    status: incidentStatusV,
    components: v.array(v.string()),
    message: v.string(),
    scheduledFor: v.optional(v.number()),
    scheduledUntil: v.optional(v.number()),
    notifyPartners: v.boolean(),
  },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "statusPage:adminCreateIncident");
    const title = args.title.trim().slice(0, 140);
    const message = args.message.trim().slice(0, 4000);
    if (title.length < 4) throw new ConvexError("Give the incident a short title.");
    if (message.length < 4) throw new ConvexError("Write a first update for partners and patients.");
    if (args.status === "resolved") throw new ConvexError("New incidents can't start resolved.");
    const isMaintenance = args.impact === "maintenance";
    if (isMaintenance !== (args.status === "scheduled")) {
      throw new ConvexError(isMaintenance ? "Maintenance starts as Scheduled." : "Only maintenance can be Scheduled.");
    }
    if (isMaintenance && (!args.scheduledFor || !args.scheduledUntil || args.scheduledUntil <= args.scheduledFor)) {
      throw new ConvexError("Set when the maintenance starts and ends.");
    }
    const now = Date.now();
    const id = await ctx.db.insert("statusIncidents", {
      title,
      impact: args.impact,
      status: args.status,
      components: cleanComponents(args.components),
      updates: [{ at: now, status: args.status, body: message }],
      startedAt: isMaintenance ? args.scheduledFor! : now,
      scheduledFor: isMaintenance ? args.scheduledFor : undefined,
      scheduledUntil: isMaintenance ? args.scheduledUntil : undefined,
      notifyPartners: args.notifyPartners,
      createdBy: adminDisplayName(admin.user),
      createdAt: now,
      updatedAt: now,
    });
    if (args.notifyPartners) {
      await ctx.scheduler.runAfter(0, internal.statusPage.notifyPartnersOfIncident, { incidentId: id, kind: "opened" });
    }
    return { incidentId: id };
  },
});

export const adminPostIncidentUpdate = mutation({
  args: { incidentId: v.id("statusIncidents"), status: incidentStatusV, message: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "statusPage:adminPostIncidentUpdate");
    const incident = await ctx.db.get(args.incidentId);
    if (!incident) throw new ConvexError("Incident not found.");
    if (incident.status === "resolved") throw new ConvexError("This incident is already resolved.");
    const message = args.message.trim().slice(0, 4000);
    if (message.length < 4) throw new ConvexError("Write what changed.");
    if (args.status === "scheduled" && incident.impact !== "maintenance") throw new ConvexError("Only maintenance can be Scheduled.");
    const now = Date.now();
    await ctx.db.patch(incident._id, {
      status: args.status,
      updates: [...incident.updates, { at: now, status: args.status, body: message }],
      resolvedAt: args.status === "resolved" ? now : undefined,
      updatedAt: now,
    });
    if (incident.notifyPartners && args.status === "resolved") {
      await ctx.scheduler.runAfter(0, internal.statusPage.notifyPartnersOfIncident, { incidentId: incident._id, kind: "resolved" });
    }
    return { success: true };
  },
});

export const adminDeleteIncident = mutation({
  args: { incidentId: v.id("statusIncidents") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "statusPage:adminDeleteIncident");
    const incident = await ctx.db.get(args.incidentId);
    if (!incident) return { success: true };
    await ctx.db.delete(incident._id);
    return { success: true };
  },
});

export const adminRunChecksNow = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "statusPage:adminRunChecksNow");
    await ctx.scheduler.runAfter(0, internal.statusPage.runChecks, {});
    return { scheduled: true };
  },
});

// ─── Partner notifications ───────────────────────────────────────────────────

/** Technical contacts (or the main contact) of approved partner organisations. */
export const partnerIncidentRecipients = internalQuery({
  args: {},
  handler: async (ctx) => {
    const partners = await ctx.db.query("partners").collect();
    const emails = new Set<string>();
    for (const p of partners) {
      if (!p.isActive || p.type === "doctor" || (p.approvalStatus ?? "approved") !== "approved") continue;
      const email = (p.technicalContactEmail || p.contactEmail || "").trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) emails.add(email);
    }
    return [...emails];
  },
});

export const getIncidentForEmail = internalQuery({
  args: { incidentId: v.id("statusIncidents") },
  handler: async (ctx, { incidentId }) => {
    const incident = await ctx.db.get(incidentId);
    return incident ? incidentView(incident) : null;
  },
});

export const notifyPartnersOfIncident = internalAction({
  args: { incidentId: v.id("statusIncidents"), kind: v.union(v.literal("opened"), v.literal("resolved")) },
  handler: async (ctx, args) => {
    const incident: ReturnType<typeof incidentView> | null = await ctx.runQuery(internal.statusPage.getIncidentForEmail, { incidentId: args.incidentId });
    if (!incident) return { sent: 0 };
    const recipients: string[] = await ctx.runQuery(internal.statusPage.partnerIncidentRecipients, {});
    const names = incident.components.map((id) => STATUS_COMPONENTS.find((c) => c.id === id)?.name ?? id);
    const latest = incident.updates[0];
    let sent = 0;
    for (const to of recipients) {
      await ctx.scheduler.runAfter(sent * 250, internal.actions.emails.sendPartnerStatusEmails.sendPartnerIncidentEmail, {
        to,
        kind: args.kind,
        title: incident.title,
        impact: incident.impact,
        components: names,
        message: latest?.body ?? "",
        scheduledFor: incident.scheduledFor ?? undefined,
        scheduledUntil: incident.scheduledUntil ?? undefined,
        incidentUrl: `https://status.physioaroundme.com/incidents/${incident.id}`,
      });
      sent++;
    }
    return { sent };
  },
});
