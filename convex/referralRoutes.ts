/**
 * Referral routes (clinic feedback, 30 Dec 2026): the pharmacies, doctors and health centres that
 * send a practice its patients. Each has a profile, the patients it sent, what those patients have
 * paid, and an optional rebate: a share of what they pay, or a set amount for each patient who
 * pays. Rebates are worked out from paid invoices (refunds and voided invoices come off by
 * themselves) and the practice records what it has paid the route. No money moves here.
 *
 * Anyone who looks after patients can pick a route and add one by name. Money and terms need
 * Billing. A practice is a clinic or a solo physio (helpers/practiceScope.ts).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { offlinePaidAt } from "./helpers/clinicOfflinePayment";
import { assertPatientInPractice, fullName, getPractice, getPracticeOrNull, logPracticeActivity, practiceCan, practiceKey, type Practice } from "./helpers/practiceScope";
import {
  linkPatientRoute,
  ownsRoute,
  patientRouteLink,
  profileTypeValidator,
  rebateValidator,
  resolveRoute,
  routeChoiceValidator,
  routeIsGeneral,
  routesOf,
  sentByRehabify,
  type RouteOwner,
} from "./helpers/referralRoutes";

const MAX_ROUTES = 500;
const toKobo = (naira: number) => Math.round(naira * 100);
const toNaira = (kobo: number) => Math.round(kobo) / 100;
const clean = (value: string | undefined, max: number) => value?.trim().replace(/\s+/g, " ").slice(0, max) || undefined;
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

type Link = Doc<"referralRoutePatients">;
type Rebate = Doc<"referralRoutes">["rebate"];

/** What a patient has really paid this practice, in kobo: refunds off, test payments left out. */
async function paidByPatient(ctx: QueryCtx, owner: RouteOwner, patientId: Id<"users">) {
  const invoices = await ctx.db.query("invoices").withIndex("by_patient_id", (q) => q.eq("patientId", patientId)).collect();
  let total = 0;
  for (const i of invoices) {
    const ours = owner.clinicId ? i.clinicId === owner.clinicId : !i.clinicId && i.physiotherapistId === owner.physioId;
    if (!ours || i.status === "void" || i.paystackMode === "test") continue;
    // paidAmount already has refunds taken off (helpers/paymentRefunds.ts)
    total += i.status === "paid" ? (i.paidAmount ?? i.totalAmount) : (i.paidAmount ?? 0);
  }
  return total;
}

/** A set amount is owed once the patient has paid something; a share follows what they pay. */
function rebateOn(paidKobo: number, rebate: Rebate) {
  if (!rebate || paidKobo <= 0) return 0;
  return rebate.kind === "percent" ? Math.round((paidKobo * rebate.value) / 100) : toKobo(rebate.value);
}

function checkRebate(rebate: Rebate) {
  if (!rebate) return undefined;
  if (!Number.isFinite(rebate.value) || rebate.value <= 0) throw new ConvexError("Enter the rebate, or choose No rebate.");
  if (rebate.kind === "percent" && rebate.value > 100) throw new ConvexError("A rebate can't be more than 100% of what the patient pays.");
  if (rebate.kind === "fixed" && rebate.value > 10_000_000) throw new ConvexError("That rebate looks too big. Check the amount.");
  return { kind: rebate.kind, value: Math.round(rebate.value * 100) / 100 };
}

const linksOf = (ctx: QueryCtx, routeId: Id<"referralRoutes">) =>
  ctx.db.query("referralRoutePatients").withIndex("by_route", (q) => q.eq("routeId", routeId)).collect();
const paymentsOf = async (ctx: QueryCtx, routeId: Id<"referralRoutes">) =>
  (await ctx.db.query("referralRoutePayments").withIndex("by_route", (q) => q.eq("routeId", routeId)).collect()).filter((p) => !p.removedAt);

async function ownRoute(ctx: QueryCtx, practice: Practice, routeId: Id<"referralRoutes">) {
  const route = await ctx.db.get(routeId);
  if (!route || !ownsRoute(practice, route)) throw new ConvexError("Referral route not found.");
  return route;
}

