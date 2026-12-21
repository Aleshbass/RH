/**
 * Clip Studio (Rehabify Care, build prompt P8): Joy's video clips for each pathway question.
 * Admins edit the spoken script (drafts only), generate clips with a cost estimate first, watch
 * them, and approve (every A5 check ticked) or reject (with a reason). A pathway version can't be
 * published until every clip is approved (carePathways.adminPublish).
 *
 * The making itself runs in convex/careClipsNode.ts:
 *   voice (ElevenLabs Adeola, timings, speech check) → render (HeyGen, Khady, 9:16 cover) → host (Cloudflare Stream)
 * These internal functions move a clip through those stages. Retries back off; after five failed
 * tries a clip is marked failed with a plain reason. A clip with the same hash (script, look,
 * voice, settings, locale, frame, engine, pronunciation list) is reused, never paid for twice.
 * Only generic, approved scripts reach the vendors (invariant 5).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { logCareAudit } from "./helpers/careOrg";
import { pathwayDefinitionSchema, type PathwayDefinition } from "../lib/care/engine";
import { hasLintErrors, lintScript } from "../lib/care/clips/lint";
import { clipHash, DEFAULT_HEYGEN_ENGINE, estimateClip, JOY_LOOK, JOY_VOICE, usdPerSecondFor, yarnVoiceId } from "../lib/care/clips/vendors";
import { CARE_LOCALES, scriptFor } from "../lib/care/i18n/translations";

const LOCALE_CODES = CARE_LOCALES.map((l) => l.code) as string[];
/** Joy's voice for a language: ElevenLabs Adeola in English, YarnGPT in Nigerian languages */
const voiceFor = (avatar: Doc<"avatars"> | null, locale: string) => (locale === "en" ? avatar?.voiceId ?? JOY_VOICE.id : yarnVoiceId(process.env.YARNGPT_VOICE?.trim() || undefined));
import { pronunciationVersion } from "../lib/care/clips/pronunciation";
import { allChecksTicked, QA_CHECKS } from "../lib/care/clips/qa";
import { AI_DISCLOSURE_LINE } from "../lib/care/clips/lint";

type Ctx = QueryCtx | MutationCtx;

export const MAX_ATTEMPTS = 5;
const MINUTE = 60_000;
/** Above this, "Generate" needs the estimate confirmed in the request. */
export const CONFIRM_OVER_USD = 5;
const ASPECT = "9:16";

export function clipConfig() {
  const num = (s: string | undefined, d: number) => (s && Number.isFinite(Number(s)) && Number(s) > 0 ? Number(s) : d);
  const engine = process.env.HEYGEN_ENGINE?.trim() || DEFAULT_HEYGEN_ENGINE;
  return {
    provider: (process.env.VIDEO_PROVIDER?.trim() === "heygen" ? "heygen" : "mock") as "heygen" | "mock",
    // Cloudinary until Cloudflare Stream storage is bought (owner, 18 Dec 2026)
    host: (process.env.VIDEO_HOST?.trim() === "stream" ? "stream" : "cloudinary") as "stream" | "cloudinary",
    engine,
    capUsd: num(process.env.VIDEO_MONTHLY_BUDGET_USD, 20),
    usdPerSecond: num(process.env.HEYGEN_USD_PER_SECOND, usdPerSecondFor(engine)),
  };
}

const processClipRef = makeFunctionReference<"action", { clipId: Id<"clips"> }, null>("careClipsNode:processClip");
const pollClipRef = makeFunctionReference<"action", { clipId: Id<"clips"> }, null>("careClipsNode:pollClip");

function definitionOf(version: Doc<"pathwayVersions">): PathwayDefinition {
  const parsed = pathwayDefinitionSchema.safeParse(version.definition);
  if (!parsed.success) throw new ConvexError("This pathway version doesn't match the format. Fix it in Care pathways first.");
  return parsed.data;
}

/** The clip a node shows now: the newest one that isn't superseded. */
async function currentClip(ctx: Ctx, versionId: Id<"pathwayVersions">, nodeId: string, locale: string) {
  const rows = await ctx.db
    .query("clips")
    .withIndex("by_version_node", (q) => q.eq("pathwayVersionId", versionId).eq("nodeId", nodeId).eq("locale", locale))
    .collect();
  const live = rows.filter((c) => c.status !== "superseded").sort((a, b) => b.createdAt - a.createdAt);
  return { current: live[0] ?? null, all: rows };
}

