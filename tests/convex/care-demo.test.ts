/**
 * The Rehabify Care sales demo (convex/careDemo.ts): the demo HMO is built and wiped by the demo
 * reset, its members run the draft pathway with a real phone check, and everything they make is
 * a demo row. The wipe never touches a real organisation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { hashCareToken } from "../../convex/helpers/careOrg";
import { CARE_DEMO_MEMBERS, CARE_DEMO_ORG, seedCareDemo, wipeCareDemoStep } from "../../convex/careDemo";
import { confirmWhatsAppCode } from "../../convex/careMember";
import { NOW, newTest, seedUser, type TestConvex } from "./setup";

const member = anyApi.careMember;
const SECRET = "test-server-secret-that-is-long-enough-123456";
const tokens = {
  members: CARE_DEMO_MEMBERS.map((_, i) => `demoMemberLinkToken${String(i).padStart(22, "0")}`),
  cohort: "demoCohortLinkToken000000000000000000000",
};
const PRESENTER = "+2348031112222";
const SESSION = "demoHmoSessionTokenAbcdefghijklmnopqrstuvwxyz";
const consents = { health_data: true, share_with_clinician: true, share_outcome_with_hmo: false, whatsapp_followup: true };

beforeEach(() => vi.stubEnv("CONVEX_SERVER_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

async function seeded() {
  const t = newTest();
  const hmoAdminId = await seedUser(t, "clerk_demo_hmo");
  const clinicianId = await seedUser(t, "clerk_demo_kemi", { role: "physiotherapist" });
  const care = await t.run((ctx) => seedCareDemo(ctx, { hmoAdminId, clinicianId, tokens, presenterPhone: PRESENTER, now: NOW }));
  return { t, hmoAdminId, clinicianId, care };
}

async function wipeAll(t: TestConvex, physioIds: string[]) {
  for (let i = 0; i < 100; i++) {
    if ((await t.run((ctx) => wipeCareDemoStep(ctx, physioIds as never))).done) return i;
  }
  throw new Error("wipe never finished");
}

describe("the demo HMO", () => {
  it("is built live, set up and marked as a demo, with the presenter's number on every member", async () => {
    const { t, care, hmoAdminId, clinicianId } = await seeded();
    expect(care.links.map((l) => l.ref)).toEqual(CARE_DEMO_MEMBERS.map((m) => m.ref));
    const rows = await t.run(async (ctx) => ({
      org: await ctx.db.get(care.orgId),
      membership: await ctx.db.query("orgMemberships").withIndex("by_user", (q) => q.eq("userId", hmoAdminId)).first(),
      enrolees: await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", care.orgId)).collect(),
      clinician: await ctx.db.query("careClinicians").withIndex("by_user", (q) => q.eq("userId", clinicianId)).first(),
      version: await ctx.db.query("pathwayVersions").first(),
    }));
    expect(rows.org).toMatchObject({ isDemo: true, status: "active_pilot", careEnabled: true, orgNumber: CARE_DEMO_ORG.orgNumber });
    expect(rows.org?.goLiveApprovedAt).toBeDefined();
    expect(rows.membership).toMatchObject({ role: "hmo_admin", status: "active" });
    expect(rows.enrolees).toHaveLength(CARE_DEMO_MEMBERS.length);
    expect(rows.enrolees.every((e) => e.phoneE164 === PRESENTER)).toBe(true);
    expect(rows.clinician?.active).toBe(true);
    // No clinical sign-off is recorded: the pathway stays a draft
    expect(rows.version?.status).toBe("draft");
  });

  it("runs the draft pathway for its members, with a real WhatsApp check, as demo rows", async () => {
    const { t, care } = await seeded();
    const token = care.links[0].token;
    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token })).state).toBe("ok");
    expect(
      await t.mutation(member.beginSession, { serverSecret: SECRET, token, sessionTokenHash: await hashCareToken(SESSION), consents, birthYear: 1988, locale: "en" })
    ).toEqual({ next: "verify" });

    const started = await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "whatsapp" });
    expect(await t.run((ctx) => confirmWhatsAppCode(ctx, { code: started.code, senderPhone: PRESENTER }))).toEqual({ verified: true, next: "session" });

    const after = await t.run(async (ctx) => {
      const session = await ctx.db.query("careSessions").first();
      return { session, patient: session?.patientId ? await ctx.db.get(session.patientId) : null };
    });
    expect(after.session).toMatchObject({ isDemo: true, status: "verified", birthYear: 1988 });
    expect(after.patient?.isDemo).toBe(true);
  });

  it("is wiped completely by the reset, and the wipe leaves a real organisation alone", async () => {
    const { t, care, clinicianId } = await seeded();
    const token = care.links[0].token;
    await t.mutation(member.beginSession, { serverSecret: SECRET, token, sessionTokenHash: await hashCareToken(SESSION), consents, birthYear: 1988, locale: "en" });
    await wipeAll(t, [clinicianId]);
    const left = await t.run(async (ctx) => ({
      orgs: await ctx.db.query("organisations").collect(),
      sessions: await ctx.db.query("careSessions").collect(),
      enrolees: await ctx.db.query("enrolees").collect(),
      links: await ctx.db.query("accessLinks").collect(),
      clinicians: await ctx.db.query("careClinicians").collect(),
      consents: await ctx.db.query("careConsents").collect(),
    }));
    expect(left).toEqual({ orgs: [], sessions: [], enrolees: [], links: [], clinicians: [], consents: [] });

    // A real organisation that happens to have the demo's number is never touched
    const realId = await t.run((ctx) =>
      ctx.db.insert("organisations", {
        orgNumber: CARE_DEMO_ORG.orgNumber,
        type: "hmo",
        name: "Real HMO",
        nhiaLicenceNo: "X",
        cacNo: "Y",
        status: "active_pilot",
        careEnabled: true,
        enabledPathwayIds: [],
        createdAt: NOW,
        updatedAt: NOW,
      })
    );
    expect(await wipeAll(t, [])).toBe(0);
    expect(await t.run((ctx) => ctx.db.get(realId))).not.toBeNull();
  });

  it("the recording helper confirms a demo member's phone check, and nothing else", async () => {
    const { t, care } = await seeded();
    const token = care.links[1].token;
    await t.mutation(member.beginSession, { serverSecret: SECRET, token, sessionTokenHash: await hashCareToken(SESSION), consents, birthYear: 1990, locale: "yo" });
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "whatsapp" });
    expect(await t.mutation(anyApi.careMember.confirmDemoVerificationInternal, {})).toEqual({ verified: true, next: "session" });
    expect(await t.mutation(anyApi.careMember.confirmDemoVerificationInternal, {})).toEqual({ verified: false });
    expect(await t.run((ctx) => ctx.db.query("careSessions").first())).toMatchObject({ isDemo: true, locale: "yo", status: "verified" });
  });
});
