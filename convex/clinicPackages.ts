/**
 * Session packages and vouchers for clinics (owner, 4 Dec 2026). Clinics sell "5 sessions" or
 * "10 sessions" paid upfront: the package is sold on an invoice (asked for or recorded as paid),
 * and every visit the patient attends at the clinic uses one session until none are left. Visits
 * billed to an HMO don't use one. Vouchers are discount codes the clinic gives out, taken off a
 * payment request, a recorded payment or a package sale.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  assertPatientInClinic,
  canUseArea,
  getClinicMemberOrNull,
  insertClinicInvoice,
  requireClinicWrite,
  type ClinicMember,
} from "./clinicTools";
import { offlinePaidAt, settleClinicInvoiceOffline } from "./helpers/clinicOfflinePayment";
import { logClinicActivity } from "./helpers/clinicActivity";
import { normaliseVoucherCode, redeemVoucher, voucherFor, voucherProblem } from "./helpers/clinicVouchers";
import { isUsablePackage, releasePackageUse, usePackageForVisit } from "./helpers/packageSessions";

const DAY = 24 * 60 * 60 * 1000;
const toKobo = (naira: number) => Math.round(naira * 100);
const toNaira = (kobo: number) => Math.round(kobo) / 100;

function requiredText(value: string, label: string, max = 80) {
  const text = value.trim();
  if (!text) throw new ConvexError(`Enter the ${label.toLowerCase()}.`);
  if (text.length > max) throw new ConvexError(`${label} is too long (${max} characters at most).`);
  return text;
}

async function log(ctx: MutationCtx, member: ClinicMember, action: string, entityType: string, entityId: string, details: Record<string, unknown>, patientId?: Id<"users">) {
  await logClinicActivity(ctx, { clinicId: member.clinic._id, actorUserId: member.user._id, action, entityType, entityId, patientId, details });
}

// ─────────────────────────────────────────────────────────────────────────────
// Vouchers
// ─────────────────────────────────────────────────────────────────────────────

/** For the payment forms: what a code takes off, before anything is saved. */
export const checkVoucher = query({
  args: { code: v.string(), amountNaira: v.number() },
  handler: async (ctx, { code, amountNaira }) => {
    const member = await getClinicMemberOrNull(ctx, "billing");
    if (!member) return { ok: false as const, message: "Sign in to your clinic." };
    try {
      const found = await voucherFor(ctx, member.clinic._id, code, toKobo(Math.max(0, amountNaira)));
      if (!found) return { ok: false as const, message: "Enter a code." };
      return { ok: true as const, discountNaira: toNaira(found.discountKobo), label: found.label, code: found.voucher.code };
    } catch (err) {
      return { ok: false as const, message: err instanceof ConvexError ? String(err.data) : "That voucher code isn't valid." };
    }
  },
});

export const listVouchers = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "billing");
    if (!member) return [];
    const now = Date.now();
    const vouchers = await ctx.db.query("clinicVouchers").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    return vouchers
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((voucher) => ({
        _id: voucher._id,
        code: voucher.code,
        kind: voucher.kind,
        value: voucher.value,
        maxUses: voucher.maxUses ?? null,
        uses: voucher.uses,
        expiresAt: voucher.expiresAt ?? null,
        active: voucher.active,
        note: voucher.note ?? null,
        usable: voucherProblem(voucher, now) === null,
      }));
  },
});