/** This month's video spend: actual costs, plus estimates for clips not finished yet. */
export async function monthSpendUsd(ctx: Ctx, now: number): Promise<number> {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const rows = await ctx.db.query("careCostLedger").withIndex("by_at", (q) => q.gte("at", start)).collect();
  const finished = new Set(rows.filter((r) => r.kind === "actual" && r.clipId).map((r) => r.clipId));
  const total = rows
    .filter((r) => r.provider !== "mock" && (r.kind === "actual" || !r.clipId || !finished.has(r.clipId)))
    .reduce((s, r) => s + r.amountUsd, 0);
  return Math.round(total * 100) / 100;
}

async function activeAvatar(ctx: Ctx) {
  return ctx.db.query("avatars").withIndex("by_active", (q) => q.eq("active", true)).first();
}

async function hashFor(script: string, avatar: Doc<"avatars"> | null, locale: string, engine: string) {
  return clipHash({
    script,
    lookId: avatar?.providerAvatarId ?? JOY_LOOK.lookId,
    voiceId: voiceFor(avatar, locale),
    locale,
    aspect: ASPECT,
    engine,
    pronunciation: pronunciationVersion(),
  });
}

function clipSummary(c: Doc<"clips"> | null) {
  if (!c) return null;
  return {
    id: c._id,
    status: c.status,
    stage: c.stage ?? null,
    scriptText: c.scriptText,
    provider: c.provider,
    playbackUrl: c.playbackUrl ?? null,
    thumbnailUrl: c.thumbnailUrl ?? null,
    durationSec: c.durationSec ?? null,
    costUsd: c.costUsd ?? null,
    error: c.error ?? null,
    speech: c.speech ?? null,
    cues: c.cues ?? [],
    reviewerName: c.reviewerName ?? null,
    approvedAt: c.approvedAt ?? null,
    rejectReason: c.rejectReason ?? null,
    isPlaceholder: !!c.isPlaceholder,
    reused: !!c.reusedFromClipId,
    attempts: c.attempts ?? 0,
    createdAt: c.createdAt,
  };
}

// ── Clip Studio ─────────────────────────────────────────────────────────────────────────────────

export const adminClipStudio = query({
  args: { versionId: v.optional(v.id("pathwayVersions")), locale: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "careClips:adminClipStudio");
    const cfg = clipConfig();
    const pathways = await ctx.db.query("pathways").take(50);
    const versions: { id: Id<"pathwayVersions">; label: string; status: Doc<"pathwayVersions">["status"]; createdAt: number }[] = [];
    for (const p of pathways) {
      const vs = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", p._id)).order("desc").take(20);
      for (const x of vs) versions.push({ id: x._id, label: `${p.title} · v${x.version}`, status: x.status, createdAt: x.createdAt });
    }
    versions.sort((a, b) => b.createdAt - a.createdAt);
    const now = Date.now();
    const avatar = await activeAvatar(ctx);
    const base = {
      provider: cfg.provider,
      host: cfg.host,
      engine: cfg.engine,
      budget: { monthUsd: await monthSpendUsd(ctx, now), capUsd: cfg.capUsd, confirmOverUsd: CONFIRM_OVER_USD, usdPerSecond: cfg.usdPerSecond },
      avatar: avatar
        ? { id: avatar._id, personaName: avatar.personaName, provider: avatar.provider, lookId: avatar.providerAvatarId, voiceId: avatar.voiceId, provenance: avatar.provenance, disclosureText: avatar.disclosureText, sourceNotes: avatar.sourceNotes ?? null, current: avatar.providerAvatarId === JOY_LOOK.lookId, currentLookName: JOY_LOOK.name }
        : null,
      versions,
      checks: QA_CHECKS,
    };
    const versionId = args.versionId ?? versions[0]?.id;
    const version = versionId ? await ctx.db.get(versionId) : null;
    if (!version) return { ...base, version: null, nodes: [] };
    const parsed = pathwayDefinitionSchema.safeParse(version.definition);
    if (!parsed.success) return { ...base, version: { id: version._id, version: version.version, status: version.status, valid: false }, nodes: [] };
    const def = parsed.data;
    const locale = args.locale && LOCALE_CODES.includes(args.locale) ? args.locale : def.meta.defaultLocale;
    const nodes = [];
    for (const n of def.nodes) {
      const script = scriptFor(def.meta.id, locale, n.id, n.script);
      if (!script) continue;
      const { current, all } = await currentClip(ctx, version._id, n.id, locale);
      const hash = await hashFor(script, avatar, locale, cfg.engine);
      nodes.push({
        nodeId: n.id,
        stage: n.stage,
        kind: n.kind,
        prompt: n.prompt,
        script,
        isIntro: n.id === def.meta.startNodeId,
        // The style rules are for English; translations are checked by a native speaker
        lint: locale === "en" ? lintScript(script, { isIntro: n.id === def.meta.startNodeId }) : [],
        estimate: estimateClip(script, cfg.usdPerSecond),
        upToDate: !!current && current.scriptHash === hash,
        clip: clipSummary(current),
        history: all.length,
      });
    }
    return { ...base, locale, locales: CARE_LOCALES, version: { id: version._id, version: version.version, status: version.status, valid: true }, nodes };
  },
});

