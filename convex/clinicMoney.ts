/**
 * Staff pay, expenses and profit for clinics (owner, 4 Dec 2026). The owner sets how each
 * clinician is paid (per attended visit, a share of what their visits bring in, or a salary with
 * an optional top-up), sees each month's pay worked out from attended visits and marks it paid,
 * keeps the clinic's expenses (monthly ones repeat by themselves), and sees the month's real
 * profit: money in (patients and HMOs) less expenses, supplies and staff pay.
 *
 * Only the owner and full-access team members: pay is private.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc } from "./_generated/dataModel";
import { getClinicMemberOrNull, getClinicStaffUserIds, isClinicAdmin, requireClinicWrite, type ClinicMember } from "./clinicTools";
import { hmoPaidBetween } from "./clinicHmo";
import { logClinicActivity } from "./helpers/clinicActivity";
import { zonedDateKey, zonedDateTimeToUtc } from "./helpers/lagosTime";

const ZONE = "Africa/Lagos";
const toKobo = (naira: number) => Math.round(naira * 100);
const toNaira = (kobo: number) => Math.round(kobo) / 100;

export const EXPENSE_CATEGORIES = [
  "Rent",
  "Power and diesel",
  "Internet and phone",
  "Equipment",
  "Repairs",
  "Marketing",
  "Software",
  "Transport",
  "Training",
  "Tax and levies",
  "Bank charges",
  "Cleaning",
  "Other",
] as const;

/** "2026-11" → the month's start and end (Lagos time). */
export function monthRange(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new ConvexError("Pick a month.");
  const [y, m] = month.split("-").map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  return { start: zonedDateTimeToUtc(`${month}-01`, "00:00", ZONE), end: zonedDateTimeToUtc(`${next}-01`, "00:00", ZONE) };
}

const thisMonth = () => zonedDateKey(Date.now(), ZONE).slice(0, 7);