export const saveVoucher = mutation({
  args: {
    voucherId: v.optional(v.id("clinicVouchers")),
    code: v.string(),
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(),
    maxUses: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    active: v.optional(v.boolean()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "billing", { allowBillingReadOnly: true });
    const code = normaliseVoucherCode(args.code);
    if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new ConvexError("Use 3 to 24 letters or numbers for the code, e.g. JAN10.");
    if (args.kind === "percent" && !(args.value > 0 && args.value <= 90)) throw new ConvexError("A percentage voucher takes 1% to 90% off.");
    if (args.kind === "amount" && !(args.value > 0 && args.value <= 10_000_000)) throw new ConvexError("Enter how many naira the voucher takes off.");
    if (args.maxUses !== undefined && (!Number.isInteger(args.maxUses) || args.maxUses < 1 || args.maxUses > 100_000)) {
      throw new ConvexError("Uses must be a whole number from 1.");
    }
    if (args.expiresAt !== undefined && !Number.isFinite(args.expiresAt)) throw new ConvexError("Pick a valid end date.");
    const clash = await ctx.db
      .query("clinicVouchers")
      .withIndex("by_clinic_and_code", (q) => q.eq("clinicId", member.clinic._id).eq("code", code))
      .first();
    if (clash && clash._id !== args.voucherId) throw new ConvexError(`You already have a voucher ${code}.`);
    const fields = {
      code,
      kind: args.kind,
      value: Math.round(args.value * 100) / 100,
      maxUses: args.maxUses,
      expiresAt: args.expiresAt,
      note: args.note?.trim().slice(0, 200) || undefined,
    };
    if (args.voucherId) {
      const voucher = await ctx.db.get(args.voucherId);
      if (!voucher || voucher.clinicId !== member.clinic._id) throw new ConvexError("Voucher not found.");
      await ctx.db.patch(voucher._id, { ...fields, active: args.active ?? voucher.active });
      return { voucherId: voucher._id };
    }
    const voucherId = await ctx.db.insert("clinicVouchers", { clinicId: member.clinic._id, ...fields, uses: 0, active: true, createdAt: Date.now() });
    await log(ctx, member, "clinic_voucher_created", "clinicVoucher", voucherId, { code });
    return { voucherId };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// The packages a clinic sells
// ─────────────────────────────────────────────────────────────────────────────

export const listPackages = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return [];
    const packages = await ctx.db.query("clinicPackages").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect();
    return packages
      .sort((a, b) => Number(b.active) - Number(a.active) || a.sessions - b.sessions)
      .map((p) => ({ _id: p._id, name: p.name, sessions: p.sessions, priceNaira: p.priceNaira, validDays: p.validDays ?? null, active: p.active }));
  },
});

export const savePackage = mutation({
  args: {
    packageId: v.optional(v.id("clinicPackages")),
    name: v.string(),
    sessions: v.number(),
    priceNaira: v.number(),
    validDays: v.optional(v.number()),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "billing", { allowBillingReadOnly: true });
    const name = requiredText(args.name, "Package name");
    if (!Number.isInteger(args.sessions) || args.sessions < 2 || args.sessions > 100) throw new ConvexError("A package has 2 to 100 sessions.");
    if (!(args.priceNaira > 0) || args.priceNaira > 100_000_000) throw new ConvexError("Enter the package price.");
    if (args.validDays !== undefined && (!Number.isInteger(args.validDays) || args.validDays < 7 || args.validDays > 730)) {
      throw new ConvexError("A package can last 7 to 730 days, or leave it empty for no limit.");
    }
    const fields = { name, sessions: args.sessions, priceNaira: args.priceNaira, validDays: args.validDays, updatedAt: Date.now() };
    if (args.packageId) {
      const existing = await ctx.db.get(args.packageId);
      if (!existing || existing.clinicId !== member.clinic._id) throw new ConvexError("Package not found.");
      await ctx.db.patch(existing._id, { ...fields, active: args.active ?? existing.active });
      return { packageId: existing._id };
    }
    const count = (await ctx.db.query("clinicPackages").withIndex("by_clinic", (q) => q.eq("clinicId", member.clinic._id)).collect()).length;
    if (count >= 50) throw new ConvexError("You can keep up to 50 packages.");
    const packageId = await ctx.db.insert("clinicPackages", { clinicId: member.clinic._id, ...fields, active: true, createdAt: Date.now() });
    await log(ctx, member, "clinic_package_created", "clinicPackage", packageId, { name, sessions: args.sessions });
    return { packageId };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Packages patients bought
// ─────────────────────────────────────────────────────────────────────────────


/** What the clinic and the patient see of a package: sessions left and whether it can still be used. */
function packageView(pkg: Doc<"patientPackages">, now: number) {
  const expired = pkg.status === "active" && pkg.expiresAt !== undefined && pkg.expiresAt < now;
  return {
    _id: pkg._id,
    name: pkg.name,
    sessionsTotal: pkg.sessionsTotal,
    sessionsUsed: pkg.sessionsUsed,
    sessionsLeft: Math.max(0, pkg.sessionsTotal - pkg.sessionsUsed),
    priceNaira: toNaira(pkg.priceKobo),
    soldAt: pkg.soldAt,
    expiresAt: pkg.expiresAt ?? null,
    status: expired ? ("expired" as const) : pkg.status,
    invoiceId: pkg.invoiceId ?? null,
    note: pkg.note ?? null,
  };
}

/** A patient's packages with the visits each one paid for. */
export const getPatientPackages = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member || (!canUseArea(member, "billing") && !canUseArea(member, "appointments") && !canUseArea(member, "patients"))) return null;
    const now = Date.now();
    const packages = await ctx.db
      .query("patientPackages")
      .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", member.clinic._id).eq("patientId", patientId))
      .collect();
    const rows = [];
    for (const pkg of packages.sort((a, b) => b.soldAt - a.soldAt)) {
      const uses = (await ctx.db.query("packageUses").withIndex("by_package", (q) => q.eq("patientPackageId", pkg._id)).collect()).filter((u) => !u.skipped);
      const visits = await Promise.all(uses.map((u) => ctx.db.get(u.appointmentId)));
      const invoice = pkg.invoiceId ? await ctx.db.get(pkg.invoiceId) : null;
      rows.push({
        ...packageView(pkg, now),
        paid: invoice ? invoice.status === "paid" : null,
        uses: uses
          .map((u, i) => ({ _id: u._id, appointmentId: u.appointmentId, at: visits[i]?.startTime ?? u.usedAt, how: u.how, service: visits[i]?.serviceType ?? null }))
          .sort((a, b) => b.at - a.at),
      });
    }
    return { canSell: canUseArea(member, "billing"), packages: rows };
  },
});

