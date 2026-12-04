/**
 * Promo codes and invite-a-friend rewards for Rehabify Care bookings (owner, 4 Dec 2026: no
 * platform promo codes or referral rewards).
 * - Admins make codes (percent or naira off, uses, new patients only, end date).
 * - Each patient has an invite code: a friend gets money off their first Care booking and, once
 *   the friend has paid, the patient gets a one-time reward code. Amounts are admin settings; the
 *   programme is off until an admin turns it on.
 * - A code is taken off the booking before checkout, out of Rehabify's own share only: the
 *   physio's payout never changes, and the discount is capped so Rehabify's part (after the card
 *   fee) can't go below zero. Uses are counted when the booking is paid.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { currentUser } from "./helpers/careAccess";
import { getOpsSetting, setOpsSetting } from "./helpers/opsSettings";
import { insertNotification } from "./helpers/pushNotify";

const DAY = 24 * 60 * 60 * 1000;
const REFERRAL_KEY = "referral_programme";
type ReferralSettings = { enabled: boolean; friendDiscountNaira: number; referrerRewardNaira: number; rewardDays: number };
const REFERRAL_DEFAULTS: ReferralSettings = { enabled: false, friendDiscountNaira: 1000, referrerRewardNaira: 1000, rewardDays: 90 };

const clean = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

async function referralSettings(ctx: QueryCtx): Promise<ReferralSettings> {
  return { ...REFERRAL_DEFAULTS, ...(await getOpsSetting<Partial<ReferralSettings>>(ctx, REFERRAL_KEY, {})) };
}

/** Has this patient paid for a Rehabify Care booking before (any but this one)? */
async function hasPaidBefore(ctx: QueryCtx, patientId: Id<"users">, exceptBookingId?: Id<"marketplaceBookings">) {
  const bookings = await ctx.db.query("marketplaceBookings").withIndex("by_patient", (q) => q.eq("patientId", patientId)).take(200);
  return bookings.some((b) => b._id !== exceptBookingId && b.paymentStatus === "completed");
}

/** The most Rehabify can take off this booking: its own share after the card fee. */
function maxDiscount(booking: Doc<"marketplaceBookings">) {
  const base = booking.undiscountedKobo ?? booking.serviceAmount;
  const rehabify = (booking.rehabifyEarnings ?? booking.platformFee ?? 0) + (booking.promoDiscountKobo ?? 0);
  const fee = booking.paystackFeeEstimateKobo ?? booking.paystackFee ?? 0;
  return Math.max(0, Math.min(rehabify - fee, base - 100));
}

type Resolved = { discountKobo: number; label: string; promo: Doc<"promoCodes"> | null; referrerUserId?: Id<"users"> };

/** What a code takes off this booking for this patient, or a clear reason it can't be used. */
async function resolveCode(ctx: QueryCtx, booking: Doc<"marketplaceBookings">, patient: Doc<"users">, raw: string): Promise<Resolved> {
  const code = clean(raw);
  if (code.length < 3) throw new ConvexError("Enter the code.");
  const base = booking.undiscountedKobo ?? booking.serviceAmount;
  const cap = maxDiscount(booking);
  if (cap <= 0) throw new ConvexError("Codes can't be used on this booking.");

  // An invite code from another patient
  const invite = await ctx.db.query("patientReferralCodes").withIndex("by_code", (q) => q.eq("code", code)).first();
  if (invite) {
    const settings = await referralSettings(ctx);
    if (!settings.enabled) throw new ConvexError("Invite codes aren't being used right now.");
    if (invite.userId === patient._id) throw new ConvexError("That's your own invite code: share it with a friend instead.");
    if (await hasPaidBefore(ctx, patient._id, booking._id)) throw new ConvexError("Invite codes are for a first booking.");
    return { discountKobo: Math.min(cap, Math.round(settings.friendDiscountNaira * 100)), label: "Invite from a friend", promo: null, referrerUserId: invite.userId };
  }

  const promo = await ctx.db.query("promoCodes").withIndex("by_code", (q) => q.eq("code", code)).first();
  if (!promo || !promo.active) throw new ConvexError("That code isn't valid.");
  if (promo.expiresAt !== undefined && promo.expiresAt < Date.now()) throw new ConvexError("That code has ended.");
  if (promo.maxUses !== undefined && promo.uses >= promo.maxUses) throw new ConvexError("That code has been used up.");
  if (promo.ownerUserId && promo.ownerUserId !== patient._id) throw new ConvexError("That code belongs to someone else.");
  if (promo.newPatientsOnly && (await hasPaidBefore(ctx, patient._id, booking._id))) throw new ConvexError("That code is for a first booking.");
  const used = await ctx.db.query("promoRedemptions").withIndex("by_patient", (q) => q.eq("patientId", patient._id)).collect();
  if (used.some((r) => r.code === code && r.status === "paid")) throw new ConvexError("You've already used that code.");
  const raw2 = promo.kind === "percent" ? Math.round((base * promo.value) / 100) : Math.round(promo.value * 100);
  const discountKobo = Math.min(cap, raw2);
  if (discountKobo <= 0) throw new ConvexError("That code doesn't take anything off this booking.");
  return { discountKobo, label: promo.kind === "percent" ? `${promo.value}% off` : `₦${promo.value.toLocaleString("en-NG")} off`, promo };
}

