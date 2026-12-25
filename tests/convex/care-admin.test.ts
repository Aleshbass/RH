import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { hashCareToken } from "../../convex/helpers/careOrg";
import { checkFileLink } from "../../convex/helpers/fileLinks";
import { newTest, seedUser, type TestConvex } from "./setup";

// Capture outgoing email instead of sending it
const sent: { to: string; subject: string; html: string }[] = [];
vi.mock("../../lib/email/deliver", () => ({
  deliverEmail: async (email: { to: string | string[]; subject: string; html: string }) => {
    sent.push({ to: Array.isArray(email.to) ? email.to[0] : email.to, subject: email.subject, html: email.html });
    return { success: true, id: "test" };
  },
}));

const careAdmin = anyApi.careAdmin;
const careApplications = anyApi.careApplications;

const organisation = {
  name: "Alpha Health HMO",
  nhiaLicenceNo: "NHIA/HMO/0123",
  cacNo: "RC 123456",
  enroleeBand: "5,000-20,000",
  yearsBand: "5-10 years",
  address: "12 Broad Street",
  state: "Lagos",
};
const contact = { firstName: "Ada", lastName: "Okoro", role: "Head of Medical Services", email: "Ada@AlphaHMO.ng", phoneE164: "+2348031234567" };
const consent = { termsVersion: "2026-12-05", privacyVersion: "2026-10-26" };
const commercial = { pricingModel: "Pilot free, then per activated member", pilotMemberCap: 500, startDate: "2027-01-15", endDate: "2027-04-15" };

beforeEach(() => {
  sent.length = 0;
  vi.stubEnv("CONVEX_SITE_URL", "https://example.convex.site");
  vi.stubEnv("FILE_LINK_SECRET", "file-link-secret-for-tests-0123456789abcdef");
  vi.stubEnv("APP_URL", "https://physioaroundme.com");
});
afterEach(() => vi.unstubAllEnvs());

async function setup() {
  const t = newTest();
  const adminId = await seedUser(t, "clerk_admin", { role: "admin" });
  await seedUser(t, "clerk_patient", { role: "patient" });
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob([new TextEncoder().encode("%PDF-1.7 test")])));
  const res = await t.mutation(careApplications.insertApplication, {
    organisation,
    contact,
    documents: [{ kind: "nhia_licence", storageId, filename: "licence.pdf", mime: "application/pdf", size: 13 }],
    consent,
  });
  const applicationId = res.applicationId as Id<"orgApplications">;
  return { t, adminId, applicationId, storageId, asAdmin: t.withIdentity({ subject: "clerk_admin" }) };
}

function tokenFrom(html: string): string {
  const m = /accept-invite\?token=([A-Za-z0-9]+)/.exec(html);
  if (!m) throw new Error("no invite link in the email");
  return m[1];
}

describe("who can use the partnerships console", () => {
  it("refuses people who aren't admins", async () => {
    const { t, applicationId } = await setup();
    const asPatient = t.withIdentity({ subject: "clerk_patient" });
    await expect(asPatient.query(careAdmin.listApplications, {})).rejects.toThrow();
    await expect(asPatient.query(careAdmin.getApplication, { applicationId })).rejects.toThrow();
    await expect(asPatient.action(careAdmin.approveApplication, { applicationId, commercial })).rejects.toThrow();
    await expect(t.query(careAdmin.listApplications, {})).rejects.toThrow();
  });

  it("refuses an admin whose access doesn't include the HMO partners page, allows one whose does", async () => {
    const { t, adminId } = await setup();
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    await t.run((ctx) => ctx.db.insert("adminAccess", { userId: adminId, full: false, pages: ["/dashboard/admin/clinics"], updatedAt: 0 }));
    await expect(asAdmin.query(careAdmin.listApplications, {})).rejects.toThrow("access");
    await t.run(async (ctx) => {
      const row = await ctx.db.query("adminAccess").first();
      await ctx.db.patch(row!._id, { pages: ["/dashboard/admin/hmo-partners"] });
    });
    const list = await asAdmin.query(careAdmin.listApplications, {});
    expect(list.total).toBe(1);
  });
});

