/** Learn plans: the free allowance, paying (own account and someone else's link), and what stops a plan. */
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_CREDITS, FREE_CREDITS, LEARN_PLANS } from "../../lib/learn/plans";
import { newTest, seedUser, type TestConvex } from "./setup";

const q = (name: string) => makeFunctionReference<"query", any, any>(name);
const m = (name: string) => makeFunctionReference<"mutation", any, any>(name);
const a = (name: string) => makeFunctionReference<"action", any, any>(name);
const NOTES = "Lateral ankle sprain. The ATFL is injured first when the foot rolls in. Start moving early. ".repeat(4);
const DAY = 86_400_000;

let t: TestConvex;
let ada: any;
let sent: any[];
let paystack: { status: string; amount: number; currency: string };
const as = (id: string) => t.withIdentity({ subject: id, email: `${id}@example.com`, emailVerified: true });
const state = () => as("ada").query(q("learnPlans:state"), {});
const passes = () => t.run((ctx: any) => ctx.db.query("learnPasses").collect());
const used = async () => (await t.run((ctx: any) => ctx.db.query("learnFreeUse").collect())).reduce((n: number, r: any) => n + r.used, 0);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2027, 0, 10, 9));
  vi.stubEnv("PAYSTACK_SECRET_KEY", "sk_test_x");
  sent = [];
  paystack = { status: "success", amount: LEARN_PLANS.pro.priceKobo, currency: "NGN" };
  vi.stubGlobal("fetch", async (url: string, init?: { body?: string }) => {
    if (url.includes("/transaction/initialize")) {
      sent.push(JSON.parse(init!.body!));
      return Response.json({ status: true, data: { authorization_url: "https://checkout.paystack.com/x" } });
    }
    if (url.includes("/transaction/verify/")) return Response.json({ status: true, data: { ...paystack, reference: decodeURIComponent(url.split("/").pop()!) } });
    return new Response("no", { status: 500 });
  });
  t = newTest();
  ada = await seedUser(t, "ada", { role: "patient", firstName: "Ada" } as any);
  await t.run((ctx: any) => ctx.db.patch(ada, { email: "ada@example.com", firstName: "Ada", lastName: "Private" }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const buy = async (plan: string, extra: object = {}, who: any = as("ada")) => {
  await who.action(a("learnPlans:startCheckout"), { plan, returnOrigin: "https://learn.physioaroundme.com", ...extra });
  return sent[sent.length - 1].reference as string;
};
const confirm = (reference: string) => t.action(a("learnPlans:confirm"), { reference });

describe("the free allowance", () => {
  it("runs out, says so in a way the screen can read, and comes back next month", async () => {
    const make = () => as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
    for (let i = 0; i < 5; i++) {
      await make();
      vi.setSystemTime(Date.now() + DAY + 1000);
    }
    expect(await used()).toBe(5 * AI_CREDITS.set);
    expect((await state()).free.left).toBe(FREE_CREDITS - 60);
    await expect(make()).rejects.toThrow("learn_plan_needed");
    vi.setSystemTime(Date.UTC(2027, 1, 2, 9));
    await make();
    expect((await state()).free.left).toBe(FREE_CREDITS - AI_CREDITS.set);
  });

  it("gives back what a failed request used", async () => {
    const setId = await as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
    vi.stubEnv("LLM_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_KEY", "test");
    await expect(as("ada").action(a("learnSets:ask"), { setId, question: "Why early?" })).rejects.toThrow();
    expect(await used()).toBe(AI_CREDITS.set);
  });

  it("doesn't limit the team", async () => {
    await seedUser(t, "admin", { role: "admin" });
    await as("admin").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
    expect(await used()).toBe(0);
  });
});

describe("paying", () => {
  it("starts a plan only once Paystack confirms the full price, and only once", async () => {
    const reference = await buy("pro");
    expect(sent[0]).toMatchObject({ amount: 1_500_000, email: "ada@example.com", callback_url: "https://learn.physioaroundme.com/learn/plans/done" });
    expect(await passes()).toHaveLength(0);
    paystack.status = "abandoned";
    expect(await confirm(reference)).toMatchObject({ ok: false, reason: "failed" });
    paystack.status = "success";
    expect(await confirm(reference)).toMatchObject({ ok: true, plan: "pro", firstName: "Ada" });
    await confirm(reference);
    expect(await passes()).toHaveLength(1);
    expect((await state()).passes).toMatchObject([{ plan: "pro", left: 500 }]);
    // The plan is used, not the free allowance
    await as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
    expect((await state()).passes[0].left).toBe(500 - AI_CREDITS.set);
    expect(await used()).toBe(0);
  });

  it("holds a short payment for an administrator", async () => {
    const reference = await buy("pro");
    paystack.amount = 100_00;
    expect(await confirm(reference)).toMatchObject({ ok: false, reason: "amount_mismatch" });
    expect(await passes()).toHaveLength(0);
    await seedUser(t, "admin", { role: "admin" });
    expect((await as("admin").query(q("learnPlans:adminPlans"), {})).review).toHaveLength(1);
    await expect(as("ada").query(q("learnPlans:adminPlans"), {})).rejects.toThrow();
  });

  it("adds the same plan on the end, and a different one straight away", async () => {
    await confirm(await buy("pro"));
    vi.setSystemTime(Date.now() + DAY);
    await confirm(await buy("pro"));
    const [first, second] = await passes();
    expect(second.startsAt).toBe(first.endsAt);
    paystack.amount = LEARN_PLANS.exam.priceKobo;
    vi.setSystemTime(Date.now() + 1000);
    await confirm(await buy("exam"));
    // The one that ends first is used first
    expect((await state()).passes.map((p: any) => p.plan)).toEqual(["exam", "pro"]);
  });

  it("lets someone else pay, showing them a first name only", async () => {
    const { code } = await as("ada").action(a("learnPlans:myPayLink"), {});
    expect((await as("ada").action(a("learnPlans:myPayLink"), {})).code).toBe(code);
    const shown = await t.query(q("learnPlans:payLink"), { code });
    expect(shown).toMatchObject({ firstName: "Ada" });
    expect(JSON.stringify(shown)).not.toMatch(/Private|example|users/);
    expect(await t.query(q("learnPlans:payLink"), { code: "x".repeat(20) })).toBeNull();
    await expect(buy("pro", { code }, t)).rejects.toThrow("email");
    await expect(buy("pro", { code: "x".repeat(20), email: "mum@example.com" }, t)).rejects.toThrow("doesn't work");
    const reference = await buy("pro", { code, email: "Mum@example.com" }, t);
    expect(sent[0].email).toBe("mum@example.com");
    expect(await confirm(reference)).toMatchObject({ ok: true, byLink: true });
    expect((await state()).passes).toHaveLength(1);
    const notes = await t.run((ctx: any) => ctx.db.query("notifications").collect());
    expect(notes.filter((n: any) => n.type === "learn_plan_paid")).toHaveLength(1);
  });

  it("doesn't sell Starter until students can open a patient", async () => {
    await expect(buy("starter")).rejects.toThrow("isn't available");
    expect((await state()).onSale).toEqual(["pro", "exam"]);
    await seedUser(t, "admin", { role: "admin" });
    await as("admin").mutation(m("learnStudy:adminSetAnatomyLive"), { live: true, area: "leg" });
    await as("admin").mutation(m("learnStudy:adminSetCasesLive"), { live: true, area: "leg" });
    expect((await state()).onSale).toContain("starter");
    // One patient in each area is free, the rest come with a plan
    await as("ada").mutation(m("learnStudy:markCase"), { caseId: "ankle-sprain", solved: true });
    await expect(as("ada").mutation(m("learnStudy:markCase"), { caseId: "acl-tear", solved: true })).rejects.toThrow("learn_plan_needed");
    paystack.amount = LEARN_PLANS.starter.priceKobo;
    await confirm(await buy("starter"));
    await as("ada").mutation(m("learnStudy:markCase"), { caseId: "acl-tear", solved: true });
  });

  it("refuses an unsigned webhook", async () => {
    await expect(t.mutation(m("learnPlans:recordPaystackWebhook"), { rawBody: "{}", signature: "bad" })).rejects.toThrow("signature");
  });

  it("reminds once before the end, and not when the next month is paid", async () => {
    await confirm(await buy("pro"));
    const ending = async () => (await t.run((ctx: any) => ctx.db.query("notifications").collect())).filter((n: any) => n.type === "learn_plan_ending").length;
    await t.mutation(m("learnPlans:remindEnding"), {});
    expect(await ending()).toBe(0);
    vi.setSystemTime(Date.now() + 28 * DAY);
    await t.mutation(m("learnPlans:remindEnding"), {});
    await t.mutation(m("learnPlans:remindEnding"), {});
    expect(await ending()).toBe(1);
    vi.setSystemTime(Date.now() + 3 * DAY);
    expect((await state()).passes).toHaveLength(0);
  });
});
