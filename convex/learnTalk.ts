/**
 * "Talk to Gama": a live voice call about a learner's own study set (rules in lib/learn/talk.ts).
 *
 * The browser sends its WebRTC offer here and we open the call with OpenAI ourselves, so our key
 * never reaches a phone and we hold the call's id: the server can hang up. Minutes are paid for
 * before the call opens, `watch` ends it when they're over (or the page has gone), and unused
 * minutes go back. Nothing said is recorded or stored by us.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalAction, internalMutation, mutation, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { mySet, sourceOf } from "./learnSets";
import { liveAreas, requireUser, signedIn, useLimit } from "./learnStudy";
import { freeUse, isLearnTeam, passesNow, returnAi, spendAi } from "./helpers/learnAllowance";
import { recordAi } from "./helpers/aiMeter";
import { ANATOMY_AREAS } from "../lib/learn/anatomy";
import { FREE_CREDITS, NEEDS_PLAN } from "../lib/learn/plans";
import { bodyParts, inAreas, TALK, talkInstructions, talkMinutes, talkRefund, talkTools, type TalkSection } from "../lib/learn/talk";

type TalkId = Id<"learnTalks">;
type Begun = { talkId: TalkId; minutes: number; instructions: string; tools: unknown[]; sections: TalkSection[] };

const DAY = 86_400_000;
const CALLS_URL = "https://api.openai.com/v1/realtime/calls";
const talkModel = () => process.env.LEARN_TALK_MODEL?.trim() || "gpt-realtime-2.1-mini";

const beginRef = makeFunctionReference<"mutation", { setId: Id<"learnStudySets"> }, Begun>("learnTalk:begin");
const openedRef = makeFunctionReference<"mutation", { talkId: TalkId; callId: string }, number>("learnTalk:opened");
const failedRef = makeFunctionReference<"mutation", { talkId: TalkId }, null>("learnTalk:failed");
const watchRef = makeFunctionReference<"mutation", { talkId: TalkId }, null>("learnTalk:watch");
const hangUpRef = makeFunctionReference<"action", { callId: string; minutes: number; userId: Id<"users"> }, null>("learnTalk:hangUp");

/** Ends a call once: gives back what wasn't used and hangs up. */
async function finish(ctx: MutationCtx, talk: Doc<"learnTalks">, lastedMs: number) {
  if (talk.status === "ended") return;
  const now = Date.now();
  await ctx.db.patch(talk._id, { status: "ended", endedAt: now });
  const user = await ctx.db.get(talk.userId);
  const back = talk.status === "opening" ? talk.minutes * TALK.creditsPerMinute : talkRefund(talk.minutes, lastedMs);
  if (user && back > 0) await returnAi(ctx, user, back);
  if (talk.callId) {
    const minutes = Math.min(talk.minutes, lastedMs / 60_000);
    await ctx.scheduler.runAfter(0, hangUpRef, { callId: talk.callId, minutes, userId: talk.userId });
  }
}

/** Pays for the minutes and gathers what Gama teaches from. */
export const begin = internalMutation({
  args: { setId: v.id("learnStudySets") },
  handler: async (ctx, args): Promise<Begun> => {
    const user = await requireUser(ctx);
    const set = await mySet(ctx, args.setId);
    const source = set ? await sourceOf(ctx, set._id) : null;
    if (!set || !source) throw new ConvexError("That study set isn't here any more.");
    const now = Date.now();
    // One call at a time: starting here ends the one left open on another phone
    const before = await ctx.db
      .query("learnTalks")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .first();
    if (before && before.status !== "ended") await finish(ctx, before, now - before.startedAt);
    await useLimit(ctx, `talk-min:${user._id}`, 4, 60_000, "One moment, then try again.");
    await useLimit(ctx, `talk:${user._id}`, TALK.perDay, DAY, `That's today's ${TALK.perDay} calls. Come back tomorrow.`);

    const passes = await passesNow(ctx, user._id);
    const left = isLearnTeam(user)
      ? Infinity
      : passes.length
        ? passes.reduce((n, p) => n + Math.max(0, p.credits - p.used), 0)
        : FREE_CREDITS - ((await freeUse(ctx, user._id))?.used ?? 0);
    const minutes = talkMinutes(left, isLearnTeam(user) || passes.length > 0);
    if (!minutes) throw new ConvexError({ code: NEEDS_PLAN, message: `You don't have enough ${passes.length ? "" : "free "}AI left for a call. Everything you've already made still works.` });
    await spendAi(ctx, user, minutes * TALK.creditsPerMinute);

    const sections = (set.notes.sections ?? []).slice(0, 12).map((s) => ({ heading: s.heading, points: s.points.slice(0, 6) }));
    const areas = isLearnTeam(user) ? ANATOMY_AREAS.map((a) => a.id) : await liveAreas(ctx);
    const parts = bodyParts(source.text).filter((s) => inAreas(s, areas));
    const talkId = await ctx.db.insert("learnTalks", { userId: user._id, setId: set._id, minutes, status: "opening", startedAt: now, seenAt: now });
    // If opening it dies half way, this gives the minutes back
    await ctx.scheduler.runAfter(60_000, watchRef, { talkId });
    return {
      talkId,
      minutes,
      sections,
      instructions: talkInstructions({ firstName: (user.firstName ?? "").trim().slice(0, 40), title: set.title, notes: source.text.slice(0, TALK.notesChars), sections, parts, minutes }),
      tools: talkTools(sections, parts),
    };
  },
});