/** Sessions left for a patient's usable package, for the booking and visit screens. */
export async function activePackageSummary(ctx: QueryCtx, clinicId: Id<"clinics">, patientId: Id<"users">) {
  const now = Date.now();
  const packages = await ctx.db
    .query("patientPackages")
    .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId))
    .collect();
  const usable = packages.filter((p) => isUsablePackage(p, now));
  if (usable.length === 0) return null;
  return { name: usable[0].name, sessionsLeft: usable.reduce((s, p) => s + p.sessionsTotal - p.sessionsUsed, 0) };
}

export const getPatientPackageSummary = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return null;
    return await activePackageSummary(ctx, member.clinic._id, patientId);
  },
});

/**
 * Sell a package to a patient: an invoice for its price (less any voucher), asked for or recorded
 * as already paid, and the sessions ready to use from today.
 */
export const sellPackage = mutation({
  args: {
    patientId: v.id("users"),
    packageId: v.optional(v.id("clinicPackages")),
    // A one-off package not on the list
    custom: v.optional(v.object({ name: v.string(), sessions: v.number(), priceNaira: v.number(), validDays: v.optional(v.number()) })),
    voucherCode: v.optional(v.string()),
    payment: v.union(
      v.object({ mode: v.literal("request") }),
      v.object({ mode: v.literal("record"), method: v.union(v.literal("cash"), v.literal("bank_transfer"), v.literal("pos")), paidAt: v.optional(v.number()) })
    ),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "billing", { allowBillingReadOnly: true });
    const { clinic } = member;
    await assertPatientInClinic(ctx, clinic, args.patientId);

    let spec: { name: string; sessions: number; priceNaira: number; validDays?: number; packageId?: Id<"clinicPackages"> };
    if (args.packageId) {
      const pkg = await ctx.db.get(args.packageId);
      if (!pkg || pkg.clinicId !== clinic._id) throw new ConvexError("Package not found.");
      if (!pkg.active) throw new ConvexError(`${pkg.name} is no longer sold.`);
      spec = { name: pkg.name, sessions: pkg.sessions, priceNaira: pkg.priceNaira, validDays: pkg.validDays, packageId: pkg._id };
    } else if (args.custom) {
      const c = args.custom;
      if (!Number.isInteger(c.sessions) || c.sessions < 2 || c.sessions > 100) throw new ConvexError("A package has 2 to 100 sessions.");
      if (!(c.priceNaira > 0)) throw new ConvexError("Enter the package price.");
      if (c.validDays !== undefined && (!Number.isInteger(c.validDays) || c.validDays < 7 || c.validDays > 730)) {
        throw new ConvexError("A package can last 7 to 730 days, or leave it empty for no limit.");
      }
      spec = { name: requiredText(c.name, "Package name"), sessions: c.sessions, priceNaira: c.priceNaira, validDays: c.validDays };
    } else {
      throw new ConvexError("Choose a package.");
    }

    const priceKobo = toKobo(spec.priceNaira);
    const voucher = await voucherFor(ctx, clinic._id, args.voucherCode, priceKobo);
    const description = `${spec.name} (${spec.sessions} sessions)`;
    const paidAt = args.payment.mode === "record" ? offlinePaidAt(args.payment.paidAt) : undefined;
    const created = await insertClinicInvoice(ctx, clinic, {
      patientId: args.patientId,
      items: [{ description, quantity: 1, unitPrice: priceKobo, totalPrice: priceKobo }],
      issuedById: member.user._id,
      notifyPatient: args.payment.mode === "request",
      discountKobo: voucher?.discountKobo,
      notes: voucher ? `Voucher ${voucher.voucher.code} (${voucher.label})` : undefined,
      dueDate: paidAt,
    });
    if (args.payment.mode === "record") {
      const invoice = await ctx.db.get(created.invoiceId);
      if (!invoice) throw new ConvexError("Could not save the payment, please try again.");
      await settleClinicInvoiceOffline(ctx, clinic, invoice, args.payment.method, paidAt!);
    }
    if (voucher) await redeemVoucher(ctx, voucher.voucher);

    const soldAt = paidAt ?? Date.now();
    const patientPackageId = await ctx.db.insert("patientPackages", {
      clinicId: clinic._id,
      patientId: args.patientId,
      packageId: spec.packageId,
      name: spec.name,
      sessionsTotal: spec.sessions,
      sessionsUsed: 0,
      priceKobo: priceKobo - (voucher?.discountKobo ?? 0),
      invoiceId: created.invoiceId,
      soldAt,
      soldBy: member.user._id,
      // To the end of the last day
      expiresAt: spec.validDays ? soldAt + spec.validDays * DAY : undefined,
      status: "active",
      note: args.note?.trim().slice(0, 300) || undefined,
    });
    await log(ctx, member, "clinic_package_sold", "patientPackage", patientPackageId, { name: spec.name, sessions: spec.sessions, invoiceNumber: created.invoiceNumber }, args.patientId);
    return { patientPackageId, invoiceId: created.invoiceId, invoiceNumber: created.invoiceNumber };
  },
});

