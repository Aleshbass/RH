import { beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { getCareFlags, hashCareToken } from "../../convex/helpers/careOrg";
import { HMO_DPA_VERSION, HMO_TERMS_VERSION } from "../../lib/care/legalVersions";
import { NOW, newTest, seedMembership, seedOrg, seedUser, type TestConvex } from "./setup";

const sent: { to: string; subject: string; html: string }[] = [];
vi.mock("../../lib/email/deliver", () => ({
  deliverEmail: async (email: { to: string | string[]; subject: string; html: string }) => {
    sent.push({ to: Array.isArray(email.to) ? email.to[0] : email.to, subject: email.subject, html: email.html });
    return { success: true, id: "test" };
  },
}));

const hmo = anyApi.careHmo;
const careAdmin = anyApi.careAdmin;
const INVITE_TOKEN = "inviteTokenForAdaAtAlphaHmo000000000001";
const ada = { subject: "clerk_ada", email: "ada@alphahmo.ng", emailVerified: true };

beforeEach(() => {
  sent.length = 0;
  vi.stubEnv("APP_URL", "https://physioaroundme.com");
});

async function withTwoFactor(t: TestConvex, userId: Id<"users">) {
  await t.run((ctx) => ctx.db.insert("adminSecurity", { userId, twoFactorEnabled: true, checkedAt: NOW }));
}

async function orgWithInvite(extra: { expiresAt?: number; revokedAt?: number } = {}) {
  const t = newTest();
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const adaId = await seedUser(t, "clerk_ada");
  await t.run(async (ctx) =>
    ctx.db.insert("orgInvites", {
      orgId,
      email: "ada@alphahmo.ng",
      role: "hmo_admin",
      tokenHash: await hashCareToken(INVITE_TOKEN),
      expiresAt: extra.expiresAt ?? Date.now() + 86_400_000,
      revokedAt: extra.revokedAt,
      createdAt: NOW,
    })
  );
  return { t, orgId, adaId };
}

describe("accepting an invite", () => {
  it("shows the invite to anyone holding the link, but only the invited email can accept, once", async () => {
    const { t, orgId, adaId } = await orgWithInvite();
    const status = await t.query(hmo.inviteStatus, { token: INVITE_TOKEN });
    expect(status).toMatchObject({ state: "ok", orgName: "Alpha HMO", role: "hmo_admin", emailHint: "a•••@alphahmo.ng", signedIn: false });

    await seedUser(t, "clerk_eve");
    await expect(
      t.withIdentity({ subject: "clerk_eve", email: "eve@evil.ng", emailVerified: true }).mutation(hmo.acceptInvite, { token: INVITE_TOKEN })
    ).rejects.toThrow("Sign in with the email address");
    await expect(
      t.withIdentity({ ...ada, emailVerified: false }).mutation(hmo.acceptInvite, { token: INVITE_TOKEN })
    ).rejects.toThrow("Sign in with the email address");

    const res = await t.withIdentity(ada).mutation(hmo.acceptInvite, { token: INVITE_TOKEN });
    expect(res.orgId).toBe(orgId);
    const membership = await t.run((ctx) => ctx.db.query("orgMemberships").withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", adaId)).first());
    expect(membership).toMatchObject({ role: "hmo_admin", status: "active" });

    await expect(t.withIdentity(ada).mutation(hmo.acceptInvite, { token: INVITE_TOKEN })).rejects.toThrow("already been used");
  });

  it("refuses expired, cancelled and made-up invites", async () => {
    const expired = await orgWithInvite({ expiresAt: Date.now() - 1 });
    await expect(expired.t.withIdentity(ada).mutation(hmo.acceptInvite, { token: INVITE_TOKEN })).rejects.toThrow("expired");
    const revoked = await orgWithInvite({ revokedAt: NOW });
    await expect(revoked.t.withIdentity(ada).mutation(hmo.acceptInvite, { token: INVITE_TOKEN })).rejects.toThrow("cancelled");
    await expect(revoked.t.withIdentity(ada).mutation(hmo.acceptInvite, { token: "madeUpTokenMadeUpToken0000000000000000" })).rejects.toThrow("isn't valid");
    expect(await revoked.t.query(hmo.inviteStatus, { token: "nope" })).toEqual({ state: "invalid" });
  });
});

async function liveOrg() {
  const t = newTest();
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const otherOrg = await seedOrg(t, "Bravo HMO", "RH-O-100002");
  const adminId = await seedUser(t, "clerk_admin_a");
  const staffId = await seedUser(t, "clerk_staff_a");
  const viewerId = await seedUser(t, "clerk_viewer_a");
  const bravoId = await seedUser(t, "clerk_bravo");
  await seedMembership(t, orgId, adminId, "hmo_admin");
  await seedMembership(t, orgId, staffId, "hmo_staff");
  await seedMembership(t, orgId, viewerId, "hmo_viewer");
  await seedMembership(t, otherOrg, bravoId, "hmo_admin");
  for (const id of [adminId, staffId, viewerId, bravoId]) await withTwoFactor(t, id);
  return {
    t,
    orgId,
    otherOrg,
    asAdmin: t.withIdentity({ subject: "clerk_admin_a" }),
    asStaff: t.withIdentity({ subject: "clerk_staff_a" }),
    asViewer: t.withIdentity({ subject: "clerk_viewer_a" }),
    asBravo: t.withIdentity({ subject: "clerk_bravo" }),
  };
}

describe("agreements and two-step sign-in", () => {
  it("needs an admin with two-step sign-in and the current versions", async () => {
    const t = newTest();
    const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
    const adminId = await seedUser(t, "clerk_admin_a");
    await seedMembership(t, orgId, adminId, "hmo_admin");
    const asAdmin = t.withIdentity({ subject: "clerk_admin_a" });
    const args = { orgId, termsVersion: HMO_TERMS_VERSION, dpaVersion: HMO_DPA_VERSION };

    await expect(asAdmin.mutation(hmo.acceptAgreements, args)).rejects.toThrow("two-step sign-in");
    await withTwoFactor(t, adminId);
    await expect(asAdmin.mutation(hmo.acceptAgreements, { ...args, dpaVersion: "old" })).rejects.toThrow("updated");
    await asAdmin.mutation(hmo.acceptAgreements, args);
    const consents = await t.run((ctx) => ctx.db.query("careConsents").collect());
    expect(consents.map((c) => c.type).sort()).toEqual(["dpa", "terms"]);
    expect((await asAdmin.query(hmo.portalHome, { orgId })).dpaAccepted).toBe(true);
  });

  it("staff and viewers can't accept, and the two-step escape hatch works when an admin sets it", async () => {
    const { t, orgId, asStaff } = await liveOrg();
    await expect(asStaff.mutation(hmo.acceptAgreements, { orgId, termsVersion: HMO_TERMS_VERSION, dpaVersion: HMO_DPA_VERSION })).rejects.toThrow();
    const noTwoFactor = await seedUser(t, "clerk_new_staff");
    await seedMembership(t, orgId, noTwoFactor, "hmo_staff");
    const asNew = t.withIdentity({ subject: "clerk_new_staff" });
    await expect(asNew.mutation(hmo.markDemoViewed, { orgId })).resolves.toBeNull(); // reads/demo don't need it
    await expect(asNew.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows: [], attest: true, firstBatch: true })).rejects.toThrow("two-step");
    await t.run((ctx) => ctx.db.insert("opsSettings", { key: "care_hmo_2fa_off", value: true, updatedAt: NOW }));
    await expect(asNew.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows: [], attest: true, firstBatch: true })).resolves.toBeTruthy();
  });
});

