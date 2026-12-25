"use node";
/**
 * Makes Joy's clips (Rehabify Care, build prompt P8). State lives in convex/careClips.ts.
 *
 *  processClip  voice: ElevenLabs speaks the script in Adeola's voice (with word timings → captions);
 *               speech-to-text checks it said exactly the script (one more take if not); the audio
 *               goes to HeyGen, which starts the lip-sync render (Khady, 9:16, cover, 1080p).
 *  pollClip     render: when HeyGen is done, its cost is recorded and Cloudflare Stream copies the
 *               video in (HeyGen hosts only); host: when Stream is ready, captions are added and
 *               the clip is ready for review.
 *  pollDue      every two minutes: checks clips whose next look is due (webhooks only speed this up).
 *
 * VIDEO_PROVIDER=mock (the default) makes stand-in clips with no outside calls: development only.
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, type ActionCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import {
  cloudinaryReady,
  cloudinaryUpload,
  cloudinaryUrls,
  DEFAULT_HEYGEN_ENGINE,
  elevenSpeak,
  elevenTranscribe,
  heygenCreateVideo,
  heygenGetVideo,
  heygenUploadAudio,
  JOY_VOICE,
  streamCopy,
  streamGet,
  streamUploadCaptions,
  streamUrls,
  usdPerSecondFor,
  VendorError,
  yarnSpeak,
} from "../lib/care/clips/vendors";
import { mp3Seconds } from "../lib/care/clips/audio";
import { cuesFromWords, timeScriptWords, toWebVtt, wordsFromAlignment, type Cue } from "../lib/care/clips/captions";
import { checkSpeech, type SpeechCheck } from "../lib/care/clips/speechCheck";
import { textForSpeech } from "../lib/care/clips/pronunciation";
import { recordAi, type AiTrack } from "./helpers/aiMeter";

type Any = Record<string, unknown>;
const q = <A extends Any, R>(name: string) => makeFunctionReference<"query", A, R>(`careClips:${name}`);
const m = <A extends Any, R>(name: string) => makeFunctionReference<"mutation", A, R>(`careClips:${name}`);

type ClipRow = {
  _id: Id<"clips">;
  status: string;
  stage?: "voice" | "render" | "host";
  provider: string;
  engine?: string;
  nodeId: string;
  scriptText: string;
  providerJobId?: string;
  streamUid?: string;
  host?: string;
  hostId?: string;
  durationSec?: number;
  costUsd?: number;
  cues?: Cue[];
  locale: string;
  voiceId?: string;
  requestedBy?: Id<"users">;
};
const refs = {
  work: q<{ clipId: Id<"clips"> }, { clip: ClipRow; lookId: string } | null>("getClipForWork"),
  due: q<{ now: number }, Id<"clips">[]>("dueClips"),
  byJob: q<{ provider: string; jobId: string }, Id<"clips"> | null>("clipByProviderJob"),
  byUid: q<{ uid: string }, Id<"clips"> | null>("clipByStreamUid"),
  rendering: m<{ clipId: Id<"clips">; providerJobId: string; cues: Cue[]; speech?: SpeechCheck & { heard: string }; audioSeconds: number }, boolean>("markRendering"),
  renderDone: m<{ clipId: Id<"clips">; renderSeconds?: number }, boolean>("markRenderDone"),
  hosting: m<{ clipId: Id<"clips">; hostId: string }, boolean>("markHosting"),
  ready: m<{ clipId: Id<"clips">; playbackUrl: string; thumbnailUrl?: string; durationSec?: number; captionsReady?: boolean; isPlaceholder?: boolean; cues?: Cue[] }, boolean>("markReady"),
  waiting: m<{ clipId: Id<"clips">; inMs: number }, null>("markWaiting"),
  problem: m<{ clipId: Id<"clips">; error: string; retryable: boolean }, { failed: boolean }>("markProblem"),
};
const processClipRef = makeFunctionReference<"action", { clipId: Id<"clips"> }, null>("careClipsNode:processClip");

/** A public test stream for stand-in clips (development only), unless one is configured. */
const MOCK_HLS = "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8";

