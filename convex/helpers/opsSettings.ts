/**
 * Small admin switches and values (opsSettings table), one row per key, e.g. whether a lapsed
 * licence pauses a physio's listing by itself. Read with a default so a missing row is "off".
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

export const OPS_KEYS = {
  /** Pause a physio's listing by itself when their licence lapses (licences.ts) */
  licenceAutoPause: "licence_auto_pause",
  /** Admins must use two-step sign-in (adminSecurity.ts) */
  adminTwoFactorRequired: "admin_two_factor_required",
  /** Minutes of no activity before the admin console signs out (0 = never) */
  adminIdleMinutes: "admin_idle_minutes",
  /** Minutes of no activity before clinician and clinic dashboards sign out (0 = never) */
  staffIdleMinutes: "staff_idle_minutes",
  /** The demo world (convex/demo.ts): account ids, the demo clinic and when it was last reset */
  demoState: "demo_state",
  /** Self-guided programmes (selfGuided.ts): offered to patients or not, and each programme's sign-off */
  selfGuided: "self_guided",
  /** Rehabify Care kill switch: every non-urgent outcome goes to a clinician (helpers/careOrg.ts) */
  careSafeMode: "care_safe_mode",
  /** Rehabify Care kill switch: member routes show only the safe static page (helpers/careOrg.ts) */
  careDisabled: "care_disabled",
  /** Escape hatch: true lets HMO staff change member data without two-step sign-in (helpers/careOrg.ts) */
  careHmo2faOff: "care_hmo_2fa_off",
  /** Learn 3D anatomy areas shown to students (learnStudy.ts); each off until the clinical lead has checked it */
  learnAnatomyLive: "learn_anatomy_live",
  /** Areas whose Solve patients students can see (lib/learn/bodyCases.ts); each off until the clinical lead has checked them */
  learnCasesLive: "learn_cases_live",
} as const;

export async function getOpsSetting<T>(ctx: QueryCtx, key: string, fallback: T): Promise<T> {
  const row = await ctx.db.query("opsSettings").withIndex("by_key", (q) => q.eq("key", key)).first();
  return row ? (row.value as T) : fallback;
}

export async function setOpsSetting(ctx: MutationCtx, key: string, value: unknown, by?: Id<"users">) {
  const row = await ctx.db.query("opsSettings").withIndex("by_key", (q) => q.eq("key", key)).first();
  if (row) await ctx.db.patch(row._id, { value, updatedAt: Date.now(), updatedBy: by });
  else await ctx.db.insert("opsSettings", { key, value, updatedAt: Date.now(), updatedBy: by });
}
