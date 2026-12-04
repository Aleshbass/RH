/**
 * Two-step sign-in for admins (owner, 4 Dec 2026: the Privacy Policy promises MFA for staff, but
 * it wasn't required). When the admin switch is on, every admin check refuses an admin our server
 * hasn't seen with two-step sign-in on in Clerk (adminSecurity.ts records it from
 * /api/security/two-factor-sync). Kept apart so auth.ts and partnerAccess.ts can both use it.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { getOpsSetting, OPS_KEYS } from "./opsSettings";

export const TWO_FACTOR_NEEDED = "Turn on two-step sign-in to use the admin console (Admin › your account).";

export async function adminTwoFactorRequired(ctx: QueryCtx | MutationCtx) {
  return await getOpsSetting(ctx, OPS_KEYS.adminTwoFactorRequired, false);
}

export async function hasTwoFactor(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const row = await ctx.db.query("adminSecurity").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  return Boolean(row?.twoFactorEnabled);
}

/** Throws for an admin without two-step sign-in while it's required. */
export async function assertAdminTwoFactor(ctx: QueryCtx | MutationCtx, user: Pick<Doc<"users">, "_id" | "role">) {
  if (user.role !== "admin") return;
  if (!(await adminTwoFactorRequired(ctx))) return;
  if (!(await hasTwoFactor(ctx, user._id))) throw new ConvexError(TWO_FACTOR_NEEDED);
}
