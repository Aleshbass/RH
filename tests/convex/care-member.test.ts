import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { hashCareToken } from "../../convex/helpers/careOrg";
import { confirmWhatsAppCode } from "../../convex/careMember";
import { NOW, newTest, seedOrg, seedUser, type TestConvex } from "./setup";

const member = anyApi.careMember;
const SECRET = "test-server-secret-that-is-long-enough-123456";
const TOKENS = {
  member: "memberLinkTokenForAdaAtAlphaHmo000000001",
  cohort: "cohortLinkTokenForLagosPilot0000000000001",
  demo: "demoLinkTokenForSalesPresentations000001",
};
const consents = { health_data: true, share_with_clinician: true, share_outcome_with_hmo: true, whatsapp_followup: false };
const thisYear = new Date().getUTCFullYear();

let sms: string[] = [];
beforeEach(() => {
  sms = [];
  vi.stubEnv("CONVEX_SERVER_SECRET", SECRET);
  vi.stubEnv("TWILIO_ACCOUNT_SID", "ACtest");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "secret");
  vi.stubEnv("TWILIO_FROM_NUMBER", "+15550000000");
  vi.stubGlobal("fetch", async (_url: string, init: { body: URLSearchParams }) => {
    sms.push(String(init.body.get("Body")));
    return new Response("{}", { status: 201 });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function liveOrg(opts: { rosterPhone?: string; validUntil?: string; cohortMax?: number; roster?: boolean } = {}) {
  const t = newTest();
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const staff = await seedUser(t, "clerk_staff");
  const ids = await t.run(async (ctx) => {
    const pathwayId = await ctx.db.insert("pathways", { slug: "low-back", title: "Low back", createdAt: NOW });
    const versionId = await ctx.db.insert("pathwayVersions", { pathwayId, version: "1.0.0", definition: {}, status: "published", checksum: "c", createdAt: NOW });
    await ctx.db.patch(pathwayId, { latestPublishedVersionId: versionId });
    await ctx.db.patch(orgId, { careEnabled: true, goLiveApprovedAt: NOW, enabledPathwayIds: [pathwayId], rosterCount: opts.roster === false ? 0 : 1 });
    const enroleeId = await ctx.db.insert("enrolees", {
      orgId,
      enroleeRef: "A1",
      phoneE164: opts.rosterPhone ?? "+2348031234567",
      status: "active",
      validUntil: opts.validUntil,
      shareOutcomesWithHmo: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const base = { orgId, usedCount: 0, openCount: 0, verifiedCount: 0, startedCount: 0, completedCount: 0, createdBy: staff, createdAt: NOW };
    const memberLink = await ctx.db.insert("accessLinks", { ...base, kind: "member", enroleeId, maxUses: 1, tokenHash: await hashCareToken(TOKENS.member) });
    const cohortLink = await ctx.db.insert("accessLinks", { ...base, kind: "cohort", label: "Pilot", maxUses: opts.cohortMax ?? 10, tokenHash: await hashCareToken(TOKENS.cohort) });
    await ctx.db.insert("accessLinks", { ...base, kind: "demo", label: "Demo", tokenHash: await hashCareToken(TOKENS.demo) });
    return { enroleeId, memberLink, cohortLink };
  });
  return { t, orgId, ...ids };
}

async function beginWith(t: TestConvex, token: string, sessionToken: string, extra: Record<string, unknown> = {}) {
  return await t.mutation(member.beginSession, {
    serverSecret: SECRET,
    token,
    sessionTokenHash: await hashCareToken(sessionToken),
    consents,
    birthYear: 1985,
    locale: "en",
    ...extra,
  });
}

const SESSION = "memberSessionTokenAbcdefghijklmnopqrstuvwxyz01";

describe("opening a link", () => {
  it("shows a live member link with the masked roster phone, and counts the open", async () => {
    const { t, memberLink } = await liveOrg();
    const res = await t.mutation(member.openLink, { serverSecret: SECRET, token: TOKENS.member });
    expect(res).toMatchObject({ state: "ok", kind: "member", maskedPhone: "+234803 *** 67", org: { name: "Alpha HMO" } });
    expect((await t.run((ctx) => ctx.db.get(memberLink)))?.openCount).toBe(1);
  });

  it("says opening soon before go-live, paused when Care is off, and refuses callers without the secret", async () => {
    const { t, orgId } = await liveOrg();
    await t.run((ctx) => ctx.db.patch(orgId, { careEnabled: false }));
    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token: TOKENS.member })).state).toBe("opening_soon");
    await t.run((ctx) => ctx.db.insert("opsSettings", { key: "care_disabled", value: true, updatedAt: NOW }));
    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token: TOKENS.member })).state).toBe("care_disabled");
    await expect(t.mutation(member.openLink, { serverSecret: "nope", token: TOKENS.member })).rejects.toThrow("Not authorised");
    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token: "unknownTokenUnknownTokenUnknown000000000" })).state).toBe("care_disabled");
  });
});

