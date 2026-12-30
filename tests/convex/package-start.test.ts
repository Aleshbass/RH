import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { internal } from "../../convex/_generated/api";
import { HOUR, NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * Packages put on Rehabify part-way (clinic feedback, 30 Dec 2026): "3 of 10 completed, 7
 * remaining" from the first day, and sessions kept apart from money received and owed.
 */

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

const DAY = 24 * HOUR;
const packages = anyApi.clinicPackages;
const TEN = { name: "10 sessions", sessions: 10, priceNaira: 200_000 };

async function seed(t: TestConvex) {
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Peace" });
  const patientId = await seedUser(t, "clerk_patient", { role: "patient", firstName: "Josephine" });
  await t.run(async (ctx) => {
    const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: physioId });
    await ctx.db.patch(physioId, { physiotherapistProfileId: profileId });
    await ctx.db.insert("accountApprovalStatus", { userId: physioId, status: "approved", submittedAt: NOW } as never);
    await ctx.db.insert("patientPhysiotherapistRelationships", {
      patientId,
      physiotherapistId: physioId,
      status: "active",
      isPrimaryPhysiotherapist: true,
      startDate: NOW - 60 * DAY,
      source: "existing_patient",
    });
  });
  const visit = async (inDays: number, status = "completed") =>
    (await t.run((ctx) =>
      ctx.db.insert("appointments", {
        patientId,
        physiotherapistId: physioId,
        startTime: NOW + inDays * DAY,
        endTime: NOW + inDays * DAY + HOUR,
        serviceType: "Follow-up",
        status,
        appointmentType: "in-person",
      } as never)
    )) as Id<"appointments">;
  return { patientId, visit, asPhysio: t.withIdentity({ subject: "clerk_physio" }) };
}

const paid = (inDays: number) => ({ mode: "record" as const, method: "bank_transfer" as const, paidAt: NOW + inDays * DAY });

