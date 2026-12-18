import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { newTest, seedUser, type TestConvex } from "./setup";

const careApplications = anyApi.careApplications;
const SECRET = "test-server-secret-that-is-long-enough-123456";

const organisation = {
  name: "Alpha Health HMO",
  nhiaLicenceNo: "NHIA/HMO/0123",
  cacNo: "RC 123456",
  enroleeBand: "5,000-20,000",
  yearsBand: "5-10 years",
  address: "12 Broad Street",
  state: "Lagos",
};
const contact = { firstName: "Ada", lastName: "Okoro", role: "Head of Medical Services", email: "ada@alphahmo.ng", phoneE164: "+2348031234567" };
const consent = { termsVersion: "2026-12-05", privacyVersion: "2026-10-26" };

const PDF = new TextEncoder().encode("%PDF-1.7\n1 0 obj\n");
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const HTML = new TextEncoder().encode("<html><script>alert(1)</script>");

async function store(t: TestConvex, bytes: Uint8Array<ArrayBuffer>) {
  return await t.run((ctx) => ctx.storage.store(new Blob([new Uint8Array(bytes)])));
}

async function goodDocs(t: TestConvex) {
  return [
    { kind: "nhia_licence", storageId: await store(t, PDF), filename: "licence.pdf" },
    { kind: "cac_certificate", storageId: await store(t, JPG), filename: "cac.jpg" },
  ];
}

beforeEach(() => vi.stubEnv("CONVEX_SERVER_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

describe("HMO application: submit", () => {
  it("saves a valid application with an RH-APP reference and alerts admins", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const documents = await goodDocs(t);
    const res = await t.action(careApplications.submit, { serverSecret: SECRET, organisation, contact, documents, consent, ipHash: "ip1" });
    expect(res).toEqual({ status: "created", appRef: "RH-APP-100001" });
    const { apps, notes, audit } = await t.run(async (ctx) => ({
      apps: await ctx.db.query("orgApplications").collect(),
      notes: await ctx.db.query("notifications").collect(),
      audit: await ctx.db.query("careAuditLogs").collect(),
    }));
    expect(apps).toHaveLength(1);
    expect(apps[0].status).toBe("submitted");
    expect(apps[0].cacKey).toBe("RC123456");
    expect(apps[0].documents.map((d) => d.mime)).toEqual(["application/pdf", "image/jpeg"]);
    expect(apps[0].consent.termsVersion).toBe("2026-12-05");
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(audit.map((a) => a.action)).toEqual(["application_submitted"]);
  });

  it("keeps an application whose hidden anti-bot field was filled, marked as possible spam", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const documents = await goodDocs(t);
    const res = await t.action(careApplications.submit, { serverSecret: SECRET, organisation, contact, documents, consent, ipHash: "ip1", spamSuspected: true });
    expect(res).toEqual({ status: "created", appRef: "RH-APP-100001" });
    const { apps, notes } = await t.run(async (ctx) => ({
      apps: await ctx.db.query("orgApplications").collect(),
      notes: await ctx.db.query("notifications").collect(),
    }));
    expect(apps[0].spamSuspected).toBe(true);
    expect(JSON.stringify(notes[0].payload)).toMatch(/possible spam/);
  });

  it("refuses callers without the server secret", async () => {
    const t = newTest();
    const documents = await goodDocs(t);
    await expect(
      t.action(careApplications.submit, { serverSecret: "wrong", organisation, contact, documents, consent })
    ).rejects.toThrow("Not authorised.");
  });

  it("rejects a file whose bytes aren't a PDF, JPG or PNG, and deletes the uploads", async () => {
    const t = newTest();
    const documents = [
      { kind: "nhia_licence", storageId: await store(t, HTML), filename: "licence.pdf" },
      { kind: "cac_certificate", storageId: await store(t, JPG), filename: "cac.jpg" },
    ];
    const res = await t.action(careApplications.submit, { serverSecret: SECRET, organisation, contact, documents, consent });
    expect(res.status).toBe("invalid");
    const left = await t.run(async (ctx) => [await ctx.storage.get(documents[0].storageId), await ctx.storage.get(documents[1].storageId)]);
    expect(left).toEqual([null, null]);
    expect(await t.run((ctx) => ctx.db.query("orgApplications").collect())).toHaveLength(0);
  });

  it("rejects a renamed file (JPEG bytes called .pdf)", async () => {
    const t = newTest();
    const documents = [
      { kind: "nhia_licence", storageId: await store(t, JPG), filename: "licence.pdf" },
      { kind: "cac_certificate", storageId: await store(t, JPG), filename: "cac.jpg" },
    ];
    const res = await t.action(careApplications.submit, { serverSecret: SECRET, organisation, contact, documents, consent });
    expect(res.status).toBe("invalid");
  });

  it("requires both required documents", async () => {
    const t = newTest();
    const documents = [{ kind: "nhia_licence", storageId: await store(t, PDF), filename: "licence.pdf" }];
    const res = await t.action(careApplications.submit, { serverSecret: SECRET, organisation, contact, documents, consent });
    expect(res).toEqual({ status: "invalid", message: "Upload your CAC certificate." });
  });
});

describe("HMO application: duplicates and rate limits", () => {
  const insert = (t: TestConvex, overrides: Partial<typeof organisation> = {}, ipHash = "ip1") =>
    t.mutation(careApplications.insertApplication, {
      organisation: { ...organisation, ...overrides },
      contact,
      documents: [],
      consent,
      ipHash,
    });

  it("returns the existing reference for the same CAC or NHIA number within 30 days", async () => {
    const t = newTest();
    const first = await insert(t);
    expect(first.status).toBe("created");
    const sameCac = await insert(t, { cacNo: "rc-123456", nhiaLicenceNo: "OTHER-1" }, "ip2");
    expect(sameCac).toEqual({ status: "duplicate", appRef: first.appRef });
    const sameNhia = await insert(t, { cacNo: "RC 999", nhiaLicenceNo: "nhia hmo 0123" }, "ip3");
    expect(sameNhia).toEqual({ status: "duplicate", appRef: first.appRef });
  });

  it("allows the same numbers again after 30 days", async () => {
    vi.useFakeTimers();
    try {
      const t = newTest();
      vi.setSystemTime(new Date("2026-11-01T09:00:00Z"));
      await insert(t);
      vi.setSystemTime(new Date("2026-12-05T09:00:00Z"));
      const again = await insert(t, {}, "ip2");
      expect(again.status).toBe("created");
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows five applications an hour from one connection, then refuses", async () => {
    const t = newTest();
    for (let i = 0; i < 5; i++) {
      const res = await insert(t, { cacNo: `RC ${i}`, nhiaLicenceNo: `NHIA ${i}` }, "same-ip");
      expect(res.status).toBe("created");
    }
    const sixth = await insert(t, { cacNo: "RC 6", nhiaLicenceNo: "NHIA 6" }, "same-ip");
    expect(sixth).toEqual({ status: "rate_limited" });
    const otherIp = await insert(t, { cacNo: "RC 7", nhiaLicenceNo: "NHIA 7" }, "other-ip");
    expect(otherIp.status).toBe("created");
  });
});
