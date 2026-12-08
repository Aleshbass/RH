/**
 * The follow-up week after a talking simulation (Dec 2026; owner: "receive simulated updates and
 * decide what to do next. Is the patient improving? Struggling? Does the plan need reviewing?").
 *
 * In-app check-ins (owner 29 Nov: no Joy in Learn): the patient messages on set days, the message
 * depends on how they're doing (set by the visit's plan, moved by each decision), and the learner
 * picks what to do. Check-ins arrive a real day apart with a notification; learners can skip ahead.
 * Rules and content: engine (followStart, applyFollowChoice, followScore) and each case's
 * consult.followUp. Drafts until a physio signs the case off, like everything in a case.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { awardLearnPoints } from "./helpers/learnPoints";
import { insertNotification } from "./helpers/pushNotify";
import { ownAttempt, versionDef } from "./learnSims";
import { recordSimSkills } from "./learnExams";
import {
  SimError,
  applyFollowChoice,
  followCurrent,
  followScore,
  followStart,
  type ConsultState,
  type FollowState,
  type SimState,
} from "../lib/learn/simulation/engine";

const LEARN_URL = (process.env.LEARN_PUBLIC_URL ?? "https://learn.physioaroundme.com").replace(/\/+$/, "");
const HOUR = 60 * 60 * 1000;

type Ctx = QueryCtx | MutationCtx;

async function rowFor(ctx: Ctx, attemptId: Id<"learnSimAttempts">): Promise<Doc<"learnSimFollowups"> | null> {
  return await ctx.db
    .query("learnSimFollowups")
    .withIndex("by_attempt", (q) => q.eq("attemptId", attemptId))
    .first();
}

/** The follow-up week for one finished visit: the thread so far, today's check-in, the result. */
export const followUp = query({
  args: { attemptId: v.string() },
  handler: async (ctx, args) => {
    const own = await ownAttempt(ctx, args.attemptId);
    if (!own) return null;
    const { attempt, def } = own;
    const spec = def.consult?.followUp;
    if (!spec || attempt.mode !== "consult") return null;
    const consult = attempt.consult as ConsultState;
    const visitDone = consult.stage === "done" && !consult.walkedOut;
    const row = await rowFor(ctx, attempt._id);
    const patient = def.speakers.patient?.name ?? def.patient.name.split(" ")[0];
    const base = { patient, intro: spec.intro, days: spec.checkins.map((c) => c.day), total: spec.checkins.length };
    if (!row) return { ...base, state: visitDone ? ("ready" as const) : ("locked" as const) };
    const state = row.state as FollowState;
    const now = Date.now();
    const current = row.status === "active" ? followCurrent(def, state) : null;
    const score = followScore(def, state);
    return {
      ...base,
      state: row.status === "done" ? ("done" as const) : ("active" as const),
      followupId: row._id,
      thread: row.thread.map((t) => ({ day: t.day, message: t.message, choice: t.choiceLabel, reply: t.reply, feedback: t.feedback, best: t.best })),
      // The next check-in, once it has arrived
      current: current && now >= row.nextAt ? current : null,
      nextAt: current && now < row.nextAt ? row.nextAt : null,
      nextDay: current?.day ?? null,
      result: row.status === "done" ? { pct: row.scorePct ?? score.pct, passed: Boolean(row.passed), ending: score.ending, track: state.track, startTrack: state.startTrack } : null,
    };
  },
});

export const startFollowUp = mutation({
  args: { attemptId: v.string() },
  handler: async (ctx, args) => {
    const own = await ownAttempt(ctx, args.attemptId);
    if (!own) throw new ConvexError("This visit isn’t available.");
    const { attempt, def } = own;
    const consult = attempt.consult as ConsultState;
    if (!def.consult?.followUp || attempt.mode !== "consult") throw new ConvexError("This case has no follow-up week.");
    if (consult.stage !== "done" || attempt.status !== "finished") throw new ConvexError("Finish the visit first.");
    if (consult.walkedOut) throw new ConvexError("The patient walked out, so there’s no follow-up.");
    const existing = await rowFor(ctx, attempt._id);
    if (existing) return existing._id;
    const now = Date.now();
    const state = followStart(def, attempt.state as SimState, consult);
    return await ctx.db.insert("learnSimFollowups", {
      attemptId: attempt._id,
      userId: attempt.userId,
      caseSlug: attempt.caseSlug,
      version: attempt.version,
      preview: attempt.preview,
      state,
      thread: [],
      status: "active",
      // The first check-in is waiting straight away
      nextAt: now,
      startedAt: now,
    });
  },
});

