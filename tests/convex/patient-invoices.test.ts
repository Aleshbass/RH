import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { sha256Hex } from "../../convex/helpers/exerciseCrypto";
import { NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * Admin invoices to patients (convex/patientInvoices.ts): who can see them, the private link, and
 * the money path: a payment counts once per reference, a part payment waits, and paid in full the
 * lines become Paid sessions whose amounts add up to the total.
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

const TOKEN = "A".repeat(24) + "b".repeat(24);

async function seedInvoice(t: TestConvex, opts: { status?: "draft" | "sent"; discountKobo?: number } = {}) {
  const adminId = await seedUser(t, "clerk_admin", { role: "admin" });
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Funmi" });
  const patientId = await seedUser(t, "clerk_patient", { role: "patient", firstName: "Riskat" });
  const lines = [
    { serviceId: "home_assessment", description: "Home assessment", sessions: 1, unitKobo: 3_600_000, listUnitKobo: 3_600_000, payoutKobo: 2_000_000 },
    { serviceId: "home_treatment", description: "Home treatment", sessions: 3, unitKobo: 2_500_000, listUnitKobo: 2_500_000, payoutKobo: 1_500_000 },
  ];
  const subtotalKobo = 3_600_000 + 7_500_000;
  const discountKobo = opts.discountKobo ?? 0;
  const tokenHash = await sha256Hex(TOKEN);
  const invoiceId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("patientInvoices", {
      invoiceNumber: "RH-INV-100001",
      patientId,
      physiotherapistId: physioId,
      lines,
      subtotalKobo,
      discountKobo,
      totalKobo: subtotalKobo - discountKobo,
      paidKobo: 0,
      status: opts.status ?? "sent",
      dueAt: NOW + 3 * 86_400_000,
      payments: [],
      remindersSent: [],
      sentAt: NOW,
      createdBy: adminId,
      createdAt: NOW,
      updatedAt: NOW,
    });
    await ctx.db.insert("patientInvoiceLinks", { invoiceId: id, tokenHash, createdAt: NOW });
    return id;
  });
  return { adminId, physioId, patientId, invoiceId, totalKobo: subtotalKobo - discountKobo };
}

const pay = (t: TestConvex, invoiceId: Id<"patientInvoices">, amountKobo: number, n = 1) =>
  t.mutation(anyApi.patientInvoices.completeVerifiedInvoicePayment, {
    reference: `PINV_${invoiceId}_${1_766_000_000_000 + n}`,
    amountKobo,
    currency: "NGN",
  });

