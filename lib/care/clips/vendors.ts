/**
 * The three services that make Joy's clips (build prompt P8), behind small functions so the
 * pipeline (convex/careClipsNode.ts) stays readable and tests can pass recorded responses:
 *
 *   approved script → ElevenLabs (Adeola's voice + word timings) → HeyGen (Khady lip-syncs the audio,
 *   9:16, "cover") → the video host: Cloudinary (free plan, adaptive HLS; owner, 18 Dec 2026) or
 *   Cloudflare Stream (needs bought storage) — VIDEO_HOST picks; each clip finishes on the host it started on
 *
 * Only generic, approved script text and its audio ever reach these services (invariant 5).
 * `fetch` is passed in; keys are passed in and never logged. Docs read 18 Dec 2026 (HeyGen v3 only:
 * v1/v2 were retired on 31 Oct 2026).
 */
import type { Alignment } from "./captions";

export type Fetch = typeof fetch;

/** Joy's voice (owner, 12 Nov 2026): ElevenLabs Adeola "Warm, Engaging and Soft". Never t2zuPB… */
export const JOY_VOICE = {
  id: "tMe86XfyOYDzkWDEk6AQ",
  model: "eleven_multilingual_v2",
  settings: { stability: 0.5, similarity_boost: 0.75, speed: 1.0 },
} as const;

/**
 * Joy's look (owner, 18 Dec 2026, chosen from eight real presenters): HeyGen studio avatar "Judy",
 * look "Nurse Front": a real, dark-skinned Black presenter in blue nurse scrubs who licensed her
 * likeness to HeyGen. The owner chose scrubs over a suit, so Joy now looks like a nurse; the intro
 * still says, word for word, that she's an AI guide and not a physiotherapist or a doctor.
 * The look only renders on Avatar III. (Replaced the AI photo avatar "Khady", which the owner felt
 * didn't look Nigerian or suit a medical setting.)
 */
export const JOY_LOOK = { provider: "heygen", lookId: "Judy_Nurse_Front_public", name: "Judy · Nurse Front", engine: "avatar_iii", provenance: "real_person_with_consent" } as const;

export const DEFAULT_HEYGEN_ENGINE = JOY_LOOK.engine;
/** Measured 18 Dec 2026: 15.35 s cost $0.58 on Avatar IV and $0.25 on Avatar III (same at 720p and 1080p). */
export const USD_PER_SECOND_BY_ENGINE: Record<string, number> = { avatar_iii: 0.0165, avatar_iv: 0.038, avatar_v: 0.038, "heygen-avatar-6": 0.038, "heygen-avatar-6-turbo": 0.038 };
export const DEFAULT_USD_PER_SECOND = 0.038;
export const usdPerSecondFor = (engine: string) => USD_PER_SECOND_BY_ENGINE[engine] ?? DEFAULT_USD_PER_SECOND;
/** Adeola speaks about 2.1 words a second (32 words in 15.4 s). */
export const WORDS_PER_SECOND = 2.1;

export class VendorError extends Error {
  constructor(
    public vendor: "elevenlabs" | "heygen" | "stream" | "yarngpt",
    message: string,
    public retryable: boolean
  ) {
    super(`${vendor}: ${message}`);
  }
}

async function failure(vendor: VendorError["vendor"], res: Response, what: string): Promise<never> {
  const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
  throw new VendorError(vendor, `${what} failed (${res.status}) ${body}`, res.status === 429 || res.status >= 500);
}

// ── ElevenLabs ──────────────────────────────────────────────────────────────────────────────────

