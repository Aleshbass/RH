/**
 * Admin › Joy Wellbeing: content library, programmes and challenges, screening questions,
 * campaigns and segments. Every health message is a draft until someone signs off its current
 * version; editing it afterwards needs a new sign-off (same rule as self-guided programmes).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { contentLive, fillText, segmentMatches, type SegmentRules } from "../lib/wellbeing/pick";
import { validQuestions } from "../lib/wellbeing/screening";
import { loadWellbeingSettings } from "./helpers/wellbeingRules";
import { normalizePhone } from "./helpers/partnerShared";
import { r2Config, r2Presign } from "./helpers/r2";
import { STARTER_CONTENT, STARTER_SCREENING } from "../lib/wellbeing/contentSeed";
import { loadSpend, queueItem } from "./wellbeingEngine";

const TOPICS = ["movement", "sitting", "posture", "hydration", "sleep", "heat", "weather", "stress", "checkin", "general"] as const;
/** WhatsApp's media limits (bytes) */
const MEDIA_LIMITS: Record<string, number> = { image: 5 * 1024 * 1024, video: 16 * 1024 * 1024, audio: 16 * 1024 * 1024 };
const MEDIA_TYPES: Record<string, string[]> = {
  image: ["image/jpeg", "image/png"],
  video: ["video/mp4"],
  audio: ["audio/mpeg", "audio/ogg", "audio/mp4", "audio/aac"],
};

function who(user: Doc<"users">) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || "An admin";
}

const tagList = (tags: string[] | undefined) =>
  [...new Set((tags ?? []).map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z0-9_]{1,30}$/.test(t)))].slice(0, 12);

// ─────────────────────────────────────────────────────────────────────────────
// Content
// ─────────────────────────────────────────────────────────────────────────────

export const listContent = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeingAdmin:listContent");
    const rows = await ctx.db.query("wellbeingContent").order("desc").take(500);
    return rows.map((c) => ({
      id: c._id, title: c.title, kind: c.kind, topic: c.topic, body: c.body, tags: c.tags ?? [],
      contraindications: c.contraindications ?? [], buttons: c.buttons ?? [], mediaKey: c.mediaKey ?? null,
      mediaMime: c.mediaMime ?? null, status: c.status, version: c.version, live: contentLive(c),
      signedOffByName: c.signedOffVersion === c.version ? c.signedOffByName ?? null : null,
      signedOffAt: c.signedOffVersion === c.version ? c.signedOffAt ?? null : null,
      seedKey: c.seedKey ?? null, updatedAt: c.updatedAt,
    }));
  },
});

const buttonValidator = v.object({ action: v.string(), title: v.string(), reply: v.optional(v.string()) });

export const saveContent = mutation({
  args: {
    id: v.optional(v.id("wellbeingContent")),
    title: v.string(),
    kind: v.union(v.literal("text"), v.literal("image"), v.literal("video"), v.literal("audio")),
    body: v.string(),
    topic: v.string(),
    tags: v.optional(v.array(v.string())),
    contraindications: v.optional(v.array(v.string())),
    buttons: v.optional(v.array(buttonValidator)),
    mediaKey: v.optional(v.string()),
    mediaMime: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:saveContent");
    const title = args.title.trim().slice(0, 120);
    const body = args.body.trim();
    if (!title || !body) throw new ConvexError("Add a title and the message.");
    if (body.length > 1000) throw new ConvexError("Keep the message under 1,000 characters (WhatsApp buttons allow 1,024).");
    if (!(TOPICS as readonly string[]).includes(args.topic)) throw new ConvexError("Pick a topic.");
    if (args.kind !== "text" && !args.mediaKey) throw new ConvexError("Upload the image, video or audio first.");
    if (args.mediaKey && !args.mediaKey.startsWith("wellbeing/")) throw new ConvexError("Unknown file.");
    const buttons = (args.buttons ?? []).slice(0, 3).map((b) => ({
      action: b.action.trim().toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20),
      title: b.title.trim().slice(0, 20),
      reply: b.reply?.trim().slice(0, 600) || undefined,
    }));
    if (buttons.some((b) => !b.action || !b.title)) throw new ConvexError("Each button needs a short label.");
    if (buttons.some((b) => ["show", "pause", "stop", "resume", "settings", "done", "some", "skip"].includes(b.action))) {
      throw new ConvexError("That button name is used by Joy itself; pick another.");
    }
    const now = Date.now();
    const fields = {
      title, kind: args.kind, body, topic: args.topic, tags: tagList(args.tags), contraindications: tagList(args.contraindications),
      buttons: buttons.length ? buttons : undefined,
      mediaKey: args.kind === "text" ? undefined : args.mediaKey, mediaMime: args.kind === "text" ? undefined : args.mediaMime,
      mediaUrl: undefined, updatedAt: now,
    };
    if (args.id) {
      const current = await ctx.db.get(args.id);
      if (!current) throw new ConvexError("Not found.");
      // Any change needs a fresh clinical sign-off
      await ctx.db.patch(args.id, { ...fields, version: current.version + 1, status: current.status === "retired" ? "retired" : "draft" });
      return { id: args.id };
    }
    const id = await ctx.db.insert("wellbeingContent", { ...fields, status: "draft", version: 1, createdBy: user._id, createdAt: now });
    return { id };
  },
});