export const opened = internalMutation({
  args: { talkId: v.id("learnTalks"), callId: v.string() },
  handler: async (ctx, args) => {
    const talk = await ctx.db.get(args.talkId);
    const now = Date.now();
    if (!talk || talk.status !== "opening") {
      // They gave up while it was connecting: don't leave a call running
      if (talk) await ctx.scheduler.runAfter(0, hangUpRef, { callId: args.callId, minutes: 0, userId: talk.userId });
      throw new ConvexError("The call ended before it started. Try again.");
    }
    const endsAt = now + talk.minutes * 60_000;
    await ctx.db.patch(talk._id, { status: "live", callId: args.callId, startedAt: now, seenAt: now, endsAt });
    return endsAt;
  },
});

export const failed = internalMutation({
  args: { talkId: v.id("learnTalks") },
  handler: async (ctx, args) => {
    const talk = await ctx.db.get(args.talkId);
    if (talk?.status === "opening") await finish(ctx, talk, 0);
    return null;
  },
});

/** Every minute while a call is open: over its time, or the page has gone? Then it ends. */
export const watch = internalMutation({
  args: { talkId: v.id("learnTalks") },
  handler: async (ctx, args) => {
    const talk = await ctx.db.get(args.talkId);
    if (!talk || talk.status === "ended") return null;
    const now = Date.now();
    const over = talk.status === "opening" || (talk.endsAt ?? 0) <= now;
    const gone = talk.seenAt < now - TALK.goneMs;
    if (over || gone) await finish(ctx, talk, (over ? now : Math.min(now, talk.seenAt + 30_000)) - talk.startedAt);
    else await ctx.scheduler.runAfter(Math.min(30_000, Math.max(1_000, (talk.endsAt ?? now) - now)), watchRef, { talkId: talk._id });
    return null;
  },
});

/** The page is still there. */
export const beat = mutation({
  args: { talkId: v.id("learnTalks") },
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const talk = await ctx.db.get(args.talkId);
    if (!user || !talk || talk.userId !== user._id || talk.status !== "live") return false;
    await ctx.db.patch(talk._id, { seenAt: Date.now() });
    return true;
  },
});

export const end = mutation({
  args: { talkId: v.id("learnTalks") },
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const talk = await ctx.db.get(args.talkId);
    if (talk && talk.userId === user._id) await finish(ctx, talk, Date.now() - talk.startedAt);
    return null;
  },
});

/** Opens the call: takes the browser's WebRTC offer, answers with OpenAI's. */
export const start = action({
  args: { setId: v.id("learnStudySets"), offer: v.string() },
  handler: async (ctx, args): Promise<{ talkId: TalkId; answer: string; endsAt: number; minutes: number; sections: TalkSection[] }> => {
    if (!args.offer.startsWith("v=0") || args.offer.length > 60_000) throw new ConvexError("The call didn't start. Refresh the page and try again.");
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new ConvexError("Live calls aren't set up yet.");
    const talk = await ctx.runMutation(beginRef, { setId: args.setId });
    try {
      const form = new FormData();
      form.set("sdp", args.offer);
      form.set(
        "session",
        JSON.stringify({
          type: "realtime",
          model: talkModel(),
          output_modalities: ["audio"],
          instructions: talk.instructions,
          max_output_tokens: 1200,
          tools: talk.tools,
          tool_choice: "auto",
          // A long call forgets its oldest lines instead of reading them again every turn
          truncation: { type: "retention_ratio", retention_ratio: 0.7, token_limits: { post_instructions: 6000 } },
          audio: {
            input: { noise_reduction: { type: "near_field" }, turn_detection: { type: "semantic_vad", eagerness: "auto", create_response: true, interrupt_response: true } },
            output: { voice: "marin" },
          },
        })
      );
      const res = await fetch(CALLS_URL, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(20_000) });
      const answer = await res.text();
      const callId = res.headers.get("location")?.split("?")[0].split("/").filter(Boolean).pop() ?? "";
      if (!res.ok || !answer.startsWith("v=0")) {
        console.error("learn talk: call not opened", { status: res.status });
        throw new ConvexError("Gama couldn't pick up just now. Try again in a minute.");
      }
      // Without its id we couldn't hang up, so a call like that isn't used
      if (!/^[\w-]{4,120}$/.test(callId)) {
        console.error("learn talk: no call id");
        throw new ConvexError("Gama couldn't pick up just now. Try again in a minute.");
      }
      const endsAt = await ctx.runMutation(openedRef, { talkId: talk.talkId, callId });
      return { talkId: talk.talkId, answer, endsAt, minutes: talk.minutes, sections: talk.sections };
    } catch (err) {
      await ctx.runMutation(failedRef, { talkId: talk.talkId }).catch(() => null);
      if (err instanceof ConvexError) throw err;
      throw new ConvexError("Gama couldn't pick up just now. Try again in a minute.");
    }
  },
});

export const hangUp = internalAction({
  args: { callId: v.string(), minutes: v.number(), userId: v.id("users") },
  handler: async (ctx, args) => {
    const key = process.env.OPENAI_API_KEY?.trim();
    for (let i = 0; key && i < 3; i++) {
      const res = await fetch(`${CALLS_URL}/${encodeURIComponent(args.callId)}/hangup`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) }).catch(() => null);
      // 4xx: it's already over
      if (res && res.status < 500) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (args.minutes > 0) {
      await recordAi({ ctx, feature: "learn_talk", userId: args.userId }, { provider: "openai", model: talkModel(), kind: "speak", seconds: Math.round(args.minutes * 60), costUsd: args.minutes * TALK.usdPerMinute });
    }
    return null;
  },
});
