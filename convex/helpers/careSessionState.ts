/**
 * A Care session's pathway and engine state, rebuilt from its events (the same replay the guided
 * check uses in careSession.ts). Shared by care plans, follow-ups and the clinician console.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { pathwayChecksum, pathwayDefinitionSchema, replay, type EngineState, type PathwayDefinition } from "../../lib/care/engine";
import { engineEventsFrom } from "../../lib/care/session/view";

type Ctx = QueryCtx | MutationCtx;

export type SessionState = {
  version: Doc<"pathwayVersions"> | null;
  def: PathwayDefinition | null;
  state: EngineState | null;
  rows: Doc<"careEvents">[];
};

export async function loadSessionState(ctx: Ctx, session: Doc<"careSessions">): Promise<SessionState> {
  const version = await ctx.db.get(session.pathwayVersionId);
  const rows = await ctx.db.query("careEvents").withIndex("by_session_seq", (q) => q.eq("sessionId", session._id)).collect();
  if (!version) return { version: null, def: null, state: null, rows };
  const parsed = pathwayDefinitionSchema.safeParse(version.definition);
  if (!parsed.success) return { version, def: null, state: null, rows };
  const def = parsed.data;
  if (!rows.some((r) => r.type === "engine_started")) return { version, def, state: null, rows };
  const checksum = version.checksum ?? (await pathwayChecksum(version.definition));
  return { version, def, state: replay(def, engineEventsFrom(rows), checksum), rows };
}