describe("roster", () => {
  const rows = [
    { enroleeRef: "A1", phoneE164: "+2348031234567", name: "Ada", planName: "Gold" },
    { enroleeRef: "A2", phoneE164: "+2348031234568" },
    { enroleeRef: "A3", phoneE164: "not-a-phone" },
  ];

  it("needs the attestation, re-checks rows on the server and updates known members", async () => {
    const { t, orgId, asStaff } = await liveOrg();
    await expect(asStaff.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows, attest: false, firstBatch: true })).rejects.toThrow("Confirm");
    const first = await asStaff.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows, attest: true, firstBatch: true });
    expect(first).toEqual({ inserted: 2, updated: 0, rejected: 1 });
    const again = await asStaff.mutation(hmo.importRosterBatch, {
      orgId,
      batchId: "batch-0002",
      rows: [{ enroleeRef: "A1", phoneE164: "+2348099999999" }],
      attest: true,
      firstBatch: true,
    });
    expect(again).toEqual({ inserted: 0, updated: 1, rejected: 0 });
    const { enrolees, org, attestations } = await t.run(async (ctx) => ({
      enrolees: await ctx.db.query("enrolees").collect(),
      org: await ctx.db.get(orgId),
      attestations: (await ctx.db.query("careConsents").collect()).filter((c) => c.type === "roster_attestation"),
    }));
    expect(enrolees.find((e) => e.enroleeRef === "A1")?.phoneE164).toBe("+2348099999999");
    expect(org?.rosterCount).toBe(2);
    expect(attestations).toHaveLength(2);
  });

  it("shows HMO staff member IDs, never phones or names", async () => {
    const { orgId, asStaff, asViewer } = await liveOrg();
    await asStaff.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows: rows.slice(0, 2), attest: true, firstBatch: true });
    const list = await asViewer.query(hmo.listEnrolees, { orgId });
    expect(list.rows).toHaveLength(2);
    for (const r of list.rows) {
      expect(r).not.toHaveProperty("phoneE164");
      expect(r).not.toHaveProperty("name");
      expect(JSON.stringify(r)).not.toContain("+234");
    }
  });

  it("viewers and other organisations can't change anything", async () => {
    const { orgId, asViewer, asBravo } = await liveOrg();
    await expect(asViewer.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows, attest: true, firstBatch: true })).rejects.toThrow();
    await expect(asBravo.mutation(hmo.importRosterBatch, { orgId, batchId: "batch-0001", rows, attest: true, firstBatch: true })).rejects.toThrow("access");
    await expect(asBravo.query(hmo.listEnrolees, { orgId })).rejects.toThrow("access");
    await expect(asBravo.query(hmo.portalHome, { orgId })).rejects.toThrow("access");
  });
});