export const signOffContent = mutation({
  args: { id: v.id("wellbeingContent"), signed: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:signOffContent");
    const content = await ctx.db.get(args.id);
    if (!content) throw new ConvexError("Not found.");
    if (content.status === "retired") throw new ConvexError("Bring it back first.");
    await ctx.db.patch(args.id, args.signed
      ? { status: "approved", signedOffVersion: content.version, signedOffBy: user._id, signedOffByName: who(user), signedOffAt: Date.now() }
      : { status: "draft", signedOffVersion: undefined, signedOffBy: undefined, signedOffByName: undefined, signedOffAt: undefined });
    return { ok: true };
  },
});

export const setContentRetired = mutation({
  args: { id: v.id("wellbeingContent"), retired: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:setContentRetired");
    const content = await ctx.db.get(args.id);
    if (!content) throw new ConvexError("Not found.");
    await ctx.db.patch(args.id, { status: args.retired ? "retired" : "draft", signedOffVersion: undefined, updatedAt: Date.now() });
    return { ok: true };
  },
});

/** Adds the starter drafts (and the draft screening questions) that aren't there yet. */
export const addStarterDrafts = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:addStarterDrafts");
    const now = Date.now();
    let added = 0;
    for (const item of STARTER_CONTENT) {
      if (await ctx.db.query("wellbeingContent").withIndex("by_seed_key", (q) => q.eq("seedKey", item.seedKey)).first()) continue;
      await ctx.db.insert("wellbeingContent", {
        title: item.title, kind: "text", body: item.body, topic: item.topic, tags: item.tags ?? [], contraindications: [],
        buttons: item.buttons, seedKey: item.seedKey, status: "draft", version: 1, createdBy: user._id, createdAt: now, updatedAt: now,
      });
      added++;
    }
    const forms = await ctx.db.query("wellbeingScreeningForms").take(1);
    if (forms.length === 0) {
      await ctx.db.insert("wellbeingScreeningForms", {
        name: STARTER_SCREENING.name, questions: STARTER_SCREENING.questions, status: "draft", version: 1,
        createdBy: user._id, createdAt: now, updatedAt: now,
      });
      added++;
    }
    return { added };
  },
});

/** A short-lived upload link for one image, video or audio file (R2, private bucket). */
export const mediaUploadUrl = mutation({
  args: { kind: v.union(v.literal("image"), v.literal("video"), v.literal("audio")), mime: v.string(), size: v.number(), fileName: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:mediaUploadUrl");
    if (!MEDIA_TYPES[args.kind].includes(args.mime)) throw new ConvexError(`Use ${MEDIA_TYPES[args.kind].join(", ")} for WhatsApp.`);
    if (args.size <= 0 || args.size > MEDIA_LIMITS[args.kind]) {
      throw new ConvexError(`WhatsApp allows up to ${Math.round(MEDIA_LIMITS[args.kind] / 1024 / 1024)} MB for this kind of file.`);
    }
    const config = r2Config();
    if (!config) throw new ConvexError("File storage (R2) isn't set up.");
    const safe = args.fileName.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(-60) || "file";
    const key = `wellbeing/${crypto.randomUUID()}-${safe}`;
    const url = await r2Presign(config, "PUT", key, 15 * 60);
    return { key, url };
  },
});

