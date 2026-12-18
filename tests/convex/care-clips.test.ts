import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { QA_CHECKS } from "../../lib/care/clips/qa";
import { newTest, seedUser, type TestConvex } from "./setup";

const clips = anyApi.careClips;
const node = anyApi.careClipsNode;
const pathways = anyApi.carePathways;
const ALL_CHECKS = QA_CHECKS.map((c) => c.id);
const UID = "0123456789abcdef0123456789abcdef";

// ── A fake outside world: ElevenLabs, HeyGen and Cloudflare Stream ─────────────────────────────

let calls: { method: string; url: string; body?: unknown }[] = [];
let world: {
  heard: string | null;
  createStatus: number;
  renderStatus: "processing" | "completed" | "failed";
  videoUrl: string;
  copyError: { code: number; message: string } | null;
  streamReady: boolean;
  cldReady: boolean;
};

function alignmentFor(text: string) {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, i) => i * 0.05),
    character_end_times_seconds: characters.map((_, i) => i * 0.05 + 0.05),
  };
}

let lastSpoken = "";
async function fakeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const url = String(input instanceof Request ? input.url : input);
  const method = (init.method ?? "GET").toUpperCase();
  const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
  calls.push({ method, url, body });
  if (url.includes("/v1/text-to-speech/")) {
    lastSpoken = body.text;
    return Response.json({ audio_base64: btoa("ID3-fake-mp3"), alignment: alignmentFor(body.text) });
  }
  if (url.includes("/v1/speech-to-text")) return Response.json({ text: world.heard ?? lastSpoken });
  if (url.endsWith("/v3/assets")) return Response.json({ data: { asset_id: "asset_1" } });
  if (url.endsWith("/v3/videos") && method === "POST") {
    if (world.createStatus !== 200) return new Response("busy", { status: world.createStatus });
    return Response.json({ data: { video_id: `vid_${calls.length}_0123456789abcdef`, status: "waiting" } });
  }
  if (url.includes("/v3/videos/")) {
    return Response.json({ data: { status: world.renderStatus, video_url: world.videoUrl, duration: 15.3, failure_message: "Bad audio" } });
  }
  if (url.includes("api.cloudinary.com/v1_1/") && url.endsWith("/video/upload")) {
    const form = init.body as FormData;
    calls[calls.length - 1].body = { file: form.get("file"), public_id: form.get("public_id"), eager: form.get("eager"), signature: form.get("signature") };
    return Response.json({ public_id: form.get("public_id"), version: 1797559999 });
  }
  if (url.includes("res.cloudinary.com/") && url.endsWith(".m3u8")) {
    return world.cldReady ? new Response("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=720x1280\nx.m3u8\n") : new Response("", { status: 404 });
  }
  if (url.endsWith("/stream/copy")) {
    if (world.copyError) return Response.json({ success: false, errors: [world.copyError] }, { status: 400 });
    return Response.json({ success: true, result: { uid: UID } });
  }
  if (url.includes("/captions/")) return Response.json({ success: true });
  if (url.includes("/stream/")) return Response.json({ result: { readyToStream: world.streamReady, duration: 15.3, status: { state: world.streamReady ? "ready" : "inprogress" } } });
  return new Response("unexpected", { status: 500 });
}
const hits = (part: string, method?: string) => calls.filter((c) => c.url.includes(part) && (!method || c.method === method)).length;