/** Edits what Joy says for one question (drafts only). Returns the linter's view of it. */
export const adminSaveScript = mutation({
  args: { versionId: v.id("pathwayVersions"), nodeId: v.string(), script: v.string() },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careClips:adminSaveScript")).user;
    const version = await ctx.db.get(args.versionId);
    if (!version) throw new ConvexError("Version not found.");
    if (version.status === "published" || version.status === "retired") throw new ConvexError("Published versions are frozen. Make a new version to change a script.");
    const def = definitionOf(version);
    const script = args.script.trim().replace(/\s+/g, " ");
    if (!script || script.length > 400) throw new ConvexError("Write the script (400 characters at most).");
    const node = def.nodes.find((n) => n.id === args.nodeId);
    if (!node) throw new ConvexError("That question isn't in this pathway.");
    const definition = { ...def, nodes: def.nodes.map((n) => (n.id === args.nodeId ? { ...n, script } : n)) };
    await ctx.db.patch(version._id, { definition });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "clip_script_saved", entity: "pathwayVersion", entityId: version._id, metadata: { nodeId: args.nodeId } }, Date.now());
    return lintScript(script, { isIntro: args.nodeId === def.meta.startNodeId });
  },
});

/**
 * Records Joy's avatar (provenance is required before any clip is made). When the chosen look
 * changes (lib/care/clips/vendors.ts JOY_LOOK), the old record is retired and the new one recorded;
 * clips made with the old look stop matching and are made again.
 */
async function registerJoyAvatar(ctx: MutationCtx, adminId: Id<"users"> | undefined) {
  const existing = await activeAvatar(ctx);
  if (existing && existing.providerAvatarId === JOY_LOOK.lookId) return { avatarId: existing._id, created: false };
  if (existing) await ctx.db.patch(existing._id, { active: false });
  const avatarId = await ctx.db.insert("avatars", {
    provider: JOY_LOOK.provider,
    providerAvatarId: JOY_LOOK.lookId,
    voiceProvider: "elevenlabs",
    voiceId: JOY_VOICE.id,
    personaName: "Joy",
    provenance: JOY_LOOK.provenance,
    disclosureText: AI_DISCLOSURE_LINE,
    sourceNotes: `HeyGen studio avatar "${JOY_LOOK.name}": a real presenter who licensed her likeness to HeyGen (HeyGen's standard commercial licence for API users), in nurse scrubs, chosen by the owner on 18 Dec 2026. The intro says Joy is an AI guide, not a clinician. Voice: ElevenLabs Adeola "Warm, Engaging and Soft" (English); YarnGPT for Yoruba, Pidgin, Igbo and Hausa.`,
    active: true,
    createdAt: Date.now(),
    createdBy: adminId,
  });
  await logCareAudit(ctx, { actorUserId: adminId, actorKind: adminId ? "admin" : "system", action: "avatar_registered", entity: "avatar", entityId: avatarId }, Date.now());
  return { avatarId, created: true };
}