function env(name: string): string {
  const value = process.env[name]?.trim();
  const vendor = name.startsWith("ELEVEN") ? "elevenlabs" : name.startsWith("HEYGEN") ? "heygen" : name.startsWith("YARN") ? "yarngpt" : "stream";
  if (!value) throw new VendorError(vendor, `${name} isn't set on this deployment.`, false);
  return value;
}

/** For Admin › AI usage: clips count for whoever asked for them. */
const clipTrack = (ctx: ActionCtx, clip: ClipRow): AiTrack => ({ ctx, feature: "care_clips", userId: clip.requestedBy });
/** YarnGPT and ElevenLabs answer 402 when the account has no credit left. */
const outOfCredit = (e: unknown) => e instanceof VendorError && /failed \(402\)|quota_exceeded/.test(e.message);

async function reportProblem(ctx: ActionCtx, clipId: Id<"clips">, e: unknown) {
  const retryable = e instanceof VendorError ? e.retryable : true;
  const message = e instanceof Error ? e.message : "Something went wrong.";
  // Never log keys or URLs with signatures; vendor messages are already trimmed
  console.error("care clip problem", clipId, message.slice(0, 200));
  await ctx.runMutation(refs.problem, { clipId, error: message, retryable });
}

/** Even timings for stand-in clips (no voice to time them from). */
function evenCues(script: string): Cue[] {
  return cuesFromWords(timeScriptWords(script, [], Math.max(3, script.split(/\s+/).length / 2.1)));
}

// ── Voice ───────────────────────────────────────────────────────────────────────────────────────

export const processClip = internalAction({
  args: { clipId: v.id("clips") },
  handler: async (ctx, { clipId }) => {
    const work = await ctx.runQuery(refs.work, { clipId });
    if (!work || work.clip.status !== "generating" || work.clip.stage !== "voice") return null;
    const { clip, lookId } = work;

    if (clip.provider === "mock") {
      await ctx.runMutation(refs.ready, {
        clipId,
        playbackUrl: process.env.CARE_PLACEHOLDER_PLAYBACK_URL?.startsWith("https://") ? process.env.CARE_PLACEHOLDER_PLAYBACK_URL : MOCK_HLS,
        isPlaceholder: true,
        cues: evenCues(clip.scriptText),
      });
      return null;
    }

    // Pidgin, Yorùbá, Igbo and Hausa: YarnGPT's voice (no word timings, so captions are spread
    // over the audio's length, and there's no word-for-word check: a native speaker reviews the clip)
    if (clip.locale !== "en") {
      try {
        const heygenKey = env("HEYGEN_API_KEY");
        const voice = clip.voiceId?.startsWith("yarngpt:") ? clip.voiceId.slice(8) : process.env.YARNGPT_VOICE?.trim() || undefined;
        const mp3 = await yarnSpeak(fetch, env("YARNGPT_API_KEY"), clip.scriptText, { idempotencyKey: `rh-care-${clipId}`, voice }).catch(async (e) => {
          await recordAi(clipTrack(ctx, clip), { provider: "yarngpt", model: "yarngpt", kind: "speak", failed: true, outOfCredit: outOfCredit(e) });
          throw e;
        });
        await recordAi(clipTrack(ctx, clip), { provider: "yarngpt", model: "yarngpt", kind: "speak", characters: clip.scriptText.length });
        const seconds = mp3Seconds(mp3) ?? Math.max(3, clip.scriptText.split(/\s+/).length / 2.1);
        const cues = cuesFromWords(timeScriptWords(clip.scriptText, [], seconds));
        const assetId = await heygenUploadAudio(fetch, heygenKey, mp3);
        const jobId = await heygenCreateVideo(fetch, heygenKey, {
          lookId,
          audioAssetId: assetId,
          engine: clip.engine ?? DEFAULT_HEYGEN_ENGINE,
          title: `Rehabify Care · ${clip.nodeId} · ${clip.locale}`,
          idempotencyKey: `rh-care-${clipId}-${assetId}`,
          callbackId: clipId,
        });
        await ctx.runMutation(refs.rendering, { clipId, providerJobId: jobId, cues, audioSeconds: seconds });
      } catch (e) {
        await reportProblem(ctx, clipId, e);
      }
      return null;
    }

    try {
      const elevenKey = env("ELEVENLABS_API_KEY");
      const heygenKey = env("HEYGEN_API_KEY");
      // Up to two takes: a second take fixes most dropped or slurred words
      let best: { take: Awaited<ReturnType<typeof elevenSpeak>>; check?: SpeechCheck & { heard: string } } | null = null;
      for (let take = 0; take < 2; take++) {
        const spoken = textForSpeech(clip.scriptText);
        const audio = await elevenSpeak(fetch, elevenKey, spoken).catch(async (e) => {
          await recordAi(clipTrack(ctx, clip), { provider: "elevenlabs", model: JOY_VOICE.model, kind: "speak", failed: true, outOfCredit: outOfCredit(e) });
          throw e;
        });
        await recordAi(clipTrack(ctx, clip), { provider: "elevenlabs", model: JOY_VOICE.model, kind: "speak", characters: spoken.length });
        let check: (SpeechCheck & { heard: string }) | undefined;
        try {
          const heard = await elevenTranscribe(fetch, elevenKey, audio.mp3);
          await recordAi(clipTrack(ctx, clip), { provider: "elevenlabs", model: "scribe_v1", kind: "listen", seconds: audio.seconds });
          check = { ...checkSpeech(clip.scriptText, heard), heard: heard.slice(0, 500) };
        } catch {
          check = undefined; // the check is a help, not a gate, when the transcriber is down
        }
        if (!best || (check && (!best.check || check.match > best.check.match))) best = { take: audio, check };
        if (!check || check.ok) break;
      }
      if (!best) throw new VendorError("elevenlabs", "No audio was made.", true);
      if (best.check && !best.check.ok) {
        // Don't pay for a video of the wrong words
        throw new VendorError(
          "elevenlabs",
          `The voice didn't say the script exactly (${Math.round(best.check.match * 100)}% matched; missed: ${best.check.missed.slice(0, 5).join(", ") || "none"}). Reword it or add the word to the pronunciation list, then make it again.`,
          false
        );
      }
      const words = wordsFromAlignment(best.take.alignment);
      const cues = cuesFromWords(timeScriptWords(clip.scriptText, words, best.take.seconds));
      const assetId = await heygenUploadAudio(fetch, heygenKey, best.take.mp3);
      const jobId = await heygenCreateVideo(fetch, heygenKey, {
        lookId,
        audioAssetId: assetId,
        engine: clip.engine ?? DEFAULT_HEYGEN_ENGINE,
        title: `Rehabify Care · ${clip.nodeId}`,
        idempotencyKey: `rh-care-${clipId}-${assetId}`,
        callbackId: clipId,
      });
      await ctx.runMutation(refs.rendering, { clipId, providerJobId: jobId, cues, speech: best.check, audioSeconds: best.take.seconds });
    } catch (e) {
      await reportProblem(ctx, clipId, e);
    }
    return null;
  },
});