beforeEach(() => {
  calls = [];
  world = { heard: null, createStatus: 200, renderStatus: "completed", videoUrl: "https://files2.heygen.ai/aws/v.mp4?Expires=1", copyError: null, streamReady: true, cldReady: true };
  vi.stubEnv("VIDEO_PROVIDER", "heygen");
  // Most tests below use Cloudflare Stream; the Cloudinary host has its own tests at the end
  vi.stubEnv("VIDEO_HOST", "stream");
  vi.stubEnv("CLOUDINARY_CLOUD_NAME", "testcloud");
  vi.stubEnv("CLOUDINARY_API_KEY", "cld-key");
  vi.stubEnv("CLOUDINARY_API_SECRET", "cld-secret");
  vi.stubEnv("ELEVENLABS_API_KEY", "el-test");
  vi.stubEnv("HEYGEN_API_KEY", "hg-test");
  vi.stubEnv("CLOUDFLARE_STREAM_API_TOKEN", "cf-test");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct");
  vi.stubEnv("CLOUDFLARE_STREAM_CUSTOMER_DOMAIN", "customer-test.cloudflarestream.com");
  vi.stubGlobal("fetch", fakeFetch);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup(opts: { avatar?: boolean } = {}) {
  const t = newTest();
  await seedUser(t, "clerk_admin", { role: "admin" });
  await seedUser(t, "clerk_patient", { role: "patient" });
  const asAdmin = t.withIdentity({ subject: "clerk_admin" });
  const { versionId } = await asAdmin.mutation(pathways.adminSeedLowBackDraft, {});
  if (opts.avatar !== false) await asAdmin.mutation(clips.adminRegisterJoyAvatar, {});
  return { t, asAdmin, versionId: versionId as Id<"pathwayVersions"> };
}

async function clipOf(t: TestConvex, nodeId: string) {
  return await t.run(async (ctx) => (await ctx.db.query("clips").collect()).filter((c) => c.nodeId === nodeId && c.status !== "superseded").sort((a, b) => b.createdAt - a.createdAt)[0]);
}
async function ledger(t: TestConvex) {
  return await t.run((ctx) => ctx.db.query("careCostLedger").collect());
}
async function makeIntro(t: TestConvex, asAdmin: ReturnType<TestConvex["withIdentity"]>, versionId: Id<"pathwayVersions">) {
  const r = await asAdmin.mutation(clips.adminGenerate, { versionId, nodeIds: ["intro"] });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  return r;
}

describe("making a real clip", () => {
  it("voice with timed captions and a speech check, HeyGen render, Cloudflare hosting, then review", async () => {
    const { t, asAdmin, versionId } = await setup();
    const r = await makeIntro(t, asAdmin, versionId);
    expect(r).toMatchObject({ queued: 1, reused: 0 });

    let clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({ status: "generating", stage: "render", providerJobId: expect.stringMatching(/^vid_/), engine: "avatar_iii" });
    expect(clip.speech).toMatchObject({ ok: true, match: 1 });
    expect(clip.cues!.length).toBeGreaterThan(3);
    expect(clip.cues!.map((c) => c.t).join(" ")).toBe(clip.scriptText);
    const create = calls.find((c) => c.url.endsWith("/v3/videos") && c.method === "POST")!;
    expect(create.body).toMatchObject({ aspect_ratio: "9:16", fit: "cover", resolution: "1080p", audio_asset_id: "asset_1" });
    // Only the generic script went to the voice: nothing else
    expect(calls.find((c) => c.url.includes("text-to-speech"))!.body).toMatchObject({ text: clip.scriptText });

    await t.action(node.pollClip, { clipId: clip._id });
    clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({ stage: "host", streamUid: UID, costUsd: 0.25 });
    expect((await ledger(t)).filter((l) => l.kind === "actual")).toHaveLength(1);

    await t.action(node.pollClip, { clipId: clip._id });
    clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({
      status: "ready",
      playbackUrl: `https://customer-test.cloudflarestream.com/${UID}/manifest/video.m3u8`,
      thumbnailUrl: expect.stringContaining(`/${UID}/thumbnails/`),
      captionsReady: true,
    });
    expect(hits("/captions/en", "PUT")).toBe(1);

    const studio = await asAdmin.query(clips.adminClipStudio, { versionId });
    expect(studio.nodes.find((n: { nodeId: string }) => n.nodeId === "intro")).toMatchObject({ upToDate: true, clip: { status: "ready" } });
    expect(studio.budget.monthUsd).toBe(0.25);

    await expect(asAdmin.mutation(clips.adminApproveClip, { clipId: clip._id, reviewerName: "Mary", checks: ALL_CHECKS.slice(1) })).rejects.toThrow("Tick every check");
    await expect(asAdmin.mutation(clips.adminApproveClip, { clipId: clip._id, reviewerName: " ", checks: ALL_CHECKS })).rejects.toThrow("reviewer");
    await asAdmin.mutation(clips.adminApproveClip, { clipId: clip._id, reviewerName: "Mary", checks: ALL_CHECKS });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "approved", reviewerName: "Mary" });
  });

  it("reuses an identical clip in a new version, at no cost and with no outside calls", async () => {
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const first = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: first._id });
    await t.action(node.pollClip, { clipId: first._id });
    const next = await asAdmin.mutation(pathways.adminNewVersion, { fromVersionId: versionId });
    const before = calls.length;
    const r = await asAdmin.mutation(clips.adminGenerate, { versionId: next.versionId, nodeIds: ["intro"] });
    expect(r).toMatchObject({ queued: 0, reused: 1 });
    expect(calls.length).toBe(before);
    const reused = await t.run(async (ctx) => (await ctx.db.query("clips").collect()).find((c) => c.pathwayVersionId === next.versionId));
    expect(reused).toMatchObject({ status: "ready", playbackUrl: first.playbackUrl ?? expect.any(String), costUsd: 0, reusedFromClipId: first._id });
    // Asking again changes nothing
    expect(await asAdmin.mutation(clips.adminGenerate, { versionId: next.versionId, nodeIds: ["intro"] })).toMatchObject({ queued: 0, reused: 0 });
  });

  it("an edited script supersedes the old clip and makes a new one", async () => {
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const old = await clipOf(t, "intro");
    const script = "Hello, I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over. Let's begin.";
    expect(await asAdmin.mutation(clips.adminSaveScript, { versionId, nodeId: "intro", script })).toEqual([]);
    const studio = await asAdmin.query(clips.adminClipStudio, { versionId });
    expect(studio.nodes.find((n: { nodeId: string }) => n.nodeId === "intro").upToDate).toBe(false);
    await makeIntro(t, asAdmin, versionId);
    expect((await t.run((ctx) => ctx.db.get(old._id)))?.status).toBe("superseded");
    expect((await clipOf(t, "intro")).scriptText).toBe(script);
  });
});

