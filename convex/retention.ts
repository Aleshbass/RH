/**
 * Retention review (owner, 4 Dec 2026: nothing enforced the Privacy Policy's retention table).
 * Admin › Data requests › Retention shows what has passed its retention period, and full admins
 * can clear the technical logs older than 13 months (Privacy Policy: "Technical logs and
 * analytics: up to 13 months"). Audit and clinical records are never touched here: clinic and
 * admin activity, receipts, notes and payments have longer periods and are reviewed by a person.
 * Nothing is deleted automatically.
 */
import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { makeFunctionReference } from "convex/server";
import { requireFullAdmin } from "./helpers/adminAccess";

const DAY = 24 * 60 * 60 * 1000;
const MONTH = 30 * DAY;
const CAP = 1000;
/** systemLogs types that are audit records (kept with incidents and complaints), not technical logs */
const AUDIT_TYPES = new Set(["clinic_activity", "practice_activity", "admin_action"]);

type Table = "analytics_events" | "userActivity" | "businessMetrics" | "systemLogs";
const TECHNICAL: Table[] = ["analytics_events", "userActivity", "businessMetrics", "systemLogs"];

async function oldRows(ctx: Parameters<typeof requireFullAdmin>[0], table: Table, before: number, take: number) {
  const rows = await ctx.db.query(table).withIndex("by_timestamp", (q) => q.lt("timestamp", before)).take(take);
  return table === "systemLogs" ? rows.filter((r) => !AUDIT_TYPES.has((r as { type: string }).type)) : rows;
}

export const getReview = query({
  args: {},
  handler: async (ctx) => {
    await requireFullAdmin(ctx);
    const now = Date.now();
    const logsBefore = now - 13 * MONTH;
    const technical = [];
    for (const table of TECHNICAL) {
      const rows = await oldRows(ctx, table, logsBefore, CAP);
      technical.push({ table, count: rows.length, capped: rows.length >= CAP });
    }
    // Rehabify Access applications decided more than 2 years ago (review: keep if care followed)
    const decided = [
      ...(await ctx.db.query("assistedCareApplications").withIndex("by_status", (q) => q.eq("status", "approved")).take(2000)),
      ...(await ctx.db.query("assistedCareApplications").withIndex("by_status", (q) => q.eq("status", "declined")).take(2000)),
    ].filter((a) => (a.reviewedAt ?? a._creationTime) < now - 24 * MONTH);
    // Incidents closed more than 6 years ago
    const oldIncidents = (await ctx.db.query("incidents").withIndex("by_status", (q) => q.eq("status", "closed")).take(2000)).filter(
      (i) => (i.closedAt ?? i.awareAt) < now - 6 * 365 * DAY
    );
    return {
      technicalLogsBefore: logsBefore,
      technical,
      accessApplications: decided.length,
      closedIncidents: oldIncidents.length,
      notHere: [
        "Clinical records: 10 years after the last episode of care (children: to age 25 if later)",
        "Payments, invoices and payouts: 6 years after the financial year",
        "Joy conversations: 24 months after the last message (kept in Joy's own database)",
        "Patient accounts: erased when closed (Settings › Delete account, or a data request)",
      ],
    };
  },
});

const purgeRef = makeFunctionReference<"mutation", { table: string; before: number; round: number }>("retention:purgeBatch");

/** Clears technical logs older than 13 months, in batches. Logged. */
export const purgeTechnicalLogs = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = await requireFullAdmin(ctx);
    const before = Date.now() - 13 * MONTH;
    for (const table of TECHNICAL) await ctx.scheduler.runAfter(0, purgeRef, { table, before, round: 0 });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "retention_purge_technical_logs",
      targetEntityType: "retention",
      targetEntityId: "technical_logs",
      details: { before },
      timestamp: Date.now(),
    });
    return { started: true };
  },
});

export const purgeBatch = internalMutation({
  args: { table: v.string(), before: v.number(), round: v.number() },
  handler: async (ctx, args) => {
    if (!TECHNICAL.includes(args.table as Table) || args.round > 400) return { deleted: 0 };
    const rows = await oldRows(ctx as never, args.table as Table, args.before, 300);
    for (const r of rows) await ctx.db.delete(r._id);
    // More to go: the next batch in a moment (audit rows in systemLogs are skipped, so a batch can be short)
    const more = (await ctx.db.query(args.table as Table).withIndex("by_timestamp", (q) => q.lt("timestamp", args.before)).take(301)).length;
    if (rows.length > 0 && more > 0) await ctx.scheduler.runAfter(1000, purgeRef, { table: args.table, before: args.before, round: args.round + 1 });
    return { deleted: rows.length };
  },
});