describe("member links", () => {
  async function withRoster(cap?: number) {
    const ctx = await liveOrg();
    if (cap !== undefined) await ctx.t.run((c) => c.db.patch(ctx.orgId, { commercial: { pricingModel: "pilot", pilotMemberCap: cap } }));
    await ctx.asStaff.mutation(hmo.importRosterBatch, {
      orgId: ctx.orgId,
      batchId: "batch-0001",
      rows: [
        { enroleeRef: "A1", phoneE164: "+2348031234561" },
        { enroleeRef: "A2", phoneE164: "+2348031234562" },
        { enroleeRef: "A3", phoneE164: "+2348031234563" },
      ],
      attest: true,
      firstBatch: true,
    });
    return ctx;
  }

  it("makes one hashed, single-use link per member, once", async () => {
    const { t, orgId, asStaff } = await withRoster();
    const res = await asStaff.action(hmo.createMemberLinks, { orgId, expiresInDays: 30 });
    expect(res.links.map((l: { enroleeRef: string }) => l.enroleeRef).sort()).toEqual(["A1", "A2", "A3"]);
    const token = res.links[0].url.split("/care/")[1];
    const stored = await t.run((ctx) => ctx.db.query("accessLinks").collect());
    expect(stored).toHaveLength(3);
    expect(stored.map((l) => l.tokenHash)).toContain(await hashCareToken(token));
    expect(stored.every((l) => l.maxUses === 1 && l.kind === "member")).toBe(true);
    // Members who already have a live link don't get another
    expect((await asStaff.action(hmo.createMemberLinks, { orgId })).links).toHaveLength(0);
  });

  it("enforces the pilot member cap, and revoking frees a place", async () => {
    const { t, orgId, asStaff } = await withRoster(2);
    await expect(asStaff.action(hmo.createMemberLinks, { orgId })).rejects.toThrow("pilot cap");
    const two = await asStaff.action(hmo.createMemberLinks, { orgId, enroleeRefs: ["A1", "A2"] });
    expect(two.links).toHaveLength(2);
    await expect(asStaff.action(hmo.createSharedLink, { orgId, kind: "cohort", label: "Extra", maxUses: 1 })).rejects.toThrow("pilot cap");
    await expect(asStaff.action(hmo.createSharedLink, { orgId, kind: "cohort", label: "No cap given" })).rejects.toThrow("how many members");
    const link = await t.run((ctx) => ctx.db.query("accessLinks").first());
    await asStaff.mutation(hmo.revokeLink, { orgId, linkId: link!._id });
    expect((await asStaff.action(hmo.createMemberLinks, { orgId, enroleeRefs: ["A3"] })).links).toHaveLength(1);
  });

  it("makes cohort and demo links, lists them without secrets, and viewers can't make them", async () => {
    const { orgId, asStaff, asViewer } = await withRoster();
    const cohort = await asStaff.action(hmo.createSharedLink, { orgId, kind: "cohort", label: "Lagos pilot", maxUses: 50, expiresInDays: 90 });
    expect(cohort.url).toMatch(/^https:\/\/physioaroundme\.com\/care\/[A-Za-z0-9]{40}$/);
    await asStaff.action(hmo.createSharedLink, { orgId, kind: "demo", label: "Sales demo" });
    const list = await asViewer.query(hmo.listLinks, { orgId });
    expect(list.shared.map((s: { label: string }) => s.label).sort()).toEqual(["Lagos pilot", "Sales demo"]);
    expect(JSON.stringify(list)).not.toContain(cohort.url.split("/care/")[1]);
    await expect(asViewer.action(hmo.createSharedLink, { orgId, kind: "demo", label: "Mine" })).rejects.toThrow();
  });
});

