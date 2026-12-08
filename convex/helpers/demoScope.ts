/**
 * The demo world's physios (convex/demo.ts), so admin figures can leave their visits out.
 * Kept apart from helpers/demo.ts, which lib/ code imports and must stay free of server code.
 */
import type { QueryCtx } from "../_generated/server";
import { getOpsSetting, OPS_KEYS } from "./opsSettings";

export async function demoPhysioIds(ctx: QueryCtx): Promise<Set<string>> {
  const state = await getOpsSetting<{ physioIds?: string[]; signupUserIds?: string[] }>(ctx, OPS_KEYS.demoState, {});
  return new Set([...(state.physioIds ?? []), ...(state.signupUserIds ?? [])]);
}