/** Speaks the text in Joy's voice; returns the mp3 and character timings (for captions). */
export async function elevenSpeak(f: Fetch, key: string, text: string): Promise<{ mp3: Uint8Array; alignment: Alignment; seconds: number }> {
  const res = await f(`https://api.elevenlabs.io/v1/text-to-speech/${JOY_VOICE.id}/with-timestamps?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ text, model_id: JOY_VOICE.model, voice_settings: JOY_VOICE.settings }),
  });
  if (!res.ok) await failure("elevenlabs", res, "Speech");
  const j = (await res.json()) as { audio_base64?: string; alignment?: Alignment };
  if (!j.audio_base64 || !j.alignment) throw new VendorError("elevenlabs", "Speech came back without audio or timings.", true);
  const mp3 = Uint8Array.from(atob(j.audio_base64), (c) => c.charCodeAt(0));
  const ends = j.alignment.character_end_times_seconds;
  return { mp3, alignment: j.alignment, seconds: ends[ends.length - 1] ?? 0 };
}

/** Transcribes the audio (for the automatic "said exactly the script" check). */
export async function elevenTranscribe(f: Fetch, key: string, mp3: Uint8Array): Promise<string> {
  const form = new FormData();
  form.append("model_id", "scribe_v1");
  form.append("language_code", "en");
  form.append("file", new Blob([mp3 as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" }), "clip.mp3");
  const res = await f("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form });
  if (!res.ok) await failure("elevenlabs", res, "Transcription");
  return String(((await res.json()) as { text?: string }).text ?? "");
}

// ── YarnGPT (Pidgin, Yorùbá, Igbo, Hausa) ──────────────────────────────────────────────────────

/**
 * Joy's voice in Nigerian languages (owner, 18 Dec 2026): YarnGPT "Adaora" (warm, engaging).
 * ElevenLabs stays Joy's English voice. YARNGPT_VOICE can override the voice id (YarnGPT's ids can
 * change; GET /api/v1/voices lists them).
 */
export const YARN_VOICE = { id: "adaora", label: "Adaora (YarnGPT)" } as const;
export const yarnVoiceId = (voice: string = YARN_VOICE.id) => `yarngpt:${voice}`;
const YARN = "https://api.yarngpt.ai/api/v1";

type Sleep = (ms: number) => Promise<void>;
const sleepMs: Sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Speaks the text as written (no translation: our reviewed text is sent) and returns the mp3.
 * First YarnGPT's streaming route (a ticket, then the bytes: two requests, no stored file), then
 * its job route. On 21 Dec 2026 the job route failed every job ("storage rejected the generated
 * audio") while streaming worked.
 */
export async function yarnSpeak(f: Fetch, key: string, text: string, opts: { idempotencyKey: string; voice?: string; sleep?: Sleep }): Promise<Uint8Array> {
  try {
    return await yarnStream(f, key, text, opts.voice);
  } catch (e) {
    if (e instanceof VendorError && !e.retryable && /^yarngpt: Speech failed \((400|401|402|404|422)\)/.test(e.message)) throw e;
    return await yarnJob(f, key, text, opts);
  }
}

async function yarnStream(f: Fetch, key: string, text: string, voice?: string): Promise<Uint8Array> {
  const res = await f(`${YARN}/tts/prepare`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text, voice: voice ?? YARN_VOICE.id, output_format: "mp3" }),
  });
  if (!res.ok) await failure("yarngpt", res, "Speech");
  const j = (await res.json()) as { stream_url?: string };
  if (!j.stream_url?.startsWith("/")) throw new VendorError("yarngpt", "No stream was offered.", true);
  const audio = await f(`https://api.yarngpt.ai${j.stream_url}`, { redirect: "follow" });
  if (!audio.ok) await failure("yarngpt", audio, "Audio stream");
  if (audio.headers.get("x-yarn-partial")) throw new VendorError("yarngpt", "The audio came back incomplete.", true);
  const bytes = new Uint8Array(await audio.arrayBuffer());
  if (bytes.length < 2000) throw new VendorError("yarngpt", "The audio came back empty.", true);
  return bytes;
}

/** YarnGPT's queued job route, polled sparingly; the idempotency key stops a retry paying twice. */
async function yarnJob(f: Fetch, key: string, text: string, opts: { idempotencyKey: string; voice?: string; sleep?: Sleep }): Promise<Uint8Array> {
  const sleep = opts.sleep ?? sleepMs;
  const res = await f(`${YARN}/tts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": opts.idempotencyKey },
    body: JSON.stringify({ text, voice: opts.voice ?? YARN_VOICE.id, output_format: "mp3" }),
  });
  if (!res.ok) await failure("yarngpt", res, "Speech");
  const job = (await res.json()) as { job_id?: string };
  if (!job.job_id) throw new VendorError("yarngpt", "Speech was queued without a job id.", true);
  let wait = 12_000;
  for (let i = 0; i < 16; i++) {
    await sleep(wait);
    wait = Math.min(20_000, wait + 4_000);
    const st = await f(`${YARN}/status/${encodeURIComponent(job.job_id)}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!st.ok) {
      if (st.status === 429 || st.status >= 500) continue;
      await failure("yarngpt", st, "Speech status");
    }
    const j = (await st.json()) as { status?: string; audio_url?: string; user_message?: string };
    if (j.status === "failed") throw new VendorError("yarngpt", j.user_message ?? "YarnGPT couldn't make the audio.", false);
    if (j.status === "completed" && j.audio_url) {
      const audio = await f(j.audio_url);
      if (!audio.ok) await failure("yarngpt", audio, "Audio download");
      return new Uint8Array(await audio.arrayBuffer());
    }
  }
  throw new VendorError("yarngpt", "The audio took too long. It will be tried again.", true);
}