export const adminRegisterJoyAvatar = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = (await requireAdmin(ctx, "careClips:adminRegisterJoyAvatar")).user;
    return registerJoyAvatar(ctx, admin._id);
  },
});

/** The same, from the CLI (npx convex run careClips:registerJoyAvatarInternal). */
export const registerJoyAvatarInternal = internalMutation({
  args: {},
  handler: async (ctx) => registerJoyAvatar(ctx, undefined),
});

/**
 * Makes the missing clips (or the chosen ones). Reuses identical clips, skips scripts the linter
 * refuses, checks the monthly budget, and needs the estimate confirmed above $5.
 */
export const adminGenerate = mutation({
  args: { versionId: v.id("pathwayVersions"), nodeIds: v.optional(v.array(v.string())), confirmUsd: v.optional(v.number()), locale: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careClips:adminGenerate")).user;
    const cfg = clipConfig();
    const now = Date.now();
    const version = await ctx.db.get(args.versionId);
    if (!version) throw new ConvexError("Version not found.");
    const def = definitionOf(version);
    const locale = args.locale && LOCALE_CODES.includes(args.locale) ? args.locale : def.meta.defaultLocale;
    const avatar = await activeAvatar(ctx);
    if (!avatar) throw new ConvexError("Record Joy's avatar first (Clip Studio › Avatar): clips can't be made without its provenance.");
    const targets = def.nodes.filter((n) => scriptFor(def.meta.id, locale, n.id, n.script) && (!args.nodeIds || args.nodeIds.includes(n.id)));

    const skipped: { nodeId: string; reason: string }[] = [];
    const toMake: { nodeId: string; script: string; hash: string; previous: Doc<"clips"> | null }[] = [];
    let reused = 0;
    for (const n of targets) {
      const script = scriptFor(def.meta.id, locale, n.id, n.script)!.trim();
      if (locale === "en" && hasLintErrors(lintScript(script, { isIntro: n.id === def.meta.startNodeId }))) {
        skipped.push({ nodeId: n.id, reason: "The script needs fixing first." });
        continue;
      }
      const hash = await hashFor(script, avatar, locale, cfg.engine);
      const { current } = await currentClip(ctx, version._id, n.id, locale);
      if (current && current.scriptHash === hash && ["generating", "ready", "approved"].includes(current.status)) continue;
      // A real clip is only reused for real clips, a stand-in only for stand-ins
      const wantPlaceholder = cfg.provider === "mock";
      const twin = (await ctx.db.query("clips").withIndex("by_script_hash", (q) => q.eq("scriptHash", hash)).collect()).find(
        (c) => (c.status === "ready" || c.status === "approved") && !!c.playbackUrl && !!c.isPlaceholder === wantPlaceholder
      );
      if (twin) {
        if (current && current.status !== "superseded") await ctx.db.patch(current._id, { status: "superseded", updatedAt: now });
        const { _id, _creationTime, ...copy } = twin;
        await ctx.db.insert("clips", { ...copy, pathwayVersionId: version._id, nodeId: n.id, reusedFromClipId: _id, costUsd: 0, requestedBy: admin._id, createdAt: now, updatedAt: now });
        reused++;
        continue;
      }
      toMake.push({ nodeId: n.id, script, hash, previous: current });
    }

    const estimateUsd = Math.round(toMake.reduce((s, m) => s + (cfg.provider === "mock" ? 0 : estimateClip(m.script, cfg.usdPerSecond).usd), 0) * 100) / 100;
    if (estimateUsd > 0) {
      const spent = await monthSpendUsd(ctx, now);
      if (spent + estimateUsd > cfg.capUsd) {
        throw new ConvexError(`That would go over this month's video budget: $${spent.toFixed(2)} spent, about $${estimateUsd.toFixed(2)} more, cap $${cfg.capUsd.toFixed(2)}.`);
      }
      if (estimateUsd > CONFIRM_OVER_USD && (args.confirmUsd ?? 0) < estimateUsd) {
        throw new ConvexError(`This batch costs about $${estimateUsd.toFixed(2)}. Confirm the estimate to go ahead.`);
      }
    }

    const queued: Id<"clips">[] = [];
    for (const [i, m] of toMake.entries()) {
      if (m.previous && m.previous.status !== "superseded") await ctx.db.patch(m.previous._id, { status: "superseded", updatedAt: now });
      const clipId = await ctx.db.insert("clips", {
        pathwayVersionId: version._id,
        nodeId: m.nodeId,
        locale,
        scriptText: m.script,
        scriptHash: m.hash,
        status: "generating",
        stage: "voice",
        provider: cfg.provider,
        engine: cfg.engine,
        host: cfg.host,
        avatarId: avatar._id,
        voiceId: voiceFor(avatar, locale),
        aspect: ASPECT,
        attempts: 0,
        // A watchdog: if the voice step dies silently, the poller picks it up again
        nextCheckAt: now + 10 * MINUTE,
        requestedBy: admin._id,
        createdAt: now,
        updatedAt: now,
      });
      if (cfg.provider !== "mock") {
        await ctx.db.insert("careCostLedger", { provider: cfg.provider, kind: "estimate", amountUsd: estimateClip(m.script, cfg.usdPerSecond).usd, clipId, ref: m.nodeId, at: now });
      }
      await ctx.scheduler.runAfter(i * 1500, processClipRef, { clipId });
      queued.push(clipId);
    }
    await logCareAudit(
      ctx,
      { actorUserId: admin._id, actorKind: "admin", action: "clips_generate", entity: "pathwayVersion", entityId: version._id, metadata: { queued: queued.length, reused, estimateUsd, provider: cfg.provider } },
      now
    );
    return { queued: queued.length, reused, skipped, estimateUsd };
  },
});