const profileOf = (r: Doc<"referralRoutes">) => ({
  _id: r._id,
  name: r.name,
  type: r.type,
  general: routeIsGeneral(r),
  area: r.area ?? null,
  contactName: r.contactName ?? null,
  phone: r.phone ?? null,
  email: r.email ?? null,
  notes: r.notes ?? null,
  rebate: r.rebate ?? null,
  active: r.active,
});

/**
 * An independent physio's record also says "Referred by …": kept in step with the route, unless
 * they typed someone else there themselves.
 */
async function syncReferredBy(ctx: MutationCtx, practice: Practice, patientId: Id<"users">, before: string | undefined, route: Doc<"referralRoutes"> | null) {
  if (practice.clinicId) return;
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
  const episodes = await ctx.db.query("careEpisodes").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
  const rows = [...rels.filter((r) => r.status === "active"), ...episodes.filter((e) => e.status === "active")];
  const name = route && !routeIsGeneral(route) ? route.name : undefined;
  for (const row of rows) {
    if (row.clinicId || row.physiotherapistId !== practice.physioId || (row.source !== "referred" && row.source !== "existing_patient")) continue;
    if (row.referredBy && row.referredBy !== before) continue;
    if (name) await ctx.db.patch(row._id, { source: "referred", referredBy: name });
    else if (row.referredBy) await ctx.db.patch(row._id, { source: "existing_patient", referredBy: undefined });
  }
}

/** For the picker on patient forms: names only, no terms or money. */
export const listRoutes = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice || !(practiceCan(practice, "patients") || practiceCan(practice, "billing"))) return [];
    return (await routesOf(ctx, practice))
      .filter((r) => r.active && !routeIsGeneral(r))
      .map((r) => ({ _id: r._id, name: r.name, type: r.type, area: r.area ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

/** The route one patient came through, for their record. */
export const getPatientRoute = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice || !practiceCan(practice, "patients")) return null;
    // Rehabify's referral already says who sent them
    if (await sentByRehabify(ctx, practice, patientId)) return null;
    const link = await patientRouteLink(ctx, practice, patientId);
    const route = link ? await ctx.db.get(link.routeId) : null;
    return { route: route && link ? { _id: route._id, name: route.name, type: route.type, general: routeIsGeneral(route), referredAt: link.referredAt } : null };
  },
});

/** Adds a route by name while adding a patient. The same name again gives back the one on the list. */
export const quickAddRoute = mutation({
  args: { name: v.string(), type: profileTypeValidator },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    const name = clean(args.name, 100);
    if (!name) throw new ConvexError("Enter the name.");
    const routes = await routesOf(ctx, practice);
    const same = routes.find((r) => sameName(r.name, name));
    if (same) {
      if (!same.active) await ctx.db.patch(same._id, { active: true, updatedAt: Date.now() });
      return { routeId: same._id, name: same.name, type: same.type };
    }
    if (routes.length >= MAX_ROUTES) throw new ConvexError(`You can keep up to ${MAX_ROUTES} referral routes.`);
    const now = Date.now();
    const routeId = await ctx.db.insert("referralRoutes", { ...practiceKey(practice), name, type: args.type, active: true, createdBy: practice.user._id, createdAt: now, updatedAt: now });
    await logPracticeActivity(ctx, practice, { action: "referral_route_added", entityType: "referralRoute", entityId: routeId, details: { name } });
    return { routeId, name, type: args.type };
  },
});