function shiftMonth(month: string, by: number) {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

async function adminMember(ctx: QueryCtx): Promise<ClinicMember | null> {
  const member = await getClinicMemberOrNull(ctx);
  return member && isClinicAdmin(member) ? member : null;
}

async function requireAdmin(ctx: QueryCtx) {
  const member = await requireClinicWrite(ctx, undefined, { allowBillingReadOnly: true });
  if (!isClinicAdmin(member)) throw new ConvexError("Only the clinic owner or someone with full access can see pay and profit.");
  return member;
}

/** What the clinic kept from a paid invoice: all of it in person, Paystack's split online. */
function invoiceNetKobo(inv: Doc<"invoices">) {
  const total = inv.totalAmount || 0;
  const refunded = inv.refundedAmount ?? 0;
  const offline = inv.paymentMethod && inv.paymentMethod !== "paystack";
  if (offline) return total - refunded;
  const fee = inv.feeBreakdown?.platformFee ?? inv.platformFeeAmount ?? 0;
  const share = inv.feeBreakdown?.physiotherapistEarnings ?? inv.physiotherapistShare ?? total - fee;
  return share - (inv.stampDutyAmount ?? 0) - refunded;
}

/** Money in for a period: patients' payments (net of fees) and HMO payments. */
/** The clinic's paid invoices (read once per query: a busy clinic has thousands). */
function paidInvoices(ctx: QueryCtx, clinic: Doc<"clinics">) {
  return ctx.db
    .query("invoices")
    .withIndex("by_clinic_id_and_status", (q) => q.eq("clinicId", clinic._id).eq("status", "paid"))
    .collect();
}

async function moneyIn(ctx: QueryCtx, clinic: Doc<"clinics">, start: number, end: number, preloaded?: Doc<"invoices">[]) {
  const paid = preloaded ?? (await paidInvoices(ctx, clinic));
  let patientsKobo = 0;
  let grossKobo = 0;
  let count = 0;
  for (const inv of paid) {
    if (inv.paystackMode === "test") continue;
    const at = inv.paymentDate ?? inv._creationTime;
    if (at < start || at >= end) continue;
    patientsKobo += invoiceNetKobo(inv);
    grossKobo += inv.totalAmount || 0;
    count++;
  }
  const hmoKobo = await hmoPaidBetween(ctx, clinic._id, start, end);
  return { patientsKobo, grossKobo, feesKobo: grossKobo - patientsKobo, hmoKobo, payments: count };
}

/** Expenses and supplies bought (Inventory) in a period. */
async function moneyOut(ctx: QueryCtx, clinic: Doc<"clinics">, start: number, end: number) {
  const [expenses, purchases] = await Promise.all([
    ctx.db.query("clinicExpenses").withIndex("by_clinic_and_date", (q) => q.eq("clinicId", clinic._id).gte("spentAt", start).lt("spentAt", end)).collect(),
    ctx.db.query("clinicPurchases").withIndex("by_clinic_and_date", (q) => q.eq("clinicId", clinic._id).gte("purchasedAt", start).lt("purchasedAt", end)).collect(),
  ]);
  const suppliesKobo = purchases.reduce(
    (s, p) => s + (p.totalKobo ?? p.lines.reduce((t, l) => t + (l.unitCostKobo ?? 0) * l.quantity, 0)),
    0
  );
  return { expenses, expensesKobo: expenses.reduce((s, e) => s + e.amountKobo, 0), suppliesKobo, purchases: purchases.length };
}

/**
 * What an attended visit brought in, for pay that's a share: its HMO bill, its share of a package,
 * the invoice it was billed on, or the clinic's price for the service.
 */
export async function visitValues(ctx: QueryCtx, clinic: Doc<"clinics">, visits: Doc<"appointments">[]) {
  const invoiceShare = new Map<string, number>();
  if (visits.length > 0) {
    const invoices = await ctx.db.query("invoices").withIndex("by_clinic_id_and_status", (q) => q.eq("clinicId", clinic._id).eq("status", "paid")).collect();
    for (const inv of invoices) {
      const ids = inv.relatedAppointmentIds ?? [];
      for (const id of ids) invoiceShare.set(id, (invoiceShare.get(id) ?? 0) + Math.round((inv.totalAmount || 0) / ids.length));
    }
  }
  const prices = new Map((clinic.priceList ?? []).map((p) => [p.name.trim().toLowerCase(), toKobo(p.priceNaira)]));
  const packages = new Map<string, Doc<"patientPackages"> | null>();
  const values = new Map<string, { kobo: number; source: "hmo" | "package" | "invoice" | "price" | "none" }>();
  for (const visit of visits) {
    const hmo = await ctx.db.query("hmoClaimLines").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (hmo) {
      values.set(visit._id, { kobo: hmo.amountKobo, source: "hmo" });
      continue;
    }
    const use = await ctx.db.query("packageUses").withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id)).first();
    if (use && !use.skipped) {
      if (!packages.has(use.patientPackageId)) packages.set(use.patientPackageId, await ctx.db.get(use.patientPackageId));
      const pkg = packages.get(use.patientPackageId);
      if (pkg) {
        values.set(visit._id, { kobo: Math.round(pkg.priceKobo / Math.max(1, pkg.sessionsTotal)), source: "package" });
        continue;
      }
    }
    const billed = invoiceShare.get(visit._id);
    if (billed !== undefined) {
      values.set(visit._id, { kobo: billed, source: "invoice" });
      continue;
    }
    const price = prices.get(visit.serviceType.trim().toLowerCase());
    values.set(visit._id, price !== undefined ? { kobo: price, source: "price" } : { kobo: 0, source: "none" });
  }
  return values;
}

function payFor(rule: Doc<"clinicPayRules"> | null, visits: number, valueKobo: number) {
  if (!rule) return 0;
  const part = (kind: "per_visit" | "percent" | "salary", amount: number) =>
    kind === "per_visit" ? toKobo(amount) * visits : kind === "percent" ? Math.round((valueKobo * amount) / 100) : toKobo(amount);
  return part(rule.kind, rule.amount) + (rule.kind === "salary" && rule.bonusKind && rule.bonusAmount ? part(rule.bonusKind, rule.bonusAmount) : 0);
}

// ─────────────────────────────────────────────────────────────────────────────
// The month
// ─────────────────────────────────────────────────────────────────────────────

