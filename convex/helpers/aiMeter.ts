/**
 * Records what an AI call used, for Admin › AI usage (convex/aiUsage.ts). Every AI call goes
 * through here: callLlmJson and the speech helpers take a `track`, other vendors call recordAi.
 *
 * Recording never breaks the feature: a failure here is swallowed. Only counts are kept, never the
 * words sent or received.
 */
import { makeFunctionReference } from "convex/server";
import type { GenericActionCtx, GenericMutationCtx } from "convex/server";
import type { DataModel, Id } from "../_generated/dataModel";
import type { AiAmounts, AiFeature, AiKind, AiProvider } from "./aiFeatures";

export type AiTrack = {
  ctx: Pick<GenericActionCtx<DataModel>, "runMutation"> | Pick<GenericMutationCtx<DataModel>, "runMutation">;
  feature: AiFeature;
  /** Who it was for. Left out, it is whoever is signed in; in scheduled work, nobody ("system"). */
  userId?: Id<"users"> | null;
};

export type AiCall = AiAmounts & {
  provider: AiProvider;
  model: string;
  kind: AiKind;
  /** 0 when this adds to a call already counted (a live recording saved in pieces); else 1 */
  calls?: number;
  failed?: boolean;
  outOfCredit?: boolean;
  /** When the provider's own price isn't by token, character or second */
  costUsd?: number;
};

const recordRef = makeFunctionReference<"mutation", { feature: string; userId?: Id<"users">; call: AiCall }, null>("aiUsage:record");

export async function recordAi(track: AiTrack | null, call: AiCall): Promise<void> {
  if (!track) return;
  try {
    await track.ctx.runMutation(recordRef, { feature: track.feature, ...(track.userId ? { userId: track.userId } : {}), call });
  } catch {
    console.warn("ai usage not recorded", { feature: track.feature, provider: call.provider });
  }
}