/** A preview link (1 hour) for a file in the library. */
export const mediaPreviewUrl = query({
  args: { key: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:mediaPreviewUrl");
    if (!args.key.startsWith("wellbeing/")) return null;
    const config = r2Config();
    return config ? await r2Presign(config, "GET", args.key, 3600) : null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Programmes and challenges
// ─────────────────────────────────────────────────────────────────────────────

export const listProgrammes = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeingAdmin:listProgrammes");
    const rows = await ctx.db.query("wellbeingProgrammes").order("desc").take(200);
    return Promise.all(rows.map(async (p) => {
      const enrolments = await ctx.db.query("wellbeingEnrolments").withIndex("by_programme", (q) => q.eq("programmeId", p._id)).take(5000);
      const days = await Promise.all(p.days.map(async (d) => {
        const c = await ctx.db.get(d.contentId);
        return { day: d.day, contentId: d.contentId, note: d.note ?? null, title: c?.title ?? "(missing)", live: c ? contentLive(c) : false };
      }));
      return {
        id: p._id, title: p.title, kind: p.kind, summary: p.summary, days, screeningFormId: p.screeningFormId ?? null,
        tags: p.tags ?? [], contraindications: p.contraindications ?? [], startsAt: p.startsAt ?? null,
        status: p.status, version: p.version, live: contentLive(p),
        signedOffByName: p.signedOffVersion === p.version ? p.signedOffByName ?? null : null,
        enrolled: {
          active: enrolments.filter((e) => e.status === "active").length,
          completed: enrolments.filter((e) => e.status === "completed").length,
          stopped: enrolments.filter((e) => e.status === "stopped" || e.status === "referred").length,
          total: enrolments.length,
        },
      };
    }));
  },
});

export const saveProgramme = mutation({
  args: {
    id: v.optional(v.id("wellbeingProgrammes")),
    title: v.string(),
    kind: v.union(v.literal("programme"), v.literal("challenge")),
    summary: v.string(),
    days: v.array(v.object({ day: v.number(), contentId: v.id("wellbeingContent"), note: v.optional(v.string()) })),
    screeningFormId: v.optional(v.id("wellbeingScreeningForms")),
    tags: v.optional(v.array(v.string())),
    contraindications: v.optional(v.array(v.string())),
    startsAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:saveProgramme");
    const title = args.title.trim().slice(0, 80);
    if (!title || !args.summary.trim()) throw new ConvexError("Add a title and a short summary.");
    if (args.days.length === 0 || args.days.length > 90) throw new ConvexError("A programme has 1 to 90 days.");
    const days = [...args.days].sort((a, b) => a.day - b.day).map((d, i) => ({ day: i + 1, contentId: d.contentId, note: d.note?.trim().slice(0, 200) || undefined }));
    for (const d of days) if (!(await ctx.db.get(d.contentId))) throw new ConvexError(`Day ${d.day}: content not found.`);
    if (!args.screeningFormId) throw new ConvexError("Programmes need screening questions first.");
    if (!(await ctx.db.get(args.screeningFormId))) throw new ConvexError("Screening questions not found.");
    const now = Date.now();
    const fields = {
      title, kind: args.kind, summary: args.summary.trim().slice(0, 300), days, screeningFormId: args.screeningFormId,
      tags: tagList(args.tags), contraindications: tagList(args.contraindications), startsAt: args.kind === "challenge" ? args.startsAt : undefined, updatedAt: now,
    };
    if (args.id) {
      const current = await ctx.db.get(args.id);
      if (!current) throw new ConvexError("Not found.");
      await ctx.db.patch(args.id, { ...fields, version: current.version + 1, status: current.status === "retired" ? "retired" : "draft" });
      return { id: args.id };
    }
    return { id: await ctx.db.insert("wellbeingProgrammes", { ...fields, status: "draft", version: 1, createdBy: user._id, createdAt: now }) };
  },
});

