/**
 * Admin › Analytics › Growth (owner, 4 Dec 2026: business metrics stopped at monthly totals: no
 * funnel, cohorts, retention, repeat-visit rate, take rate or supply against demand by area).
 * Everything is computed from capped reads (Convex's read limit), so very large numbers show as
 * "at least". Patients only; test accounts are not separated here.
 */
import { demoPhysioIds } from "./helpers/demoScope";
import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";

const DAY = 24 * 60 * 60 * 1000;
const LAGOS = 60 * 60 * 1000;
const monthKey = (ms: number) => new Date(ms + LAGOS).toISOString().slice(0, 7);
const cityKey = (value: string | undefined | null) => {
  const text = (value ?? "").trim().toLowerCase();
  if (!text) return "Unknown";
  const first = text.split(/[,/]/)[0].trim();
  return first.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 40) || "Unknown";
};

export const getGrowthMetrics = query({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "adminMetrics:getGrowthMetrics");
    const now = Date.now();
    const days = Math.min(365, Math.max(30, Math.round(args.days ?? 90)));
    const since = now - days * DAY;

    // Patients (newest first, capped)
    const patients = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "patient")).order("desc").take(8000);
    // Demo accounts and their visits (convex/demo.ts) aren't counted
    const live = patients.filter((p) => !p.deletedAt && !p.isDemo);
    const demoPhysios = await demoPhysioIds(ctx);
    const joined = new Map<string, number>(live.map((p) => [p._id as string, p.joinedAt ?? p._creationTime]));
    const newInWindow = new Set(live.filter((p) => (p.joinedAt ?? p._creationTime) >= since).map((p) => p._id as string));

    // Visits in the last year (enough for cohorts and repeat visits)
    const visits = (await ctx.db.query("appointments").withIndex("by_start_time", (q) => q.gte("startTime", now - 365 * DAY)).take(12000)).filter(
      (a) => !a.isRecordOnly && !demoPhysios.has(a.physiotherapistId)
    );
    const byPatient = new Map<string, Doc<"appointments">[]>();
    for (const a of visits) {
      const list = byPatient.get(a.patientId) ?? [];
      list.push(a);
      byPatient.set(a.patientId, list);
    }
    const attendedOf = (id: string) => (byPatient.get(id) ?? []).filter((a) => a.status === "completed");

    // Paid Rehabify Care bookings
    const paidBookings = (await ctx.db.query("marketplaceBookings").withIndex("by_payment_status", (q) => q.eq("paymentStatus", "completed")).order("desc").take(5000)).filter(
      (b) => (b.paidAt ?? b._creationTime) >= since
    );
    const paidPatients = new Set(paidBookings.map((b) => b.patientId as string));

    // 1. Funnel: patients who joined in the window
    const booked = [...newInWindow].filter((id) => (byPatient.get(id) ?? []).length > 0);
    const attended = booked.filter((id) => attendedOf(id).length > 0);
    const returned = attended.filter((id) => attendedOf(id).length >= 2);
    const funnel = [
      { step: "Joined", count: newInWindow.size },
      { step: "Booked a visit", count: booked.length },
      { step: "Paid through Rehabify", count: [...newInWindow].filter((id) => paidPatients.has(id)).length },
      { step: "Attended", count: attended.length },
      { step: "Came back (2+ visits)", count: returned.length },
    ];

    // 2. Repeat-visit rate: patients with an attended visit in the window who had another
    const seen = [...byPatient.keys()].filter((id) => attendedOf(id).some((a) => a.startTime >= since));
    const repeat = seen.filter((id) => attendedOf(id).length >= 2).length;

    // 3. Cohorts: patients by month joined (last 6 months), share with an attended visit in that
    //    month and each month after
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now + LAGOS);
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() - i);
      months.push(d.toISOString().slice(0, 7));
    }
    const cohorts = months.map((month, mi) => {
      const members = live.filter((p) => monthKey(joined.get(p._id) ?? 0) === month);
      const active = months.slice(mi).map((m) => {
        const n = members.filter((p) => attendedOf(p._id).some((a) => monthKey(a.startTime) === m)).length;
        return members.length ? Math.round((n / members.length) * 100) : 0;
      });
      return { month, size: members.length, activePercent: active };
    });

    // 4. Take rate: Rehabify's platform fee as a share of what patients paid for Care bookings
    const paidKobo = paidBookings.reduce((s, b) => s + (b.paidAmountKobo ?? b.totalAmount), 0);
    const feeKobo = paidBookings.reduce((s, b) => s + (b.platformFee ?? 0), 0);
    const gatewayKobo = paidBookings.reduce((s, b) => s + (b.paystackFee ?? 0), 0);

    // 5. Supply and demand by city: listed physios vs patients with a visit in the window
    const profiles = await ctx.db.query("physiotherapistProfiles").take(5000);
    const supply = new Map<string, number>();
    for (const p of profiles) {
      if (p.isAvailableOnMarketplace === false || p.clinicId) continue;
      const c = cityKey(p.location);
      supply.set(c, (supply.get(c) ?? 0) + 1);
    }
    const demand = new Map<string, number>();
    const cityCache = new Map<string, string>();
    for (const id of seen.slice(0, 3000)) {
      if (!cityCache.has(id)) {
        const profile = await ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", id as Id<"users">)).first();
        cityCache.set(id, cityKey(profile?.city ?? profile?.state));
      }
      const c = cityCache.get(id)!;
      demand.set(c, (demand.get(c) ?? 0) + 1);
    }
    const cities = [...new Set([...supply.keys(), ...demand.keys()])]
      .map((city) => ({ city, physios: supply.get(city) ?? 0, patients: demand.get(city) ?? 0 }))
      .map((r) => ({ ...r, patientsPerPhysio: r.physios ? Math.round((r.patients / r.physios) * 10) / 10 : null }))
      .sort((a, b) => b.patients - a.patients || b.physios - a.physios)
      .slice(0, 30);

    return {
      days,
      funnel,
      repeatVisitRate: seen.length ? Math.round((repeat / seen.length) * 100) : null,
      attendedPatients: seen.length,
      cohorts,
      takeRate: {
        paidNaira: Math.round(paidKobo) / 100,
        platformFeeNaira: Math.round(feeKobo) / 100,
        gatewayFeesNaira: Math.round(gatewayKobo) / 100,
        percent: paidKobo ? Math.round((feeKobo / paidKobo) * 1000) / 10 : null,
        bookings: paidBookings.length,
      },
      cities,
      capped: patients.length >= 8000 || visits.length >= 12000,
    };
  },
});