/** The clinic counts a visit against a package by hand (or undoes it). */
export const setVisitPackageUse = mutation({
  args: { appointmentId: v.id("appointments"), use: v.boolean() },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, undefined, { allowBillingReadOnly: true });
    if (!canUseArea(member, "billing") && !canUseArea(member, "appointments")) {
      throw new ConvexError("Your role doesn't include Billing or Appointments.");
    }
    const visit = await ctx.db.get(args.appointmentId);
    if (!visit || visit.clinicId !== member.clinic._id) throw new ConvexError("Visit not found.");
    if (args.use) {
      if (visit.status !== "completed") throw new ConvexError("Mark the visit as attended first.");
      // Taken off by hand before: counting it again is a fresh decision
      const skipped = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
      if (skipped?.skipped) await ctx.db.delete(skipped._id);
      const result = await usePackageForVisit(ctx, visit, "manual", member.user._id);
      if (!result) throw new ConvexError("No package with sessions left covers this visit, or it's already counted or billed to an HMO.");
      await log(ctx, member, "clinic_package_session_used", "appointment", visit._id, { sessionsLeft: result.sessionsLeft }, visit.patientId);
      return { sessionsLeft: result.sessionsLeft };
    }
    const released = await releasePackageUse(ctx, visit._id, "clinic");
    if (!released) throw new ConvexError("This visit isn't counted against a package.");
    await log(ctx, member, "clinic_package_session_returned", "appointment", visit._id, {}, visit.patientId);
    return { sessionsLeft: null };
  },
});

