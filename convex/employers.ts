/**
 * Company-paid care (owner, 8 Dec 2026: "build whats left", employer billing first).
 *
 * - Admins set up an employer: a company code for staff, optional work-email domains, a yearly
 *   limit per employee, and a credit limit when the company is invoiced monthly.
 * - The employer pays Rehabify by bank transfer; admins record it as a top-up. Each staff visit is
 *   taken from the balance (monthly-invoiced employers may go below zero, down to their limit).
 * - Staff book a Rehabify Care visit on the website and enter the company code at checkout: the
 *   visit is confirmed with no card payment, at the standard price, and the physio's payout is the
 *   same as any other visit. A refund goes back to the employer's balance (helpers/refunds.ts).
 * - The employer's statement shows who had a visit, when, the service and the price, never
 *   health details. The patient is told this at checkout.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { currentUser } from "./helpers/careAccess";
import { randomString } from "./helpers/partnerShared";
import { withoutDiscount } from "./helpers/promoMath";
import { moveEmployerMoney, nairaText } from "./helpers/employerLedger";
import { completeMarketplaceBookingCore } from "./marketplace/booking";
import { getService } from "../lib/rehabify-services";

const DAY = 24 * 60 * 60 * 1000;
const cleanCode = (code: string) => code.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
const cleanDomain = (d: string) => d.trim().toLowerCase().replace(/^@/, "");

// ─────────────────────────────────────────────────────────────────────────────
// Admin
// ─────────────────────────────────────────────────────────────────────────────

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "employers:list");
    const now = new Date();
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const employers = await ctx.db.query("employerAccounts").take(500);
    const rows = [];
    for (const e of employers) {
      const month = await ctx.db.query("employerLedger").withIndex("by_employer", (q) => q.eq("employerId", e._id).gte("at", monthStart)).take(2000);
      const visits = month.filter((r) => r.kind === "visit");
      rows.push({
        _id: e._id,
        name: e.name,
        code: e.code,
        active: e.active,
        emailDomains: e.emailDomains ?? [],
        perEmployeeYearlyNaira: e.perEmployeeYearlyNaira ?? null,
        creditLimitNaira: e.creditLimitNaira ?? null,
        contactName: e.contactName ?? null,
        contactEmail: e.contactEmail ?? null,
        balanceKobo: e.balanceKobo,
        monthVisits: visits.length,
        monthSpendKobo: visits.reduce((s, r) => s - r.amountKobo, 0),
        staffThisMonth: new Set(visits.map((r) => r.patientId)).size,
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const save = mutation({
  args: {
    id: v.optional(v.id("employerAccounts")),
    name: v.string(),
    code: v.string(),
    active: v.boolean(),
    emailDomains: v.array(v.string()),
    perEmployeeYearlyNaira: v.optional(v.number()),
    creditLimitNaira: v.optional(v.number()),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "employers:save");
    const name = args.name.trim().slice(0, 120);
    const code = cleanCode(args.code);
    if (name.length < 2) throw new ConvexError("Give the employer a name.");
    if (code.length < 4 || code.length > 20) throw new ConvexError("The company code needs 4 to 20 letters or numbers.");
    const clash = await ctx.db.query("employerAccounts").withIndex("by_code", (q) => q.eq("code", code)).first();
    if (clash && clash._id !== args.id) throw new ConvexError("Another employer already uses that code.");
    const promo = await ctx.db.query("promoCodes").withIndex("by_code", (q) => q.eq("code", code)).first();
    if (promo) throw new ConvexError("A promo code already uses that code. Choose another.");
    for (const n of [args.perEmployeeYearlyNaira, args.creditLimitNaira]) {
      if (n !== undefined && (!Number.isFinite(n) || n < 0)) throw new ConvexError("Limits are amounts in naira, zero or more.");
    }
    const emailDomains = [...new Set(args.emailDomains.map(cleanDomain).filter((d) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)))];
    const fields = {
      name,
      code,
      active: args.active,
      emailDomains,
      perEmployeeYearlyNaira: args.perEmployeeYearlyNaira || undefined,
      creditLimitNaira: args.creditLimitNaira || undefined,
      contactName: args.contactName?.trim().slice(0, 120) || undefined,
      contactEmail: args.contactEmail?.trim().toLowerCase().slice(0, 200) || undefined,
      updatedAt: Date.now(),
    };
    const id = args.id
      ? (await ctx.db.patch(args.id, fields), args.id)
      : await ctx.db.insert("employerAccounts", { ...fields, balanceKobo: 0, createdAt: Date.now(), createdBy: admin._id });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.id ? "employer_updated" : "employer_created",
      targetEntityType: "employer",
      targetEntityId: id,
      timestamp: Date.now(),
    });
    return { id };
  },
});

/** Money in from the employer (top-up), or a correction either way (adjustment, with a note). */
export const recordMoney = mutation({
  args: {
    employerId: v.id("employerAccounts"),
    kind: v.union(v.literal("top_up"), v.literal("adjustment")),
    amountNaira: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "employers:recordMoney");
    const employer = await ctx.db.get(args.employerId);
    if (!employer) throw new ConvexError("Employer not found.");
    const amountKobo = Math.round(args.amountNaira * 100);
    if (!Number.isFinite(amountKobo) || amountKobo === 0) throw new ConvexError("Enter an amount.");
    if (args.kind === "top_up" && amountKobo < 0) throw new ConvexError("A top-up is money in. Use an adjustment to take money off.");
    const note = args.note?.trim().slice(0, 300) || undefined;
    if (args.kind === "adjustment" && !note) throw new ConvexError("Say why you're adjusting the balance.");
    await moveEmployerMoney(ctx, employer, { kind: args.kind, amountKobo, note, by: admin._id });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.kind === "top_up" ? "employer_top_up" : "employer_adjustment",
      targetEntityType: "employer",
      targetEntityId: employer._id,
      details: { amountKobo },
      timestamp: Date.now(),
    });
    return { balanceKobo: employer.balanceKobo + amountKobo };
  },
});

