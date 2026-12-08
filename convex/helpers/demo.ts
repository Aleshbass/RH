/**
 * Demo accounts for sales calls (convex/demo.ts). A demo user or clinic is real data in the
 * production database, so every place that reaches outside the app (search, Joy, messages,
 * payments, payouts, admin figures) asks these before acting.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export function isDemoUser(user: Pick<Doc<"users">, "isDemo"> | null | undefined): boolean {
  return user?.isDemo === true;
}

export async function isDemoUserId(ctx: Pick<QueryCtx, "db">, userId: Id<"users"> | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const user = await ctx.db.get(userId);
  return isDemoUser(user);
}

export function isDemoClinic(clinic: Pick<Doc<"clinics">, "isDemo"> | null | undefined): boolean {
  return clinic?.isDemo === true;
}

/** Addresses on this domain belong to demo accounts: nothing is ever sent to them. */
export const DEMO_EMAIL_DOMAIN = "demo.physioaroundme.com";

export function isDemoEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}

/** Adding someone inside a demo practice: made-up addresses only, so nobody real is contacted. */
export const DEMO_EMAIL_ONLY = `In the demo, use a made-up email ending @${DEMO_EMAIL_DOMAIN}, or leave it empty. Nobody added in the demo is contacted.`;