async function bookingForPatient(ctx: QueryCtx, bookingId: Id<"marketplaceBookings">) {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Please sign in to use a code.");
  const booking = await ctx.db.get(bookingId);
  if (!booking || booking.patientId !== user._id) throw new ConvexError("Booking not found.");
  if (booking.paymentStatus !== "pending" || booking.bookingStatus === "cancelled") throw new ConvexError("This booking can't take a code now.");
  return { user, booking };
}

/** Puts the booking back to its price without a code. */
async function clearCode(ctx: MutationCtx, booking: Doc<"marketplaceBookings">) {
  if (!booking.promoCode || !booking.promoDiscountKobo) return booking;
  const d = booking.promoDiscountKobo;
  await ctx.db.patch(booking._id, {
    serviceAmount: booking.serviceAmount + d,
    totalAmount: booking.totalAmount + d,
    platformFee: (booking.platformFee ?? 0) + d,
    rehabifyEarnings: (booking.rehabifyEarnings ?? 0) + d,
    promoCode: undefined,
    promoDiscountKobo: undefined,
    undiscountedKobo: undefined,
    updatedAt: Date.now(),
  });
  const applied = await ctx.db.query("promoRedemptions").withIndex("by_booking", (q) => q.eq("bookingId", booking._id)).collect();
  for (const r of applied) if (r.status === "applied") await ctx.db.patch(r._id, { status: "removed" });
  return (await ctx.db.get(booking._id))!;
}

// ─────────────────────────────────────────────────────────────────────────────
// Checkout (patients)
// ─────────────────────────────────────────────────────────────────────────────

/** Check a code without changing anything, for the checkout field. */
export const previewCode = query({
  args: { bookingId: v.id("marketplaceBookings"), code: v.string() },
  handler: async (ctx, args) => {
    try {
      const { user, booking } = await bookingForPatient(ctx, args.bookingId);
      const r = await resolveCode(ctx, booking, user, args.code);
      const base = booking.undiscountedKobo ?? booking.serviceAmount;
      return { ok: true as const, label: r.label, discountNaira: r.discountKobo / 100, payNaira: (base - r.discountKobo) / 100 };
    } catch (err) {
      return { ok: false as const, message: err instanceof ConvexError ? String(err.data) : "That code isn't valid." };
    }
  },
});

/** Take a code off the booking (replacing any earlier one). The checkout then charges the new price. */
export const applyCode = mutation({
  args: { bookingId: v.id("marketplaceBookings"), code: v.string() },
  handler: async (ctx, args) => {
    const { user, booking: start } = await bookingForPatient(ctx, args.bookingId);
    const booking = await clearCode(ctx, start);
    const r = await resolveCode(ctx, booking, user, args.code);
    const d = r.discountKobo;
    await ctx.db.patch(booking._id, {
      undiscountedKobo: booking.serviceAmount,
      serviceAmount: booking.serviceAmount - d,
      totalAmount: booking.totalAmount - d,
      platformFee: Math.max(0, (booking.platformFee ?? 0) - d),
      rehabifyEarnings: (booking.rehabifyEarnings ?? 0) - d,
      promoCode: clean(args.code),
      promoDiscountKobo: d,
      updatedAt: Date.now(),
    });
    await ctx.db.insert("promoRedemptions", {
      bookingId: booking._id,
      patientId: user._id,
      code: clean(args.code),
      promoCodeId: r.promo?._id,
      referrerUserId: r.referrerUserId,
      discountKobo: d,
      status: "applied",
      createdAt: Date.now(),
    });
    return { label: r.label, discountNaira: d / 100, payNaira: (booking.serviceAmount - d) / 100 };
  },
});

