"use node";
/**
 * Admin › Finance › Accounting (owner, 4 Dec 2026: no VAT report, no check of Paystack's
 * settlements against our records, and no accounting export).
 * - Settlement check (this file, Node): asks Paystack which payments it settled to the bank in a
 *   date range and matches them, by reference, against our receipts.
 * The month's journal and the VAT summary are queries in financeReports.ts.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action } from "./_generated/server";

type Settlement = { id: number; status: string; total_amount: number; effective_amount?: number; total_fees?: number; settlement_date?: string; createdAt?: string };

const receiptsRef = makeFunctionReference<
  "query",
  { from: number; to: number },
  { references: { reference: string; amountKobo: number; number: string; paidAt: number }[] }
>("financeReports:paystackReceiptsBetween");

async function paystack<T>(path: string, secret: string): Promise<T> {
  const res = await fetch(`https://api.paystack.co${path}`, { headers: { Authorization: `Bearer ${secret}` } });
  if (!res.ok) throw new ConvexError(`Paystack answered ${res.status}. Check the secret key, or try a shorter range.`);
  return (await res.json()) as T;
}

/** Paystack's settlements in [from, to] (YYYY-MM-DD) matched against our receipts by reference. */
export const reconcileSettlements = action({
  args: { from: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.from) || !/^\d{4}-\d{2}-\d{2}$/.test(args.to)) throw new ConvexError("Pick a start and end date.");
    const fromMs = Date.parse(`${args.from}T00:00:00+01:00`);
    const toMs = Date.parse(`${args.to}T23:59:59+01:00`);
    if (!(toMs > fromMs) || toMs - fromMs > 62 * 24 * 60 * 60 * 1000) throw new ConvexError("Pick a range of up to two months.");
    // Admin only: the receipts query checks it (and the page it's on)
    const ours = await ctx.runQuery(receiptsRef, { from: fromMs - 7 * 24 * 60 * 60 * 1000, to: toMs });
    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) throw new ConvexError("Paystack isn't set up on this deployment.");

    const list = await paystack<{ data: Settlement[] }>(`/settlement?from=${args.from}&to=${args.to}&perPage=100`, secret);
    const settlements = list.data ?? [];
    const settledRefs = new Map<string, { amount: number; settlementId: number }>();
    for (const s of settlements.slice(0, 31)) {
      let page = 1;
      while (page <= 5) {
        const tx = await paystack<{ data: { reference: string; amount: number }[]; meta?: { pageCount?: number } }>(
          `/settlement/${s.id}/transactions?perPage=100&page=${page}`,
          secret
        );
        for (const t of tx.data ?? []) settledRefs.set(t.reference, { amount: t.amount, settlementId: s.id });
        if (!tx.meta?.pageCount || page >= tx.meta.pageCount) break;
        page++;
      }
    }
    const receiptByRef = new Map(ours.references.map((r) => [r.reference, r]));
    const noReceipt = [...settledRefs.entries()]
      .filter(([ref]) => !receiptByRef.has(ref))
      .map(([reference, s]) => ({ reference, amountNaira: s.amount / 100, settlementId: s.settlementId }));
    const amountDiffers = [...settledRefs.entries()]
      .filter(([ref, s]) => receiptByRef.has(ref) && receiptByRef.get(ref)!.amountKobo !== s.amount)
      .map(([reference, s]) => ({ reference, settledNaira: s.amount / 100, receiptNaira: receiptByRef.get(reference)!.amountKobo / 100, receipt: receiptByRef.get(reference)!.number }));
    const notSettled = ours.references
      .filter((r) => r.paidAt >= fromMs && r.paidAt <= toMs && !settledRefs.has(r.reference))
      .map((r) => ({ reference: r.reference, amountNaira: r.amountKobo / 100, receipt: r.number, paidAt: r.paidAt }));
    return {
      settlements: settlements.map((s) => ({
        id: s.id,
        status: s.status,
        date: s.settlement_date ?? s.createdAt ?? null,
        totalNaira: (s.total_amount ?? 0) / 100,
        feesNaira: (s.total_fees ?? 0) / 100,
        paidOutNaira: (s.effective_amount ?? s.total_amount ?? 0) / 100,
      })),
      settledCount: settledRefs.size,
      noReceipt: noReceipt.slice(0, 200),
      amountDiffers: amountDiffers.slice(0, 200),
      notSettled: notSettled.slice(0, 200),
    };
  },
});
