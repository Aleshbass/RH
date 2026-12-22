import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * A physio's own payment request with sessions on a line (owner, 22 Dec 2026): 10 sessions at
 * ₦20,000 is one line, the server works out the line total itself, and a discount must be less
 * than the total.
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

async function seed(t: TestConvex) {
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Ada" });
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
  return { physioId, patientId, asPhysio: t.withIdentity({ subject: "clerk_physio" }) };
}

const request = (patientId: Id<"users">, items: { description: string; quantity: number; unitPrice: number; totalPrice: number }[], discountAmount = 0) => ({
  patientId,
  appointmentIds: [],
  items,
  discountAmount,
  notes: "",
  dueDate: NOW + 7 * 86_400_000,
});

describe("physio payment requests with sessions", () => {
  it("10 sessions on one line: the server works out the total, whatever the page sent", async () => {
    const t = newTest();
    const { patientId, asPhysio } = await seed(t);
    const result = await asPhysio.mutation(
      anyApi.billing.createInvoice,
      // A wrong total from the page is ignored
      request(patientId, [{ description: "Physiotherapy session", quantity: 10, unitPrice: 20_000, totalPrice: 20_000 }], 20_000)
    );
    expect(result.success).toBe(true);
    const invoice = await t.run((ctx) => ctx.db.get(result.invoiceId as Id<"invoices">));
    expect(invoice?.items[0]).toMatchObject({ quantity: 10, unitPrice: 2_000_000, totalPrice: 20_000_000 });
    expect(invoice?.subtotalAmount).toBe(20_000_000);
    expect(invoice?.discountAmount).toBe(2_000_000);
  });

  it("sessions must be a whole number from 1 to 100, and the discount less than the total", async () => {
    const t = newTest();
    const { patientId, asPhysio } = await seed(t);
    const line = { description: "Physiotherapy session", quantity: 1, unitPrice: 20_000, totalPrice: 20_000 };
    await expect(asPhysio.mutation(anyApi.billing.createInvoice, request(patientId, [{ ...line, quantity: 0 }]))).rejects.toThrow(/whole number/);
    await expect(asPhysio.mutation(anyApi.billing.createInvoice, request(patientId, [{ ...line, quantity: 2.5 }]))).rejects.toThrow(/whole number/);
    await expect(asPhysio.mutation(anyApi.billing.createInvoice, request(patientId, [{ ...line, quantity: 101 }]))).rejects.toThrow(/whole number/);
    await expect(asPhysio.mutation(anyApi.billing.createInvoice, request(patientId, [line], 20_000))).rejects.toThrow(/discount/);
  });
});
