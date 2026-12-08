/**
 * Peer learning on Rehabify Learn (Dec 2026; owner: "students and physios teach one another…
 * others can bookmark useful content and build their learning portfolio within Rehabify. We don't
 * have to create every piece of content ourselves, although we'll need to keep an eye on quality").
 *
 *  - Teaching posts (learnPosts kind "teach", with pictures or a YouTube video) are created in
 *    learnCommunity.ts like any post, so the privacy check, reports and moderation all apply.
 *  - Saves: a learner bookmarks any post they can see.
 *  - Quality: the Rehabify team (Learn admins) marks good teaching posts "Reviewed by Rehabify";
 *    the author earns points for it (quality, not volume) and the Teacher badge at three.
 *  - The portfolio: what a learner has taught, saved, passed and earned, in one place.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewer } from "./helpers/partnerAccess";
import { awardLearnPoints, revokeLearnPoints } from "./helpers/learnPoints";
import { requireLearnAdmin } from "./helpers/learnAccess";
import { insertNotification } from "./helpers/pushNotify";
import { learnMemberInfo } from "./learn";
import { LEARN_SKILLS, skillLabel } from "../lib/learn/skills";

type Ctx = QueryCtx | MutationCtx;
const LEARN_URL = (process.env.LEARN_PUBLIC_URL ?? "https://learn.physioaroundme.com").replace(/\/+$/, "");

async function member(ctx: Ctx) {
  const user = (await getViewer(ctx))?.user ?? null;
  return await learnMemberInfo(ctx, user);
}

/** Whether this learner may see a post: open rooms for everyone, other rooms through their own rules. */
async function visiblePost(ctx: Ctx, postId: Id<"learnPosts">, userId: Id<"users">, isAdmin: boolean) {
  const post = await ctx.db.get(postId);
  if (!post) return null;
  if (post.status === "hidden" && post.authorId !== userId && !isAdmin) return null;
  const room = await ctx.db.get(post.roomId);
  if (!room || room.archived) return null;
  if (room.kind === "open" || isAdmin || post.authorId === userId) return { post, room };
  if (room.kind === "group" && room.groupId) {
    const row = await ctx.db
      .query("learnGroupMembers")
      .withIndex("by_group_user", (q) => q.eq("groupId", room.groupId!).eq("userId", userId))
      .first();
    return row ? { post, room } : null;
  }
  // Course and programme rooms: saved from inside, so the learner had access; keep showing the title
  return { post, room };
}

