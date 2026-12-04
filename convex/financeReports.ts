/**
 * Admin › Finance › Accounting (with finance.ts):
 * - journal: a month's money in and out for the books: every receipt (payments and refunds) and
 *   every payout sent to a physio or clinic, as rows for a spreadsheet or accounting import.
 * - vatSummary: a year, month by month, split into Rehabify's own services that are usually
 *   VAT-able (clinic plans, Pro, Scribe top-ups, Joy months) and health services (care bookings
 *   and invoices) that are exempt. VAT is shown as included in the price at 7.5%. It's a starting
 *   point for the accountant, who confirms the treatment of each line.
 * Payments made with Paystack test keys are left out.
 */
import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";

const LAGOS = 60 * 60 * 1000;
const VAT_RATE = 0.075;
/** Rehabify's own (non-medical) services: subscriptions and software */
const VATABLE = new Set(["clinic_subscription", "physio_pro", "physio_scribe_topup", "physio_joy_month"]);
/** Health care: exempt from VAT */
const HEALTH = new Set(["marketplace_booking", "invoice"]);

const FOR_LABEL: Record<string, string> = {
  marketplace_booking: "Rehabify Care booking",
  invoice: "Invoice",
  flex: "Patient plan (Flex)",
  clinic_subscription: "Clinic plan",
  physio_pro: "Individual Pro",
  physio_scribe_topup: "Scribe top-up",
  physio_joy_month: "Joy month",
};

function monthBounds(month: string) {
  const [y, m] = month.split("-").map(Number);
  return { from: Date.UTC(y, m - 1, 1) - LAGOS, to: Date.UTC(y, m, 1) - LAGOS };
}
const day = (ms: number) => new Date(ms + LAGOS).toISOString().slice(0, 10);

async function receiptsBetween(ctx: Parameters<typeof requireAdmin>[0], from: number, to: number) {
  return (await ctx.db.query("receipts").withIndex("by_issued", (q) => q.gte("issuedAt", from - 2 * 24 * LAGOS).lt("issuedAt", to + 2 * 24 * LAGOS)).take(8000)).filter(
    (r) => r.paidAt >= from && r.paidAt < to && r.paystackMode !== "test"
  );
}

/** A month's journal: receipts (in), refunds (out) and payouts sent (out). */
export const journal = query({
  args: { month: v.string() },
  handler: async (ctx, { month }) => {
    await requireAdmin(ctx, "financeReports:journal");
    if (!/^\d{4}-\d{2}$/.test(month)) return null;
    const { from, to } = monthBounds(month);
    const receipts = await receiptsBetween(ctx, from, to);
    const rows: { date: string; type: string; document: string; for: string; relationship: string; description: string; amount: number; reference: string; channel: string }[] = [];
    for (const r of receipts) {
      const sign = r.kind === "refund" ? -1 : 1;
      rows.push({
        date: day(r.paidAt),
        type: r.kind === "refund" ? "Refund" : "Payment",
        document: r.number,
        for: FOR_LABEL[r.relatedType] ?? r.relatedType,
        relationship: r.relationship ?? "",
        description: r.description,
        amount: (sign * r.totalKobo) / 100,
        reference: r.reference ?? "",
        channel: r.paidOutside ? `Paid directly (${r.paidOutside.method})` : "Paystack",
      });
    }
    const payouts = (await ctx.db.query("payouts").withIndex("by_status", (q) => q.eq("status", "completed")).order("desc").take(5000)).filter(
      (p) => (p.completedAt ?? p.updatedAt) >= from && (p.completedAt ?? p.updatedAt) < to
    );
    const names = new Map<string, Doc<"users"> | null>();
    for (const p of payouts) {
      if (!names.has(p.userId)) names.set(p.userId, await ctx.db.get(p.userId));
      const u = names.get(p.userId);
      rows.push({
        date: day(p.completedAt ?? p.updatedAt),
        type: "Payout",
        document: p.transferReference ?? String(p._id),
        for: p.type === "clinic_earning" ? "Clinic payout" : "Physio payout",
        relationship: "",
        description: `To ${u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() : "a provider"}`,
        amount: -p.amount / 100,
        reference: p.transferReference ?? "",
        channel: "Paystack transfer",
      });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));
    const sum = (type: string) => Math.round(rows.filter((r) => r.type === type).reduce((s, r) => s + r.amount, 0) * 100) / 100;
    return { month, rows, totals: { payments: sum("Payment"), refunds: sum("Refund"), payouts: sum("Payout") }, capped: receipts.length >= 8000 };
  },
});

/** A year's VAT starting point, month by month (VAT included in the price at 7.5%). */
export const vatSummary = query({
  args: { year: v.number() },
  handler: async (ctx, { year }) => {
    await requireAdmin(ctx, "financeReports:vatSummary");
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const month = `${year}-${String(m).padStart(2, "0")}`;
      const { from, to } = monthBounds(month);
      if (from > Date.now()) break;
      const receipts = await receiptsBetween(ctx, from, to);
      let vatable = 0;
      let health = 0;
      let other = 0;
      for (const r of receipts) {
        const amount = (r.kind === "refund" ? -1 : 1) * r.totalKobo;
        // Money a clinic or physio collected themselves isn't Rehabify's supply
        if (r.paidOutside) continue;
        if (VATABLE.has(r.relatedType)) vatable += amount;
        else if (HEALTH.has(r.relatedType)) health += amount;
        else other += amount;
      }
      months.push({
        month,
        vatableNaira: vatable / 100,
        vatIncludedNaira: Math.round(((vatable * VAT_RATE) / (1 + VAT_RATE)) / 100 * 100) / 100,
        healthNaira: health / 100,
        otherNaira: other / 100,
      });
    }
    return {
      year,
      months,
      rate: VAT_RATE,
      vatableTypes: [...VATABLE].map((t) => FOR_LABEL[t] ?? t),
      healthTypes: [...HEALTH].map((t) => FOR_LABEL[t] ?? t),
    };
  },
});

/** Our Paystack receipts in a window, for the settlement check (finance.reconcileSettlements). */
export const paystackReceiptsBetween = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "financeReports:paystackReceiptsBetween");
    const rows = await receiptsBetween(ctx, args.from, args.to);
    return {
      references: rows
        .filter((r) => r.kind === "payment" && r.reference && !r.paidOutside)
        .map((r) => ({ reference: r.reference!, amountKobo: r.totalKobo, number: r.number, paidAt: r.paidAt })),
    };
  },
});