describe("starting a session", () => {
  it("needs both required consents and a real year of birth, then records the consents", async () => {
    const { t } = await liveOrg();
    await expect(beginWith(t, TOKENS.member, SESSION, { consents: { ...consents, share_with_clinician: false } })).rejects.toThrow("required");
    await expect(beginWith(t, TOKENS.member, SESSION, { birthYear: 3000 })).rejects.toThrow("year you were born");
    expect(await beginWith(t, TOKENS.member, SESSION)).toEqual({ next: "verify" });
    const { sessions, rows, events } = await t.run(async (ctx) => ({
      sessions: await ctx.db.query("careSessions").collect(),
      rows: await ctx.db.query("careConsents").collect(),
      events: await ctx.db.query("careEvents").collect(),
    }));
    expect(sessions[0]).toMatchObject({ status: "consented", isDemo: false, birthYear: 1985 });
    expect(rows.map((r) => r.type).sort()).toEqual(["health_data", "share_outcome_with_hmo", "share_with_clinician"]);
    expect(events.map((e) => e.type)).toEqual(["consent_given"]);
  });

  it("sends under-18s to a clinician, never the self-guided path", async () => {
    const { t } = await liveOrg();
    const res = await beginWith(t, TOKENS.member, SESSION, { birthYear: thisYear - 15 });
    expect(res).toEqual({ next: "escalated", caseRef: "RH-CASE-100001" });
    const [session] = await t.run((ctx) => ctx.db.query("careSessions").collect());
    expect(session.status).toBe("escalated_human");
    const [c] = await t.run((ctx) => ctx.db.query("careCases").collect());
    expect(c).toMatchObject({ status: "open", summary: { reasonCodes: ["UNDER_18"] } });
  });
});

describe("phone check by text message", () => {
  it("texts a code, allows five tries, and links the member to a new RH-P record", async () => {
    const { t, enroleeId, memberLink } = await liveOrg();
    await beginWith(t, TOKENS.member, SESSION);
    const started = await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    expect(started).toEqual({ maskedPhone: "+234803 *** 67" });
    const code = /(\d{6})/.exec(sms[0])![1];

    expect(await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code: "000000" === code ? "111111" : "000000" })).toEqual({
      verified: false,
      attemptsLeft: 4,
    });
    expect(await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code })).toEqual({ verified: true, next: "session" });

    const { session, enrolee, link, patient, consentsRows } = await t.run(async (ctx) => {
      const s = (await ctx.db.query("careSessions").first())!;
      return {
        session: s,
        enrolee: await ctx.db.get(enroleeId),
        link: await ctx.db.get(memberLink),
        patient: s.patientId ? await ctx.db.get(s.patientId) : null,
        consentsRows: await ctx.db.query("careConsents").collect(),
      };
    });
    expect(session).toMatchObject({ status: "verified", verifiedMethod: "sms" });
    expect(patient).toMatchObject({ role: "patient", recordOnly: true, phoneNumber: "+2348031234567" });
    expect(patient?.patientNumber).toMatch(/^RH-P-\d{6}$/);
    expect(enrolee?.patientId).toBe(session.patientId);
    expect(enrolee?.shareOutcomesWithHmo).toBe(true);
    expect(link).toMatchObject({ usedCount: 1, verifiedCount: 1, startedCount: 1 });
    expect(consentsRows.every((c) => c.patientId === session.patientId)).toBe(true);
  });

  it("locks the code after five wrong tries, and allows three codes an hour", async () => {
    const { t } = await liveOrg();
    await beginWith(t, TOKENS.member, SESSION);
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    const code = /(\d{6})/.exec(sms[0])![1];
    const wrong = code === "123456" ? "654321" : "123456";
    for (let i = 0; i < 5; i++) await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code: wrong });
    await expect(t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code })).rejects.toThrow();
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    await expect(t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" })).rejects.toThrow("3 codes");
  });
});

describe("Verify with WhatsApp", () => {
  it("gives a wa.me link with the code; only the roster number can confirm it", async () => {
    const { t } = await liveOrg();
    await beginWith(t, TOKENS.member, SESSION);
    const res = await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "whatsapp" });
    expect(res.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(res.waUrl).toContain(encodeURIComponent(`Verify me: ${res.code}`));

    const wrong = await t.run((ctx) => confirmWhatsAppCode(ctx, { code: res.code, senderPhone: "+2348099999999" }));
    expect(wrong).toEqual({ verified: false, reason: "wrong_number" });
    expect(await t.query(member.verificationStatus, { serverSecret: SECRET, sessionToken: SESSION })).toMatchObject({ state: "pending" });

    const right = await t.run((ctx) => confirmWhatsAppCode(ctx, { code: res.code.toLowerCase(), senderPhone: "+2348031234567" }));
    expect(right).toEqual({ verified: true, next: "session" });
    expect(await t.query(member.verificationStatus, { serverSecret: SECRET, sessionToken: SESSION })).toMatchObject({ state: "verified" });
    // A code works once
    expect(await t.run((ctx) => confirmWhatsAppCode(ctx, { code: res.code, senderPhone: "+2348031234567" }))).toMatchObject({ verified: false });
  });
});