export const signOffProgramme = mutation({
  args: { id: v.id("wellbeingProgrammes"), signed: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:signOffProgramme");
    const p = await ctx.db.get(args.id);
    if (!p) throw new ConvexError("Not found.");
    if (args.signed) {
      for (const d of p.days) {
        const c = await ctx.db.get(d.contentId);
        if (!c || !contentLive(c)) throw new ConvexError(`Day ${d.day}'s content isn't signed off yet.`);
      }
      const form = p.screeningFormId ? await ctx.db.get(p.screeningFormId) : null;
      if (!form || !contentLive(form)) throw new ConvexError("Its screening questions aren't signed off yet.");
    }
    await ctx.db.patch(args.id, args.signed
      ? { status: "approved", signedOffVersion: p.version, signedOffBy: user._id, signedOffByName: who(user), signedOffAt: Date.now() }
      : { status: "draft", signedOffVersion: undefined, signedOffBy: undefined, signedOffByName: undefined, signedOffAt: undefined });
    return { ok: true };
  },
});

export const setProgrammeRetired = mutation({
  args: { id: v.id("wellbeingProgrammes"), retired: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:setProgrammeRetired");
    await ctx.db.patch(args.id, { status: args.retired ? "retired" : "draft", signedOffVersion: undefined, updatedAt: Date.now() });
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Screening questions
// ─────────────────────────────────────────────────────────────────────────────

export const listScreeningForms = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeingAdmin:listScreeningForms");
    const rows = await ctx.db.query("wellbeingScreeningForms").order("desc").take(50);
    return rows.map((f) => ({
      id: f._id, name: f.name, questions: f.questions, status: f.status, version: f.version, live: contentLive(f),
      signedOffByName: f.signedOffVersion === f.version ? f.signedOffByName ?? null : null, updatedAt: f.updatedAt,
    }));
  },
});

export const saveScreeningForm = mutation({
  args: { id: v.optional(v.id("wellbeingScreeningForms")), name: v.string(), questions: v.any() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:saveScreeningForm");
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new ConvexError("Give the questions a name.");
    if (!validQuestions(args.questions)) {
      throw new ConvexError("Each question needs a key, text (300 characters max) and 2 or 3 answers with a label (20 max) and a rule.");
    }
    const now = Date.now();
    if (args.id) {
      const current = await ctx.db.get(args.id);
      if (!current) throw new ConvexError("Not found.");
      await ctx.db.patch(args.id, { name, questions: args.questions, version: current.version + 1, status: "draft", updatedAt: now });
      return { id: args.id };
    }
    return { id: await ctx.db.insert("wellbeingScreeningForms", { name, questions: args.questions, status: "draft", version: 1, createdBy: user._id, createdAt: now, updatedAt: now }) };
  },
});

export const signOffScreeningForm = mutation({
  args: { id: v.id("wellbeingScreeningForms"), signed: v.boolean() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:signOffScreeningForm");
    const f = await ctx.db.get(args.id);
    if (!f) throw new ConvexError("Not found.");
    await ctx.db.patch(args.id, args.signed
      ? { status: "approved", signedOffVersion: f.version, signedOffBy: user._id, signedOffByName: who(user), signedOffAt: Date.now() }
      : { status: "draft", signedOffVersion: undefined, signedOffBy: undefined, signedOffByName: undefined, signedOffAt: undefined });
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Segments
// ─────────────────────────────────────────────────────────────────────────────

async function activeProfiles(ctx: QueryCtx) {
  return await ctx.db.query("wellbeingProfiles").withIndex("by_status", (q) => q.eq("status", "active")).take(10_000);
}

const rulesValidator = v.object({
  audience: v.optional(v.array(v.string())),
  cities: v.optional(v.array(v.string())),
  states: v.optional(v.array(v.string())),
  countries: v.optional(v.array(v.string())),
  dayPattern: v.optional(v.array(v.string())),
  workSetting: v.optional(v.array(v.string())),
  activityLevel: v.optional(v.array(v.string())),
  goals: v.optional(v.array(v.string())),
  supportTypes: v.optional(v.array(v.string())),
});

export const listSegments = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeingAdmin:listSegments");
    const [segments, profiles] = await Promise.all([ctx.db.query("wellbeingSegments").order("desc").take(100), activeProfiles(ctx)]);
    return segments.map((s) => ({
      id: s._id, name: s.name, rules: s.rules as SegmentRules, updatedAt: s.updatedAt,
      count: profiles.filter((p) => segmentMatches(s.rules, p)).length,
    }));
  },
});

/** How many active people a set of rules holds right now (the builder's live count). */
export const countSegment = query({
  args: { rules: rulesValidator },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:countSegment");
    const profiles = await activeProfiles(ctx);
    return { count: profiles.filter((p) => segmentMatches(args.rules, p)).length, active: profiles.length };
  },
});