// ── HeyGen (v3) ─────────────────────────────────────────────────────────────────────────────────

const HEYGEN = "https://api.heygen.com";

export async function heygenUploadAudio(f: Fetch, key: string, mp3: Uint8Array): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([mp3 as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" }), "joy.mp3");
  const res = await f(`${HEYGEN}/v3/assets`, { method: "POST", headers: { "X-Api-Key": key }, body: form });
  if (!res.ok) await failure("heygen", res, "Audio upload");
  const j = (await res.json()) as { data?: { asset_id?: string }; asset_id?: string };
  const id = j.data?.asset_id ?? j.asset_id;
  if (!id) throw new VendorError("heygen", "Audio upload returned no asset id.", true);
  return id;
}

/**
 * Starts the lip-sync render: our audio, Joy's look, portrait and filling the frame ("cover", so a
 * landscape look is cropped to her face instead of letterboxed). The idempotency key makes a retry
 * of the same request safe (HeyGen replays it for a day).
 */
export async function heygenCreateVideo(
  f: Fetch,
  key: string,
  opts: { lookId: string; audioAssetId: string; engine: string; title: string; idempotencyKey: string; callbackId: string }
): Promise<string> {
  const res = await f(`${HEYGEN}/v3/videos`, {
    method: "POST",
    headers: { "X-Api-Key": key, "Content-Type": "application/json", "Idempotency-Key": opts.idempotencyKey.slice(0, 255) },
    body: JSON.stringify({
      type: "avatar",
      avatar_id: opts.lookId,
      engine: { type: opts.engine },
      audio_asset_id: opts.audioAssetId,
      aspect_ratio: "9:16",
      fit: "cover",
      resolution: "1080p",
      title: opts.title.slice(0, 120),
      callback_id: opts.callbackId,
    }),
  });
  if (!res.ok) await failure("heygen", res, "Render request");
  const id = ((await res.json()) as { data?: { video_id?: string } }).data?.video_id;
  if (!id) throw new VendorError("heygen", "Render request returned no video id.", true);
  return id;
}

export type RenderStatus = { state: "working" | "done" | "failed"; videoUrl?: string; durationSec?: number; error?: string };

export async function heygenGetVideo(f: Fetch, key: string, videoId: string): Promise<RenderStatus> {
  const res = await f(`${HEYGEN}/v3/videos/${encodeURIComponent(videoId)}`, { headers: { "X-Api-Key": key } });
  if (!res.ok) await failure("heygen", res, "Render status");
  const d = ((await res.json()) as { data?: { status?: string; video_url?: string; duration?: number; failure_message?: string; failure_code?: string } }).data ?? {};
  if (d.status === "completed" && d.video_url) return { state: "done", videoUrl: d.video_url, durationSec: d.duration };
  if (d.status === "failed") return { state: "failed", error: d.failure_message ?? d.failure_code ?? "HeyGen couldn't render this clip." };
  return { state: "working" };
}

export async function heygenWallet(f: Fetch, key: string): Promise<number | null> {
  const res = await f(`${HEYGEN}/v3/users/me`, { headers: { "X-Api-Key": key } });
  if (!res.ok) return null;
  const v = ((await res.json()) as { data?: { wallet?: { remaining_balance?: number } } }).data?.wallet?.remaining_balance;
  return typeof v === "number" ? v : null;
}

// ── Cloudflare Stream ───────────────────────────────────────────────────────────────────────────

const cf = (account: string, path: string) => `https://api.cloudflare.com/client/v4/accounts/${account}/stream${path}`;

/**
 * Only HeyGen's own file hosts may be fetched into Stream (the URL comes back from an outside
 * service, so it's checked before Cloudflare is told to download it).
 */
export function isAllowedVideoSource(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && (u.port === "" || u.port === "443") && /(^|\.)heygen\.(ai|com)$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export async function streamCopy(f: Fetch, token: string, account: string, url: string, name: string, allowedOrigins: string[] = []): Promise<string> {
  if (!isAllowedVideoSource(url)) throw new VendorError("stream", "The video address isn't from HeyGen, so it wasn't fetched.", false);
  const res = await f(cf(account, "/copy"), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, meta: { name }, requireSignedURLs: false, ...(allowedOrigins.length ? { allowedOrigins } : {}) }),
  });
  const j = (await res.json().catch(() => ({}))) as { success?: boolean; result?: { uid?: string }; errors?: { code?: number; message?: string }[] };
  if (!res.ok || !j.success || !j.result?.uid) {
    const err = j.errors?.[0];
    // 10011: no storage bought on the Stream plan
    const msg = err?.code === 10011 ? "Cloudflare Stream has no storage left: buy Stream storage minutes in the Cloudflare dashboard." : err?.message ?? `HTTP ${res.status}`;
    throw new VendorError("stream", msg, res.status >= 500 || res.status === 429);
  }
  return j.result.uid;
}

