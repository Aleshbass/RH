/**
 * Admin › Background jobs (owner, 4 Dec 2026: no view of failed background work). Convex keeps a
 * record of every function run later (ctx.scheduler: emails, WhatsApp events, payouts, receipts,
 * reminders…) in its `_scheduled_functions` system table. This groups the last 24 hours by
 * function: how many ran, failed or are still waiting, and the last error. Errors are shown as
 * Convex recorded them; they never contain secrets (logging rules: helpers/sentryScrub).
 */
import { query } from "./_generated/server";
import { requireAdmin } from "./helpers/partnerAccess";

const HOUR = 60 * 60 * 1000;

type Row = { name: string; ran: number; failed: number; waiting: number; lastFailedAt: number | null; lastError: string | null; lastRunAt: number | null };

export const getJobHealth = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "jobHealth:getJobHealth");
    const since = Date.now() - 24 * HOUR;
    const runs = await ctx.db.system.query("_scheduled_functions").order("desc").take(5000);
    const byName = new Map<string, Row>();
    let scanned = 0;
    for (const r of runs) {
      if (r.scheduledTime < since) break;
      scanned++;
      const name = r.name.replace(/\.js:/, ":").replace(/\.js$/, "");
      const row = byName.get(name) ?? { name, ran: 0, failed: 0, waiting: 0, lastFailedAt: null, lastError: null, lastRunAt: null };
      const state = r.state.kind;
      if (state === "success") row.ran++;
      else if (state === "failed") {
        row.failed++;
        if (!row.lastFailedAt || (r.completedTime ?? r.scheduledTime) > row.lastFailedAt) {
          row.lastFailedAt = r.completedTime ?? r.scheduledTime;
          row.lastError = "error" in r.state ? String(r.state.error).slice(0, 300) : null;
        }
      } else if (state === "pending" || state === "inProgress") row.waiting++;
      row.lastRunAt = Math.max(row.lastRunAt ?? 0, r.completedTime ?? r.scheduledTime);
      byName.set(name, row);
    }
    const rows = [...byName.values()].sort((a, b) => b.failed - a.failed || b.waiting - a.waiting || a.name.localeCompare(b.name));
    return {
      rows,
      totals: { ran: rows.reduce((s, r) => s + r.ran, 0), failed: rows.reduce((s, r) => s + r.failed, 0), waiting: rows.reduce((s, r) => s + r.waiting, 0) },
      capped: runs.length >= 5000 && scanned === runs.length,
    };
  },
});
