/**
 * The admin audit trail (owner, 4 Dec 2026: approvals, refunds, payouts, prices and fees weren't
 * logged, and the auditLogs table had no page). Admin mutations that move money, approve people
 * or change prices call auditAdminCall first; a mutation that fails is rolled back with its log
 * row, so only what actually happened is recorded. Shown on Admin › Activity › Admin actions
 * (adminAudit.ts). Secrets and bank details are never stored.
 */
import type { MutationCtx } from "../_generated/server";

const HIDDEN = /secret|password|token|pin\b|bvn|nin\b|accountnumber|account_number|cardnumber|cvv|otp/i;

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 3) return "…";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => scrub(v, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 30)) {
      out[key] = HIDDEN.test(key) ? "(hidden)" : scrub(v, depth + 1);
    }
    return out;
  }
  if (typeof value === "string") return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  return value;
}

/** Records who called an admin function, with what (scrubbed), now. */
export async function auditAdminCall(ctx: MutationCtx, fn: string, args: unknown) {
  const identity = await ctx.auth.getUserIdentity();
  const actor = identity
    ? await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique()
    : null;
  await ctx.db.insert("auditLogs", {
    actorUserId: actor?._id,
    action: fn,
    targetEntityType: "admin_call",
    timestamp: Date.now(),
    details: scrub(args),
  });
}