/** Approve: every A5 check ticked, by a named reviewer. */
export const adminApproveClip = mutation({
  args: { clipId: v.id("clips"), reviewerName: v.string(), checks: v.array(v.string()) },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careClips:adminApproveClip")).user;
    const clip = await ctx.db.get(args.clipId);
    if (!clip) throw new ConvexError("Clip not found.");
    if (clip.status !== "ready") throw new ConvexError("Only a finished clip that hasn't been reviewed can be approved.");
    if (clip.isPlaceholder) throw new ConvexError("A placeholder clip can't be approved: make the real clip first.");
    if (!args.reviewerName.trim()) throw new ConvexError("Write the reviewer's name.");
    if (!allChecksTicked(args.checks)) throw new ConvexError("Tick every check before approving.");
    const now = Date.now();
    await ctx.db.patch(clip._id, { status: "approved", reviewerName: args.reviewerName.trim(), qaChecks: args.checks, approvedBy: admin._id, approvedAt: now, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "clip_approved", entity: "clip", entityId: clip._id, metadata: { nodeId: clip.nodeId, reviewer: args.reviewerName.trim() } }, now);
    return { ok: true };
  },
});

export const adminRejectClip = mutation({
  args: { clipId: v.id("clips"), reason: v.string() },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careClips:adminRejectClip")).user;
    const clip = await ctx.db.get(args.clipId);
    if (!clip) throw new ConvexError("Clip not found.");
    if (clip.status !== "ready" && clip.status !== "approved") throw new ConvexError("Only a finished clip can be rejected.");
    const reason = args.reason.trim().slice(0, 300);
    if (!reason) throw new ConvexError("Say why it's rejected (wrong words, lip-sync, pronunciation, clinical wording, framing…).");
    const now = Date.now();
    await ctx.db.patch(clip._id, { status: "rejected", rejectReason: reason, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "clip_rejected", entity: "clip", entityId: clip._id, metadata: { nodeId: clip.nodeId } }, now);
    return { ok: true };
  },
});

