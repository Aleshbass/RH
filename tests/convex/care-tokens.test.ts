import { describe, expect, it } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { getMemberSessionFromToken, hashCareToken, resolveAccessLink } from "../../convex/helpers/careOrg";
import { HOUR, NOW, newTest, seedOrg, seedPathwayVersion, seedSession, seedUser, type TestConvex } from "./setup";

const TOKENS = {
  good: "goodTokenGoodTokenGoodToken0000000000001",
  revoked: "revokedTokenRevokedToken00000000000000002",
  expired: "expiredTokenExpiredToken00000000000000003",
  usedUp: "usedUpTokenUsedUpToken000000000000000004",
};

async function seedLink(
  t: TestConvex,
  orgId: Id<"organisations">,
  createdBy: Id<"users">,
  token: string,
  extra: { revokedAt?: number; expiresAt?: number; maxUses?: number; usedCount?: number } = {}
) {
  const tokenHash = await hashCareToken(token);
  await t.run((ctx) =>
    ctx.db.insert("accessLinks", {
      orgId,
      kind: "cohort",
      tokenHash,
      usedCount: extra.usedCount ?? 0,
      maxUses: extra.maxUses,
      openCount: 0,
      verifiedCount: 0,
      startedCount: 0,
      completedCount: 0,
      expiresAt: extra.expiresAt,
      revokedAt: extra.revokedAt,
      createdBy,
      createdAt: NOW,
    })
  );
}

describe("member links", () => {
  async function setup() {
    const t = newTest();
    const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
    const staff = await seedUser(t, "clerk_staff");
    await seedLink(t, orgId, staff, TOKENS.good, { expiresAt: NOW + HOUR });
    await seedLink(t, orgId, staff, TOKENS.revoked, { revokedAt: NOW - HOUR });
    await seedLink(t, orgId, staff, TOKENS.expired, { expiresAt: NOW - 1 });
    await seedLink(t, orgId, staff, TOKENS.usedUp, { maxUses: 1, usedCount: 1 });
    return t;
  }

  it("accepts a live link", async () => {
    const t = await setup();
    const res = await t.run((ctx) => resolveAccessLink(ctx, TOKENS.good, NOW));
    expect(res.ok).toBe(true);
  });

  it("refuses revoked, expired and used-up links with the reason", async () => {
    const t = await setup();
    const reasons = await t.run(async (ctx) => [
      await resolveAccessLink(ctx, TOKENS.revoked, NOW),
      await resolveAccessLink(ctx, TOKENS.expired, NOW),
      await resolveAccessLink(ctx, TOKENS.usedUp, NOW),
    ]);
    expect(reasons).toEqual([
      { ok: false, reason: "revoked" },
      { ok: false, reason: "expired" },
      { ok: false, reason: "used_up" },
    ]);
  });

  it("a link expires at its expiry time", async () => {
    const t = await setup();
    const res = await t.run((ctx) => resolveAccessLink(ctx, TOKENS.good, NOW + HOUR));
    expect(res).toEqual({ ok: false, reason: "expired" });
  });

  it("unknown and malformed tokens are not found", async () => {
    const t = await setup();
    const res = await t.run(async (ctx) => [
      await resolveAccessLink(ctx, "unknownTokenUnknownToken000000000000000", NOW),
      await resolveAccessLink(ctx, "short", NOW),
      await resolveAccessLink(ctx, "has spaces and / slashes but long enough", NOW),
    ]);
    expect(res.every((r) => !r.ok && r.reason === "not_found")).toBe(true);
  });

  it("stores only the hash, never the token", async () => {
    const t = await setup();
    const rows = await t.run((ctx) => ctx.db.query("accessLinks").collect());
    for (const row of rows) {
      expect(Object.values(TOKENS)).not.toContain(row.tokenHash);
      expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("member sessions", () => {
  const tokenA = "sessionTokenForMemberA000000000000000001";
  const tokenB = "sessionTokenForMemberB000000000000000002";
  const tokenOld = "sessionTokenThatHasExpired00000000000003";

  async function setup() {
    const t = newTest();
    const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
    const pathwayVersionId = await seedPathwayVersion(t);
    const a = await seedSession(t, { orgId, pathwayVersionId, token: tokenA });
    const b = await seedSession(t, { orgId, pathwayVersionId, token: tokenB });
    await seedSession(t, { orgId, pathwayVersionId, token: tokenOld, expiresAt: NOW - 1 });
    return { t, a, b };
  }

  it("each token opens only its own session", async () => {
    const { t, a, b } = await setup();
    const [sa, sb] = await t.run(async (ctx) => [
      await getMemberSessionFromToken(ctx, tokenA, NOW),
      await getMemberSessionFromToken(ctx, tokenB, NOW),
    ]);
    expect(sa?._id).toBe(a);
    expect(sb?._id).toBe(b);
    expect(sa?._id).not.toBe(b);
  });

  it("expired, unknown and malformed session tokens open nothing", async () => {
    const { t } = await setup();
    const res = await t.run(async (ctx) => [
      await getMemberSessionFromToken(ctx, tokenOld, NOW),
      await getMemberSessionFromToken(ctx, "sessionTokenNobodyHas0000000000000000009", NOW),
      await getMemberSessionFromToken(ctx, "", NOW),
    ]);
    expect(res).toEqual([null, null, null]);
  });

  it("a session token stops working at its expiry", async () => {
    const { t } = await setup();
    const res = await t.run((ctx) => getMemberSessionFromToken(ctx, tokenA, NOW + 72 * HOUR));
    expect(res).toBeNull();
  });
});
