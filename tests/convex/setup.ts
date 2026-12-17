/**
 * Shared set-up for Convex function tests: a fresh in-memory deployment with the real schema,
 * plus small seeding helpers for Rehabify Care.
 */
import { convexTest } from "convex-test";
import schema from "../../convex/schema";
import type { Id } from "../../convex/_generated/dataModel";
import { hashCareToken } from "../../convex/helpers/careOrg";

// Every Convex module, loaded lazily (convex-test finds the root by the _generated folder)
export const modules = import.meta.glob(["../../convex/**/*.{ts,js}", "!../../convex/**/*.d.ts"]);

export const NOW = Date.UTC(2026, 11, 17, 9, 0, 0);
export const HOUR = 3_600_000;

export function newTest() {
  return convexTest(schema, modules);
}

export type TestConvex = ReturnType<typeof newTest>;

export async function seedUser(
  t: TestConvex,
  clerkId: string,
  extra: { role?: "admin" | "physiotherapist" | "patient"; firstName?: string } = {}
): Promise<Id<"users">> {
  return await t.run((ctx) =>
    ctx.db.insert("users", { clerkId, onboarded: true, firstName: extra.firstName ?? clerkId, role: extra.role })
  );
}

export async function seedOrg(t: TestConvex, name: string, orgNumber: string): Promise<Id<"organisations">> {
  return await t.run((ctx) =>
    ctx.db.insert("organisations", {
      orgNumber,
      type: "hmo",
      name,
      nhiaLicenceNo: `NHIA-${orgNumber}`,
      cacNo: `RC-${orgNumber}`,
      status: "active_pilot",
      careEnabled: false,
      enabledPathwayIds: [],
      createdAt: NOW,
      updatedAt: NOW,
    })
  );
}

export async function seedMembership(
  t: TestConvex,
  orgId: Id<"organisations">,
  userId: Id<"users">,
  role: "hmo_admin" | "hmo_staff" | "hmo_viewer",
  status: "active" | "removed" = "active"
) {
  return await t.run((ctx) => ctx.db.insert("orgMemberships", { orgId, userId, role, status, createdAt: NOW }));
}

/** A draft pathway version, enough for a session to point at. */
export async function seedPathwayVersion(t: TestConvex): Promise<Id<"pathwayVersions">> {
  return await t.run(async (ctx) => {
    const pathwayId = await ctx.db.insert("pathways", { slug: "test", title: "Test", createdAt: NOW });
    return await ctx.db.insert("pathwayVersions", {
      pathwayId,
      version: "0.0.1",
      definition: { meta: { id: "test" } },
      status: "draft",
      createdAt: NOW,
    });
  });
}

export async function seedSession(
  t: TestConvex,
  opts: { orgId?: Id<"organisations">; pathwayVersionId: Id<"pathwayVersions">; token: string; expiresAt?: number }
): Promise<Id<"careSessions">> {
  const sessionTokenHash = await hashCareToken(opts.token);
  return await t.run((ctx) =>
    ctx.db.insert("careSessions", {
      orgId: opts.orgId,
      pathwayVersionId: opts.pathwayVersionId,
      status: "started",
      locale: "en",
      isDemo: false,
      sessionTokenHash,
      sessionExpiresAt: opts.expiresAt ?? NOW + 72 * HOUR,
      eventSeq: 0,
      startedAt: NOW,
      lastActiveAt: NOW,
    })
  );
}