export const saveSegment = mutation({
  args: { id: v.optional(v.id("wellbeingSegments")), name: v.string(), rules: rulesValidator },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:saveSegment");
    const name = args.name.trim().slice(0, 80);
    if (!name) throw new ConvexError("Name the segment.");
    const now = Date.now();
    if (args.id) {
      await ctx.db.patch(args.id, { name, rules: args.rules, updatedAt: now });
      return { id: args.id };
    }
    return { id: await ctx.db.insert("wellbeingSegments", { name, rules: args.rules, createdBy: user._id, createdAt: now, updatedAt: now }) };
  },
});

export const deleteSegment = mutation({
  args: { id: v.id("wellbeingSegments") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:deleteSegment");
    const inUse = (await ctx.db.query("wellbeingCampaigns").take(500)).some((c) => c.segmentId === args.id && (c.status === "running" || c.status === "scheduled"));
    if (inUse) throw new ConvexError("A running campaign uses this segment. Pause or finish it first.");
    await ctx.db.delete(args.id);
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Campaigns
// ─────────────────────────────────────────────────────────────────────────────

export const listCampaigns = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeingAdmin:listCampaigns");
    const rows = await ctx.db.query("wellbeingCampaigns").order("desc").take(100);
    return Promise.all(rows.map(async (c) => {
      const sends = await ctx.db.query("wellbeingSends").withIndex("by_campaign", (q) => q.eq("campaignId", c._id)).take(20_000);
      const sent = sends.filter((s) => ["sent", "delivered", "read"].includes(s.status));
      const segment = c.segmentId ? await ctx.db.get(c.segmentId) : null;
      return {
        id: c._id, name: c.name, text: c.text, status: c.status, segmentId: c.segmentId ?? null, segmentName: segment?.name ?? null,
        contentId: c.contentId ?? null, startAt: c.startAt ?? null, endAt: c.endAt ?? null,
        approved: Boolean(c.approvedAt), updatedAt: c.updatedAt,
        stats: {
          queued: sends.length, sent: sent.length, read: sends.filter((s) => s.status === "read").length,
          replied: sends.filter((s) => s.tappedAt || s.repliedAt).length, failed: sends.filter((s) => s.status === "failed").length,
          skipped: sends.filter((s) => s.status === "skipped" || s.status === "cancelled").length,
          costUsd: Math.round(sends.reduce((sum, s) => sum + (s.costUsd ?? 0), 0) * 100) / 100,
        },
      };
    }));
  },
});

export const saveCampaign = mutation({
  args: {
    id: v.optional(v.id("wellbeingCampaigns")),
    name: v.string(),
    text: v.string(),
    segmentId: v.optional(v.id("wellbeingSegments")),
    contentId: v.optional(v.id("wellbeingContent")),
    startAt: v.optional(v.number()),
    endAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:saveCampaign");
    const name = args.name.trim().slice(0, 80);
    const text = args.text.trim();
    if (!name || !text) throw new ConvexError("Add a name and the message.");
    if (text.length > 1000) throw new ConvexError("Keep the message under 1,000 characters.");
    if (args.startAt && args.endAt && args.endAt <= args.startAt) throw new ConvexError("The end must be after the start.");
    const now = Date.now();
    const fields = {
      name, text, segmentId: args.segmentId, contentId: args.contentId, startAt: args.startAt, endAt: args.endAt,
      // Any change needs approving again
      approvedBy: undefined, approvedAt: undefined, updatedAt: now,
    };
    if (args.id) {
      const current = await ctx.db.get(args.id);
      if (!current) throw new ConvexError("Not found.");
      if (current.status === "running") throw new ConvexError("Pause the campaign before editing it.");
      await ctx.db.patch(args.id, fields);
      return { id: args.id };
    }
    return { id: await ctx.db.insert("wellbeingCampaigns", { ...fields, status: "draft", createdBy: user._id, createdAt: now }) };
  },
});