describe("protecting quality and money", () => {
  it("doesn't pay for a video of the wrong words: two takes, then it stops before HeyGen", async () => {
    world.heard = "Hello I'm Joy rehab if I guide something else entirely.";
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    expect(clip.status).toBe("failed");
    expect(clip.error).toMatch(/didn't say the script exactly/);
    expect(hits("text-to-speech")).toBe(2);
    expect(hits("api.heygen.com")).toBe(0);
  });

  it("retries a passing problem with longer waits, and fails after five tries", async () => {
    world.createStatus = 503;
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    let clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({ status: "generating", stage: "voice", attempts: 1, error: expect.stringMatching(/503/) });
    for (let i = 0; i < 4; i++) await t.action(node.processClip, { clipId: clip._id });
    clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({ status: "failed", attempts: 5 });
  });

  it("never asks Cloudflare to fetch a video that isn't HeyGen's", async () => {
    world.videoUrl = "https://169.254.169.254/latest/meta-data";
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: clip._id });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "failed", error: expect.stringMatching(/isn't from HeyGen/) });
    expect(hits("/stream/copy")).toBe(0);
  });

  it("a full video host: the render is paid once, then hosting resumes for free", async () => {
    world.copyError = { code: 10011, message: "Storage capacity exceeded" };
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: clip._id });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "failed", costUsd: 0.25, error: expect.stringMatching(/buy Stream storage/) });

    world.copyError = null;
    const r = await asAdmin.mutation(clips.adminRetakeClip, { clipId: clip._id });
    expect(r).toMatchObject({ clipId: clip._id, resumed: true });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await t.action(node.pollClip, { clipId: clip._id });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "ready" });
    expect(hits("/v3/videos", "POST")).toBe(1);
    expect((await ledger(t)).filter((l) => l.kind === "actual")).toHaveLength(1);
  });

  it("a HeyGen render failure fails the clip; a new take makes a fresh one", async () => {
    world.renderStatus = "failed";
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: clip._id });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "failed", error: expect.stringMatching(/Bad audio/) });
    world.renderStatus = "completed";
    const r = await asAdmin.mutation(clips.adminRetakeClip, { clipId: clip._id });
    expect(r.resumed).toBe(false);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await t.run((ctx) => ctx.db.get(clip._id)))?.status).toBe("superseded");
    expect(await clipOf(t, "intro")).toMatchObject({ status: "generating", stage: "render" });
  });

  it("asks for the estimate to be confirmed above $5, and keeps to the monthly budget", async () => {
    const { asAdmin, versionId } = await setup();
    // The whole seed pathway is about $3.92 at the measured rate; at $0.10 a second (about $10) it needs confirming
    vi.stubEnv("HEYGEN_USD_PER_SECOND", "0.1");
    await expect(asAdmin.mutation(clips.adminGenerate, { versionId })).rejects.toThrow(/Confirm the estimate/);
    vi.stubEnv("VIDEO_MONTHLY_BUDGET_USD", "1");
    await expect(asAdmin.mutation(clips.adminGenerate, { versionId, confirmUsd: 100 })).rejects.toThrow(/budget/);
  });

  it("needs Joy's avatar recorded first, and is for admins only", async () => {
    const { t, asAdmin, versionId } = await setup({ avatar: false });
    await expect(asAdmin.mutation(clips.adminGenerate, { versionId, nodeIds: ["intro"] })).rejects.toThrow(/avatar/);
    const asPatient = t.withIdentity({ subject: "clerk_patient" });
    await expect(asPatient.query(clips.adminClipStudio, {})).rejects.toThrow();
    await expect(asPatient.mutation(clips.adminRegisterJoyAvatar, {})).rejects.toThrow();
    const avatar = (await asAdmin.mutation(clips.adminRegisterJoyAvatar, {})) as { created: boolean };
    expect(avatar.created).toBe(true);
    const row = await t.run((ctx) => ctx.db.query("avatars").first());
    expect(row).toMatchObject({ provenance: "real_person_with_consent", providerAvatarId: "Judy_Nurse_Front_public", voiceId: "tMe86XfyOYDzkWDEk6AQ", personaName: "Joy" });
  });

  it("lints saved scripts and skips ones that need fixing", async () => {
    const { asAdmin, versionId } = await setup();
    const issues = await asAdmin.mutation(clips.adminSaveScript, { versionId, nodeId: "duration", script: "Rate it from 0 to 10." });
    expect(issues).toContainEqual({ level: "error", message: expect.stringMatching(/Spell numbers out/) });
    const r = await asAdmin.mutation(clips.adminGenerate, { versionId, nodeIds: ["duration"] });
    expect(r).toMatchObject({ queued: 0, skipped: [{ nodeId: "duration", reason: expect.any(String) }] });
  });
});

