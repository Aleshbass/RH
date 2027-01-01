/**
 * "Read it out" on a flashcard, in the same ElevenLabs voice as the audio recaps.
 *
 * The browser says which card and which side; the words always come from here, so nobody can use
 * our voice credit to read anything else. Each line is spoken once and kept. Lines from a learner's
 * own set go when the set goes (learnSets.ts removeSet).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import type { Id } from "./_generated/dataModel";
import { action, internalMutation } from "./_generated/server";
import { structureCard, STRUCTURES } from "../lib/learn/anatomy";
import { readCredits } from "../lib/learn/plans";
import { OWN_SET } from "../lib/learn/study";
import { orGiveBack, spendAi } from "./helpers/learnAllowance";
import { anatomyOpen, requireUser, speak, studyCourse, useLimit } from "./learnStudy";

const line = {
  from: v.union(
    v.object({ cardId: v.id("learnCards") }),
    v.object({ setId: v.id("learnStudySets"), itemId: v.string() }),
    v.object({ structureId: v.string() })
  ),
  side: v.union(v.literal("front"), v.literal("back")),
};
type Line = { from: { cardId: Id<"learnCards"> } | { setId: Id<"learnStudySets">; itemId: string } | { structureId: string }; side: "front" | "back" };
type Begun = { url: string | null; text: string; setId?: Id<"learnStudySets"> };

const beginRef = makeFunctionReference<"mutation", Line, Begun>("learnVoice:begin");
const keepRef = makeFunctionReference<"mutation", { text: string; setId?: Id<"learnStudySets">; storageId: Id<"_storage"> }, string | null>("learnVoice:keep");

/** Checks they may hear it, finds the words, and the recording if there is one. */
export const begin = internalMutation({
  args: line,
  handler: async (ctx, { from, side }): Promise<Begun> => {
    const user = await requireUser(ctx);
    let words: { front: string; back: string } | null = null;
    let setId: Id<"learnStudySets"> | undefined;
    if ("cardId" in from) {
      const card = await ctx.db.get(from.cardId);
      if (card?.status === "approved" && (await studyCourse(ctx, card.courseId))) {
        words = { front: [card.scenario, card.front].filter(Boolean).join(" "), back: card.back };
      }
    } else if ("setId" in from) {
      const set = await ctx.db.get(from.setId);
      if (set?.userId === user._id) {
        const step = set.lesson?.steps.find((s) => s.id === from.itemId);
        words = step ? { front: `${step.heading}. ${step.say}`, back: step.why } : (set.cards.items.find((c) => c.id === from.itemId) ?? null);
        setId = set._id;
      }
    } else if (await anatomyOpen(ctx, user, from.structureId)) {
      const structure = STRUCTURES.find((s) => s.id === from.structureId);
      words = structure ? structureCard(structure) : null;
    }
    const text = words?.[side].trim().slice(0, 900);
    if (!text) throw new ConvexError("That card isn't here any more.");
    const kept = await ctx.db
      .query("learnSpokenLines")
      .withIndex("by_set_text", (q) => q.eq("setId", setId).eq("text", text))
      .first();
    const url = kept ? await ctx.storage.getUrl(kept.storageId) : null;
    // Only a new recording costs anything
    if (!url) await useLimit(ctx, `read-aloud:${user._id}`, OWN_SET.readsPerDay, 24 * 3_600_000, "You've used today's read-alouds. Cards you've already heard still play.");
    // Course cards are spoken once for everyone, so they're on us
    if (!url && setId) await spendAi(ctx, user, readCredits(text.length));
    return { url, text, setId };
  },
});

export const keep = internalMutation({
  args: { text: v.string(), setId: v.optional(v.id("learnStudySets")), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const gone = args.setId && !(await ctx.db.get(args.setId));
    const before = await ctx.db
      .query("learnSpokenLines")
      .withIndex("by_set_text", (q) => q.eq("setId", args.setId).eq("text", args.text))
      .first();
    const url = before ? await ctx.storage.getUrl(before.storageId) : null;
    if (gone || url) {
      // Deleted meanwhile, or two people tapped at once
      await ctx.storage.delete(args.storageId);
      return url;
    }
    if (before) await ctx.db.delete(before._id);
    await ctx.db.insert("learnSpokenLines", args);
    return await ctx.storage.getUrl(args.storageId);
  },
});

/** Where to hear one side of a card. */
export const readCard = action({
  args: line,
  handler: async (ctx, args): Promise<{ url: string }> => {
    const { url, text, setId } = await ctx.runMutation(beginRef, args);
    if (url) return { url };
    const say = () => speak(ctx, text, "a", setId ? "learn_sets" : "learn_cards_voice");
    const audio = setId ? await orGiveBack(ctx, readCredits(text.length), say) : await say();
    if (audio.byteLength < 400) throw new ConvexError("The voice didn't come through. Try again.");
    const storageId = await ctx.storage.store(new Blob([audio], { type: "audio/mpeg" }));
    const made = await ctx.runMutation(keepRef, { text, setId, storageId });
    if (!made) throw new ConvexError("That card isn't here any more.");
    return { url: made };
  },
});