/** Adds or edits a profile with its rebate. */
export const saveRoute = mutation({
  args: {
    routeId: v.optional(v.id("referralRoutes")),
    name: v.string(),
    // Left as it is on a general route
    type: v.optional(profileTypeValidator),
    area: v.optional(v.string()),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    notes: v.optional(v.string()),
    rebate: v.optional(rebateValidator),
    active: v.optional(v.boolean()),
    // New terms count for the patients already sent too, not only for new ones
    applyToExisting: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true });
    const name = clean(args.name, 100);
    if (!name) throw new ConvexError("Enter the name.");
    const email = clean(args.email, 120)?.toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError("That email address doesn't look right. Check it, or leave it empty.");
    const rebate = checkRebate(args.rebate);
    const routes = await routesOf(ctx, practice);
    if (routes.some((r) => r._id !== args.routeId && sameName(r.name, name))) throw new ConvexError(`${name} is already on your list.`);
    const now = Date.now();
    const fields = { area: clean(args.area, 120), contactName: clean(args.contactName, 100), phone: clean(args.phone, 40), email, notes: args.notes?.trim().slice(0, 1000) || undefined, rebate };

    if (args.routeId) {
      const route = await ownRoute(ctx, practice, args.routeId);
      const general = routeIsGeneral(route);
      if (general && rebate) throw new ConvexError("A general route can't have a rebate. Add a profile for who you pay.");
      await ctx.db.patch(route._id, {
        ...fields,
        name: general ? route.name : name,
        type: general ? route.type : (args.type ?? route.type),
        active: args.active ?? route.active,
        updatedAt: now,
      });
      if (args.applyToExisting) for (const link of await linksOf(ctx, route._id)) await ctx.db.patch(link._id, { rebate });
      await logPracticeActivity(ctx, practice, { action: "referral_route_updated", entityType: "referralRoute", entityId: route._id, details: { name, rebate: rebate ?? null, appliedToExisting: Boolean(args.applyToExisting) } });
      return { routeId: route._id };
    }
    if (!args.type) throw new ConvexError("Choose what kind of place or person it is.");
    if (routes.length >= MAX_ROUTES) throw new ConvexError(`You can keep up to ${MAX_ROUTES} referral routes.`);
    const routeId = await ctx.db.insert("referralRoutes", { ...practiceKey(practice), ...fields, name, type: args.type, active: true, createdBy: practice.user._id, createdAt: now, updatedAt: now });
    await logPracticeActivity(ctx, practice, { action: "referral_route_added", entityType: "referralRoute", entityId: routeId, details: { name, rebate: rebate ?? null } });
    return { routeId };
  },
});

/** Sets, changes or clears the route on a patient's record. */
export const setPatientRoute = mutation({
  args: { patientId: v.id("users"), route: v.optional(routeChoiceValidator) },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    await assertPatientInPractice(ctx, practice, args.patientId);
    const before = await patientRouteLink(ctx, practice, args.patientId);
    const beforeName = before ? (await ctx.db.get(before.routeId))?.name : undefined;
    const route = args.route ? await resolveRoute(ctx, practice, args.route, practice.user._id) : null;
    if (route) await linkPatientRoute(ctx, practice, args.patientId, route, practice.user._id);
    else if (before) await ctx.db.delete(before._id);
    await syncReferredBy(ctx, practice, args.patientId, beforeName, route);
    await logPracticeActivity(ctx, practice, { action: "patient_referral_route_set", entityType: "patient", entityId: args.patientId, patientId: args.patientId, details: { cleared: !args.route } });
    return null;
  },
});

/** Every route with the patients it sent in the period, and its rebate to date. */
export const getOverview = query({
  // No `from`: since the start
  args: { from: v.optional(v.number()) },
  handler: async (ctx, { from }) => {
    const practice = await getPracticeOrNull(ctx, "billing");
    if (!practice) return null;
    const rows = [];
    for (const route of await routesOf(ctx, practice)) {
      let patients = 0;
      let paid = 0;
      let earned = 0;
      for (const link of await linksOf(ctx, route._id)) {
        const paidKobo = await paidByPatient(ctx, practice, link.patientId);
        earned += rebateOn(paidKobo, link.rebate);
        if (from !== undefined && link.referredAt < from) continue;
        patients++;
        paid += paidKobo;
      }
      const settled = (await paymentsOf(ctx, route._id)).reduce((sum, p) => sum + p.amountKobo, 0);
      rows.push({ ...profileOf(route), patients, paidNaira: toNaira(paid), rebateEarnedNaira: toNaira(earned), rebatePaidNaira: toNaira(settled), rebateOwedNaira: toNaira(Math.max(0, earned - settled)) });
    }
    rows.sort((a, b) => Number(b.active) - Number(a.active) || b.patients - a.patients || a.name.localeCompare(b.name));
    return {
      routes: rows,
      totals: {
        patients: rows.reduce((s, r) => s + r.patients, 0),
        paidNaira: rows.reduce((s, r) => s + r.paidNaira, 0),
        rebateOwedNaira: rows.reduce((s, r) => s + r.rebateOwedNaira, 0),
        rebatePaidNaira: rows.reduce((s, r) => s + r.rebatePaidNaira, 0),
      },
    };
  },
});

