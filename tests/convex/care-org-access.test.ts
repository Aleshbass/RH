import { describe, expect, it } from "vitest";
import { anyApi } from "convex/server";
import { NO_ORG_ACCESS, requireOrgAccess } from "../../convex/helpers/careOrg";
import { newTest, seedMembership, seedOrg, seedUser } from "./setup";

const careOrgs = anyApi.careOrgs;

async function twoOrgs() {
  const t = newTest();
  const orgA = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const orgB = await seedOrg(t, "Bravo HMO", "RH-O-100002");
  const ada = await seedUser(t, "clerk_ada");
  const bola = await seedUser(t, "clerk_bola");
  const chidi = await seedUser(t, "clerk_chidi");
  await seedMembership(t, orgA, ada, "hmo_admin");
  await seedMembership(t, orgB, bola, "hmo_viewer");
  await seedMembership(t, orgA, chidi, "hmo_staff", "removed");
  return { t, orgA, orgB };
}

describe("organisation isolation", () => {
  it("a member reads their own organisation", async () => {
    const { t, orgA } = await twoOrgs();
    const org = await t.withIdentity({ subject: "clerk_ada" }).query(careOrgs.getOrganisation, { orgId: orgA });
    expect(org.name).toBe("Alpha HMO");
    expect(org.myRole).toBe("hmo_admin");
  });

  it("org A's admin cannot read org B", async () => {
    const { t, orgB } = await twoOrgs();
    await expect(
      t.withIdentity({ subject: "clerk_ada" }).query(careOrgs.getOrganisation, { orgId: orgB })
    ).rejects.toThrow(NO_ORG_ACCESS);
  });

  it("a removed member loses access", async () => {
    const { t, orgA } = await twoOrgs();
    await expect(
      t.withIdentity({ subject: "clerk_chidi" }).query(careOrgs.getOrganisation, { orgId: orgA })
    ).rejects.toThrow(NO_ORG_ACCESS);
  });

  it("signed-out callers are refused", async () => {
    const { t, orgA } = await twoOrgs();
    await expect(t.query(careOrgs.getOrganisation, { orgId: orgA })).rejects.toThrow();
  });

  it("a viewer cannot act as an admin", async () => {
    const { t, orgB } = await twoOrgs();
    const asBola = t.withIdentity({ subject: "clerk_bola" });
    await expect(asBola.run((ctx) => requireOrgAccess(ctx, orgB, "hmo_admin"))).rejects.toThrow(NO_ORG_ACCESS);
    const ok = await asBola.run(async (ctx) => (await requireOrgAccess(ctx, orgB, "hmo_viewer")).membership.role);
    expect(ok).toBe("hmo_viewer");
  });

  it("myOrganisations lists only the caller's active memberships", async () => {
    const { t } = await twoOrgs();
    const ada = await t.withIdentity({ subject: "clerk_ada" }).query(careOrgs.myOrganisations, {});
    expect(ada.map((o: { name: string }) => o.name)).toEqual(["Alpha HMO"]);
    const chidi = await t.withIdentity({ subject: "clerk_chidi" }).query(careOrgs.myOrganisations, {});
    expect(chidi).toEqual([]);
    expect(await t.query(careOrgs.myOrganisations, {})).toEqual([]);
  });
});
