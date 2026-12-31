/**
 * Session tags (physio feedback and Mary, 22 Dec 2026): "3/10" by a patient's name on the
 * calendars, so the clinicians caring for them, the practice and Rehabify's admins can see how many
 * paid sessions are used without asking each other. It removes the bookkeeping and the
 * miscommunication about what's been paid for.
 *
 * The counts come from what already tracks paid sessions:
 * - session packages (clinicPackages.ts): sold on an invoice, and each attended visit with the
 *   practice uses one (helpers/packageSessions.ts). A physio's payment request for several
 *   sessions can be counted as a package too (billing.createInvoice countAsPackage).
 * - Rehabify Care paid sessions (helpers/prepaidCare.ts): each booking made from them.
 *
 * A visit already counted shows its number. A booked visit not yet attended shows the number it
 * will use, in date order, the way usePackageForVisit will count it; one booked past what's paid
 * for shows "Not paid". Sessions only, never amounts (physios don't see Rehabify Care billing).
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUser } from "./helpers/careAccess";
import { canUseArea, resolveClinicMember } from "./clinicTools";

const DAY = 24 * 60 * 60 * 1000;
const MAX_IDS = 300;
/** A package sold longer ago than this no longer makes later visits "Not paid" (they may pay per visit now). */
const OVER_WINDOW = 180 * DAY;
const PENDING = new Set(["scheduled", "confirmed"]);

export type SessionTag = {
  appointmentId: Id<"appointments">;
  source: "package" | "prepaid";
  /** used: counted already; planned: this visit will use it when attended; over: booked past what's paid */
  state: "used" | "planned" | "over";
  /** This visit's session in the package (3 of 10); null when "over" */
  n: number | null;
  total: number;
  /** Sessions left in the package once this visit is counted */
  leftAfter: number;
  /** The package's (or paid sessions') name, e.g. "10 sessions" */
  name: string;
  /** 1 for the patient's first package with this practice, 2 for the next… */
  packageNumber: number;
  packageCount: number;
  soldAt: number;
  expiresAt: number | null;
  /** The package was sold on a payment request that isn't paid yet */
  unpaid: boolean;
  /** Booked visits after the paid sessions run out (for "2 more booked visits aren't paid for") */
  overBooked: number;
};

type Scope = { clinicId: Id<"clinics"> } | { physioId: Id<"users"> };
type Ctx = Pick<QueryCtx, "db">;

const inScope = (scope: Scope, apt: Doc<"appointments">) =>
  "clinicId" in scope ? apt.clinicId === scope.clinicId : !apt.clinicId && apt.physiotherapistId === scope.physioId;

async function packagesOf(ctx: Ctx, scope: Scope, patientId: Id<"users">) {
  const rows =
    "clinicId" in scope
      ? await ctx.db
          .query("patientPackages")
          .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", scope.clinicId).eq("patientId", patientId))
          .take(100)
      : (
          await ctx.db
            .query("patientPackages")
            .withIndex("by_physio_and_patient", (q) => q.eq("physioId", scope.physioId).eq("patientId", patientId))
            .take(100)
        ).filter((p) => !p.clinicId);
  return rows.filter((p) => p.status !== "cancelled").sort((a, b) => a.soldAt - b.soldAt);
}

/** Which package a not-yet-counted visit will use: the one ending soonest, as usePackageForVisit picks. */
function pickPackage(packages: Doc<"patientPackages">[], extra: Map<string, number>, apt: Doc<"appointments">) {
  return packages
    .filter(
      (p) =>
        p.status === "active" &&
        (p.expiresAt === undefined || p.expiresAt >= apt.startTime) &&
        p.soldAt <= apt.endTime + 7 * DAY &&
        p.sessionsUsed + (extra.get(p._id) ?? 0) < p.sessionsTotal
    )
    .sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity) || a.soldAt - b.soldAt)[0];
}