export const approveCampaign = mutation({
  args: { id: v.id("wellbeingCampaigns") },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeingAdmin:approveCampaign");
    const c = await ctx.db.get(args.id);
    if (!c) throw new ConvexError("Not found.");
    if (c.contentId) {
      const content = await ctx.db.get(c.contentId);
      if (!content || !contentLive(content)) throw new ConvexError("Its content isn't signed off yet.");
    }
    await ctx.db.patch(args.id, { approvedBy: user._id, approvedAt: Date.now() });
    return { ok: true };
  },
});

export const setCampaignStatus = mutation({
  args: { id: v.id("wellbeingCampaigns"), status: v.union(v.literal("running"), v.literal("paused"), v.literal("done")) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:setCampaignStatus");
    const c = await ctx.db.get(args.id);
    if (!c) throw new ConvexError("Not found.");
    if (args.status === "running" && !c.approvedAt) throw new ConvexError("Approve the campaign first.");
    await ctx.db.patch(args.id, { status: args.status, updatedAt: Date.now() });
    if (args.status !== "running") {
      // Stop what's still waiting to go
      const queued = await ctx.db.query("wellbeingSends").withIndex("by_campaign", (q) => q.eq("campaignId", args.id)).take(20_000);
      for (const s of queued) if (s.status === "queued") await ctx.db.patch(s._id, { status: "cancelled", skipReason: "campaign_" + args.status });
    }
    return { ok: true };
  },
});

/** Who would get this campaign now (count and a few Rehabify IDs). */
export const campaignAudience = query({
  args: { segmentId: v.optional(v.id("wellbeingSegments")) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:campaignAudience");
    const settings = await loadWellbeingSettings(ctx);
    const segment = args.segmentId ? await ctx.db.get(args.segmentId) : null;
    const profiles = (await activeProfiles(ctx)).filter((p) => !segment || segmentMatches(segment.rules, p));
    const sample = await Promise.all(profiles.slice(0, 5).map(async (p) => (await ctx.db.get(p.userId))?.patientNumber ?? "—"));
    return { count: profiles.length, sample, mode: settings.mode };
  },
});

/** Send a campaign (or a content item) now to the Test numbers only. */
export const sendTest = mutation({
  args: { campaignId: v.optional(v.id("wellbeingCampaigns")), contentId: v.optional(v.id("wellbeingContent")) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeingAdmin:sendTest");
    const settings = await loadWellbeingSettings(ctx);
    if (settings.testPhones.length === 0) throw new ConvexError("Add a test number in Settings first.");
    const campaign = args.campaignId ? await ctx.db.get(args.campaignId) : null;
    const content = args.contentId ? await ctx.db.get(args.contentId) : campaign?.contentId ? await ctx.db.get(campaign.contentId) : null;
    if (!campaign && !content) throw new ConvexError("Nothing to send.");
    const now = Date.now();
    const spend = await loadSpend(ctx, now);
    let queued = 0;
    for (const raw of settings.testPhones) {
      const phone = normalizePhone(raw);
      if (!phone) continue;
      const profile = await ctx.db.query("wellbeingProfiles").withIndex("by_phone", (q) => q.eq("phone", phone)).first();
      if (!profile) continue;
      const user = await ctx.db.get(profile.userId);
      const names = { name: (user?.firstName ?? "").split(/\s+/)[0] || null, city: profile.city ?? null };
      const buttons = (content?.buttons ?? []).slice(0, 3);
      await queueItem(ctx, profile, {
        kind: campaign ? "campaign" : content?.topic === "checkin" ? "checkin" : "tip",
        dedupeKey: `test:${args.campaignId ?? args.contentId}:${profile._id}:${now}`,
        text: fillText(campaign?.text ?? content!.body, names),
        campaignId: campaign?._id,
        contentId: content?._id,
        media: content && content.kind !== "text" && content.mediaKey ? { key: content.mediaKey, type: content.kind } : null,
        buttons: buttons.map((b) => ({ id: `wb:${b.action}:{send}`, title: b.title })),
        replies: Object.fromEntries(buttons.filter((b) => b.reply).map((b) => [`wb:${b.action}:{send}`, b.reply!])),
        templateKind: "tip",
        templateParams: [names.name ?? "there", (campaign?.name ?? content?.title ?? "").slice(0, 60)],
      }, settings, spend, { paidThisWeek: 0 }, now);
      queued++;
    }
    if (queued === 0) throw new ConvexError("None of the test numbers has opted in on WhatsApp yet. Message Joy \"tips\" from a test number first.");
    return { queued };
  },
});