describe("group (cohort) links", () => {
  it("match member ID and phone to the roster with one generic message, and respect the cap", async () => {
    const { t, cohortLink } = await liveOrg({ cohortMax: 1 });
    // Two members start while one place is left
    const other = "secondMemberSessionTokenAbcdefghijklmnop02";
    await beginWith(t, TOKENS.cohort, SESSION);
    await beginWith(t, TOKENS.cohort, other);
    await expect(
      t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms", enroleeRef: "A1", phone: "08099999999" })
    ).rejects.toThrow("couldn't match");
    await expect(
      t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms", enroleeRef: "ZZ", phone: "08031234567" })
    ).rejects.toThrow("couldn't match");
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms", enroleeRef: "A1", phone: "0803 123 4567" });
    const code = /(\d{6})/.exec(sms[0])![1];
    expect(await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code })).toEqual({ verified: true, next: "session" });
    expect((await t.run((ctx) => ctx.db.get(cohortLink)))?.usedCount).toBe(1);

    // The one place is taken: the second member is told the link is full, and new visitors see it too
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: other, method: "sms", enroleeRef: "A1", phone: "08031234567" });
    const code2 = /(\d{6})/.exec(sms[1])![1];
    expect(await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: other, code: code2 })).toEqual({ verified: true, next: "over_cap" });
    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token: TOKENS.cohort })).state).toBe("full");
  });

  it("without a roster, creates the member from what they typed", async () => {
    const { t, orgId } = await liveOrg({ roster: false });
    await beginWith(t, TOKENS.cohort, SESSION);
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms", enroleeRef: "NEW-9", phone: "08055555555" });
    const code = /(\d{6})/.exec(sms[0])![1];
    await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code });
    const created = await t.run((ctx) => ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", orgId).eq("enroleeRef", "NEW-9")).first());
    expect(created?.phoneE164).toBe("+2348055555555");
  });
});

describe("coming back, cover and demos", () => {
  it("lets a member resume on a new browser after checking their phone again, without counting twice", async () => {
    const { t, memberLink } = await liveOrg();
    await beginWith(t, TOKENS.member, SESSION);
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code: /(\d{6})/.exec(sms[0])![1] });

    expect((await t.mutation(member.openLink, { serverSecret: SECRET, token: TOKENS.member })).state).toBe("resume");
    const newToken = "resumedSessionTokenAbcdefghijklmnopqrstuv03";
    await t.mutation(member.resumeSession, { serverSecret: SECRET, token: TOKENS.member, sessionTokenHash: await hashCareToken(newToken) });
    expect(await t.query(member.getSession, { serverSecret: SECRET, sessionToken: SESSION })).toBeNull();
    expect(await t.query(member.getSession, { serverSecret: SECRET, sessionToken: newToken })).toMatchObject({ verified: false });

    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: newToken, method: "sms" });
    await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: newToken, code: /(\d{6})/.exec(sms[1])![1] });
    expect(await t.query(member.getSession, { serverSecret: SECRET, sessionToken: newToken })).toMatchObject({ verified: true, status: "verified" });
    expect((await t.run((ctx) => ctx.db.get(memberLink)))?.usedCount).toBe(1);
  });

  it("sends members whose cover has ended to a clinician instead of blocking them", async () => {
    const { t } = await liveOrg({ validUntil: "2020-01-01" });
    await beginWith(t, TOKENS.member, SESSION);
    await t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" });
    const res = await t.mutation(member.checkSmsCode, { serverSecret: SECRET, sessionToken: SESSION, code: /(\d{6})/.exec(sms[0])![1] });
    expect(res).toEqual({ verified: true, next: "escalated" });
    const [c] = await t.run((ctx) => ctx.db.query("careCases").collect());
    expect(c.summary).toEqual({ reasonCodes: ["COVER_NOT_ACTIVE"] });
  });

  it("demo links and /care/demo skip the phone check, create no patient, and are deleted after a day", async () => {
    const { t } = await liveOrg();
    expect(await beginWith(t, TOKENS.demo, SESSION)).toEqual({ next: "session" });
    await t.mutation(member.startPublicDemo, { serverSecret: SECRET, sessionTokenHash: await hashCareToken("publicDemoTokenAbcdefghijklmnopqrstuvwx04"), locale: "en" });
    const sessions = await t.run((ctx) => ctx.db.query("careSessions").collect());
    expect(sessions.every((s) => s.isDemo && s.verifiedMethod === "none" && !s.patientId)).toBe(true);
    await expect(t.action(member.startVerification, { serverSecret: SECRET, sessionToken: SESSION, method: "sms" })).rejects.toThrow("Demos");

    await t.run(async (ctx) => {
      for (const s of await ctx.db.query("careSessions").collect()) await ctx.db.patch(s._id, { startedAt: Date.now() - 25 * 3_600_000 });
    });
    expect(await t.mutation(anyApi.careMember.purgeDemoSessions, {})).toEqual({ deleted: 2 });
    expect(await t.run((ctx) => ctx.db.query("careSessions").collect())).toHaveLength(0);
  });
});