/** Tags from session packages for one patient with one practice. */
async function packageTags(ctx: Ctx, scope: Scope, patientId: Id<"users">, wanted: Doc<"appointments">[], now: number) {
  const out = new Map<string, SessionTag>();
  const packages = await packagesOf(ctx, scope, patientId);
  if (packages.length === 0) return out;

  const meta = new Map<string, { number: number; unpaid: boolean }>();
  for (const [i, pkg] of packages.entries()) {
    const invoice = pkg.invoiceId ? await ctx.db.get(pkg.invoiceId) : null;
    meta.set(pkg._id, { number: i + 1, unpaid: Boolean(invoice && invoice.status !== "paid") });
  }
  const tag = (apt: Doc<"appointments">, pkg: Doc<"patientPackages"> | null, n: number | null, state: SessionTag["state"]): SessionTag => {
    const ref = pkg ?? packages[packages.length - 1];
    const m = meta.get(ref._id)!;
    return {
      appointmentId: apt._id,
      source: "package",
      state,
      n,
      total: ref.sessionsTotal,
      leftAfter: n === null ? 0 : Math.max(0, ref.sessionsTotal - n),
      name: ref.name,
      packageNumber: m.number,
      packageCount: packages.length,
      soldAt: ref.soldAt,
      expiresAt: ref.expiresAt ?? null,
      unpaid: m.unpaid,
      overBooked: 0,
    };
  };

  // Visits already counted: their place among the package's visits, by date
  const counted = new Map<string, { pkg: Doc<"patientPackages">; n: number }>();
  for (const pkg of packages) {
    const uses = (await ctx.db.query("packageUses").withIndex("by_package", (q) => q.eq("patientPackageId", pkg._id)).take(200)).filter((u) => !u.skipped);
    const dated = await Promise.all(uses.map(async (u) => ({ u, at: (await ctx.db.get(u.appointmentId))?.startTime ?? u.usedAt })));
    // Sessions used before the package was put on Rehabify come first
    dated.sort((a, b) => a.at - b.at).forEach(({ u }, i) => counted.set(u.appointmentId, { pkg, n: (pkg.usedBefore ?? 0) + i + 1 }));
  }

  // Booked visits not counted yet, in date order, as they'll be counted when attended
  const from = packages[0].soldAt - 7 * DAY;
  const booked = (
    await ctx.db
      .query("appointments")
      .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId).gte("startTime", from))
      .take(500)
  ).filter((a) => inScope(scope, a) && PENDING.has(a.status) && !a.isRecordOnly && !counted.has(a._id));
  booked.sort((a, b) => a.startTime - b.startTime);
  const extra = new Map<string, number>();
  const planned = new Map<string, { pkg: Doc<"patientPackages"> | null; n: number | null }>();
  const recent = packages[packages.length - 1].soldAt >= now - OVER_WINDOW;
  let overBooked = 0;
  for (const apt of booked) {
    // A visit billed to an HMO doesn't use a package session
    const hmo = await ctx.db.query("hmoClaimLines").withIndex("by_appointment", (q) => q.eq("appointmentId", apt._id)).first();
    if (hmo) continue;
    const pkg = pickPackage(packages, extra, apt);
    if (pkg) {
      const used = extra.get(pkg._id) ?? 0;
      extra.set(pkg._id, used + 1);
      planned.set(apt._id, { pkg, n: pkg.sessionsUsed + used + 1 });
    } else if (recent) {
      planned.set(apt._id, { pkg: null, n: null });
      overBooked++;
    }
  }

  for (const apt of wanted) {
    const c = counted.get(apt._id);
    if (c) {
      out.set(apt._id, tag(apt, c.pkg, c.n, "used"));
      continue;
    }
    const p = planned.get(apt._id);
    if (p) out.set(apt._id, tag(apt, p.pkg, p.n, p.pkg ? "planned" : "over"));
  }
  for (const t of out.values()) t.overBooked = overBooked;
  return out;
}

/** Tags from Rehabify Care paid sessions (no clinic): every booking made from them has its number. */
async function prepaidTags(ctx: Ctx, physioId: Id<"users">, patientId: Id<"users">, wanted: Doc<"appointments">[]) {
  const out = new Map<string, SessionTag>();
  const credits = (
    await ctx.db
      .query("prepaidCare")
      .withIndex("by_patient_and_physio", (q) => q.eq("patientId", patientId).eq("physiotherapistId", physioId))
      .take(50)
  ).sort((a, b) => a.createdAt - b.createdAt);
  if (credits.length === 0) return out;
  const want = new Map(wanted.map((a) => [a._id as string, a]));
  for (const [i, credit] of credits.entries()) {
    const bookings = (
      await ctx.db
        .query("marketplaceBookings")
        .withIndex("by_prepaid_care", (q) => q.eq("prepaidCareId", credit._id))
        .take(200)
    ).filter((b) => b.paymentStatus === "completed" && (b.bookingStatus !== "cancelled" || b.prepaidKept) && b.appointmentId);
    const dated = await Promise.all(bookings.map(async (b) => ({ b, apt: await ctx.db.get(b.appointmentId!) })));
    dated.sort((a, b) => (a.apt?.startTime ?? a.b._creationTime) - (b.apt?.startTime ?? b.b._creationTime));
    dated.forEach(({ b }, index) => {
      const apt = want.get(b.appointmentId!);
      if (!apt) return;
      const n = index + 1;
      out.set(apt._id, {
        appointmentId: apt._id,
        source: "prepaid",
        state: apt.status === "completed" ? "used" : "planned",
        n,
        total: credit.sessionsPaid,
        leftAfter: Math.max(0, credit.sessionsPaid - n),
        name: `${credit.sessionsPaid} paid session${credit.sessionsPaid === 1 ? "" : "s"}`,
        packageNumber: i + 1,
        packageCount: credits.length,
        soldAt: credit.paidAt ?? credit.createdAt,
        expiresAt: null,
        unpaid: false,
        overBooked: 0,
      });
    });
  }
  return out;
}