/** A new take of a failed or rejected clip (same script: a fresh render can fix lip-sync). */
export const adminRetakeClip = mutation({
  args: { clipId: v.id("clips") },
  handler: async (ctx, args) => {
    const admin = (await requireAdmin(ctx, "careClips:adminRetakeClip")).user;
    const cfg = clipConfig();
    const clip = await ctx.db.get(args.clipId);
    if (!clip) throw new ConvexError("Clip not found.");
    if (clip.status !== "failed" && clip.status !== "rejected") throw new ConvexError("Only a failed or rejected clip can be made again.");
    const now = Date.now();
    // Rendered and paid for, but not hosted (e.g. the video host was full): carry on from there, free
    if (clip.status === "failed" && clip.provider === "heygen" && clip.costUsd !== undefined && clip.providerJobId && !clip.playbackUrl) {
      await ctx.db.patch(clip._id, { status: "generating", stage: clip.hostId || clip.streamUid ? "host" : "render", attempts: 0, error: undefined, nextCheckAt: now, updatedAt: now });
      await ctx.scheduler.runAfter(0, pollClipRef, { clipId: clip._id });
      await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "clip_resume", entity: "clip", entityId: clip._id }, now);
      return { clipId: clip._id, resumed: true };
    }
    const est = cfg.provider === "mock" ? 0 : estimateClip(clip.scriptText, cfg.usdPerSecond).usd;
    if (est && (await monthSpendUsd(ctx, now)) + est > cfg.capUsd) throw new ConvexError("That would go over this month's video budget.");
    await ctx.db.patch(clip._id, { status: "superseded", updatedAt: now });
    const { _id, _creationTime, ...rest } = clip;
    const clipId = await ctx.db.insert("clips", {
      ...rest,
      status: "generating",
      stage: "voice",
      provider: cfg.provider,
      engine: cfg.engine,
      host: cfg.host,
      hostId: undefined,
      providerJobId: undefined,
      streamUid: undefined,
      playbackUrl: undefined,
      thumbnailUrl: undefined,
      cues: undefined,
      speech: undefined,
      error: undefined,
      rejectReason: undefined,
      reviewerName: undefined,
      approvedBy: undefined,
      approvedAt: undefined,
      qaChecks: undefined,
      costUsd: undefined,
      captionsReady: undefined,
      isPlaceholder: undefined,
      reusedFromClipId: undefined,
      attempts: 0,
      nextCheckAt: now + 10 * MINUTE,
      requestedBy: admin._id,
      createdAt: now,
      updatedAt: now,
    });
    if (est) await ctx.db.insert("careCostLedger", { provider: cfg.provider, kind: "estimate", amountUsd: est, clipId, ref: clip.nodeId, at: now });
    await ctx.scheduler.runAfter(0, processClipRef, { clipId });
    await logCareAudit(ctx, { actorUserId: admin._id, actorKind: "admin", action: "clip_retake", entity: "clip", entityId: clipId, metadata: { from: clip._id } }, now);
    return { clipId, resumed: false };
  },
});

// ── The pipeline's steps (called by careClipsNode.ts) ───────────────────────────────────────────

export const getClipForWork = internalQuery({
  args: { clipId: v.id("clips") },
  handler: async (ctx, { clipId }) => {
    const clip = await ctx.db.get(clipId);
    if (!clip) return null;
    const avatar = await ctx.db.get(clip.avatarId);
    return { clip, lookId: avatar?.providerAvatarId ?? JOY_LOOK.lookId };
  },
});

/** Clips whose next check is due (the poller's work list). */
export const dueClips = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const rows = await ctx.db
      .query("clips")
      .withIndex("by_status_next", (q) => q.eq("status", "generating").lte("nextCheckAt", now))
      .take(10);
    return rows.map((c) => c._id);
  },
});

export const clipByProviderJob = internalQuery({
  args: { provider: v.string(), jobId: v.string() },
  handler: async (ctx, a) => (await ctx.db.query("clips").withIndex("by_provider_job", (q) => q.eq("provider", a.provider).eq("providerJobId", a.jobId)).first())?._id ?? null,
});

export const clipByStreamUid = internalQuery({
  args: { uid: v.string() },
  handler: async (ctx, a) => (await ctx.db.query("clips").withIndex("by_stream_uid", (q) => q.eq("streamUid", a.uid)).first())?._id ?? null,
});

const cueV = v.object({ s: v.number(), e: v.number(), t: v.string() });
const speechV = v.object({ match: v.number(), missed: v.array(v.string()), extra: v.array(v.string()), ok: v.boolean(), heard: v.string() });