/** Billing › Staff pay & expenses for one month. */
export const getMonth = query({
  args: { month: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const member = await adminMember(ctx);
    if (!member) return { allowed: false as const };
    const { clinic } = member;
    const month = args.month ?? thisMonth();
    const { start, end } = monthRange(month);

    // Each clinician's attended visits, their pay rule and whether the month is marked paid
    const staffIds = [...(await getClinicStaffUserIds(ctx, clinic))].filter((id) => id !== clinic.ownerId);
    const [rules, runs, visitsAll] = await Promise.all([
      ctx.db.query("clinicPayRules").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect(),
      ctx.db.query("clinicPayRuns").withIndex("by_clinic_and_month", (q) => q.eq("clinicId", clinic._id).eq("month", month)).collect(),
      ctx.db.query("appointments").withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinic._id).gte("startTime", start).lt("startTime", end)).collect(),
    ]);
    const attended = visitsAll.filter((a) => a.status === "completed" && !a.isRecordOnly);
    const needValues = new Set(rules.filter((r) => r.kind === "percent" || r.bonusKind === "percent").map((r) => r.clinicianId));
    const values = await visitValues(ctx, clinic, attended.filter((a) => needValues.has(a.physiotherapistId)));

    const staff = [];
    let payKobo = 0;
    for (const id of staffIds) {
      const user = await ctx.db.get(id);
      if (!user) continue;
      const rule = rules.find((r) => r.clinicianId === id) ?? null;
      const mine = attended.filter((a) => a.physiotherapistId === id);
      const valueKobo = mine.reduce((s, a) => s + (values.get(a._id)?.kobo ?? 0), 0);
      const unpriced = mine.filter((a) => values.get(a._id)?.source === "none").length;
      const dueKobo = payFor(rule, mine.length, valueKobo);
      const run = runs.find((r) => r.clinicianId === id) ?? null;
      payKobo += run ? run.amountKobo : dueKobo;
      if (!rule && mine.length === 0 && !run && user.status && user.status !== "active") continue;
      staff.push({
        clinicianId: id,
        name: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Clinician",
        rule: rule ? { kind: rule.kind, amount: rule.amount, bonusKind: rule.bonusKind ?? null, bonusAmount: rule.bonusAmount ?? null } : null,
        visits: mine.length,
        valueNaira: needValues.has(id) ? toNaira(valueKobo) : null,
        unpricedVisits: needValues.has(id) ? unpriced : 0,
        dueNaira: toNaira(dueKobo),
        paid: run ? { amountNaira: toNaira(run.amountKobo), paidAt: run.paidAt, method: run.method ?? null } : null,
      });
    }

    const [moneyInNow, out] = await Promise.all([moneyIn(ctx, clinic, start, end), moneyOut(ctx, clinic, start, end)]);
    const inKobo = moneyInNow.patientsKobo + moneyInNow.hmoKobo;
    const costKobo = out.expensesKobo + out.suppliesKobo + payKobo;
    return {
      allowed: true as const,
      month,
      isCurrent: month === thisMonth(),
      categories: EXPENSE_CATEGORIES,
      income: {
        patientsNaira: toNaira(moneyInNow.patientsKobo),
        feesNaira: toNaira(moneyInNow.feesKobo),
        hmoNaira: toNaira(moneyInNow.hmoKobo),
        totalNaira: toNaira(inKobo),
        payments: moneyInNow.payments,
      },
      costs: {
        expensesNaira: toNaira(out.expensesKobo),
        suppliesNaira: toNaira(out.suppliesKobo),
        staffNaira: toNaira(payKobo),
        totalNaira: toNaira(costKobo),
      },
      profitNaira: toNaira(inKobo - costKobo),
      staff: staff.sort((a, b) => b.visits - a.visits),
      expenses: out.expenses
        .sort((a, b) => b.spentAt - a.spentAt)
        .map((e) => ({
          _id: e._id,
          spentAt: e.spentAt,
          category: e.category,
          amountNaira: toNaira(e.amountKobo),
          paidTo: e.paidTo ?? null,
          note: e.note ?? null,
          monthly: Boolean(e.monthly),
          repeated: Boolean(e.repeatOf),
        })),
    };
  },
});

