/**
 * Clinic vouchers (clinicPackages.ts): discount codes taken off a payment request, a recorded
 * payment or a package sale. Here so clinicTools and clinicPackages can both use them.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

const toKobo = (naira: number) => Math.round(naira * 100);

export const normaliseVoucherCode = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

/** Why a voucher can't be used now, or null when it can. */
export function voucherProblem(voucher: Doc<"clinicVouchers"> | null, now: number): string | null {
  if (!voucher || !voucher.active) return "That voucher code isn't valid.";
  if (voucher.expiresAt !== undefined && voucher.expiresAt < now) return "That voucher has expired.";
  if (voucher.maxUses !== undefined && voucher.uses >= voucher.maxUses) return "That voucher has been used up.";
  return null;
}

function voucherDiscountKobo(voucher: Doc<"clinicVouchers">, amountKobo: number) {
  const raw = voucher.kind === "percent" ? Math.round((amountKobo * voucher.value) / 100) : toKobo(voucher.value);
  // Something is always left to pay: a voucher never makes a payment free
  return Math.max(0, Math.min(raw, amountKobo - 100));
}

/** Whose voucher: a clinic's (its id), or an independent physio's own ({ physioId }). */
export type VoucherOwner = Id<"clinics"> | { clinicId?: Id<"clinics">; physioId?: Id<"users"> };

/** The owner's voucher with this code (already normalised), or null. */
export async function findVoucher(ctx: QueryCtx, owner: VoucherOwner, clean: string) {
  const clinicId = typeof owner === "string" ? owner : owner.clinicId;
  if (clinicId) {
    return await ctx.db
      .query("clinicVouchers")
      .withIndex("by_clinic_and_code", (q) => q.eq("clinicId", clinicId).eq("code", clean))
      .first();
  }
  const physioId = typeof owner === "string" ? undefined : owner.physioId;
  if (!physioId) return null;
  const rows = await ctx.db
    .query("clinicVouchers")
    .withIndex("by_physio_and_code", (q) => q.eq("physioId", physioId).eq("code", clean))
    .collect();
  return rows.find((v) => !v.clinicId) ?? null;
}

/**
 * The discount a voucher gives on an amount, and the voucher to count as used once the payment
 * is saved. Throws a clear message when the code can't be used.
 */
export async function voucherFor(ctx: QueryCtx, owner: VoucherOwner, code: string | undefined, amountKobo: number) {
  const clean = code ? normaliseVoucherCode(code) : "";
  if (!clean) return null;
  const voucher = await findVoucher(ctx, owner, clean);
  const problem = voucherProblem(voucher, Date.now());
  if (problem) throw new ConvexError(problem);
  const discountKobo = voucherDiscountKobo(voucher!, amountKobo);
  if (discountKobo <= 0) throw new ConvexError("That voucher doesn't take anything off this amount.");
  return { voucher: voucher!, discountKobo, label: voucher!.kind === "percent" ? `${voucher!.value}% off` : `₦${voucher!.value.toLocaleString("en-NG")} off` };
}

/** Counts one use of a voucher (after the payment it discounted is saved). */
export async function redeemVoucher(ctx: MutationCtx, voucher: Doc<"clinicVouchers">) {
  const fresh = await ctx.db.get(voucher._id);
  if (!fresh) return;
  await ctx.db.patch(voucher._id, { uses: fresh.uses + 1 });
}