export type StreamStatus = { state: "working" | "ready" | "failed"; durationSec?: number; error?: string };

export async function streamGet(f: Fetch, token: string, account: string, uid: string): Promise<StreamStatus> {
  const res = await f(cf(account, `/${encodeURIComponent(uid)}`), { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) await failure("stream", res, "Video status");
  const r = ((await res.json()) as { result?: { readyToStream?: boolean; duration?: number; status?: { state?: string; errorReasonText?: string } } }).result ?? {};
  if (r.status?.state === "error") return { state: "failed", error: r.status.errorReasonText ?? "Cloudflare couldn't process the video." };
  if (r.readyToStream) return { state: "ready", durationSec: typeof r.duration === "number" && r.duration > 0 ? r.duration : undefined };
  return { state: "working" };
}

/** Adds the caption track to the video (shown by players that read HLS subtitles). */
export async function streamUploadCaptions(f: Fetch, token: string, account: string, uid: string, language: string, vtt: string): Promise<void> {
  const form = new FormData();
  form.append("file", new Blob([vtt], { type: "text/vtt" }), `${language}.vtt`);
  const res = await f(cf(account, `/${encodeURIComponent(uid)}/captions/${encodeURIComponent(language)}`), {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!res.ok) await failure("stream", res, "Captions upload");
}

export function streamUrls(customerDomain: string, uid: string) {
  const host = customerDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return {
    playbackUrl: `https://${host}/${uid}/manifest/video.m3u8`,
    // A frame a second in: Joy is looking at the camera, mouth closed
    thumbnailUrl: `https://${host}/${uid}/thumbnails/thumbnail.jpg?time=1s&height=640`,
  };
}

// ── Cloudinary (free plan: adaptive HLS from 1080p down to 270p) ───────────────────────────────

export type CloudinaryConfig = { cloud: string; apiKey: string; apiSecret: string };

async function sha1Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text)));
}

/**
 * Asks Cloudinary to fetch the rendered video from HeyGen (signed upload; only HeyGen's https hosts)
 * and to build the adaptive HLS version in the background. Returns "v<version>/<public id>".
 */
