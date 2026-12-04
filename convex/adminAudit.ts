/**
 * Admin › Activity › Admin actions: what admins did (approvals, refunds, payouts, prices, fees,
 * plans, licences, reviews, View-as…), newest first. Two sources, merged:
 * - auditLogs: admin functions recorded by helpers/adminAudit.auditAdminCall, plus the account
 *   actions that were already written there (suspend, delete, admin access, clinic suspension).
 * - systemLogs of type "admin_action": decisions written by the newer admin pages.
 * Full admins only (it shows what every admin did).
 */
import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireFullAdmin } from "./helpers/adminAccess";

const LABELS: Record<string, string> = {
  "users:approveUser": "Approved an account",
  "users:declineUser": "Declined an account",
  "payments:adminDecideRefund": "Decided a refund",
  "payouts:adminMarkPayoutsPaid": "Marked payouts paid",
  "payouts:adminMarkPayoutFailed": "Marked a payout failed",
  "payouts:adminMarkPayoutProcessing": "Marked a payout processing",
  "payouts:adminRetryPayout": "Retried a payout",
  "payouts:adminPrepareRun": "Prepared a payout run",
  "payouts:adminRemoveFromRun": "Took a payout out of a run",
  "payouts:adminAddToRun": "Added a payout to a run",
  "payouts:adminHoldPayout": "Held a payout",
  "payouts:adminReleasePayout": "Released a payout",
  "platformSettings:updatePlatformRevenueSettings": "Changed the revenue split",
  "platformSettings:updatePlatformControls": "Changed platform settings",
  "serviceTariffs:adminSaveTariffs": "Changed service prices",
  "serviceTariffs:adminSavePricingSettings": "Changed pricing settings",
  "clinicFeeSettings:updateClinicFeeSettings": "Changed clinic fees",
  "clinicFeeSettings:resetClinicFeeSettings": "Reset clinic fees",
  "clinicPlans:adminSave": "Changed clinic plans",
  "physioPlans:adminSaveSettings": "Changed physio plans",
  "physioPlans:adminGrant": "Gave a physio Pro",
  "physioPlans:adminRevokeGrant": "Took back a Pro grant",
  "travelZones:adminCreateZone": "Added a travel zone",
  "travelZones:adminUpdateZone": "Changed a travel zone",
  "rehabifyAccess:adminApprove": "Approved Rehabify Access",
  "physioRegistry:adminApprove": "Approved a registry entry",
};

const label = (action: string) =>
  LABELS[action] ?? action.replace(/^[\w/]+:/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function summary(details: unknown): string {
  if (!details || typeof details !== "object") return "";
  const parts: string[] = [];
  for (const [key, value] of Object.entries(details as Record<string, unknown>)) {
    if (value === null || value === undefined) continue;
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    parts.push(`${key}: ${text.length > 60 ? `${text.slice(0, 60)}…` : text}`);
    if (parts.length >= 5) break;
  }
  return parts.join(" · ").slice(0, 300);
}

export const listAdminActions = query({
  args: { limit: v.optional(v.number()), sinceMs: v.optional(v.number()), search: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireFullAdmin(ctx);
    const limit = Math.min(Math.max(1, Math.floor(args.limit ?? 100)), 1000);
    const since = args.sinceMs ?? 0;
    const audits = await ctx.db
      .query("auditLogs")
      .withIndex("by_timestamp", (q) => q.gte("timestamp", since))
      .order("desc")
      .take(limit + 1);
    const actions = (await ctx.db.query("systemLogs").withIndex("by_type", (q) => q.eq("type", "admin_action")).order("desc").take(limit + 1)).filter(
      (r) => r.timestamp >= since
    );
    const users = new Map<string, Doc<"users"> | null>();
    const person = async (id: string | undefined) => {
      if (!id) return null;
      if (!users.has(id)) users.set(id, await ctx.db.get(id as Id<"users">).catch(() => null));
      return users.get(id) ?? null;
    };
    const name = (u: Doc<"users"> | null) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Admin" : "System");
    const rows = [];
    for (const a of audits) {
      rows.push({
        id: a._id as string,
        at: a.timestamp,
        actor: name(await person(a.actorUserId)),
        action: label(a.action),
        raw: a.action,
        target: a.targetEntityType && a.targetEntityType !== "admin_call" ? `${a.targetEntityType} ${a.targetEntityId ?? ""}`.trim() : "",
        summary: summary(a.details),
      });
    }
    for (const s of actions) {
      rows.push({
        id: s._id as string,
        at: s.timestamp,
        actor: name(await person(s.actorUserId ?? s.userId)),
        action: label(s.action),
        raw: s.action,
        target: s.targetEntityType ? `${s.targetEntityType} ${s.targetEntityId ?? ""}`.trim() : "",
        summary: summary(s.details),
      });
    }
    const search = args.search?.trim().toLowerCase();
    const filtered = search ? rows.filter((r) => `${r.actor} ${r.action} ${r.raw} ${r.target} ${r.summary}`.toLowerCase().includes(search)) : rows;
    filtered.sort((a, b) => b.at - a.at);
    return { rows: filtered.slice(0, limit), hasMore: filtered.length > limit || audits.length > limit || actions.length > limit };
  },
});