// ── Render and host ─────────────────────────────────────────────────────────────────────────────

async function advance(ctx: ActionCtx, clipId: Id<"clips">) {
  const work = await ctx.runQuery(refs.work, { clipId });
  if (!work || work.clip.status !== "generating") return;
  const { clip } = work;
  try {
    if (clip.stage === "voice") {
      // The voice step never reported back (the action died): count it as a try and run it again
      const r = await ctx.runMutation(refs.problem, { clipId, error: "The voice step didn't finish; trying again.", retryable: true });
      if (!r.failed) await ctx.scheduler.runAfter(0, processClipRef, { clipId });
      return;
    }
    if (clip.provider === "mock") return;
    const heygenKey = env("HEYGEN_API_KEY");
    const host = clip.host ?? "stream";
    const cloudinary = () => ({ cloud: env("CLOUDINARY_CLOUD_NAME"), apiKey: env("CLOUDINARY_API_KEY"), apiSecret: env("CLOUDINARY_API_SECRET") });

    if (clip.stage === "render") {
      if (!clip.providerJobId) throw new VendorError("heygen", "The render was never started.", false);
      const st = await heygenGetVideo(fetch, heygenKey, clip.providerJobId);
      if (st.state === "working") return void (await ctx.runMutation(refs.waiting, { clipId, inMs: 60_000 }));
      if (st.state === "failed") throw new VendorError("heygen", st.error ?? "HeyGen couldn't render this clip.", false);
      // True the first time only, so a repeated check never counts the video twice
      if (await ctx.runMutation(refs.renderDone, { clipId, renderSeconds: st.durationSec })) {
        const seconds = st.durationSec ?? clip.durationSec ?? 0;
        const engine = clip.engine ?? DEFAULT_HEYGEN_ENGINE;
        await recordAi(clipTrack(ctx, clip), { provider: "heygen", model: engine, kind: "video", seconds, costUsd: seconds * usdPerSecondFor(engine) });
      }
      if (host === "cloudinary") {
        const hostId = await cloudinaryUpload(fetch, cloudinary(), st.videoUrl!, `rehabify-care/clips/${clipId}`, Math.floor(Date.now() / 1000));
        await ctx.runMutation(refs.hosting, { clipId, hostId });
        return;
      }
      const origins = (process.env.CLOUDFLARE_STREAM_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const uid = await streamCopy(fetch, env("CLOUDFLARE_STREAM_API_TOKEN"), env("CLOUDFLARE_ACCOUNT_ID"), st.videoUrl!, `rehabify-care-${clip.nodeId}-${clipId}`, origins);
      await ctx.runMutation(refs.hosting, { clipId, hostId: uid });
      return;
    }

    if (clip.stage === "host" && host === "cloudinary") {
      if (!clip.hostId) throw new VendorError("stream", "The video was never sent to Cloudinary.", false);
      const cloud = env("CLOUDINARY_CLOUD_NAME");
      if (!(await cloudinaryReady(fetch, cloud, clip.hostId))) return void (await ctx.runMutation(refs.waiting, { clipId, inMs: 20_000 }));
      // Captions: the player shows our own timed captions (clip.cues), so no separate track here
      const urls = cloudinaryUrls(cloud, clip.hostId);
      await ctx.runMutation(refs.ready, { clipId, playbackUrl: urls.playbackUrl, thumbnailUrl: urls.thumbnailUrl, captionsReady: false });
      return;
    }

    if (clip.stage === "host") {
      if (!clip.streamUid) throw new VendorError("stream", "The video was never copied in.", false);
      const token = env("CLOUDFLARE_STREAM_API_TOKEN");
      const account = env("CLOUDFLARE_ACCOUNT_ID");
      const st = await streamGet(fetch, token, account, clip.streamUid);
      if (st.state === "working") return void (await ctx.runMutation(refs.waiting, { clipId, inMs: 20_000 }));
      if (st.state === "failed") throw new VendorError("stream", st.error ?? "Cloudflare couldn't process the video.", false);
      let captionsReady = false;
      if (clip.cues?.length) {
        try {
          await streamUploadCaptions(fetch, token, account, clip.streamUid, clip.locale || "en", toWebVtt(clip.cues));
          captionsReady = true;
        } catch {
          captionsReady = false; // the player shows our own timed captions either way
        }
      }
      const urls = streamUrls(env("CLOUDFLARE_STREAM_CUSTOMER_DOMAIN"), clip.streamUid);
      await ctx.runMutation(refs.ready, { clipId, playbackUrl: urls.playbackUrl, thumbnailUrl: urls.thumbnailUrl, durationSec: st.durationSec, captionsReady });
    }
  } catch (e) {
    await reportProblem(ctx, clipId, e);
  }
}

export const pollClip = internalAction({
  args: { clipId: v.id("clips") },
  handler: async (ctx, { clipId }) => {
    await advance(ctx, clipId);
    return null;
  },
});

/** Every two minutes: the clips whose next look is due. */
export const pollDue = internalAction({
  args: {},
  handler: async (ctx) => {
    const ids = await ctx.runQuery(refs.due, { now: Date.now() });
    for (const id of ids) await advance(ctx, id);
    return null;
  },
});

/** From a webhook: look at this clip now. */
export const pokeByJob = internalAction({
  args: { provider: v.string(), jobId: v.optional(v.string()), streamUid: v.optional(v.string()), clipId: v.optional(v.string()) },
  handler: async (ctx, a) => {
    let id: Id<"clips"> | null = null;
    if (a.streamUid) id = await ctx.runQuery(refs.byUid, { uid: a.streamUid });
    else if (a.jobId) id = await ctx.runQuery(refs.byJob, { provider: a.provider, jobId: a.jobId });
    if (id) await advance(ctx, id);
    return null;
  },
});