/** Stop a package (refunded or sold by mistake). Its used sessions stay on record. */
export const cancelPatientPackage = mutation({
  args: { patientPackageId: v.id("patientPackages"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "billing", { allowBillingReadOnly: true });
    const pkg = await ctx.db.get(args.patientPackageId);
    if (!pkg || pkg.clinicId !== member.clinic._id) throw new ConvexError("Package not found.");
    if (pkg.status === "cancelled") return { success: true };
    await ctx.db.patch(pkg._id, { status: "cancelled", note: [pkg.note, args.reason?.trim() && `Stopped: ${args.reason.trim()}`].filter(Boolean).join(" · ").slice(0, 400) || undefined });
    await log(ctx, member, "clinic_package_cancelled", "patientPackage", pkg._id, { name: pkg.name, used: pkg.sessionsUsed }, pkg.patientId);
    return { success: true };
  },
});

/** Packages with sessions left that ran past their end date are closed (daily). */
export const closeExpiredPackages = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const active = await ctx.db.query("patientPackages").withIndex("by_status", (q) => q.eq("status", "active")).take(2000);
    let closed = 0;
    for (const pkg of active) {
      if (pkg.expiresAt !== undefined && pkg.expiresAt < now) {
        await ctx.db.patch(pkg._id, { status: "expired" });
        closed++;
      }
    }
    return { closed };
  },
});

/**
 * Catches visits marked attended any other way (booked as a past visit, or by older screens) for
 * patients with a usable package: runs every 15 minutes over the last two days of visits.
 */
export const countRecentPackageVisits = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const active = await ctx.db.query("patientPackages").withIndex("by_status", (q) => q.eq("status", "active")).take(2000);
    let counted = 0;
    const seen = new Set<string>();
    for (const pkg of active) {
      const key = `${pkg.clinicId}:${pkg.patientId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const visits = await ctx.db
        .query("appointments")
        .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", pkg.patientId).gte("startTime", Math.max(pkg.soldAt - 7 * DAY, now - 2 * DAY)).lte("startTime", now))
        .collect();
      for (const visit of visits) {
        if (visit.clinicId !== pkg.clinicId || visit.status !== "completed") continue;
        if (await usePackageForVisit(ctx, visit, "auto")) counted++;
      }
    }
    return { counted };
  },
});

/** Billing › Packages: packages patients are using now, and what packages brought in this month. */
export const getPackagesOverview = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx, "billing");
    if (!member) return null;
    const now = Date.now();
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const all = await ctx.db
      .query("patientPackages")
      .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", member.clinic._id))
      .collect();
    const active = all.filter((p) => p.status === "active");
    const names = new Map<string, string>();
    for (const id of new Set(active.map((p) => p.patientId))) {
      const patient = await ctx.db.get(id);
      names.set(id, patient ? `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "Patient" : "Patient");
    }
    const rows = active
      .map((p) => ({ ...packageView(p, now), patientId: p.patientId, patientName: names.get(p.patientId) ?? "Patient" }))
      .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.sessionsLeft - b.sessionsLeft);
    return {
      stats: {
        activeCount: rows.filter((r) => r.status === "active").length,
        sessionsLeft: rows.filter((r) => r.status === "active").reduce((s, r) => s + r.sessionsLeft, 0),
        soldThisMonthNaira: toNaira(all.filter((p) => p.soldAt >= startOfMonth && p.status !== "cancelled").reduce((s, p) => s + p.priceKobo, 0)),
        soldThisMonthCount: all.filter((p) => p.soldAt >= startOfMonth && p.status !== "cancelled").length,
      },
      active: rows,
    };
  },
});
