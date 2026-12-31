/**
 * A physio's earnings for a year, for their records and tax (owner, 4 Dec 2026: no earnings
 * export or annual summary). Two sources:
 * - Rehabify payouts (network work): what Rehabify paid them, by the day it was paid.
 * - Their own patients' invoices (independent work): what patients paid them, by the day paid.
 * Clinic invoices are the clinic's income, not the physio's, so they're left out.
 * Amounts in naira (outside Nigeria, their own currency for own invoices).
 */
import { ConvexError, v } from "convex/values";
import { query } from "./helpers/spaceServer";
import { currentUser } from "./helpers/careAccess";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LAGOS_OFFSET = 60 * 60 * 1000;
const monthOf = (ms: number) => new Date(ms + LAGOS_OFFSET).getUTCMonth();
const day = (ms: number) => new Date(ms + LAGOS_OFFSET).toISOString().slice(0, 10);

export const yearStatement = query({
  args: { year: v.number() },
  handler: async (ctx, { year }) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist") return null;
    if (!Number.isInteger(year) || year < 2020 || year > 2100) throw new ConvexError("Pick a year.");
    const from = Date.UTC(year, 0, 1) - LAGOS_OFFSET;
    const to = Date.UTC(year + 1, 0, 1) - LAGOS_OFFSET;
    const rows: { date: string; source: string; description: string; patient: string; amount: number; currency: string; reference: string }[] = [];
    const monthly = MONTHS.map((m) => ({ month: m, rehabify: 0, own: 0 }));

    // Rehabify payouts paid to them this year
    const payouts = await ctx.db.query("payouts").withIndex("by_user_and_status", (q) => q.eq("userId", user._id).eq("status", "completed")).collect();
    for (const p of payouts) {
      const paidAt = p.completedAt ?? p.processedAt ?? p.updatedAt;
      if (p.type !== "physiotherapist_earning" || paidAt < from || paidAt >= to) continue;
      const naira = Math.round(p.amount) / 100;
      monthly[monthOf(paidAt)].rehabify += naira;
      rows.push({
        date: day(paidAt),
        source: "Rehabify payout",
        description: p.reason === "late_cancellation" ? "Late cancellation (50%)" : p.reason === "no_show" ? "Patient missed the session" : "Session",
        patient: "",
        amount: naira,
        currency: "NGN",
        reference: p.transferReference ?? "",
      });
    }

    // Their own patients' invoices, paid this year
    const invoices = await ctx.db.query("invoices").withIndex("by_physiotherapist_id", (q) => q.eq("physiotherapistId", user._id)).collect();
    const names = new Map<string, string>();
    for (const inv of invoices) {
      if (inv.clinicId || (inv.status !== "paid" && inv.status !== "partial_payment")) continue;
      const paidAt = inv.paymentDate ?? inv.issueDate;
      if (paidAt < from || paidAt >= to) continue;
      const paid = Math.round(inv.paidAmount ?? inv.totalAmount) / 100;
      if (!(paid > 0)) continue;
      if (!names.has(inv.patientId)) {
        const p = await ctx.db.get(inv.patientId);
        names.set(inv.patientId, p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() : "");
      }
      monthly[monthOf(paidAt)].own += paid;
      rows.push({
        date: day(paidAt),
        source: "Own patient",
        description: inv.items.map((i) => i.description).join("; ").slice(0, 200),
        patient: names.get(inv.patientId) ?? "",
        amount: paid,
        currency: inv.currency ?? "NGN",
        reference: inv.invoiceNumber,
      });
    }

    rows.sort((a, b) => a.date.localeCompare(b.date));
    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      year,
      name: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
      totals: {
        rehabify: round(monthly.reduce((s, m) => s + m.rehabify, 0)),
        own: round(monthly.reduce((s, m) => s + m.own, 0)),
      },
      monthly: monthly.map((m) => ({ ...m, rehabify: round(m.rehabify), own: round(m.own) })),
      rows,
    };
  },
});