describe("Cloudinary as the host (the default until Stream storage is bought)", () => {
  it("sends the HeyGen video to Cloudinary, waits for the adaptive version, then it's ready", async () => {
    vi.stubEnv("VIDEO_HOST", "cloudinary");
    world.cldReady = false;
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    expect(clip.host).toBe("cloudinary");
    await t.action(node.pollClip, { clipId: clip._id });
    let now = await clipOf(t, "intro");
    expect(now).toMatchObject({ stage: "host", hostId: `v1797559999/rehabify-care/clips/${clip._id}`, costUsd: 0.25 });
    const upload = calls.find((c) => c.url.includes("api.cloudinary.com"))!;
    expect(upload.body).toMatchObject({ file: world.videoUrl, public_id: `rehabify-care/clips/${clip._id}`, eager: "sp_auto/m3u8", signature: expect.stringMatching(/^[a-f0-9]{40}$/) });
    expect(hits("/stream/copy")).toBe(0);

    await t.action(node.pollClip, { clipId: clip._id });
    expect((await clipOf(t, "intro")).status).toBe("generating");
    world.cldReady = true;
    await t.action(node.pollClip, { clipId: clip._id });
    now = await clipOf(t, "intro");
    expect(now).toMatchObject({
      status: "ready",
      playbackUrl: `https://res.cloudinary.com/testcloud/video/upload/sp_auto/v1797559999/rehabify-care/clips/${clip._id}.m3u8`,
      thumbnailUrl: expect.stringContaining("/so_1,c_fill,ar_9:16,w_720,q_auto/"),
    });
  });

  it("never asks Cloudinary to fetch a video that isn't HeyGen's", async () => {
    vi.stubEnv("VIDEO_HOST", "cloudinary");
    world.videoUrl = "https://evil.example/v.mp4";
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: clip._id });
    expect(await clipOf(t, "intro")).toMatchObject({ status: "failed", error: expect.stringMatching(/isn't from HeyGen/) });
    expect(hits("api.cloudinary.com")).toBe(0);
  });
});

describe("stand-in clips (development)", () => {
  it("are made with no outside calls and can't be approved", async () => {
    vi.stubEnv("VIDEO_PROVIDER", "mock");
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    expect(clip).toMatchObject({ status: "ready", isPlaceholder: true, provider: "mock" });
    expect(calls).toHaveLength(0);
    expect((await ledger(t)).length).toBe(0);
    await expect(asAdmin.mutation(clips.adminApproveClip, { clipId: clip._id, reviewerName: "Mary", checks: ALL_CHECKS })).rejects.toThrow(/placeholder/);
  });
});

describe("webhooks", () => {
  async function hmacHex(secret: string, data: string) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  it("a signed HeyGen call moves the clip on; an unsigned one is refused", async () => {
    vi.stubEnv("HEYGEN_WEBHOOK_SECRET", "hg-secret");
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    const body = JSON.stringify({ event_type: "avatar_video.success", event_data: { video_id: clip.providerJobId } });
    expect((await t.fetch("/care/heygen-webhook", { method: "POST", body, headers: { signature: "00" } })).status).toBe(401);
    const res = await t.fetch("/care/heygen-webhook", { method: "POST", body, headers: { signature: await hmacHex("hg-secret", body) } });
    expect(res.status).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await clipOf(t, "intro")).toMatchObject({ stage: "host" });
  });

  it("a signed Cloudflare call finishes the clip; an old or unsigned one is refused", async () => {
    vi.stubEnv("CLOUDFLARE_STREAM_WEBHOOK_SECRET", "cf-secret");
    const { t, asAdmin, versionId } = await setup();
    await makeIntro(t, asAdmin, versionId);
    const clip = await clipOf(t, "intro");
    await t.action(node.pollClip, { clipId: clip._id });
    const body = JSON.stringify({ uid: UID, readyToStream: true });
    const now = Math.floor(Date.now() / 1000);
    const old = `time=${now - 3600},sig1=${await hmacHex("cf-secret", `${now - 3600}.${body}`)}`;
    expect((await t.fetch("/care/stream-webhook", { method: "POST", body, headers: { "Webhook-Signature": old } })).status).toBe(401);
    expect((await t.fetch("/care/stream-webhook", { method: "POST", body })).status).toBe(401);
    const good = `time=${now},sig1=${await hmacHex("cf-secret", `${now}.${body}`)}`;
    expect((await t.fetch("/care/stream-webhook", { method: "POST", body, headers: { "Webhook-Signature": good } })).status).toBe(200);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await clipOf(t, "intro")).toMatchObject({ status: "ready" });
  });
});
