/**
 * Journeys (lib/learn/journey.ts): one patient from the injured part to their recovery. Progress is
 * read from the 3D body, the simulation and its follow-up week; the only thing saved here is that
 * the tour was seen.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { isReviewer, memberOrNull, versionDef } from "./learnSims";
import { caseVisible, markAnatomy, requireUser } from "./learnStudy";
import { caseById, caseKey } from "../lib/learn/bodyCases";
import { journeyById, tourKey } from "../lib/learn/journey";
import { consultEnding, consultSkills, type ConsultState, type SimState } from "../lib/learn/simulation/engine";

/** Null when this person can't do the whole of it (the patients or the simulation aren't open). */
export const journey = query({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const j = journeyById(args.id);
    const patient = caseById(args.id);
    if (!j || !patient) return null;
    const member = await memberOrNull(ctx);
    const user = member?.user ?? null;
    const team = isReviewer(member);
    if (!(await caseVisible(ctx, team, patient.area))) return null;
    const sim = await ctx.db
      .query("learnSimCases")
      .withIndex("by_slug", (q) => q.eq("slug", j.sim))
      .first();
    if (!sim || (!sim.published && !team)) return null;
    const base = { id: j.id, team: !sim.published || !(await caseVisible(ctx, false, patient.area)), signedIn: Boolean(user) };
    if (!user) return { ...base, toured: false, solved: false, attemptId: null, stage: null, follow: null, result: null };

    const mark = async (key: string) =>
      await ctx.db
        .query("learnAnatomyProgress")
        .withIndex("by_user_structure", (q) => q.eq("userId", user._id).eq("structureId", key))
        .unique();
    const [toured, solved] = await Promise.all([mark(tourKey(j.id)), mark(caseKey(j.id))]);
    const talks = (
      await ctx.db
        .query("learnSimAttempts")
        .withIndex("by_user_case", (q) => q.eq("userId", user._id).eq("caseSlug", j.sim))
        .order("desc")
        .take(20)
    ).filter((a) => a.mode === "consult" && a.status !== "abandoned");
    // The latest visit that was finished (a patient who walked out doesn't count), or the one under way
    const visit = talks.find((a) => a.status === "finished" && !(a.consult as ConsultState).walkedOut) ?? talks.find((a) => a.status === "active") ?? null;
    const consult = (visit?.consult as ConsultState | undefined) ?? null;
    const row = visit
      ? await ctx.db
          .query("learnSimFollowups")
          .withIndex("by_attempt", (q) => q.eq("attemptId", visit._id))
          .first()
      : null;
    const def = visit?.status === "finished" ? await versionDef(ctx, j.sim, visit.version) : null;
    const state = visit?.state as SimState;
    return {
      ...base,
      toured: Boolean(toured),
      solved: Boolean(solved),
      attemptId: visit?._id ?? null,
      stage: consult?.stage ?? null,
      follow: row ? { done: row.status === "done", waiting: row.status === "active" && row.nextAt > Date.now(), pct: row.scorePct ?? null } : null,
      result: def && consult ? { ending: consultEnding(def, state, consult), skills: consultSkills(def, state, consult), pct: visit!.scorePct ?? null } : null,
    };
  },
});

/** The 3D tour was seen to the end. */
export const markToured = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const j = journeyById(args.id);
    if (!j) throw new ConvexError("That journey isn't here.");
    if (!(await caseVisible(ctx, isReviewer(await memberOrNull(ctx)), j.area))) throw new ConvexError("This isn't available yet.");
    await markAnatomy(ctx, user._id, tourKey(j.id), true);
    return null;
  },
});