export async function cloudinaryUpload(f: Fetch, cfg: CloudinaryConfig, url: string, publicId: string, nowSec: number): Promise<string> {
  if (!isAllowedVideoSource(url)) throw new VendorError("stream", "The video address isn't from HeyGen, so it wasn't fetched.", false);
  const params: Record<string, string> = { eager: "sp_auto/m3u8", eager_async: "true", overwrite: "true", public_id: publicId, timestamp: String(nowSec) };
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append("api_key", cfg.apiKey);
  form.append("signature", await sha1Hex(toSign + cfg.apiSecret));
  form.append("file", url);
  const res = await f(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloud)}/video/upload`, { method: "POST", body: form });
  const j = (await res.json().catch(() => ({}))) as { public_id?: string; version?: number; error?: { message?: string } };
  if (!res.ok || !j.public_id || !j.version) {
    throw new VendorError("stream", `Cloudinary upload failed (${res.status}) ${(j.error?.message ?? "").slice(0, 160)}`, res.status === 420 || res.status === 429 || res.status >= 500);
  }
  return `v${j.version}/${j.public_id}`;
}

export function cloudinaryUrls(cloud: string, hostId: string) {
  const base = `https://res.cloudinary.com/${cloud}/video/upload`;
  return {
    playbackUrl: `${base}/sp_auto/${hostId}.m3u8`,
    // A frame a second in, portrait, light
    thumbnailUrl: `${base}/so_1,c_fill,ar_9:16,w_720,q_auto/${hostId}.jpg`,
  };
}

/** Ready when the adaptive playlist lists its sizes. */
export async function cloudinaryReady(f: Fetch, cloud: string, hostId: string): Promise<boolean> {
  const res = await f(cloudinaryUrls(cloud, hostId).playbackUrl, { cache: "no-store" } as RequestInit);
  if (!res.ok) return false;
  return (await res.text()).includes("#EXT-X-STREAM-INF");
}

// ── Webhook signatures ──────────────────────────────────────────────────────────────────────────

const toHex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** HeyGen: header `signature` = hex HMAC-SHA256 of the raw body with the endpoint's secret. */
export async function verifyHeygenSignature(rawBody: string, signature: string | null, secret: string | undefined): Promise<boolean> {
  if (!secret || !signature) return false;
  return sameText((await hmacHex(secret, rawBody)).toLowerCase(), signature.trim().toLowerCase());
}

/**
 * Cloudflare Stream: header `Webhook-Signature: time=<unix>,sig1=<hex>`, where sig1 is HMAC-SHA256
 * of "<time>.<raw body>". Older than five minutes is refused (replays).
 */
export async function verifyStreamSignature(rawBody: string, header: string | null, secret: string | undefined, nowSec: number): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const time = Number(parts.time);
  if (!parts.sig1 || !Number.isFinite(time) || Math.abs(nowSec - time) > 300) return false;
  return sameText(await hmacHex(secret, `${parts.time}.${rawBody}`), parts.sig1.toLowerCase());
}

// ── Hash and cost ───────────────────────────────────────────────────────────────────────────────

/**
 * What makes two clips the same: an identical script, look, voice, voice settings, locale, frame,
 * engine and pronunciation list. A clip with the same hash is reused instead of paid for again.
 */
export async function clipHash(parts: { script: string; lookId: string; voiceId: string; locale: string; aspect: string; engine: string; pronunciation: string }): Promise<string> {
  const canonical = JSON.stringify([
    parts.script.trim().replace(/\s+/g, " "),
    parts.lookId,
    parts.voiceId,
    JOY_VOICE.model,
    JOY_VOICE.settings,
    parts.locale,
    parts.aspect,
    parts.engine,
    parts.pronunciation,
    "cover-1080p",
  ]);
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
}

/** Estimated seconds and dollars for a script (shown before every batch). */
export function estimateClip(script: string, usdPerSecond = DEFAULT_USD_PER_SECOND): { seconds: number; usd: number } {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  const seconds = Math.max(3, words / WORDS_PER_SECOND + 0.8);
  return { seconds: Math.round(seconds * 10) / 10, usd: Math.round(seconds * usdPerSecond * 100) / 100 };
}