describe("packages already in use", () => {
  it("starts at 3 of 10 from past visits and sessions with no visit here", async () => {
    const t = newTest();
    const { patientId, visit, asPhysio } = await seed(t);
    const a = await visit(-20);
    const b = await visit(-10);
    await visit(-5, "no_show");
    const list = await asPhysio.query(packages.getUncountedVisits, { patientId });
    expect(list.map((v: { appointmentId: string }) => v.appointmentId)).toEqual([b, a]);

    await asPhysio.mutation(packages.sellPackage, { patientId, custom: TEN, payment: paid(-21), start: { usedBefore: 1, visitIds: [a, b] } });
    const next = await visit(2, "confirmed");
    const { packages: rows } = await asPhysio.query(packages.getPatientPackages, { patientId });
    expect(rows[0]).toMatchObject({ sessionsUsed: 3, sessionsLeft: 7, sessionsTotal: 10, usedBefore: 1, status: "active" });
    expect(rows[0].uses).toHaveLength(2);
    expect(rows[0].money).toMatchObject({ paidNaira: 200_000, outstandingNaira: 0, deliveredNaira: 60_000, state: "paid" });
    // A part refund, as helpers/paymentRefunds.ts leaves it: taken off once
    await t.run(async (ctx) => {
      const invoice = await ctx.db.query("invoices").first();
      await ctx.db.patch(invoice!._id, { refundedAmount: 50_000 * 100, paidAmount: 150_000 * 100 });
    });
    expect((await asPhysio.query(packages.getPatientPackages, { patientId })).packages[0].money).toMatchObject({ paidNaira: 150_000, outstandingNaira: 0 });
    const tags = await asPhysio.query(anyApi.sessionTags.forAppointments, { appointmentIds: [a, b, next] });
    expect(Object.fromEntries(tags.map((x: { appointmentId: string; n: number }) => [x.appointmentId, x.n]))).toEqual({ [a]: 2, [b]: 3, [next]: 4 });
    expect(await asPhysio.query(packages.getUncountedVisits, { patientId })).toEqual([]);
  });

  it("a recent visit left out isn't counted later by the automatic check", async () => {
    const t = newTest();
    const { patientId, visit, asPhysio } = await seed(t);
    await visit(-1);
    await asPhysio.mutation(packages.sellPackage, { patientId, custom: TEN, payment: paid(-2), start: { usedBefore: 3, visitIds: [] } });
    await t.mutation(internal.clinicPackages.countRecentPackageVisits, {});
    const { packages: rows } = await asPhysio.query(packages.getPatientPackages, { patientId });
    expect(rows[0]).toMatchObject({ sessionsUsed: 3, sessionsLeft: 7 });
  });

  it("without a start, visits are counted as before", async () => {
    const t = newTest();
    const { patientId, visit, asPhysio } = await seed(t);
    await visit(-1);
    await asPhysio.mutation(packages.sellPackage, { patientId, custom: TEN, payment: paid(-2) });
    await t.mutation(internal.clinicPackages.countRecentPackageVisits, {});
    const { packages: rows } = await asPhysio.query(packages.getPatientPackages, { patientId });
    expect(rows[0]).toMatchObject({ sessionsUsed: 1, sessionsLeft: 9 });
  });

  it("refuses more than the package holds, visits that aren't theirs, and saves nothing", async () => {
    const t = newTest();
    const { patientId, visit, asPhysio } = await seed(t);
    const booked = await visit(1, "confirmed");
    const sell = (start: unknown) => asPhysio.mutation(packages.sellPackage, { patientId, custom: TEN, payment: paid(-1), start } as never);
    await expect(sell({ usedBefore: 11, visitIds: [] })).rejects.toThrow(/11 sessions used/);
    await expect(sell({ usedBefore: 1.5, visitIds: [] })).rejects.toThrow(/whole number/);
    await expect(sell({ usedBefore: 0, visitIds: [booked] })).rejects.toThrow(/attended visit/);
    expect(await t.run((ctx) => ctx.db.query("patientPackages").collect())).toHaveLength(0);
    expect(await t.run((ctx) => ctx.db.query("invoices").collect())).toHaveLength(0);
  });

  it("corrects an existing package, up to used up and back", async () => {
    const t = newTest();
    const { patientId, visit, asPhysio } = await seed(t);
    const { patientPackageId } = await asPhysio.mutation(packages.sellPackage, { patientId, custom: TEN, payment: { mode: "request" } });
    const a = await visit(-6);
    expect(await asPhysio.mutation(packages.correctPackageUse, { patientPackageId, start: { usedBefore: 2, visitIds: [a] } })).toEqual({ sessionsUsed: 3, sessionsLeft: 7 });
    // Saved again with the same numbers: the visit isn't counted twice
    expect(await asPhysio.mutation(packages.correctPackageUse, { patientPackageId, start: { usedBefore: 2, visitIds: [] } })).toEqual({ sessionsUsed: 3, sessionsLeft: 7 });
    await asPhysio.mutation(packages.correctPackageUse, { patientPackageId, start: { usedBefore: 9, visitIds: [] } });
    expect(await t.run((ctx) => ctx.db.get(patientPackageId as Id<"patientPackages">))).toMatchObject({ status: "used_up", sessionsUsed: 10 });
    await asPhysio.mutation(packages.correctPackageUse, { patientPackageId, start: { usedBefore: 0, visitIds: [] } });
    expect(await t.run((ctx) => ctx.db.get(patientPackageId as Id<"patientPackages">))).toMatchObject({ status: "active", sessionsUsed: 1 });
    // Sessions delivered, money still owed
    const { packages: rows } = await asPhysio.query(packages.getPatientPackages, { patientId });
    expect(rows[0].money).toMatchObject({ paidNaira: 0, outstandingNaira: 200_000, deliveredNaira: 20_000, state: "unpaid" });
    const overview = await asPhysio.query(packages.getPackagesOverview, {});
    expect(overview.stats).toMatchObject({ outstandingNaira: 200_000, sessionsUsed: 1, sessionsLeft: 9 });
  });

  it("a clinic owner records it and marks a visit attended; clinicians without Billing see sessions, not amounts", async () => {
    const t = newTest();
    const { patientId } = await seed(t);
    const { clinicianId, visitId } = await t.run(async (ctx) => {
      const ownerId = await ctx.db.insert("users", { clerkId: "clerk_owner", onboarded: true, firstName: "Dee", role: "clinic_owner" } as never);
      const clinicId = await ctx.db.insert("clinics", { name: "Test Clinic", ownerId } as never);
      await ctx.db.insert("accountApprovalStatus", { userId: ownerId, status: "approved", submittedAt: NOW } as never);
      const clinicianId = await ctx.db.insert("users", { clerkId: "clerk_clinician", onboarded: true, firstName: "Etin", role: "physiotherapist", clinicId } as never);
      await ctx.db.insert("accountApprovalStatus", { userId: clinicianId, status: "approved", submittedAt: NOW } as never);
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId, physiotherapistId: clinicianId, clinicId, status: "active", isPrimaryPhysiotherapist: true, startDate: NOW, source: "existing_patient",
      });
      const visitId = await ctx.db.insert("appointments", {
        patientId, physiotherapistId: clinicianId, clinicId, startTime: NOW - HOUR, endTime: NOW, serviceType: "Follow-up", status: "confirmed", appointmentType: "in-person",
      } as never);
      return { clinicianId, visitId };
    });
    expect(clinicianId).toBeTruthy();
    const asOwner = t.withIdentity({ subject: "clerk_owner" });
    const asClinician = t.withIdentity({ subject: "clerk_clinician" });
    await asOwner.mutation(packages.sellPackage, { patientId, custom: TEN, payment: { mode: "request" }, start: { usedBefore: 2, visitIds: [] } });
    await asOwner.mutation(anyApi.clinicTools.updateAppointmentStatus, { appointmentId: visitId, status: "completed" });
    const own = await asOwner.query(packages.getPatientPackages, { patientId });
    expect(own.canSell).toBe(true);
    expect(own.packages[0]).toMatchObject({ sessionsUsed: 3, sessionsLeft: 7, priceNaira: 200_000, money: { outstandingNaira: 200_000, paidNaira: 0 } });
    const theirs = await asClinician.query(packages.getPatientPackages, { patientId });
    expect(theirs.canSell).toBe(false);
    expect(theirs.packages[0]).toMatchObject({ sessionsUsed: 3, sessionsLeft: 7, priceNaira: null, money: null });
    // Attended by mistake: the session goes back
    await asOwner.mutation(anyApi.clinicTools.updateAppointmentStatus, { appointmentId: visitId, status: "scheduled" });
    expect((await asOwner.query(packages.getPatientPackages, { patientId })).packages[0]).toMatchObject({ sessionsUsed: 2, sessionsLeft: 8 });
  });
});