/** Voice done, render started. */
export const markRendering = internalMutation({
  args: { clipId: v.id("clips"), providerJobId: v.string(), cues: v.array(cueV), speech: v.optional(speechV), audioSeconds: v.number() },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating" || clip.stage !== "voice") return false;
    const now = Date.now();
    await ctx.db.patch(a.clipId, { stage: "render", providerJobId: a.providerJobId, cues: a.cues, speech: a.speech, durationSec: a.audioSeconds, nextCheckAt: now + 90_000, updatedAt: now });
    return true;
  },
});

/** The render is done (and paid for): record its cost once, before the host copies it in. */
export const markRenderDone = internalMutation({
  args: { clipId: v.id("clips"), renderSeconds: v.optional(v.number()) },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating" || clip.stage !== "render" || clip.costUsd !== undefined) return false;
    const now = Date.now();
    const seconds = a.renderSeconds ?? clip.durationSec ?? 0;
    const costUsd = Math.round(seconds * clipConfig().usdPerSecond * 100) / 100;
    await ctx.db.patch(a.clipId, { costUsd, durationSec: seconds || clip.durationSec, updatedAt: now });
    await ctx.db.insert("careCostLedger", { provider: clip.provider, kind: "actual", amountUsd: costUsd, clipId: a.clipId, ref: clip.providerJobId, at: now });
    return true;
  },
});

/** The host is taking the video in (Cloudinary: building the adaptive version; Stream: copying). */
export const markHosting = internalMutation({
  args: { clipId: v.id("clips"), hostId: v.string() },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating" || clip.stage !== "render") return false;
    const now = Date.now();
    const host = clip.host ?? "stream";
    await ctx.db.patch(a.clipId, { stage: "host", host, hostId: a.hostId, streamUid: host === "stream" ? a.hostId : clip.streamUid, nextCheckAt: now + 20_000, updatedAt: now });
    return true;
  },
});

/** Ready to watch and review. */
export const markReady = internalMutation({
  args: {
    clipId: v.id("clips"),
    playbackUrl: v.string(),
    thumbnailUrl: v.optional(v.string()),
    durationSec: v.optional(v.number()),
    captionsReady: v.optional(v.boolean()),
    isPlaceholder: v.optional(v.boolean()),
    cues: v.optional(v.array(cueV)),
  },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating") return false;
    const now = Date.now();
    await ctx.db.patch(a.clipId, {
      status: "ready",
      stage: undefined,
      playbackUrl: a.playbackUrl,
      thumbnailUrl: a.thumbnailUrl,
      durationSec: a.durationSec ?? clip.durationSec,
      captionsReady: a.captionsReady,
      isPlaceholder: a.isPlaceholder,
      cues: a.cues ?? clip.cues,
      nextCheckAt: undefined,
      error: undefined,
      updatedAt: now,
    });
    return true;
  },
});

/** Not finished yet: look again later. */
export const markWaiting = internalMutation({
  args: { clipId: v.id("clips"), inMs: v.number() },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating") return;
    await ctx.db.patch(a.clipId, { nextCheckAt: Date.now() + Math.max(10_000, a.inMs), updatedAt: Date.now() });
  },
});

/**
 * Something went wrong. A passing problem (a timeout, a busy service) is tried again later, with
 * longer waits each time; after five tries, or a problem that won't pass, the clip is failed.
 */
export const markProblem = internalMutation({
  args: { clipId: v.id("clips"), error: v.string(), retryable: v.boolean() },
  handler: async (ctx, a) => {
    const clip = await ctx.db.get(a.clipId);
    if (!clip || clip.status !== "generating") return { failed: false };
    const now = Date.now();
    const attempts = (clip.attempts ?? 0) + 1;
    const error = a.error.slice(0, 300);
    if (!a.retryable || attempts >= MAX_ATTEMPTS) {
      await ctx.db.patch(a.clipId, { status: "failed", stage: undefined, error, attempts, nextCheckAt: undefined, updatedAt: now });
      return { failed: true };
    }
    await ctx.db.patch(a.clipId, { error, attempts, nextCheckAt: now + 2 ** attempts * MINUTE, updatedAt: now });
    return { failed: false };
  },
});
