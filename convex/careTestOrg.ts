/**
 * A real test organisation for demos (owner, 18 Dec 2026: "create 1 real organisation for the demo,
 * sign off everything that needs sign off using Paul's name. WhatsApp number is 07061188005").
 *
 * Unlike the made-up demo HMO (careDemo.ts), this organisation is real: its sessions, cases and
 * alerts are real rows (no demo banner), and Paul Edet is its HMO admin. It's marked isTest, so its
 * members run the newest pathway until a clinician publishes a signed-off version, and it can try
 * the Nigerian languages before their native review. Never for an HMO's real members.
 *
 * Everything Paul signs off here (partner terms and data processing agreement, onboarding, go-live)
 * is recorded in his name with a note that it was recorded on his instruction. The pathway's clinical
 * sign-off is not recorded here: it needs a licensed clinician's name, body and licence number.
 *
 * Command line only: npx convex run careTestOrg:setUpInternal --prod (the action makes the member
 * links, since randomness is real only in actions, and prints them once).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { hashCareToken, logCareAudit, newCareToken } from "./helpers/careOrg";
import { allocateRehabifyId } from "./helpers/rehabifyIds";
import { publicAppUrl } from "./helpers/appUrl";
import { HMO_DPA_VERSION, HMO_TERMS_VERSION } from "../lib/care/legalVersions";

const DAY = 24 * 60 * 60 * 1000;
export const TEST_ORG = {
  name: "Rehabify Demo HMO",
  nhiaLicenceNo: "TEST-NHIA-0001",
  cacNo: "TEST-RC-0001",
  state: "Lagos",
  address: "Lagos, Nigeria",
  // Paul's WhatsApp (the owner gave it for this): the members' number, so each take verifies for real
  phone: "+2347061188005",
  // Rehabify's own line as the emergency number (the members are Paul's test logins)
  emergencyNumber: "+2348061525811",
};
const MEMBERS = [
  { ref: "RDH-0001", name: "Paul Edet (take 1)" },
  { ref: "RDH-0002", name: "Paul Edet (take 2)" },
  { ref: "RDH-0003", name: "Paul Edet (take 3)" },
  { ref: "RDH-0004", name: "Paul Edet (take 4)" },
  { ref: "RDH-0005", name: "Paul Edet (take 5)" },
];
// Public hospitals' emergency departments, for the urgent screen's "nearest facilities"
const PROVIDERS = [
  { name: "Lagos University Teaching Hospital (LUTH), Emergency", type: "Hospital", state: "Lagos", address: "Idi-Araba, Surulere, Lagos", services: ["emergency"] },
  { name: "Lagos State University Teaching Hospital (LASUTH), Emergency", type: "Hospital", state: "Lagos", address: "1-5 Oba Akinjobi Way, Ikeja, Lagos", services: ["emergency"] },
  { name: "General Hospital Gbagada, Emergency", type: "Hospital", state: "Lagos", address: "Gbagada, Lagos", services: ["emergency"] },
  { name: "National Hospital Abuja, Emergency", type: "Hospital", state: "FCT", address: "Central Business District, Abuja", services: ["emergency"] },
];
const NOTE = "Recorded by Rehabify (Claude) on Paul Edet's instruction, 18 Dec 2026";

type SetUpResult = { orgId: Id<"organisations">; orgNumber: string; created: boolean; links: { ref: string; url: string }[]; portalUrl: string };

const storeRef = makeFunctionReference<"mutation", { paulEmail: string; tokens: string[]; hashes: string[] }, SetUpResult>("careTestOrg:store");

export const setUpInternal = internalAction({
  args: { paulEmail: v.optional(v.string()) },
  handler: async (ctx, args): Promise<SetUpResult> => {
    const tokens = MEMBERS.map(() => newCareToken());
    const hashes = await Promise.all(tokens.map((t) => hashCareToken(t)));
    return await ctx.runMutation(storeRef, { paulEmail: (args.paulEmail ?? "pauledet339@gmail.com").toLowerCase(), tokens, hashes });
  },
});

export const store = internalMutation({
  args: { paulEmail: v.string(), tokens: v.array(v.string()), hashes: v.array(v.string()) },
  handler: async (ctx, args): Promise<SetUpResult> => {
    const now = Date.now();
    const paul = (await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "admin")).take(50)).filter((u) => (u.email ?? "").toLowerCase() === args.paulEmail);
    if (!paul.length) throw new ConvexError("Paul's admin account wasn't found.");
    const signer = paul[0];
    const pathway = await ctx.db.query("pathways").withIndex("by_slug", (q) => q.eq("slug", "msk-low-back-pain")).first();
    if (!pathway) throw new ConvexError("The low back pain pathway isn't seeded yet.");

    let org = await ctx.db.query("organisations").withIndex("by_cac", (q) => q.eq("cacNo", TEST_ORG.cacNo)).first();
    const created = !org;
    if (!org) {
      const orgNumber = await allocateRehabifyId(ctx, "organisation");
      const orgId = await ctx.db.insert("organisations", {
        orgNumber,
        type: "hmo",
        name: TEST_ORG.name,
        nhiaLicenceNo: TEST_ORG.nhiaLicenceNo,
        cacNo: TEST_ORG.cacNo,
        address: TEST_ORG.address,
        state: TEST_ORG.state,
        status: "active_pilot",
        careEnabled: true,
        goLiveRequestedAt: now,
        goLiveRequestedBy: signer._id,
        goLiveApprovedAt: now,
        goLiveApprovedBy: signer._id,
        enabledPathwayIds: [pathway._id],
        branding: { primaryColor: "#00cd0f" },
        emergencyNumber: TEST_ORG.emergencyNumber,
        memberContact: { whatsapp: TEST_ORG.phone },
        escalationContact: { name: "Paul Edet", phone: TEST_ORG.phone },
        commercial: { pricingModel: "per_member_per_month", pilotMemberCap: 100, notes: `Test organisation for demos. ${NOTE}.` },
        dpaVersion: HMO_DPA_VERSION,
        dpaAcceptedAt: now,
        dpaAcceptedBy: signer._id,
        onboarding: ["agreements", "profile", "team", "providers", "roster", "pathways", "demo"].map((step) => ({ step, status: "done" as const, by: signer._id, at: now })),
        rosterCount: 0,
        linkSeats: 0,
        isTest: true,
        createdAt: now,
        updatedAt: now,
      });
      org = (await ctx.db.get(orgId))!;
      for (const type of ["terms", "dpa"] as const) {
        await ctx.db.insert("careConsents", { type, version: type === "dpa" ? HMO_DPA_VERSION : HMO_TERMS_VERSION, orgId, grantedBy: signer._id, grantedAt: now });
      }
      for (const p of PROVIDERS) await ctx.db.insert("orgProviders", { orgId, ...p, importBatchId: "test-org", createdAt: now });
      await logCareAudit(ctx, { actorUserId: signer._id, actorKind: "admin", orgId, action: "test_org_set_up", entity: "organisation", entityId: orgNumber, metadata: { note: NOTE, signedOff: ["terms", "dpa", "onboarding", "go_live"] } }, now);
    }
    const orgId = org._id;

    // Paul is the HMO admin on each of his accounts
    for (const u of paul) {
      const m = await ctx.db.query("orgMemberships").withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", u._id)).first();
      if (!m) await ctx.db.insert("orgMemberships", { orgId, userId: u._id, role: "hmo_admin", status: "active", createdAt: now });
    }

    // Members (Paul's number) with a fresh personal link each
    const links: { ref: string; url: string }[] = [];
    let added = 0;
    for (const [i, member] of MEMBERS.entries()) {
      let enrolee = await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", orgId).eq("enroleeRef", member.ref)).first();
      if (!enrolee) {
        const id = await ctx.db.insert("enrolees", {
          orgId,
          enroleeRef: member.ref,
          phoneE164: TEST_ORG.phone,
          name: member.name,
          planName: "Test",
          validUntil: `${new Date(now).getUTCFullYear() + 1}-12-31`,
          status: "active",
          shareOutcomesWithHmo: false,
          importBatchId: "test-org",
          createdAt: now,
          updatedAt: now,
        });
        enrolee = (await ctx.db.get(id))!;
        added++;
      }
      // Old unused links for this member stop working
      for (const old of await ctx.db.query("accessLinks").withIndex("by_enrolee", (q) => q.eq("enroleeId", enrolee!._id)).collect()) {
        if (!old.revokedAt && old.usedCount === 0) await ctx.db.patch(old._id, { revokedAt: now, revokedBy: signer._id });
      }
      await ctx.db.insert("accessLinks", {
        orgId,
        kind: "member",
        tokenHash: args.hashes[i],
        enroleeId: enrolee._id,
        maxUses: 1,
        usedCount: 0,
        openCount: 0,
        verifiedCount: 0,
        startedCount: 0,
        completedCount: 0,
        expiresAt: now + 30 * DAY,
        createdBy: signer._id,
        createdAt: now,
      });
      links.push({ ref: member.ref, url: `${publicAppUrl()}/care/${args.tokens[i]}` });
    }
    await ctx.db.patch(orgId, { rosterCount: (org.rosterCount ?? 0) + added, linkSeats: (org.linkSeats ?? 0) + MEMBERS.length, updatedAt: now });
    return { orgId, orgNumber: org.orgNumber, created, links, portalUrl: `${publicAppUrl()}/hmo/${orgId}` };
  },
});
