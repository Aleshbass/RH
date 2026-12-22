import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { HOUR, NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * Session tags (22 Dec 2026): "3/10" by a patient's name on the calendars. A visit already counted
 * shows its number, a booked one the number it will use, one past the paid sessions "over"; a
 * payment request for several sessions can be tracked as a package.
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

async function seed(t: TestConvex) {
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Ada" });
  const otherId = await seedUser(t, "clerk_other", { role: "physiotherapist", firstName: "Bola" });
  const patientId = await seedUser(t, "clerk_patient", { role: "patient", firstName: "James" });
  await t.run(async (ctx) => {
    const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: physioId });
    await ctx.db.patch(physioId, { physiotherapistProfileId: profileId });
    await ctx.db.insert("patientPhysiotherapistRelationships", {
      patientId,
      physiotherapistId: physioId,
      status: "active",
      isPrimaryPhysiotherapist: true,
      startDate: NOW,
      source: "existing_patient",
    });
  });
  return {
    physioId,
    patientId,
    asPhysio: t.withIdentity({ subject: "clerk_physio" }),
    asOther: t.withIdentity({ subject: "clerk_other" }),
    otherId,
  };
}

async function visit(t: TestConvex, physioId: Id<"users">, patientId: Id<"users">, inDays: number, status: "scheduled" | "completed" = "scheduled") {
  return await t.run((ctx) =>
    ctx.db.insert("appointments", {
      patientId,
      physiotherapistId: physioId,
      startTime: NOW + inDays * DAY,
      endTime: NOW + inDays * DAY + HOUR,
      serviceType: "Physiotherapy session",
      status,
      appointmentType: "in-person",
    } as never)
  );
}

async function sellPackage(t: TestConvex, physioId: Id<"users">, patientId: Id<"users">, sessions: number) {
  return await t.run((ctx) =>
    ctx.db.insert("patientPackages", {
      physioId,
      patientId,
      name: `${sessions} sessions`,
      sessionsTotal: sessions,
      sessionsUsed: 0,
      priceKobo: sessions * 2_000_000,
      soldAt: NOW - DAY,
      soldBy: physioId,
      status: "active",
    })
  );
}

/** What marking a visit attended does (helpers/packageSessions.ts usePackageForVisit). */
async function count(t: TestConvex, pkgId: Id<"patientPackages">, appointmentId: Id<"appointments">, physioId: Id<"users">) {
  await t.run(async (ctx) => {
    await ctx.db.insert("packageUses", { physioId, patientPackageId: pkgId, appointmentId, usedAt: NOW, how: "auto" });
    const pkg = await ctx.db.get(pkgId);
    await ctx.db.patch(pkgId, { sessionsUsed: (pkg?.sessionsUsed ?? 0) + 1 });
  });
}

describe("session tags", () => {
  it("numbers counted visits, then booked ones in date order", async () => {
    const t = newTest();
    const { physioId, patientId, asPhysio } = await seed(t);
    const pkg = await sellPackage(t, physioId, patientId, 10);
    const first = await visit(t, physioId, patientId, -1, "completed");
    await count(t, pkg, first, physioId);
    const later = await visit(t, physioId, patientId, 7);
    const next = await visit(t, physioId, patientId, 2);

    const tags = await asPhysio.query(anyApi.sessionTags.forAppointments, { appointmentIds: [first, next, later] });
    const by = new Map(tags.map((tag: { appointmentId: string }) => [tag.appointmentId, tag]));
    expect(by.get(first)).toMatchObject({ state: "used", n: 1, total: 10, leftAfter: 9 });
    expect(by.get(next)).toMatchObject({ state: "planned", n: 2, total: 10 });
    expect(by.get(later)).toMatchObject({ state: "planned", n: 3, total: 10, leftAfter: 7 });
  });

  it("flags the last paid session and visits booked past it", async () => {
    const t = newTest();
    const { physioId, patientId, asPhysio } = await seed(t);
    await sellPackage(t, physioId, patientId, 2);
    const a = await visit(t, physioId, patientId, 1);
    const b = await visit(t, physioId, patientId, 2);
    const c = await visit(t, physioId, patientId, 3);

    const tags = await asPhysio.query(anyApi.sessionTags.forAppointments, { appointmentIds: [a, b, c] });
    const by = new Map(tags.map((tag: { appointmentId: string }) => [tag.appointmentId, tag]));
    expect(by.get(a)).toMatchObject({ n: 1, leftAfter: 1, overBooked: 1 });
    expect(by.get(b)).toMatchObject({ n: 2, leftAfter: 0 });
    expect(by.get(c)).toMatchObject({ state: "over", n: null });
  });

  it("only the visit's clinician sees its tag", async () => {
    const t = newTest();
    const { physioId, patientId, asOther } = await seed(t);
    await sellPackage(t, physioId, patientId, 5);
    const a = await visit(t, physioId, patientId, 1);
    expect(await asOther.query(anyApi.sessionTags.forAppointments, { appointmentIds: [a] })).toEqual([]);
  });

  it("a payment request for 10 sessions can be tracked as a package", async () => {
    const t = newTest();
    const { patientId, asPhysio, physioId } = await seed(t);
    const result = await asPhysio.mutation(anyApi.billing.createInvoice, {
      patientId,
      appointmentIds: [],
      items: [{ description: "Physiotherapy session", quantity: 10, unitPrice: 20_000, totalPrice: 200_000 }],
      discountAmount: 20_000,
      notes: "",
      dueDate: NOW + 7 * DAY,
      countAsPackage: { sessions: 10 },
    });
    expect(result.success).toBe(true);
    const packages = await t.run((ctx) => ctx.db.query("patientPackages").collect());
    expect(packages).toHaveLength(1);
    expect(packages[0]).toMatchObject({
      physioId,
      patientId,
      name: "Physiotherapy session",
      sessionsTotal: 10,
      sessionsUsed: 0,
      priceKobo: 18_000_000,
      invoiceId: result.invoiceId,
      status: "active",
    });
    // Unpaid until the request is paid
    const a = await visit(t, physioId, patientId, 1);
    const [tag] = await asPhysio.query(anyApi.sessionTags.forAppointments, { appointmentIds: [a] });
    expect(tag).toMatchObject({ n: 1, total: 10, unpaid: true });
  });

  it("a payment request isn't tracked without the option, nor with fewer than 2 sessions", async () => {
    const t = newTest();
    const { patientId, asPhysio } = await seed(t);
    const base = {
      patientId,
      appointmentIds: [],
      items: [{ description: "Physiotherapy session", quantity: 1, unitPrice: 20_000, totalPrice: 20_000 }],
      notes: "",
      dueDate: NOW + 7 * DAY,
    };
    await asPhysio.mutation(anyApi.billing.createInvoice, base);
    await expect(asPhysio.mutation(anyApi.billing.createInvoice, { ...base, countAsPackage: { sessions: 1 } })).rejects.toThrow(/2 to 100/);
    expect(await t.run((ctx) => ctx.db.query("patientPackages").collect())).toHaveLength(0);
  });
});
