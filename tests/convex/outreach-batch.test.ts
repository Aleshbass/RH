import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { NOW, newTest, seedUser } from "./setup";

/** outreachSend.startApprovedBatch: exactly the approved clinics, once each, at the agreed pace. */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const batch = anyApi.outreachSend.startApprovedBatch;

it("previews without changing anything, then adds only the chosen clinics, once", async () => {
  const t = newTest();
  const by = await seedUser(t, "clerk_admin", { role: "admin" });
  const { sequenceId, leads } = await t.run(async (ctx) => {
    const lead = (name: string, country: string, status = "ready") =>
      ctx.db.insert("outreachLeads", {
        name, nameKey: name, city: "Nairobi", country, email: `${name}@clinic.co`, source: "google_places", status, addedBy: by, createdAt: NOW, updatedAt: NOW,
        ...(country === "Kenya" ? { timeZone: "Africa/Nairobi" } : {}),
      } as never);
    await ctx.db.insert("outreachSettings", { sendingOn: true, dailyStart: 10, dailyMax: 40, updatedAt: NOW });
    const sequenceId = await ctx.db.insert("outreachSequences", {
      name: "First contact", status: "draft", steps: [{ subject: "Hi", body: "Hello", waitDays: 0 }], createdBy: by, createdAt: NOW, updatedAt: NOW,
    });
    return { sequenceId, leads: [await lead("a", "Kenya"), await lead("b", "Kenya"), await lead("closed", "Kenya", "do_not_contact"), await lead("left-out", "South Africa")] };
  });
  const args = { sequenceId, leadIds: leads.slice(0, 3), postalAddress: " Rehabify Limited, Ibadan ", perDay: 10 };
  const state = () =>
    t.run(async (ctx) => ({
      settings: await ctx.db.query("outreachSettings").first(),
      seq: await ctx.db.get(sequenceId),
      enrolled: await ctx.db.query("outreachEnrollments").collect(),
    }));

  expect(await t.mutation(batch, { ...args, apply: false })).toMatchObject({ applied: false, clinics: 3, countries: { Kenya: 3 }, added: 0 });
  let s = await state();
  expect([s.settings?.postalAddress, s.seq?.status, s.enrolled.length]).toEqual([undefined, "draft", 0]);

  expect(await t.mutation(batch, { ...args, apply: true })).toMatchObject({ applied: true, added: 2, skipped: 1 });
  s = await state();
  expect(s.settings).toMatchObject({ postalAddress: "Rehabify Limited, Ibadan", dailyStart: 10, dailyMax: 10, abroadZones: ["Africa/Nairobi"], sendingOn: true });
  expect(s.seq?.status).toBe("active");
  expect(s.enrolled.map((e) => e.email).sort()).toEqual(["a@clinic.co", "b@clinic.co"]);

  expect(await t.mutation(batch, { ...args, apply: true })).toMatchObject({ added: 0, skipped: 3 });
});