describe("reviewing", () => {
  it("lists, filters and searches applications", async () => {
    const { asAdmin } = await setup();
    expect((await asAdmin.query(careAdmin.listApplications, { search: "alpha" })).total).toBe(1);
    expect((await asAdmin.query(careAdmin.listApplications, { search: "rc123456" })).total).toBe(1);
    expect((await asAdmin.query(careAdmin.listApplications, { state: "Kano" })).total).toBe(0);
    expect((await asAdmin.query(careAdmin.listApplications, { status: "rejected" })).total).toBe(0);
  });

  it("opens a document with a five-minute link and logs the open", async () => {
    const { t, asAdmin, applicationId, storageId } = await setup();
    const before = Date.now();
    const url: string = await asAdmin.mutation(careAdmin.openApplicationDocument, { applicationId, storageId });
    const params = new URL(url).searchParams;
    const exp = Number(params.get("exp"));
    expect(exp).toBeGreaterThanOrEqual(before + 5 * 60 * 1000 - 1000);
    expect(exp).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 1000);
    expect((await checkFileLink(params, Date.now())).ok).toBe(true);
    expect(await checkFileLink(params, exp + 1)).toEqual({ ok: false, reason: "expired" });
    const audit = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audit.map((a) => a.action)).toContain("document_opened");
  });

  it("won't open a file that isn't part of the application", async () => {
    const { t, asAdmin, applicationId } = await setup();
    const other = await t.run((ctx) => ctx.storage.store(new Blob([new TextEncoder().encode("%PDF-other")])));
    await expect(asAdmin.mutation(careAdmin.openApplicationDocument, { applicationId, storageId: other })).rejects.toThrow("isn't part");
  });

  it("ticks the checklist, adds notes and moves the application into review", async () => {
    const { asAdmin, applicationId } = await setup();
    await asAdmin.mutation(careAdmin.setChecklistItem, { applicationId, key: "nhia_checked", done: true });
    await asAdmin.mutation(careAdmin.addNote, { applicationId, text: "Called the medical director." });
    const app = await asAdmin.query(careAdmin.getApplication, { applicationId });
    expect(app.status).toBe("in_review");
    expect(app.checklist.find((c: { key: string }) => c.key === "nhia_checked").done).toBe(true);
    expect(app.notes.map((n: { text: string }) => n.text)).toEqual(["Called the medical director."]);
  });

  it("requests information and rejects with a reason, emailing the applicant", async () => {
    vi.useFakeTimers();
    const { t, asAdmin, applicationId } = await setup();
    await asAdmin.mutation(careAdmin.requestInformation, { applicationId, message: "Please send your provider list." });
    await expect(asAdmin.mutation(careAdmin.rejectApplication, { applicationId, reason: "  " })).rejects.toThrow("reason");
    await asAdmin.mutation(careAdmin.rejectApplication, { applicationId, reason: "Licence not found on the register." });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const app = await asAdmin.query(careAdmin.getApplication, { applicationId });
    expect(app.status).toBe("rejected");
    expect(app.rejectionReason).toBe("Licence not found on the register.");
    expect(sent.map((e) => e.subject)).toEqual([
      expect.stringContaining("More information needed"),
      expect.stringContaining("Your Rehabify Care application"),
    ]);
    await expect(asAdmin.action(careAdmin.approveApplication, { applicationId, commercial })).rejects.toThrow("rejected");
    vi.useRealTimers();
  });
});

