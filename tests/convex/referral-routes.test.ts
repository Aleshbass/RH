import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { HOUR, NOW, newTest, seedUser, type TestConvex } from "./setup";

/** Referral routes (clinic feedback, 30 Dec 2026): who sent each patient, and the rebate owed. */

vi.mock("../../lib/email/deliver", () => ({ deliverEmail: vi.fn(async () => ({ ok: true })) }));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("APP_URL", "https://physioaroundme.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const routes = anyApi.referralRoutes;
const add = anyApi.physioPatients.addPatientRecord;

async function physio(t: TestConvex, clerkId: string) {
  const id = await seedUser(t, clerkId, { role: "physiotherapist", firstName: "Peace" });
  await t.run(async (ctx) => {
    const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: id });
    await ctx.db.patch(id, { physiotherapistProfileId: profileId });
    await ctx.db.insert("accountApprovalStatus", { userId: id, status: "approved", submittedAt: NOW } as never);
  });
  return { id, as: t.withIdentity({ subject: clerkId }) };
}

const pay = (t: TestConvex, patientId: Id<"users">, physioId: Id<"users">, naira: number, extra: Record<string, unknown> = {}) =>
  t.run((ctx) =>
    ctx.db.insert("invoices", {
      patientId, physiotherapistId: physioId, invoiceNumber: `I-${Math.random()}`, issueDate: NOW, dueDate: NOW + HOUR, items: [],
      subtotalAmount: naira * 100, platformFeeAmount: 0, totalAmount: naira * 100, paidAmount: naira * 100, currency: "NGN", status: "paid", ...extra,
    } as never)
  );
const person = (n: number) => ({ firstName: `Pat${n}`, lastName: "Bello", phoneNumber: `0803123450${n}` });

it("picks a route while adding a patient and works out a percentage rebate", async () => {
  const t = newTest();
  const { id, as } = await physio(t, "clerk_a");
  const { routeId } = await as.mutation(routes.saveRoute, { name: "John Doe Pharmacy", type: "pharmacy", rebate: { kind: "percent", value: 10 } });
  expect(await as.query(routes.listRoutes, {})).toEqual([{ _id: routeId, name: "John Doe Pharmacy", type: "pharmacy", area: null }]);

  const { patientId } = await as.mutation(add, { ...person(1), referralRoute: { routeId } });
  expect((await as.query(routes.getPatientRoute, { patientId })).route).toMatchObject({ name: "John Doe Pharmacy" });
  const rel = await t.run((ctx) => ctx.db.query("patientPhysiotherapistRelationships").first());
  expect(rel).toMatchObject({ source: "referred", referredBy: "John Doe Pharmacy" });

  // Nothing owed until they pay; refunds, voided and test payments don't count
  expect((await as.query(routes.getOverview, {})).routes[0]).toMatchObject({ patients: 1, rebateOwedNaira: 0 });
  await pay(t, patientId, id, 50_000);
  // As a part refund leaves it (helpers/paymentRefunds.ts): what's paid is already lowered
  await pay(t, patientId, id, 20_000, { refundedAmount: 5_000 * 100, paidAmount: 15_000 * 100 });
  await pay(t, patientId, id, 90_000, { status: "void" });
  await pay(t, patientId, id, 90_000, { paystackMode: "test" });
  await pay(t, patientId, id, 90_000, { status: "sent", paidAmount: undefined });
  expect((await as.query(routes.getOverview, {})).routes[0]).toMatchObject({ paidNaira: 65_000, rebateEarnedNaira: 6_500, rebateOwedNaira: 6_500 });

  const { paymentId } = await as.mutation(routes.recordPayment, { routeId, amountNaira: 4_000, method: "bank_transfer" });
  expect(await as.query(routes.getRoute, { routeId })).toMatchObject({ rebatePaidNaira: 4_000, rebateBalanceNaira: 2_500 });
  await as.mutation(routes.removePayment, { paymentId });
  expect(await as.query(routes.getRoute, { routeId })).toMatchObject({ rebatePaidNaira: 0, rebateBalanceNaira: 6_500, payments: [] });
});

it("keeps the terms agreed at the time unless told to apply new ones", async () => {
  const t = newTest();
  const { id, as } = await physio(t, "clerk_a");
  const { routeId } = await as.mutation(routes.quickAddRoute, { name: "Dr Ade", type: "doctor" });
  expect((await as.mutation(routes.quickAddRoute, { name: " dr  ADE ", type: "doctor" })).routeId).toBe(routeId);
  const { patientId } = await as.mutation(add, { ...person(1), referralRoute: { routeId } });
  await pay(t, patientId, id, 30_000);

  const terms = { routeId, name: "Dr Ade", rebate: { kind: "fixed", value: 2_000 } };
  await as.mutation(routes.saveRoute, terms);
  expect((await as.query(routes.getRoute, { routeId })).rebateEarnedNaira).toBe(0);
  await as.mutation(routes.saveRoute, { ...terms, applyToExisting: true });
  expect((await as.query(routes.getRoute, { routeId })).rebateEarnedNaira).toBe(2_000);
});

