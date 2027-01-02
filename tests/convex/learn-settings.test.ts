/** Learn's settings window: what someone came for, and only their own payments. */
import { makeFunctionReference } from "convex/server";
import { expect, it } from "vitest";
import { newTest, seedUser } from "./setup";

const mine = makeFunctionReference<"query", any, any>("learnSettings:mine");
const save = makeFunctionReference<"mutation", any, any>("learnSettings:saveAims");

it("changes what Home shows first, and nothing else about them", async () => {
  const t = newTest();
  const id = await seedUser(t, "ada", { role: "patient" } as any);
  const ada = t.withIdentity({ subject: "ada", email: "ada@example.com", emailVerified: true });
  await expect(ada.mutation(save, { goal: "exam" })).rejects.toThrow("Tell us about you first");
  await ada.mutation(makeFunctionReference<"mutation", any, any>("learn:saveLearnerProfile"), { kind: "student", school: "UNILAG", studentLevel: "300 level", goal: "exam", minutesPerDay: 45 });
  await ada.mutation(save, { goal: "msk" });
  expect(await ada.query(mine, {})).toMatchObject({ goal: "msk" });
  await ada.mutation(save, { goal: "patients" });
  expect(await ada.query(mine, {})).toMatchObject({ goal: "patients", minutesPerDay: 45 });
  await ada.mutation(save, { minutesPerDay: 15 });
  await expect(ada.mutation(save, { minutesPerDay: 7 })).rejects.toThrow("Pick one of the times");
  const profile: any = await t.run((ctx: any) => ctx.db.query("learnProfiles").first());
  expect(profile).toMatchObject({ userId: id, school: "UNILAG", goal: "patients", minutesPerDay: 15 });
});

it("shows only their own finished payments, and nothing to a visitor", async () => {
  const t = newTest();
  const ada = await seedUser(t, "ada", { role: "patient" } as any);
  const bola = await seedUser(t, "bola", { role: "patient" } as any);
  await t.run(async (ctx: any) => {
    const pay = (userId: any, status: string, createdAt: number) => ctx.db.insert("learnPlanPayments", { userId, plan: "exam", amountKobo: 500000, status, reference: "secret-ref", byLink: false, createdAt });
    await pay(ada, "paid", 1);
    await pay(ada, "refunded", 2);
    await pay(ada, "pending", 3);
    await pay(bola, "paid", 4);
  });
  const got = await t.withIdentity({ subject: "ada", email: "ada@example.com", emailVerified: true }).query(mine, {});
  expect(got.payments.map((p: any) => [p.at, p.refunded])).toEqual([[2, true], [1, false]]);
  expect(JSON.stringify(got)).not.toContain("secret-ref");
  expect(await t.query(mine, {})).toBeNull();
});