describe("approving", () => {
  it("creates one organisation and one hashed invite, however many times it's called", async () => {
    const { t, asAdmin, applicationId } = await setup();
    const first = await asAdmin.action(careAdmin.approveApplication, { applicationId, commercial });
    expect(first).toEqual({ outcome: "approved", orgNumber: "RH-O-100001" });
    const again = await asAdmin.action(careAdmin.approveApplication, { applicationId, commercial });
    expect(again).toEqual({ outcome: "already_approved", orgNumber: "RH-O-100001" });

    const { orgs, invites, app } = await t.run(async (ctx) => ({
      orgs: await ctx.db.query("organisations").collect(),
      invites: await ctx.db.query("orgInvites").collect(),
      app: await ctx.db.get(applicationId),
    }));
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toMatchObject({ status: "prospect", careEnabled: false, commercial: { pilotMemberCap: 500 } });
    expect(app?.status).toBe("approved");
    expect(invites).toHaveLength(1);
    expect(invites[0]).toMatchObject({ email: "ada@alphahmo.ng", role: "hmo_admin" });
    expect(invites[0].expiresAt - invites[0].createdAt).toBe(7 * 24 * 60 * 60 * 1000);

    // One email, whose link's token hashes to the stored hash (the token itself isn't stored)
    expect(sent).toHaveLength(1);
    const token = tokenFrom(sent[0].html);
    expect(invites[0].tokenHash).toBe(await hashCareToken(token));
    expect(invites[0].tokenHash).not.toContain(token);

    const audit = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["application_approved", "organisation_created", "invite_created"]));
  });

  it("needs a pricing model and sensible pilot terms", async () => {
    const { asAdmin, applicationId } = await setup();
    await expect(asAdmin.action(careAdmin.approveApplication, { applicationId, commercial: { pricingModel: " " } })).rejects.toThrow("pricing model");
    await expect(
      asAdmin.action(careAdmin.approveApplication, { applicationId, commercial: { pricingModel: "x", startDate: "2027-05-01", endDate: "2027-01-01" } })
    ).rejects.toThrow("can't end before");
  });

  it("revokes an invite, and a resend replaces the old link", async () => {
    const { t, asAdmin, applicationId } = await setup();
    await asAdmin.action(careAdmin.approveApplication, { applicationId, commercial });
    const firstToken = tokenFrom(sent[0].html);
    const inviteId = (await t.run((ctx) => ctx.db.query("orgInvites").first()))!._id;

    await asAdmin.mutation(careAdmin.revokeInvite, { inviteId });
    expect((await t.run((ctx) => ctx.db.get(inviteId)))?.revokedAt).toBeTypeOf("number");

    await asAdmin.action(careAdmin.resendInvite, { inviteId });
    const secondToken = tokenFrom(sent[1].html);
    const invite = await t.run((ctx) => ctx.db.get(inviteId));
    expect(invite?.revokedAt).toBeUndefined();
    expect(invite?.tokenHash).toBe(await hashCareToken(secondToken));
    expect(invite?.tokenHash).not.toBe(await hashCareToken(firstToken));
  });
});

describe("review deadline alerts", () => {
  const DAY = 24 * 60 * 60 * 1000;
  // Applied on Monday 21 Dec 2026, 10:00 Lagos (09:00 UTC); the promise is 5 business days
  const mon = Date.UTC(2026, 11, 21, 9, 0);

  it("alerts every admin once on the last review day and once when overdue, linking to the application", async () => {
    const { t, adminId, applicationId } = await setup();
    await t.run((ctx) => ctx.db.patch(applicationId, { createdAt: mon }));
    const titles = async () =>
      (await t.run((ctx) => ctx.db.query("notifications").filter((q) => q.eq(q.field("userId"), adminId)).collect()))
        .map((n) => n.payload?.title ?? "")
        .filter((title) => title.startsWith("HMO application")); // not the "new application" alert
    vi.useFakeTimers();
    try {
      vi.setSystemTime(mon + 4 * DAY); // Friday: 4 business days, fine
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      expect(await titles()).toEqual([]);

      vi.setSystemTime(mon + 7 * DAY); // next Monday: the weekend didn't count, so the last day
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {}); // a second run says nothing new
      expect(await titles()).toEqual([expect.stringContaining("due today")]);
      const note = (await t.run((ctx) => ctx.db.query("notifications").filter((q) => q.eq(q.field("userId"), adminId)).collect())).find((n) =>
        (n.payload?.title ?? "").startsWith("HMO application")
      );
      expect(note?.payload?.link).toBe(`/dashboard/admin/hmo-partners?app=${applicationId}`);

      vi.setSystemTime(mon + 8 * DAY); // Tuesday: overdue
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      const all = await titles();
      expect(all).toHaveLength(2);
      expect(all[1]).toContain("overdue");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stays quiet for possible spam, decided applications and ones waiting on the HMO", async () => {
    const { t, adminId, applicationId, asAdmin } = await setup();
    await t.run((ctx) => ctx.db.patch(applicationId, { createdAt: mon, spamSuspected: true }));
    vi.useFakeTimers();
    try {
      vi.setSystemTime(mon + 10 * DAY);
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      await t.run((ctx) => ctx.db.patch(applicationId, { spamSuspected: false }));
      await asAdmin.mutation(careAdmin.requestInformation, { applicationId, message: "Please send your provider list." });
      await t.mutation(careAdmin.alertReviewDeadlinesInternal, {});
      const notes = await t.run((ctx) => ctx.db.query("notifications").filter((q) => q.eq(q.field("userId"), adminId)).collect());
      expect(notes.filter((n) => (n.payload?.title ?? "").startsWith("HMO application"))).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