/**
 * Session tags for the visits on a calendar. A visit is tagged for its own clinician, and for the
 * clinic's team (Appointments, Patients or Billing) when it's a clinic visit. Others get nothing.
 */
export const forAppointments = query({
  args: { appointmentIds: v.array(v.id("appointments")) },
  handler: async (ctx, args): Promise<SessionTag[]> => {
    const user = await currentUser(ctx);
    if (!user) return [];
    const member = user.clinicId || user.role === "clinic_owner" ? await resolveClinicMember(ctx, user) : null;
    const teamClinic =
      member && (canUseArea(member, "appointments") || canUseArea(member, "patients") || canUseArea(member, "billing")) ? member.clinic._id : null;

    const ids = [...new Set(args.appointmentIds)].slice(0, MAX_IDS);
    const appointments = (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
      (a): a is Doc<"appointments"> =>
        a !== null && !a.isRecordOnly && (a.physiotherapistId === user._id || (teamClinic !== null && a.clinicId === teamClinic))
    );

    // One patient with one practice at a time
    const groups = new Map<string, { scope: Scope; patientId: Id<"users">; visits: Doc<"appointments">[] }>();
    for (const apt of appointments) {
      const scope: Scope = apt.clinicId ? { clinicId: apt.clinicId } : { physioId: apt.physiotherapistId };
      const key = `${apt.clinicId ?? apt.physiotherapistId}|${apt.patientId}`;
      const group = groups.get(key) ?? { scope, patientId: apt.patientId, visits: [] };
      group.visits.push(apt);
      groups.set(key, group);
    }

    const now = Date.now();
    const tags: SessionTag[] = [];
    for (const { scope, patientId, visits } of groups.values()) {
      const fromPackages = await packageTags(ctx, scope, patientId, visits, now);
      const rest = visits.filter((a) => !fromPackages.has(a._id));
      const fromPrepaid = "physioId" in scope && rest.length ? await prepaidTags(ctx, scope.physioId, patientId, rest) : new Map<string, SessionTag>();
      tags.push(...fromPackages.values(), ...fromPrepaid.values());
    }
    return tags;
  },
});

/** Admin: every package a patient bought from a clinic or physio, with what's used (adminPatients.prepaidSessions). */
export async function packagesForAdmin(ctx: Ctx, patientId: Id<"users">) {
  const rows = await ctx.db
    .query("patientPackages")
    .withIndex("by_patient", (q) => q.eq("patientId", patientId))
    .take(100);
  const now = Date.now();
  const out = [];
  for (const pkg of rows.sort((a, b) => b.soldAt - a.soldAt)) {
    const invoice = pkg.invoiceId ? await ctx.db.get(pkg.invoiceId) : null;
    const clinic = pkg.clinicId ? await ctx.db.get(pkg.clinicId) : null;
    const physio = !pkg.clinicId && pkg.physioId ? await ctx.db.get(pkg.physioId) : null;
    const expired = pkg.status === "active" && pkg.expiresAt !== undefined && pkg.expiresAt < now;
    out.push({
      id: pkg._id,
      practice: clinic?.name ?? ([physio?.firstName, physio?.lastName].filter(Boolean).join(" ") || "Physiotherapist"),
      practiceKind: pkg.clinicId ? ("clinic" as const) : ("physio" as const),
      name: pkg.name,
      sessionsTotal: pkg.sessionsTotal,
      sessionsUsed: pkg.sessionsUsed,
      priceKobo: pkg.priceKobo,
      soldAt: pkg.soldAt,
      expiresAt: pkg.expiresAt ?? null,
      status: expired ? ("expired" as const) : pkg.status,
      paid: invoice ? invoice.status === "paid" : null,
    });
  }
  return out;
}