/** One route: its profile, each patient it sent with the rebate on them, and what it's been paid. */
export const getRoute = query({
  args: { routeId: v.id("referralRoutes") },
  handler: async (ctx, { routeId }) => {
    const practice = await getPracticeOrNull(ctx, "billing");
    const route = practice ? await ctx.db.get(routeId) : null;
    if (!practice || !route || !ownsRoute(practice, route)) return null;
    const patients = await Promise.all(
      (await linksOf(ctx, route._id)).map(async (link: Link) => {
        const paidKobo = await paidByPatient(ctx, practice, link.patientId);
        return {
          patientId: link.patientId,
          name: fullName(await ctx.db.get(link.patientId), "Patient"),
          referredAt: link.referredAt,
          paidNaira: toNaira(paidKobo),
          rebateNaira: toNaira(rebateOn(paidKobo, link.rebate)),
        };
      })
    );
    const payments = (await paymentsOf(ctx, route._id))
      .sort((a, b) => b.paidAt - a.paidAt)
      .map((p) => ({ _id: p._id, amountNaira: toNaira(p.amountKobo), paidAt: p.paidAt, method: p.method, note: p.note ?? null }));
    const earned = patients.reduce((s, p) => s + p.rebateNaira, 0);
    const settled = payments.reduce((s, p) => s + p.amountNaira, 0);
    return {
      ...profileOf(route),
      patients: patients.sort((a, b) => b.referredAt - a.referredAt),
      payments,
      rebateEarnedNaira: earned,
      rebatePaidNaira: settled,
      // Below zero: paid ahead (e.g. a patient was refunded afterwards)
      rebateBalanceNaira: Math.round((earned - settled) * 100) / 100,
    };
  },
});

/** Records a rebate the practice paid (it pays outside Rehabify). */
export const recordPayment = mutation({
  args: {
    routeId: v.id("referralRoutes"),
    amountNaira: v.number(),
    method: v.union(v.literal("bank_transfer"), v.literal("cash"), v.literal("other")),
    paidAt: v.optional(v.number()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const route = await ownRoute(ctx, practice, args.routeId);
    if (!Number.isFinite(args.amountNaira) || args.amountNaira <= 0 || args.amountNaira > 100_000_000) throw new ConvexError("Enter the amount you paid.");
    const paymentId = await ctx.db.insert("referralRoutePayments", {
      ...practiceKey(practice),
      routeId: route._id,
      amountKobo: toKobo(args.amountNaira),
      method: args.method,
      paidAt: offlinePaidAt(args.paidAt),
      note: clean(args.note, 200),
      by: practice.user._id,
      createdAt: Date.now(),
    });
    await logPracticeActivity(ctx, practice, { action: "referral_rebate_paid", entityType: "referralRoute", entityId: route._id, details: { name: route.name, amountNaira: args.amountNaira } });
    return { paymentId };
  },
});

/** Takes back a payment recorded by mistake; it stays in the records as removed. */
export const removePayment = mutation({
  args: { paymentId: v.id("referralRoutePayments") },
  handler: async (ctx, { paymentId }) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const payment = await ctx.db.get(paymentId);
    if (!payment || !ownsRoute(practice, payment) || payment.removedAt) throw new ConvexError("Payment not found.");
    await ctx.db.patch(payment._id, { removedAt: Date.now(), removedBy: practice.user._id });
    await logPracticeActivity(ctx, practice, { action: "referral_rebate_payment_removed", entityType: "referralRoute", entityId: payment.routeId, details: { amountNaira: toNaira(payment.amountKobo) } });
    return null;
  },
});