/** What happened on the account between two dates: for the employer's monthly statement. */
export const statement = query({
  args: { employerId: v.id("employerAccounts"), from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "employers:statement");
    const employer = await ctx.db.get(args.employerId);
    if (!employer) return null;
    const rows = await ctx.db
      .query("employerLedger")
      .withIndex("by_employer", (q) => q.eq("employerId", args.employerId).gte("at", args.from).lt("at", args.to))
      .take(5000);
    const names = new Map<string, string>();
    const out = [];
    for (const r of rows) {
      let employee: string | null = null;
      if (r.patientId) {
        if (!names.has(r.patientId)) {
          const p = await ctx.db.get(r.patientId);
          names.set(r.patientId, p ? `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || p.email || "Employee" : "Employee");
        }
        employee = names.get(r.patientId)!;
      }
      let service: string | null = null;
      let visitAt: number | null = null;
      let bookingCode: string | null = null;
      if (r.bookingId) {
        const b = await ctx.db.get(r.bookingId);
        if (b) {
          service = (b.serviceId ? getService(b.serviceId)?.name : undefined) ?? "Physiotherapy session";
          visitAt = b.sessionDate ?? null;
          bookingCode = b.bookingCode ?? null;
        }
      }
      out.push({ at: r.at, kind: r.kind, amountKobo: r.amountKobo, employee, service, visitAt, bookingCode, note: r.note ?? null });
    }
    const spent = out.filter((r) => r.kind === "visit").reduce((s, r) => s - r.amountKobo, 0);
    const refunded = out.filter((r) => r.kind === "refund").reduce((s, r) => s + r.amountKobo, 0);
    const paidIn = out.filter((r) => r.kind === "top_up").reduce((s, r) => s + r.amountKobo, 0);
    return { employer: { name: employer.name, code: employer.code, balanceKobo: employer.balanceKobo }, rows: out, totals: { spent, refunded, paidIn } };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Checkout (patients)
// ─────────────────────────────────────────────────────────────────────────────

type Check = { employer: Doc<"employerAccounts">; priceKobo: number };

/** Can this patient's employer pay for this booking? Throws a clear reason when not. */
async function checkCover(ctx: MutationCtx, user: Doc<"users">, booking: Doc<"marketplaceBookings">, rawCode: string): Promise<Check> {
  const code = cleanCode(rawCode);
  if (code.length < 4) throw new ConvexError("Enter your company code.");
  const employer = await ctx.db.query("employerAccounts").withIndex("by_code", (q) => q.eq("code", code)).first();
  if (!employer || !employer.active) throw new ConvexError("That company code isn't valid. Check it with your HR team.");
  if (booking.accessAwardId) throw new ConvexError("This visit is booked at a Rehabify Access rate, so it can't go on a company account.");
  const domains = employer.emailDomains ?? [];
  if (domains.length > 0) {
    const domain = (user.email ?? "").toLowerCase().split("@")[1] ?? "";
    if (!domains.includes(domain)) {
      throw new ConvexError(`Sign in with your work email (…@${domains[0]}) to use this code.`);
    }
  }
  // The full price: any promo code comes off first, since the employer pays the standard price
  const priceKobo = (booking.undiscountedKobo ?? booking.serviceAmount) + (booking.totalAmount - booking.serviceAmount);
  if (employer.perEmployeeYearlyNaira) {
    const since = Date.now() - 365 * DAY;
    const mine = await ctx.db
      .query("employerLedger")
      .withIndex("by_patient_and_employer", (q) => q.eq("patientId", user._id).eq("employerId", employer._id))
      .take(500);
    const used = mine.filter((r) => r.at >= since && (r.kind === "visit" || r.kind === "refund")).reduce((s, r) => s - r.amountKobo, 0);
    const limit = employer.perEmployeeYearlyNaira * 100;
    if (used + priceKobo > limit) {
      throw new ConvexError(
        `Your employer covers up to ${nairaText(limit)} a year for you, and ${nairaText(Math.max(0, limit - used))} is left. Pay for this visit yourself, or ask your HR team.`
      );
    }
  }
  const floor = -(employer.creditLimitNaira ?? 0) * 100;
  if (employer.balanceKobo - priceKobo < floor) {
    throw new ConvexError("Your employer's account doesn't cover this visit right now. Pay for it yourself, or ask your HR team.");
  }
  return { employer, priceKobo };
}

async function patientBooking(ctx: MutationCtx, bookingId: Id<"marketplaceBookings">) {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Sign in to use your company code.");
  if (user.isDemo) throw new ConvexError("Company codes can't be used in the demo.");
  const booking = await ctx.db.get(bookingId);
  if (!booking || booking.patientId !== user._id) throw new ConvexError("Booking not found.");
  if (booking.paymentStatus !== "pending" || booking.bookingStatus === "cancelled") throw new ConvexError("This booking can't be paid now.");
  return { user, booking };
}

/** Check a company code at checkout without paying: the employer's name, or the reason it can't pay. */
export const checkCode = mutation({
  args: { bookingId: v.id("marketplaceBookings"), code: v.string() },
  handler: async (ctx, args) => {
    try {
      const { user, booking } = await patientBooking(ctx, args.bookingId);
      const { employer, priceKobo } = await checkCover(ctx, user, booking, args.code);
      return { ok: true as const, employerName: employer.name, priceNaira: priceKobo / 100 };
    } catch (err) {
      return { ok: false as const, message: err instanceof ConvexError ? String(err.data) : "That code couldn't be checked." };
    }
  },
});

/** The employer pays: the visit is confirmed with no card payment. All or nothing. */
export const payWithEmployer = mutation({
  args: { bookingId: v.id("marketplaceBookings"), code: v.string() },
  handler: async (ctx, args) => {
    const { user, booking: start } = await patientBooking(ctx, args.bookingId);
    // A promo code comes off: the employer pays the standard price
    let booking = start;
    if (booking.promoCode && booking.promoDiscountKobo) {
      await ctx.db.patch(booking._id, { ...withoutDiscount(booking), promoCode: undefined, updatedAt: Date.now() });
      for (const r of await ctx.db.query("promoRedemptions").withIndex("by_booking", (q) => q.eq("bookingId", booking._id)).collect()) {
        if (r.status === "applied") await ctx.db.patch(r._id, { status: "removed" });
      }
      booking = (await ctx.db.get(booking._id))!;
    }
    const { employer, priceKobo } = await checkCover(ctx, user, booking, args.code);
    await moveEmployerMoney(ctx, employer, { kind: "visit", amountKobo: -priceKobo, bookingId: booking._id, patientId: user._id });
    await ctx.db.patch(booking._id, { employerId: employer._id });
    const reference = `EMP-${employer.code}-${randomString(10, "ABCDEFGHJKMNPQRSTUVWXYZ23456789")}`;
    const result = await completeMarketplaceBookingCore(ctx, booking._id, { paymentReference: reference, paymentMethod: "employer", paidAmountKobo: priceKobo });
    // Anything but success undoes it all (the balance, the employer link): a mutation is all or nothing
    if (!result?.success) throw new ConvexError("The visit couldn't be confirmed. Please choose another time or try again.");
    return { ok: true, bookingId: booking._id, employerName: employer.name };
  },
});