async function card(ctx: Ctx, post: Doc<"learnPosts">, room: Doc<"learnRooms">) {
  const first = post.images?.[0];
  const cover = first ? await ctx.storage.getUrl(first.storageId) : post.youtubeId ? `https://i.ytimg.com/vi/${post.youtubeId}/hqdefault.jpg` : null;
  const author = await ctx.db.get(post.authorId);
  return {
    id: post._id,
    kind: post.kind,
    title: post.title,
    excerpt: post.body.slice(0, 180),
    cover,
    video: Boolean(post.youtubeId),
    reviewed: Boolean(post.reviewed),
    skill: post.skill ?? null,
    skillLabel: post.skill ? skillLabel(post.skill) : null,
    helpfulCount: post.helpfulCount,
    replyCount: post.replyCount,
    saveCount: post.saveCount ?? 0,
    room: { slug: room.slug, title: room.title },
    author: author && !author.deletedAt ? [author.firstName, author.lastName].filter(Boolean).join(" ").trim() || "Rehabify learner" : "Former member",
    createdAt: post.createdAt,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Saves
// ─────────────────────────────────────────────────────────────────────────────

export const toggleSave = mutation({
  args: { postId: v.id("learnPosts") },
  handler: async (ctx, args) => {
    const me = await member(ctx);
    if (!me) throw new ConvexError("Join Rehabify Learn to save posts.");
    const visible = await visiblePost(ctx, args.postId, me.user._id, me.isAdmin);
    if (!visible) throw new ConvexError("This post isn’t available.");
    const existing = await ctx.db
      .query("learnSaves")
      .withIndex("by_user_post", (q) => q.eq("userId", me.user._id).eq("postId", args.postId))
      .first();
    const count = visible.post.saveCount ?? 0;
    if (existing) {
      await ctx.db.delete(existing._id);
      await ctx.db.patch(visible.post._id, { saveCount: Math.max(0, count - 1) });
      return { saved: false };
    }
    await ctx.db.insert("learnSaves", { userId: me.user._id, postId: args.postId, createdAt: Date.now() });
    await ctx.db.patch(visible.post._id, { saveCount: count + 1 });
    return { saved: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Teaching feed and the portfolio
// ─────────────────────────────────────────────────────────────────────────────

/** Learn › Community › Teach: teaching posts from rooms the viewer can see, reviewed ones first. */
export const teachingFeed = query({
  args: { skill: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const me = await member(ctx);
    if (!me) return null;
    const rows = await ctx.db
      .query("learnPosts")
      .withIndex("by_kind_activity", (q) => q.eq("kind", "teach"))
      .order("desc")
      .take(150);
    const out = [];
    for (const post of rows) {
      if (post.status !== "open") continue;
      if (args.skill && post.skill !== args.skill) continue;
      const visible = await visiblePost(ctx, post._id, me.user._id, me.isAdmin);
      if (!visible) continue;
      out.push(await card(ctx, post, visible.room));
      if (out.length >= 40) break;
    }
    return {
      posts: out.sort((a, b) => Number(b.reviewed) - Number(a.reviewed) || b.createdAt - a.createdAt),
      skills: LEARN_SKILLS.map((s) => ({ id: s.id, label: s.label })),
    };
  },
});

/** My portfolio: what I've taught (reviewed ones marked), what I've saved, and what I've earned. */
export const myPortfolio = query({
  args: {},
  handler: async (ctx) => {
    const me = await member(ctx);
    if (!me) return null;
    const userId = me.user._id;
    const mine = await ctx.db
      .query("learnPosts")
      .withIndex("by_author", (q) => q.eq("authorId", userId))
      .order("desc")
      .take(100);
    const taught = [];
    for (const post of mine) {
      if (post.kind !== "teach") continue;
      const room = await ctx.db.get(post.roomId);
      if (room) taught.push(await card(ctx, post, room));
    }
    const saves = await ctx.db
      .query("learnSaves")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .take(100);
    const saved = [];
    for (const s of saves) {
      const visible = await visiblePost(ctx, s.postId, userId, me.isAdmin);
      if (visible) saved.push({ ...(await card(ctx, visible.post, visible.room)), savedAt: s.createdAt });
    }
    const certificates = (
      await ctx.db
        .query("learnCourseCertificates")
        .withIndex("by_user", (q) => q.eq("userId", userId))
        .order("desc")
        .take(50)
    )
      .filter((c) => !c.revokedAt)
      .map((c) => ({ code: c.code, title: c.courseTitle, issuedAt: c.issuedAt, scorePct: c.scorePct }));
    // The MSK Specialist Program certificate (learnRegistrations), by account
    const regs = await ctx.db
      .query("learnRegistrations")
      .withIndex("by_email", (q) => q.eq("email", (me.user.email ?? "").toLowerCase()))
      .take(10);
    for (const r of regs) {
      if (r.certificateCode && !r.certificateRevokedAt && (!r.userId || r.userId === userId)) {
        certificates.push({ code: r.certificateCode, title: "MSK Specialist Program", issuedAt: r.certificateIssuedAt ?? r.updatedAt, scorePct: 0 });
      }
    }
    const sims = await ctx.db
      .query("learnSimAttempts")
      .withIndex("by_user_case", (q) => q.eq("userId", userId))
      .order("desc")
      .take(200);
    const passedCases = new Map<string, { slug: string; score: number; at: number }>();
    for (const a of sims) {
      if (a.preview || a.status !== "finished" || !a.passed) continue;
      const best = passedCases.get(a.caseSlug);
      if (!best || (a.scorePct ?? 0) > best.score) passedCases.set(a.caseSlug, { slug: a.caseSlug, score: a.scorePct ?? 0, at: a.finishedAt ?? a.startedAt });
    }
    const caseTitles = new Map<string, string>();
    for (const slug of passedCases.keys()) {
      const doc = await ctx.db
        .query("learnSimCases")
        .withIndex("by_slug", (q) => q.eq("slug", slug))
        .first();
      caseTitles.set(slug, doc?.title ?? slug);
    }
    const badges = await ctx.db
      .query("learnBadges")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(50);
    const account = await ctx.db
      .query("learnPointsAccounts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    return {
      name: me.name,
      imageUrl: me.imageUrl,
      tag: me.tag,
      points: account?.total ?? 0,
      badges: badges.map((b) => b.badge),
      taught,
      reviewedCount: taught.filter((t) => t.reviewed).length,
      saved,
      certificates: certificates.sort((a, b) => b.issuedAt - a.issuedAt),
      cases: [...passedCases.values()].map((c) => ({ ...c, title: caseTitles.get(c.slug) ?? c.slug })).sort((a, b) => b.at - a.at),
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Quality: the Rehabify team reviews teaching posts
// ─────────────────────────────────────────────────────────────────────────────

/** Admin › Learn › Community review: teaching posts waiting for a look, newest first. */
export const adminTeachingQueue = query({
  args: { show: v.union(v.literal("waiting"), v.literal("reviewed")) },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    const rows = await ctx.db
      .query("learnPosts")
      .withIndex("by_kind_activity", (q) => q.eq("kind", "teach"))
      .order("desc")
      .take(300);
    const out = [];
    for (const post of rows) {
      if (post.status !== "open" || Boolean(post.reviewed) !== (args.show === "reviewed")) continue;
      const room = await ctx.db.get(post.roomId);
      if (room) out.push({ ...(await card(ctx, post, room)), body: post.body, reportCount: post.reportCount });
      if (out.length >= 60) break;
    }
    return out;
  },
});

export const setReviewed = mutation({
  args: { postId: v.id("learnPosts"), reviewed: v.boolean(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user } = await requireLearnAdmin(ctx);
    const post = await ctx.db.get(args.postId);
    if (!post || post.kind !== "teach") throw new ConvexError("Only teaching posts are reviewed.");
    const key = `teach:${post._id}`;
    if (!args.reviewed) {
      await ctx.db.patch(post._id, { reviewed: undefined });
      await revokeLearnPoints(ctx, key);
      return null;
    }
    if (post.reviewed) return null;
    const note = (args.note ?? "").replace(/\s+/g, " ").trim().slice(0, 300) || undefined;
    await ctx.db.patch(post._id, { reviewed: { by: user._id, at: Date.now(), note } });
    if (post.authorId !== user._id) {
      await awardLearnPoints(ctx, { userId: post.authorId, reason: "teach", key, label: `Reviewed by Rehabify: ${post.title}` });
      await insertNotification(ctx, {
        userId: post.authorId,
        type: "learn_post_reviewed",
        priority: "low",
        status: "pending",
        payload: {
          title: "Your teaching post was reviewed by Rehabify",
          body: note ? `${post.title}: “${note}”` : post.title,
          link: `${LEARN_URL}/community/post/${post._id}`,
        },
        createdAt: Date.now(),
      });
    }
    return null;
  },
});