/** Money in, costs and profit for the last six months (staff pay as marked paid). */
export const getTrend = query({
  args: { month: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const member = await adminMember(ctx);
    if (!member) return null;
    const last = args.month ?? thisMonth();
    const paid = await paidInvoices(ctx, member.clinic);
    const rows = [];
    for (let i = 5; i >= 0; i--) {
      const month = shiftMonth(last, -i);
      const { start, end } = monthRange(month);
      const [money, out, runs] = await Promise.all([
        moneyIn(ctx, member.clinic, start, end, paid),
        moneyOut(ctx, member.clinic, start, end),
        ctx.db.query("clinicPayRuns").withIndex("by_clinic_and_month", (q) => q.eq("clinicId", member.clinic._id).eq("month", month)).collect(),
      ]);
      const inKobo = money.patientsKobo + money.hmoKobo;
      const costKobo = out.expensesKobo + out.suppliesKobo + runs.reduce((s, r) => s + r.amountKobo, 0);
      rows.push({ month, inNaira: toNaira(inKobo), costNaira: toNaira(costKobo), profitNaira: toNaira(inKobo - costKobo) });
    }
    return rows;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Staff pay
// ─────────────────────────────────────────────────────────────────────────────

export const setPayRule = mutation({
  args: {
    clinicianId: v.id("users"),
    kind: v.union(v.literal("per_visit"), v.literal("percent"), v.literal("salary"), v.literal("none")),
    amount: v.optional(v.number()),
    bonusKind: v.optional(v.union(v.literal("per_visit"), v.literal("percent"))),
    bonusAmount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const member = await requireAdmin(ctx);
    const staff = await getClinicStaffUserIds(ctx, member.clinic);
    if (!staff.has(args.clinicianId) || args.clinicianId === member.clinic.ownerId) throw new ConvexError("Choose a clinician on your team.");
    const existing = await ctx.db
      .query("clinicPayRules")
      .withIndex("by_clinic_and_clinician", (q) => q.eq("clinicId", member.clinic._id).eq("clinicianId", args.clinicianId))
      .first();
    if (args.kind === "none") {
      if (existing) await ctx.db.delete(existing._id);
      return { success: true };
    }
    const check = (kind: string, amount: number | undefined, label: string) => {
      if (amount === undefined || !Number.isFinite(amount) || amount <= 0) throw new ConvexError(`Enter the ${label}.`);
      if (kind === "percent" && amount > 100) throw new ConvexError("A share can't be more than 100%.");
      if (amount > 50_000_000) throw new ConvexError(`The ${label} looks too large.`);
    };
    check(args.kind, args.amount, args.kind === "percent" ? "percentage" : "amount");
    if (args.kind === "salary" && args.bonusKind) check(args.bonusKind, args.bonusAmount, "top-up");
    const fields = {
      kind: args.kind,
      amount: args.amount!,
      bonusKind: args.kind === "salary" ? args.bonusKind : undefined,
      bonusAmount: args.kind === "salary" && args.bonusKind ? args.bonusAmount : undefined,
      updatedAt: Date.now(),
      updatedBy: member.user._id,
    };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("clinicPayRules", { clinicId: member.clinic._id, clinicianId: args.clinicianId, ...fields });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "clinic_pay_rule_set",
      entityType: "user",
      entityId: args.clinicianId,
      details: { kind: args.kind },
    });
    return { success: true };
  },
});

export const markPaid = mutation({
  args: {
    clinicianId: v.id("users"),
    month: v.string(),
    amountNaira: v.number(),
    visits: v.number(),
    method: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const member = await requireAdmin(ctx);
    monthRange(args.month);
    if (!Number.isFinite(args.amountNaira) || args.amountNaira < 0 || args.amountNaira > 100_000_000) throw new ConvexError("Enter the amount paid.");
    const staff = await getClinicStaffUserIds(ctx, member.clinic);
    if (!staff.has(args.clinicianId)) throw new ConvexError("Choose a clinician on your team.");
    const existing = (
      await ctx.db.query("clinicPayRuns").withIndex("by_clinic_and_month", (q) => q.eq("clinicId", member.clinic._id).eq("month", args.month)).collect()
    ).find((r) => r.clinicianId === args.clinicianId);
    const fields = {
      amountKobo: toKobo(args.amountNaira),
      visits: Math.max(0, Math.round(args.visits)),
      paidAt: Date.now(),
      method: args.method?.trim().slice(0, 40) || undefined,
      note: args.note?.trim().slice(0, 300) || undefined,
      createdBy: member.user._id,
    };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("clinicPayRuns", { clinicId: member.clinic._id, clinicianId: args.clinicianId, month: args.month, ...fields });
    await logClinicActivity(ctx, {
      clinicId: member.clinic._id,
      actorUserId: member.user._id,
      action: "clinic_staff_paid",
      entityType: "user",
      entityId: args.clinicianId,
      details: { month: args.month },
    });
    return { success: true };
  },
});

export const undoPaid = mutation({
  args: { clinicianId: v.id("users"), month: v.string() },
  handler: async (ctx, args) => {
    const member = await requireAdmin(ctx);
    const run = (
      await ctx.db.query("clinicPayRuns").withIndex("by_clinic_and_month", (q) => q.eq("clinicId", member.clinic._id).eq("month", args.month)).collect()
    ).find((r) => r.clinicianId === args.clinicianId);
    if (run) await ctx.db.delete(run._id);
    return { success: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Expenses
// ─────────────────────────────────────────────────────────────────────────────

export const saveExpense = mutation({
  args: {
    expenseId: v.optional(v.id("clinicExpenses")),
    spentAt: v.number(),
    category: v.string(),
    amountNaira: v.number(),
    paidTo: v.optional(v.string()),
    note: v.optional(v.string()),
    monthly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const member = await requireAdmin(ctx);
    if (!Number.isFinite(args.spentAt) || args.spentAt > Date.now() + 31 * 86400000 || args.spentAt < Date.now() - 3 * 366 * 86400000) {
      throw new ConvexError("Pick the day it was paid.");
    }
    if (!(args.amountNaira > 0) || args.amountNaira > 500_000_000) throw new ConvexError("Enter the amount.");
    const category = args.category.trim().slice(0, 60);
    if (!category) throw new ConvexError("Choose a category.");
    const fields = {
      spentAt: args.spentAt,
      category,
      amountKobo: toKobo(args.amountNaira),
      paidTo: args.paidTo?.trim().slice(0, 100) || undefined,
      note: args.note?.trim().slice(0, 300) || undefined,
      monthly: args.monthly || undefined,
    };
    if (args.expenseId) {
      const expense = await ctx.db.get(args.expenseId);
      if (!expense || expense.clinicId !== member.clinic._id) throw new ConvexError("Expense not found.");
      await ctx.db.patch(expense._id, fields);
      return { expenseId: expense._id };
    }
    const expenseId = await ctx.db.insert("clinicExpenses", { clinicId: member.clinic._id, ...fields, createdAt: Date.now(), createdBy: member.user._id });
    return { expenseId };
  },
});

export const deleteExpense = mutation({
  args: { expenseId: v.id("clinicExpenses") },
  handler: async (ctx, { expenseId }) => {
    const member = await requireAdmin(ctx);
    const expense = await ctx.db.get(expenseId);
    if (!expense || expense.clinicId !== member.clinic._id) throw new ConvexError("Expense not found.");
    await ctx.db.delete(expenseId);
    // Copies already made of a monthly expense stay; it just stops repeating
    return { success: true };
  },
});

/**
 * Monthly expenses (rent, internet…) are copied into the new month on its first day, once.
 * Runs daily; only copies a monthly expense whose latest copy is from an earlier month.
 */
export const repeatMonthlyExpenses = internalMutation({
  args: {},
  handler: async (ctx) => {
    const month = thisMonth();
    const { start } = monthRange(month);
    const originals = await ctx.db.query("clinicExpenses").withIndex("by_monthly", (q) => q.eq("monthly", true)).take(2000);
    let copied = 0;
    for (const expense of originals) {
      if (expense.spentAt >= start) continue;
      const copies = await ctx.db
        .query("clinicExpenses")
        .withIndex("by_clinic_and_date", (q) => q.eq("clinicId", expense.clinicId).gte("spentAt", start))
        .collect();
      if (copies.some((c) => c.repeatOf === expense._id)) continue;
      // Same day of the month (or the month's last day)
      const day = Math.min(Number(zonedDateKey(expense.spentAt, ZONE).slice(8, 10)), 28);
      await ctx.db.insert("clinicExpenses", {
        clinicId: expense.clinicId,
        spentAt: zonedDateTimeToUtc(`${month}-${String(day).padStart(2, "0")}`, "09:00", ZONE),
        category: expense.category,
        amountKobo: expense.amountKobo,
        paidTo: expense.paidTo,
        note: expense.note,
        repeatOf: expense._id,
        createdAt: Date.now(),
      });
      copied++;
    }
    return { copied };
  },
});