export const removeCode = mutation({
  args: { bookingId: v.id("marketplaceBookings") },
  handler: async (ctx, args) => {
    const { booking } = await bookingForPatient(ctx, args.bookingId);
    const fresh = await clearCode(ctx, booking);
    return { payNaira: fresh.serviceAmount / 100 };
  },
});

/**
 * The booking was paid (marketplace/booking.ts): its code's use is counted, and an invited
 * friend's first payment gives the patient who invited them a reward code.
 */
export async function onPromoBookingPaid(ctx: MutationCtx, booking: Doc<"marketplaceBookings">) {
  if (!booking.promoCode) return;
  const rows = await ctx.db.query("promoRedemptions").withIndex("by_booking", (q) => q.eq("bookingId", booking._id)).collect();
  const r = rows.find((x) => x.status === "applied" && x.code === booking.promoCode);
  if (!r) return;
  const now = Date.now();
  await ctx.db.patch(r._id, { status: "paid", paidAt: now });
  if (r.promoCodeId) {
    const promo = await ctx.db.get(r.promoCodeId);
    if (promo) await ctx.db.patch(promo._id, { uses: promo.uses + 1, ...(promo.source === "referral_reward" ? { active: false } : {}) });
  }
  if (r.referrerUserId) {
    const settings = await referralSettings(ctx);
    if (!settings.enabled || settings.referrerRewardNaira <= 0) return;
    const code = `THANKS${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    await ctx.db.insert("promoCodes", {
      code,
      kind: "amount",
      value: settings.referrerRewardNaira,
      maxUses: 1,
      uses: 0,
      newPatientsOnly: false,
      expiresAt: now + settings.rewardDays * DAY,
      active: true,
      source: "referral_reward",
      ownerUserId: r.referrerUserId,
      note: `A friend you invited booked (${booking._id})`,
      createdAt: now,
    });
    await insertNotification(ctx, {
      userId: r.referrerUserId,
      type: "system_alert",
      priority: "medium",
      status: "pending",
      createdAt: now,
      payload: {
        title: `A friend you invited booked: ₦${settings.referrerRewardNaira.toLocaleString("en-NG")} off your next visit`,
        body: `Use code ${code} when you pay for your next Rehabify visit (within ${settings.rewardDays} days).`,
        link: "/dashboard/patient/appointments",
        data: { actionUrl: "/dashboard/patient/appointments" },
      },
    });
  }
}

/** The patient's invite code and rewards, for "Invite a friend". Null when the programme is off. */
export const myInvite = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return null;
    const settings = await referralSettings(ctx);
    if (!settings.enabled) return null;
    const mine = await ctx.db.query("patientReferralCodes").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const rewards = (await ctx.db.query("promoCodes").withIndex("by_owner", (q) => q.eq("ownerUserId", user._id)).collect()).filter(
      (p) => p.active && p.uses < (p.maxUses ?? 1) && (p.expiresAt === undefined || p.expiresAt > Date.now())
    );
    return {
      code: mine?.code ?? null,
      friendDiscountNaira: settings.friendDiscountNaira,
      referrerRewardNaira: settings.referrerRewardNaira,
      rewards: rewards.map((p) => ({ code: p.code, naira: p.value, expiresAt: p.expiresAt ?? null })),
    };
  },
});

/** Makes the patient's invite code the first time they open "Invite a friend". */
export const createMyInviteCode = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") throw new ConvexError("Only patients have invite codes.");
    const existing = await ctx.db.query("patientReferralCodes").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (existing) return { code: existing.code };
    const stem = (user.firstName ?? "FRIEND").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 8) || "FRIEND";
    for (let i = 0; i < 20; i++) {
      const code = `${stem}${Math.floor(1000 + Math.random() * 9000)}`;
      const taken =
        (await ctx.db.query("patientReferralCodes").withIndex("by_code", (q) => q.eq("code", code)).first()) ??
        (await ctx.db.query("promoCodes").withIndex("by_code", (q) => q.eq("code", code)).first());
      if (taken) continue;
      await ctx.db.insert("patientReferralCodes", { userId: user._id, code, createdAt: Date.now() });
      return { code };
    }
    throw new ConvexError("Couldn't make a code. Please try again.");
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Promo codes
// ─────────────────────────────────────────────────────────────────────────────

export const adminList = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "promoCodes:adminList");
    const codes = (await ctx.db.query("promoCodes").order("desc").take(300)).filter((p) => p.source === "admin");
    const rows = [];
    for (const p of codes) {
      const paid = await ctx.db.query("promoRedemptions").withIndex("by_code", (q) => q.eq("code", p.code).eq("status", "paid")).take(1000);
      rows.push({ ...p, discountGivenNaira: paid.reduce((s, r) => s + r.discountKobo, 0) / 100 });
    }
    const invites = await ctx.db.query("promoRedemptions").order("desc").take(1000);
    const invitePaid = invites.filter((r) => r.referrerUserId && r.status === "paid");
    return {
      codes: rows,
      referral: await referralSettings(ctx),
      referralStats: { friendsBooked: invitePaid.length, discountGivenNaira: invitePaid.reduce((s, r) => s + r.discountKobo, 0) / 100 },
    };
  },
});

export const adminSaveCode = mutation({
  args: {
    id: v.optional(v.id("promoCodes")),
    code: v.string(),
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(),
    maxUses: v.optional(v.number()),
    newPatientsOnly: v.boolean(),
    expiresAt: v.optional(v.number()),
    active: v.boolean(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "promoCodes:adminSaveCode");
    const code = clean(args.code);
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new ConvexError("Use 3 to 24 letters or numbers, e.g. WELCOME10.");
    if (args.kind === "percent" && !(args.value > 0 && args.value <= 100)) throw new ConvexError("A percentage is 1 to 100.");
    if (args.kind === "amount" && !(args.value > 0 && args.value <= 1_000_000)) throw new ConvexError("Enter the naira off.");
    if (args.maxUses !== undefined && (!Number.isInteger(args.maxUses) || args.maxUses < 1)) throw new ConvexError("Uses must be a whole number from 1.");
    const clash =
      (await ctx.db.query("promoCodes").withIndex("by_code", (q) => q.eq("code", code)).first()) ??
      (await ctx.db.query("patientReferralCodes").withIndex("by_code", (q) => q.eq("code", code)).first());
    if (clash && clash._id !== args.id) throw new ConvexError(`${code} is already a code.`);
    const fields = {
      code,
      kind: args.kind,
      value: args.value,
      maxUses: args.maxUses,
      newPatientsOnly: args.newPatientsOnly,
      expiresAt: args.expiresAt,
      active: args.active,
      note: args.note?.trim().slice(0, 200) || undefined,
    };
    let id = args.id;
    if (id) {
      const existing = await ctx.db.get(id);
      if (!existing || existing.source !== "admin") throw new ConvexError("Code not found.");
      await ctx.db.patch(id, fields);
    } else {
      id = await ctx.db.insert("promoCodes", { ...fields, uses: 0, source: "admin", createdBy: admin._id, createdAt: Date.now() });
    }
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.id ? "promo_code_changed" : "promo_code_created",
      targetEntityType: "promoCode",
      targetEntityId: id,
      details: { code, kind: args.kind, value: args.value, active: args.active },
      timestamp: Date.now(),
    });
    return { id };
  },
});

export const adminSaveReferral = mutation({
  args: { enabled: v.boolean(), friendDiscountNaira: v.number(), referrerRewardNaira: v.number(), rewardDays: v.number() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "promoCodes:adminSaveReferral");
    for (const [n, label] of [
      [args.friendDiscountNaira, "Friend's discount"],
      [args.referrerRewardNaira, "Reward"],
    ] as const) {
      if (!(n >= 0 && n <= 100_000)) throw new ConvexError(`${label} must be ₦0 to ₦100,000.`);
    }
    if (!Number.isInteger(args.rewardDays) || args.rewardDays < 7 || args.rewardDays > 365) throw new ConvexError("Rewards last 7 to 365 days.");
    await setOpsSetting(ctx, REFERRAL_KEY, args, admin._id);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "referral_programme_saved",
      targetEntityType: "opsSettings",
      targetEntityId: REFERRAL_KEY,
      details: args,
      timestamp: Date.now(),
    });
    return { success: true };
  },
});