describe("team", () => {
  it("admins invite colleagues by email; the last admin can't be removed", async () => {
    const { t, orgId, asAdmin, asStaff } = await liveOrg();
    await asAdmin.action(hmo.inviteTeamMember, { orgId, email: "Bola@AlphaHMO.ng", role: "hmo_viewer" });
    expect(sent.map((e) => e.to)).toEqual(["bola@alphahmo.ng"]);
    expect(sent[0].html).toContain("/hmo/accept-invite?token=");
    await expect(asStaff.action(hmo.inviteTeamMember, { orgId, email: "x@y.ng", role: "hmo_admin" })).rejects.toThrow();
    const adminId = (await t.run((ctx) => ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", "clerk_admin_a")).unique()))!._id;
    await expect(asAdmin.mutation(hmo.setMemberRole, { orgId, userId: adminId, role: "remove" })).rejects.toThrow("at least one admin");
  });
});

describe("going live", () => {
  it("needs the agreement, profile, a published pathway and the demo; only a Rehabify admin switches it on", async () => {
    vi.useFakeTimers();
    const { t, orgId, asAdmin } = await liveOrg();
    await expect(asAdmin.mutation(hmo.requestGoLive, { orgId })).rejects.toThrow("data processing agreement");
    await asAdmin.mutation(hmo.acceptAgreements, { orgId, termsVersion: HMO_TERMS_VERSION, dpaVersion: HMO_DPA_VERSION });
    await expect(asAdmin.mutation(hmo.requestGoLive, { orgId })).rejects.toThrow("Before going live");

    const pathwayId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("pathways", { slug: "msk-low-back", title: "Low back pain", createdAt: NOW });
      const reviewer = await ctx.db.insert("users", { clerkId: "clerk_mary", onboarded: true, firstName: "Mary", role: "physiotherapist" });
      const signoff = { reviewerName: "Mary A.", licenceBody: "MRTB", licenceNo: "PT-0001", signedAt: NOW, recordedBy: reviewer };
      const versionId = await ctx.db.insert("pathwayVersions", { pathwayId: id, version: "1.0.0", definition: {}, status: "published", checksum: "x", signoff, createdAt: NOW });
      await ctx.db.patch(id, { latestPublishedVersionId: versionId });
      return id;
    });
    const draftOnly = await t.run((ctx) => ctx.db.insert("pathways", { slug: "draft", title: "Draft", createdAt: NOW }));
    await expect(asAdmin.mutation(hmo.setEnabledPathways, { orgId, pathwayIds: [draftOnly] })).rejects.toThrow("signed-off");
    await asAdmin.mutation(hmo.setEnabledPathways, { orgId, pathwayIds: [pathwayId] });
    await asAdmin.mutation(hmo.updateProfile, { orgId, primaryColor: "#0B6E4F", emergencyNumber: "0700 000 0000" });
    await asAdmin.mutation(hmo.markDemoViewed, { orgId });
    await asAdmin.mutation(hmo.requestGoLive, { orgId });

    // HMO staff can't approve their own go-live
    await expect(asAdmin.mutation(careAdmin.approveGoLive, { orgId })).rejects.toThrow();
    await seedUser(t, "clerk_rehabify", { role: "admin" });
    const asRehabify = t.withIdentity({ subject: "clerk_rehabify" });

    // The go-live checklist: nobody on to answer members, no escalation contact yet
    const before = await asRehabify.query(careAdmin.goLiveChecklist, { orgId });
    expect(before.ready).toBe(false);
    expect(before.missing).toEqual(["a rehabify care clinician is on", "the hmo's escalation contact is set"]);
    await expect(asRehabify.mutation(careAdmin.approveGoLive, { orgId })).rejects.toThrow("Before going live");
    const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist" });
    await t.run((ctx) => ctx.db.insert("careClinicians", { userId: physioId, active: true, addedBy: physioId, addedAt: NOW }));
    await asAdmin.mutation(hmo.updateEscalationContact, { orgId, name: "Ngozi Okafor", phone: "0803 000 0000" });
    expect((await asRehabify.query(careAdmin.goLiveChecklist, { orgId })).ready).toBe(true);

    await t.run(async (ctx) => {
      const admin = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", "clerk_admin_a")).unique();
      await ctx.db.patch(admin!._id, { email: "ada.admin@alphahmo.ng" });
    });
    await asRehabify.mutation(careAdmin.approveGoLive, { orgId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
    const flags = await t.run(async (ctx) => getCareFlags(ctx, await ctx.db.get(orgId)));
    expect(flags.orgOpen).toBe(true);
    const org = await t.run((ctx) => ctx.db.get(orgId));
    expect(org).toMatchObject({ status: "active_pilot", careEnabled: true });

    // "You're live" goes to the HMO's admin, with the link to make and share member links
    const live = sent.filter((e) => e.subject === "Alpha HMO is live on Rehabify Care");
    expect(live.map((e) => e.to)).toEqual(["ada.admin@alphahmo.ng"]);
    expect(live[0].html).toContain(`/hmo/${orgId}/members`);
    expect(live[0].html).toContain("Ngozi Okafor");
  });
});
