import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * Campaign drafts and scheduling (convex/marketing.ts): who can use them, that an email goes out
 * once at its time to the people there are then, and that a stopped or moved one doesn't.
 */

const { sent } = vi.hoisted(() => ({ sent: [] as { to: string; html: string }[] }));
vi.mock("../../lib/email/ses", () => ({
  sesConfigured: () => true,
  sesFromAddress: (x: string) => x,
  sendViaSes: vi.fn(async (mail: { to: string; html: string }) => {
    sent.push(mail);
    return { ok: true, messageId: `m${sent.length}` };
  }),
}));

const m = anyApi.marketing;
const DAY = 86_400_000;
const EMAIL = { subject: "News", heading: "Hello", body: "Words", audience: "physiotherapists" as const };
// NOW is Thu 17 Dec 2026, 10:00 in Lagos
const PLAN = { date: "2026-12-18", time: "09:00", timeZone: "Africa/Lagos" };
const SEND_AT = Date.UTC(2026, 11, 18, 8);

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("APP_URL", "https://physioaroundme.com");
  vi.stubEnv("EMAIL_LINK_SECRET", "test-secret");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

async function addPhysio(t: TestConvex, name: string) {
  const id = await seedUser(t, `clerk_${name}`, { role: "physiotherapist", firstName: name });
  await t.run((ctx) => ctx.db.patch(id, { email: `${name.toLowerCase()}@example.com` }));
}
async function setUp() {
  const t = newTest();
  await seedUser(t, "clerk_admin", { role: "admin", firstName: "Mary" });
  await seedUser(t, "clerk_patient", { role: "patient" });
  await addPhysio(t, "Funmi");
  return { t, admin: t.withIdentity({ subject: "clerk_admin" }) };
}
const realTimeout = globalThis.setTimeout;
/** Runs everything due up to `at`. The clock keeps moving meanwhile: the sender waits between batches. */
async function runTo(t: TestConvex, at: number) {
  vi.advanceTimersByTime(Math.max(0, at - Date.now()));
  for (let i = 0; i < 8; i++) {
    let done = false;
    const running = t.finishInProgressScheduledFunctions().finally(() => (done = true));
    while (!done) {
      await new Promise((resolve) => realTimeout(resolve, 2));
      vi.advanceTimersByTime(100);
    }
    await running;
    vi.advanceTimersByTime(600);
  }
}
const drafts = (t: TestConvex) => t.run((ctx) => ctx.db.query("marketingDrafts").collect());
const campaigns = (t: TestConvex) => t.run((ctx) => ctx.db.query("marketingCampaigns").collect());

describe("campaign drafts", () => {
  it("only admins can save, list or schedule", async () => {
    const { t } = await setUp();
    for (const who of [t, t.withIdentity({ subject: "clerk_patient" })]) {
      await expect(who.mutation(m.adminSaveDraft, EMAIL)).rejects.toThrow();
      await expect(who.query(m.adminListDrafts, {})).rejects.toThrow();
    }
  });

  it("keeps a half-written email, updates it in place, and won't schedule it unfinished", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, { ...EMAIL, heading: "", body: "" });
    await admin.mutation(m.adminSaveDraft, { ...EMAIL, subject: "Newer", heading: "", body: "", draftId });
    const rows = await drafts(t);
    expect(rows.map((r) => r.subject)).toEqual(["Newer"]);
    await expect(admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN })).rejects.toThrow(/subject, a heading and a message/);
  });

  it("sending a draft now removes it, and a second send is refused", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, EMAIL);
    await admin.mutation(m.adminCreateCampaign, { ...EMAIL, draftId });
    expect(await drafts(t)).toHaveLength(0);
    await expect(admin.mutation(m.adminCreateCampaign, { ...EMAIL, draftId })).rejects.toThrow(/already sent or deleted/);
    expect(await campaigns(t)).toHaveLength(1);
  });
});