describe("patient invoices", () => {
  it("only admins can list invoices", async () => {
    const t = newTest();
    await seedInvoice(t);
    await expect(t.withIdentity({ subject: "clerk_patient" }).query(anyApi.patientInvoices.listInvoices, {})).rejects.toThrow();
    const list = await t.withIdentity({ subject: "clerk_admin" }).query(anyApi.patientInvoices.listInvoices, {});
    expect(list.rows).toHaveLength(1);
    expect(list.outstandingKobo).toBe(11_100_000);
  });

  it("the private link shows the invoice; a wrong token or a draft shows nothing", async () => {
    const t = newTest();
    await seedInvoice(t);
    const view = await t.query(anyApi.patientInvoices.publicInvoice, { token: TOKEN });
    expect(view?.number).toBe("RH-INV-100001");
    expect(view?.balanceKobo).toBe(11_100_000);
    expect(await t.query(anyApi.patientInvoices.publicInvoice, { token: "x".repeat(48) })).toBeNull();
    expect(await t.query(anyApi.patientInvoices.publicInvoice, { token: "short" })).toBeNull();

    const t2 = newTest();
    await seedInvoice(t2, { status: "draft" });
    expect(await t2.query(anyApi.patientInvoices.publicInvoice, { token: TOKEN })).toBeNull();
  });

  it("a payment counts once per reference, and paid in full makes the sessions", async () => {
    const t = newTest();
    const { invoiceId, totalKobo } = await seedInvoice(t, { discountKobo: 1_000_001 });
    await pay(t, invoiceId, totalKobo);
    await pay(t, invoiceId, totalKobo); // the webhook and the return page both confirm it

    const invoice = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(invoice?.status).toBe("paid");
    expect(invoice?.paidKobo).toBe(totalKobo);
    expect(invoice?.payments).toHaveLength(1);

    const credits = await t.run((ctx) => ctx.db.query("prepaidCare").collect());
    expect(credits).toHaveLength(2);
    expect(credits.every((c) => c.invoiceId === invoiceId && c.method === "paystack")).toBe(true);
    expect(credits.map((c) => c.sessionsPaid).sort()).toEqual([1, 3]);
    expect(credits.reduce((s, c) => s + c.amountPaidKobo, 0)).toBe(totalKobo);
  });

  it("a part payment waits for the rest before making sessions", async () => {
    const t = newTest();
    const { invoiceId, totalKobo } = await seedInvoice(t);
    await pay(t, invoiceId, 5_000_000, 1);
    let invoice = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(invoice?.status).toBe("part_paid");
    expect(await t.run((ctx) => ctx.db.query("prepaidCare").collect())).toHaveLength(0);

    await pay(t, invoiceId, totalKobo - 5_000_000, 2);
    invoice = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(invoice?.status).toBe("paid");
    expect(await t.run((ctx) => ctx.db.query("prepaidCare").collect())).toHaveLength(2);
  });

  it("making an invoice needs the pairing, checks prices on the server and gives an RH-INV number", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist" });
    const patientId = await seedUser(t, "clerk_patient", { role: "patient" });
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    const args = {
      patientId,
      physiotherapistId: physioId,
      lines: [{ serviceId: "virtual_assessment", sessions: 1, unitKobo: 1_500_000 }],
      dueOn: "2026-12-20",
      send: false,
    };
    await expect(asAdmin.action(anyApi.patientInvoices.createInvoice, args)).rejects.toThrow(/Pair/);

    await t.run((ctx) =>
      ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: physioId,
        status: "active",
        isPrimaryPhysiotherapist: true,
        startDate: NOW,
        source: "marketplace",
      })
    );
    await expect(asAdmin.action(anyApi.patientInvoices.createInvoice, { ...args, lines: [{ ...args.lines[0], sessions: 1.5 }] })).rejects.toThrow(/whole number/);
    await expect(asAdmin.action(anyApi.patientInvoices.createInvoice, { ...args, lines: [{ ...args.lines[0], serviceId: "made_up" }] })).rejects.toThrow(/Rehabify service/);
    await expect(t.withIdentity({ subject: "clerk_patient" }).action(anyApi.patientInvoices.createInvoice, args)).rejects.toThrow();

    const made = await asAdmin.action(anyApi.patientInvoices.createInvoice, args);
    expect(made.invoiceNumber).toBe("RH-INV-100001");
    expect(made.link).toMatch(/^https:\/\/physioaroundme\.com\/invoice\/[A-Za-z0-9]{48}$/);
    const invoice = await t.run((ctx) => ctx.db.get(made.invoiceId as Id<"patientInvoices">));
    expect(invoice?.status).toBe("draft");
    expect(invoice?.totalKobo).toBe(1_500_000);
    // The list price and payout come from the tariffs, not the screen
    expect(invoice?.lines[0].listUnitKobo).toBeGreaterThan(0);
    expect(invoice?.lines[0].payoutKobo).toBeGreaterThan(0);
    // Its link works once sent, not while it is a draft
    const token = made.link.split("/invoice/")[1];
    expect(await t.query(anyApi.patientInvoices.publicInvoice, { token })).toBeNull();
    await asAdmin.action(anyApi.patientInvoices.sendInvoice, { invoiceId: made.invoiceId, send: true });
    expect((await t.query(anyApi.patientInvoices.publicInvoice, { token }))?.status).toBe("sent");
  });

  it("two transfers with the same sender name both count", async () => {
    const t = newTest();
    const { invoiceId } = await seedInvoice(t);
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    const part = { invoiceId, amountNaira: 55_500, method: "bank_transfer" as const, paidOn: "2026-12-16", reference: "Farida Brimmo" };
    await asAdmin.mutation(anyApi.patientInvoices.recordInvoicePayment, part);
    const result = await asAdmin.mutation(anyApi.patientInvoices.recordInvoicePayment, part);
    expect(result.status).toBe("paid");
    expect(result.sessionsMade).toBe(4);
    const invoice = await t.run((ctx) => ctx.db.get(invoiceId));
    expect(invoice?.payments).toHaveLength(2);
    expect(await t.run((ctx) => ctx.db.query("receipts").collect())).toHaveLength(2);
  });

  it("a physio's own patient becomes Rehabify Care only when an admin says so, and then can be invoiced", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Funmi" });
    const patientId = await seedUser(t, "clerk_patient", { role: "patient" });
    const linkId = await t.run((ctx) =>
      ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: physioId,
        status: "active",
        isPrimaryPhysiotherapist: true,
        startDate: NOW,
        source: "existing_patient",
      })
    );
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    let setup = await asAdmin.query(anyApi.patientInvoices.invoiceSetup, { patientId });
    expect(setup.physios).toHaveLength(0);
    expect(setup.ownLinks.map((p: { physioId: string }) => p.physioId)).toEqual([physioId]);

    const args = { patientId, physiotherapistId: physioId, reason: "Paired by Miracle on WhatsApp" };
    await expect(t.withIdentity({ subject: "clerk_physio" }).mutation(anyApi.adminPatients.makeRehabifyCare, args)).rejects.toThrow();
    await expect(asAdmin.mutation(anyApi.adminPatients.makeRehabifyCare, { ...args, reason: "" })).rejects.toThrow(/how Rehabify sent them/);
    expect((await asAdmin.mutation(anyApi.adminPatients.makeRehabifyCare, args)).already).toBe(false);

    const link = await t.run((ctx) => ctx.db.get(linkId));
    expect(link?.source).toBe("marketplace");
    expect(link?.notes).toMatch(/was existing_patient/);
    setup = await asAdmin.query(anyApi.patientInvoices.invoiceSetup, { patientId });
    expect(setup.physios.map((p: { physioId: string }) => p.physioId)).toEqual([physioId]);
    expect(setup.ownLinks).toHaveLength(0);
    expect((await asAdmin.mutation(anyApi.adminPatients.makeRehabifyCare, args)).already).toBe(true);
  });

  it("a clinic's patient is never made Rehabify Care", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist" });
    const patientId = await seedUser(t, "clerk_patient", { role: "patient" });
    const ownerId = await seedUser(t, "clerk_owner");
    await t.run(async (ctx) => {
      const clinicId = await ctx.db.insert("clinics", { name: "Test Clinic", ownerId } as never);
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: physioId,
        status: "active",
        isPrimaryPhysiotherapist: true,
        startDate: NOW,
        source: "clinic_direct",
        clinicId,
      });
    });
    await expect(
      t.withIdentity({ subject: "clerk_admin" }).mutation(anyApi.adminPatients.makeRehabifyCare, { patientId, physiotherapistId: physioId, reason: "Testing it" })
    ).rejects.toThrow(/clinic/);
  });

  it("an admin can't record more than is owed, or pay a cancelled invoice", async () => {
    const t = newTest();
    const { invoiceId } = await seedInvoice(t);
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    await expect(
      asAdmin.mutation(anyApi.patientInvoices.recordInvoicePayment, { invoiceId, amountNaira: 200_000, method: "bank_transfer", paidOn: "2026-12-17" })
    ).rejects.toThrow(/more than/);
    await asAdmin.mutation(anyApi.patientInvoices.voidInvoice, { invoiceId, reason: "Wrong amount" });
    await expect(
      asAdmin.mutation(anyApi.patientInvoices.recordInvoicePayment, { invoiceId, amountNaira: 1000, method: "cash", paidOn: "2026-12-17" })
    ).rejects.toThrow(/cancelled/);
    // Its link stops working
    expect(await t.query(anyApi.patientInvoices.publicInvoice, { token: TOKEN })).toBeNull();
  });
});
