/**
 * Which languages a member is offered, test organisations (isTest) running the draft until
 * sign-off, the test organisation set-up, and the demo HMO's admin working without a second factor.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { hashCareToken, requireOrgWriter } from "../../convex/helpers/careOrg";
import { seedCareDemo, CARE_DEMO_MEMBERS } from "../../convex/careDemo";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";
import { NOW, newTest, seedOrg, seedUser, type TestConvex } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";

const member = anyApi.careMember;
const SECRET = "test-server-secret-that-is-long-enough-123456";
const TOKEN = "languageLinkTokenAbcdefghijklmnopqrstuvwxyz01";

beforeEach(() => vi.stubEnv("CONVEX_SERVER_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

async function orgWithPathway(t: TestConvex, opts: { published?: boolean; isTest?: boolean }) {
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const staff = await seedUser(t, "clerk_staff");
  return await t.run(async (ctx) => {
    const pathwayId = await ctx.db.insert("pathways", { slug: "msk-low-back-pain", title: "Low back", createdAt: NOW });
    const versionId = await ctx.db.insert("pathwayVersions", { pathwayId, version: "0.1.0", definition: MSK_LOW_BACK_PAIN_V0, status: opts.published ? "published" : "draft", checksum: "c", createdAt: NOW });
    if (opts.published) await ctx.db.patch(pathwayId, { latestPublishedVersionId: versionId });
    await ctx.db.patch(orgId, { careEnabled: true, goLiveApprovedAt: NOW, enabledPathwayIds: [pathwayId], ...(opts.isTest ? { isTest: true } : {}) });
    const enroleeId = await ctx.db.insert("enrolees", { orgId, enroleeRef: "A1", phoneE164: "+2348031234567", status: "active", shareOutcomesWithHmo: false, createdAt: NOW, updatedAt: NOW });
    await ctx.db.insert("accessLinks", { orgId, kind: "member", enroleeId, maxUses: 1, tokenHash: await hashCareToken(TOKEN), usedCount: 0, openCount: 0, verifiedCount: 0, startedCount: 0, completedCount: 0, createdBy: staff, createdAt: NOW });
    return { orgId, versionId };
  });
}

const open = (t: TestConvex, token = TOKEN) => t.mutation(member.openLink, { serverSecret: SECRET, token });

describe("languages on a member link", () => {
  it("a real HMO offers English only until a native speaker reviews the translations", async () => {
    const t = newTest();
    await orgWithPathway(t, { published: true });
    const res = await open(t);
    expect(res.state).toBe("ok");
    expect(res.languages).toEqual(["en"]);
  });

  it("a test organisation runs the draft and offers the Nigerian languages", async () => {
    const t = newTest();
    await orgWithPathway(t, { isTest: true });
    const res = await open(t);
    expect(res.state).toBe("ok");
    expect(res.languages).toEqual(["en", "pcm", "yo", "ig", "ha"]);
  });

  it("without isTest, a draft-only organisation stays closed", async () => {
    const t = newTest();
    await orgWithPathway(t, {});
    expect((await open(t)).state).toBe("opening_soon");
  });

  it("the demo HMO offers every language", async () => {
    const t = newTest();
    const hmoAdminId = await seedUser(t, "clerk_demo_hmo");
    const clinicianId = await seedUser(t, "clerk_demo_kemi", { role: "physiotherapist" });
    const tokens = { members: CARE_DEMO_MEMBERS.map((_, i) => `demoLangLinkToken${String(i).padStart(24, "0")}`), cohort: "demoLangCohortToken00000000000000000000000" };
    await t.run((ctx) => seedCareDemo(ctx, { hmoAdminId, clinicianId, tokens, now: NOW }));
    const res = await open(t, tokens.members[0]);
    expect(res.languages).toEqual(["en", "pcm", "yo", "ig", "ha"]);
  });
});

describe("the demo HMO admin", () => {
  it("can make changes without a second factor; a real HMO admin can't", async () => {
    const t = newTest();
    const demoAdmin = await seedUser(t, "clerk_demo_hmo");
    await t.run((ctx) => ctx.db.patch(demoAdmin, { isDemo: true }));
    const clinicianId = await seedUser(t, "clerk_demo_kemi", { role: "physiotherapist" });
    const tokens = { members: CARE_DEMO_MEMBERS.map((_, i) => `demoTwoFaLinkToken${String(i).padStart(23, "0")}`), cohort: "demoTwoFaCohortToken0000000000000000000000" };
    const { orgId } = await t.run((ctx) => seedCareDemo(ctx, { hmoAdminId: demoAdmin, clinicianId, tokens, now: NOW }));
    await t.withIdentity({ subject: "clerk_demo_hmo" }).run(async (ctx) => {
      await expect(requireOrgWriter(ctx, orgId as Id<"organisations">, "hmo_admin")).resolves.toBeTruthy();
    });

    const realOrg = await seedOrg(t, "Real HMO", "RH-O-100009");
    const realAdmin = await seedUser(t, "clerk_real_admin");
    await t.run((ctx) => ctx.db.insert("orgMemberships", { orgId: realOrg, userId: realAdmin, role: "hmo_admin", status: "active", createdAt: NOW }));
    await t.withIdentity({ subject: "clerk_real_admin" }).run(async (ctx) => {
      await expect(requireOrgWriter(ctx, realOrg, "hmo_admin")).rejects.toThrow(/two-step/);
    });
  });
});

describe("the test organisation set-up", () => {
  it("makes a live test HMO with Paul as admin, his agreements recorded, and member links", async () => {
    const t = newTest();
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { clerkId: "clerk_paul_a", role: "admin", email: "pauledet339@gmail.com", firstName: "Paul", onboarded: true });
      await ctx.db.insert("users", { clerkId: "clerk_paul_b", role: "admin", email: "PaulEdet339@gmail.com", firstName: "Paul", onboarded: true });
      await ctx.db.insert("pathways", { slug: "msk-low-back-pain", title: "Low back", createdAt: NOW });
    });
    const first = await t.action(anyApi.careTestOrg.setUpInternal, {});
    expect(first).toMatchObject({ created: true });
    expect(first.links).toHaveLength(5);
    const again = await t.action(anyApi.careTestOrg.setUpInternal, {});
    expect(again).toMatchObject({ created: false, orgId: first.orgId });
    const rows = await t.run(async (ctx) => ({
      org: await ctx.db.get(first.orgId as Id<"organisations">),
      memberships: await ctx.db.query("orgMemberships").collect(),
      enrolees: await ctx.db.query("enrolees").collect(),
      liveLinks: (await ctx.db.query("accessLinks").collect()).filter((l) => !l.revokedAt),
      consents: await ctx.db.query("careConsents").collect(),
    }));
    expect(rows.org).toMatchObject({ isTest: true, status: "active_pilot", careEnabled: true, name: "Rehabify Demo HMO" });
    expect(rows.org?.isDemo).toBeUndefined();
    expect(rows.memberships.map((m) => m.role)).toEqual(["hmo_admin", "hmo_admin"]);
    expect(rows.enrolees).toHaveLength(5);
    expect(rows.enrolees.every((e) => e.phoneE164 === "+2347061188005")).toBe(true);
    expect(rows.liveLinks).toHaveLength(5);
    expect(rows.consents.map((c) => c.type).sort()).toEqual(["dpa", "terms"]);
  });
});