describe("scheduled campaigns", () => {
  it("goes out once at its time, with titles and sign-off, to whoever has joined by then", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, { ...EMAIL, titleMode: "auto", signOffMode: "custom", signOffName: "Mary Obi" });
    const { sendAt } = await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN });
    expect(sendAt).toBe(SEND_AT);
    await addPhysio(t, "Tunde");
    await runTo(t, SEND_AT - 60_000);
    expect(sent).toHaveLength(0);
    await runTo(t, SEND_AT);
    expect(sent.map((s) => s.to).sort()).toEqual(["funmi@example.com", "tunde@example.com"]);
    expect(sent.find((s) => s.to.startsWith("funmi"))!.html).toContain("PT Funmi");
    expect(sent[0].html).toContain("Mary Obi");
    expect(sent[0].html).not.toContain("The Rehabify Team");
    expect(await drafts(t)).toHaveLength(0);
    expect(await campaigns(t)).toMatchObject([{ scheduled: true, status: "sent", sentCount: 2 }]);
  });

  it("can't be edited while scheduled, and a stopped one never goes out", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, EMAIL);
    await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN });
    await expect(admin.mutation(m.adminSaveDraft, { ...EMAIL, draftId })).rejects.toThrow(/now scheduled/);
    await expect(admin.mutation(m.adminCreateCampaign, { ...EMAIL, draftId })).rejects.toThrow(/now scheduled/);
    await admin.mutation(m.adminStopScheduled, { draftId });
    await runTo(t, SEND_AT + DAY);
    expect(sent).toHaveLength(0);
    expect((await drafts(t))[0]).toMatchObject({ status: "draft", plan: PLAN });
  });

  it("a moved email goes out only at its new time", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, EMAIL);
    await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN });
    await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN, date: "2026-12-20" });
    // Even a leftover job for the old time does nothing
    await t.mutation(m.internalRunScheduled, { draftId, sendAt: SEND_AT });
    await runTo(t, SEND_AT);
    expect(sent).toHaveLength(0);
    await runTo(t, SEND_AT + 2 * DAY);
    expect(sent).toHaveLength(1);
  });

  it("a repeating email goes out each week until its last day", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, EMAIL);
    await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN, repeat: "weekly", until: "2026-12-25" });
    await runTo(t, SEND_AT);
    expect((await drafts(t))[0]).toMatchObject({ status: "scheduled", sentTimes: 1, sendAt: SEND_AT + 7 * DAY });
    await runTo(t, SEND_AT + 7 * DAY);
    expect(sent).toHaveLength(2);
    expect(await drafts(t)).toHaveLength(0);
  });

  it("one that can't go out returns to drafts with the reason and tells admins", async () => {
    const { t, admin } = await setUp();
    const { draftId } = await admin.mutation(m.adminSaveDraft, { ...EMAIL, audience: "contacts" });
    await admin.mutation(m.adminScheduleDraft, { draftId, ...PLAN });
    await runTo(t, SEND_AT);
    expect((await drafts(t))[0]).toMatchObject({ status: "draft", lastError: "Nobody in this audience has an email address yet." });
    expect(await campaigns(t)).toHaveLength(0);
    const bells = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(bells.some((n) => JSON.stringify(n.payload).includes("didn't go out"))).toBe(true);
  });
});

it("chosen people: a title typed for one person, contact names, and an old page's plain emails", async () => {
  const { t, admin } = await setUp();
  await t.run((ctx) => ctx.db.insert("marketingContacts", { email: "ngozi@example.com", name: "Dr. Ngozi Eze", tags: [], createdAt: NOW }));
  const base = { ...EMAIL, audience: "individual" as const };
  await admin.mutation(m.adminCreateCampaign, {
    ...base,
    titleMode: "auto",
    people: [{ email: "Funmi@example.com", title: "Prof" }, { email: "ngozi@example.com" }, { email: "new@example.com" }],
  });
  const queue = await t.run((ctx) => ctx.db.query("marketingQueue").collect());
  expect(queue.map((q) => [q.email, q.title, q.name])).toEqual([
    ["funmi@example.com", "Prof", "Funmi"],
    ["ngozi@example.com", "Dr", "Ngozi"],
    ["new@example.com", undefined, undefined],
  ]);
  await runTo(t, NOW + 1000);
  expect(sent.find((s) => s.to === "new@example.com")!.html).toContain("Hello <strong");
  expect(await admin.mutation(m.adminCreateCampaign, { ...base, emails: ["funmi@example.com"] })).toMatchObject({ recipientCount: 1 });
});