it("keeps Referred by in step when the route changes, but not what the physio typed", async () => {
  const t = newTest();
  const { as } = await physio(t, "clerk_a");
  const { patientId } = await as.mutation(add, person(1));
  const rel = () => t.run((ctx) => ctx.db.query("patientPhysiotherapistRelationships").first());
  const a = await as.mutation(routes.quickAddRoute, { name: "Alpha Pharmacy", type: "pharmacy" });
  await as.mutation(routes.setPatientRoute, { patientId, route: { routeId: a.routeId } });
  expect(await rel()).toMatchObject({ source: "referred", referredBy: "Alpha Pharmacy" });
  await as.mutation(routes.setPatientRoute, { patientId });
  expect((await rel())?.referredBy).toBeUndefined();
  await t.run(async (ctx) => ctx.db.patch((await ctx.db.query("patientPhysiotherapistRelationships").first())!._id, { source: "referred", referredBy: "Dr Okafor" }));
  await as.mutation(routes.setPatientRoute, { patientId, route: { routeId: a.routeId } });
  expect(await rel()).toMatchObject({ referredBy: "Dr Okafor" });
});

it("general routes need no profile, are made once and can't earn a rebate", async () => {
  const t = newTest();
  const { as } = await physio(t, "clerk_a");
  const one = await as.mutation(add, { ...person(1), referralRoute: { general: "walk_in" } });
  await as.mutation(add, { ...person(2), referralRoute: { general: "walk_in" } });
  const { routes: rows } = await as.query(routes.getOverview, {});
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ name: "Walk-in", patients: 2, general: true });
  expect(await as.query(routes.listRoutes, {})).toEqual([]);
  await expect(as.mutation(routes.saveRoute, { routeId: rows[0]._id, name: "Walk-in", rebate: { kind: "fixed", value: 10 } })).rejects.toThrow(/general route/);
  await as.mutation(routes.setPatientRoute, { patientId: one.patientId });
  expect((await as.query(routes.getPatientRoute, { patientId: one.patientId })).route).toBeNull();
});

it("one practice never sees or uses another's routes", async () => {
  const t = newTest();
  const a = await physio(t, "clerk_a");
  const b = await physio(t, "clerk_b");
  const { routeId } = await a.as.mutation(routes.saveRoute, { name: "John Doe Pharmacy", type: "pharmacy" });
  const { patientId } = await a.as.mutation(add, { ...person(1), referralRoute: { routeId } });
  expect(await b.as.query(routes.listRoutes, {})).toEqual([]);
  expect(await b.as.query(routes.getRoute, { routeId })).toBeNull();
  expect((await b.as.query(routes.getPatientRoute, { patientId })).route).toBeNull();
  await expect(b.as.mutation(add, { ...person(2), referralRoute: { routeId } })).rejects.toThrow(/isn't on your list/);
  await expect(b.as.mutation(routes.recordPayment, { routeId, amountNaira: 5, method: "cash" })).rejects.toThrow(/not found/);
  await expect(b.as.mutation(routes.setPatientRoute, { patientId, route: { general: "walk_in" } })).rejects.toThrow();
});

it("a patient Rehabify sent can't be claimed by another route", async () => {
  const t = newTest();
  const { as } = await physio(t, "clerk_a");
  const { patientId } = await as.mutation(add, person(1));
  await t.run(async (ctx) => {
    const rel = await ctx.db.query("patientPhysiotherapistRelationships").first();
    await ctx.db.patch(rel!._id, { source: "rehabify_referral" });
  });
  await expect(as.mutation(routes.setPatientRoute, { patientId, route: { general: "walk_in" } })).rejects.toThrow(/Rehabify referred/);
  expect(await as.query(routes.getPatientRoute, { patientId })).toBeNull();
});

it("in a clinic: the owner adds with a route, front desk without Billing sees no money", async () => {
  const t = newTest();
  const ownerId = await seedUser(t, "clerk_owner", { firstName: "Dami" });
  const { clinicId, staffId } = await t.run(async (ctx) => {
    const clinicId = await ctx.db.insert("clinics", { name: "D&H", ownerId } as never);
    await ctx.db.patch(ownerId, { role: "clinic_owner", clinicId } as never);
    await ctx.db.insert("accountApprovalStatus", { userId: ownerId, status: "approved", submittedAt: NOW } as never);
    const staffId = await ctx.db.insert("users", { clerkId: "clerk_staff", onboarded: true, firstName: "Peace", role: "physiotherapist", clinicId, status: "active" } as never);
    const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: staffId, clinicId } as never);
    await ctx.db.patch(staffId, { physiotherapistProfileId: profileId });
    await ctx.db.insert("accountApprovalStatus", { userId: staffId, status: "approved", submittedAt: NOW } as never);
    return { clinicId, staffId };
  });
  const owner = t.withIdentity({ subject: "clerk_owner" });
  const staff = t.withIdentity({ subject: "clerk_staff" });
  const { routeId } = await owner.mutation(routes.saveRoute, { name: "John Doe Pharmacy", type: "pharmacy", rebate: { kind: "percent", value: 5 } });
  const { patientId } = await owner.mutation(anyApi.clinicTools.addClinicPatient, { ...person(1), assignedClinicianId: staffId, recordOnly: true, referralRoute: { routeId } });
  const link = await t.run((ctx) => ctx.db.query("referralRoutePatients").first());
  expect(link).toMatchObject({ clinicId, patientId, routeId, rebate: { kind: "percent", value: 5 } });

  const listed = await staff.query(routes.listRoutes, {});
  expect(listed).toHaveLength(1);
  expect(listed[0]).not.toHaveProperty("rebate");
  await expect(staff.query(routes.getOverview, {})).rejects.toThrow();
  const report = await owner.query(anyApi.clinicReports.getDetailedReport, { from: NOW - HOUR, to: NOW + HOUR });
  expect(report.sources).toEqual([{ name: "John Doe Pharmacy", patients: 1, attendedVisits: 0 }]);
});