async function ownFollowup(ctx: Ctx, followupId: string) {
  const id = ctx.db.normalizeId("learnSimFollowups", followupId);
  const row = id ? await ctx.db.get(id) : null;
  if (!row) throw new ConvexError("This follow-up isn’t available.");
  const own = await ownAttempt(ctx, row.attemptId);
  if (!own) throw new ConvexError("This follow-up isn’t yours.");
  return { row, def: own.def };
}

export const answerCheckin = mutation({
  args: { followupId: v.string(), choiceId: v.string() },
  handler: async (ctx, args) => {
    const { row, def } = await ownFollowup(ctx, args.followupId);
    if (row.status !== "active") throw new ConvexError("The follow-up week is over.");
    const now = Date.now();
    if (now < row.nextAt) throw new ConvexError("The next message hasn’t arrived yet.");
    const state = row.state as FollowState;
    const current = followCurrent(def, state);
    if (!current) throw new ConvexError("The follow-up week is over.");
    let applied;
    try {
      applied = applyFollowChoice(def, state, args.choiceId);
    } catch (err) {
      if (err instanceof SimError) throw new ConvexError(err.message);
      throw err;
    }
    const choice = current.choices.find((c) => c.id === args.choiceId)!;
    const thread = [
      ...row.thread,
      { checkinId: current.id, day: current.day, message: current.message, choiceId: choice.id, choiceLabel: choice.label, reply: applied.reply, feedback: applied.feedback, best: applied.best, at: now },
    ];
    const spec = def.consult!.followUp!;
    if (applied.done) {
      const score = followScore(def, applied.state);
      await ctx.db.patch(row._id, { state: applied.state, thread, status: "done", scorePct: score.pct, passed: score.passed, finishedAt: now });
      if (!row.preview) {
        await awardLearnPoints(ctx, { userId: row.userId, reason: "followup", key: `followup:${row.userId}:${row.caseSlug}`, label: `Follow-up week: ${def.title}` });
        // Reviewing and adjusting the plan: the reasoning and outcomes skills
        await recordSimSkills(ctx, row.userId, { reasoning: score.pct, outcomes: score.pct });
      }
      return { done: true, reply: applied.reply, feedback: applied.feedback, best: applied.best };
    }
    const nextAt = now + Math.max(0, spec.gapHours) * HOUR;
    await ctx.db.patch(row._id, { state: applied.state, thread, nextAt });
    if (nextAt > now) await ctx.scheduler.runAt(nextAt, internal.learnSimFollowup.notifyCheckin, { followupId: row._id, step: applied.state.step });
    return { done: false, reply: applied.reply, feedback: applied.feedback, best: applied.best };
  },
});

/** "Don't want to wait": the next check-in arrives now. */
export const skipWait = mutation({
  args: { followupId: v.string() },
  handler: async (ctx, args) => {
    const { row } = await ownFollowup(ctx, args.followupId);
    if (row.status === "active" && row.nextAt > Date.now()) await ctx.db.patch(row._id, { nextAt: Date.now() });
    return null;
  },
});

/** The next check-in has arrived: tell the learner (in the app and on their phone). */
export const notifyCheckin = internalMutation({
  args: { followupId: v.id("learnSimFollowups"), step: v.number() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.followupId);
    if (!row || row.status !== "active" || (row.state as FollowState).step !== args.step || row.nextAt > Date.now() + 60_000) return null;
    const def = await versionDef(ctx, row.caseSlug, row.version);
    const current = def ? followCurrent(def, row.state as FollowState) : null;
    if (!def || !current) return null;
    const patient = def.speakers.patient?.name ?? def.patient.name.split(" ")[0];
    await insertNotification(ctx, {
      userId: row.userId,
      type: "learn_sim_followup",
      priority: "low",
      status: "pending",
      payload: {
        title: `${patient} sent you an update`,
        body: `Day ${current.day} of the follow-up. Read it and decide what to do next.`,
        link: `${LEARN_URL}/simulations/${row.caseSlug}?attempt=${row.attemptId}&followup=1`,
      },
      createdAt: Date.now(),
    });
    return null;
  },
});
