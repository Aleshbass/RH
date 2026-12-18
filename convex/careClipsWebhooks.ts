/**
 * Webhooks that speed up Joy's clips (Rehabify Care, build prompt P8). They only say "look at this
 * clip now"; the two-minute poller does the same work without them, so a missed or refused webhook
 * only costs a little time. Unsigned or wrongly signed calls are refused.
 *
 *   POST /care/heygen-webhook   HeyGen avatar_video.success / .fail (header `signature`, HEYGEN_WEBHOOK_SECRET)
 *   POST /care/stream-webhook   Cloudflare Stream video ready / error (header `Webhook-Signature`, CLOUDFLARE_STREAM_WEBHOOK_SECRET)
 */
import { makeFunctionReference } from "convex/server";
import { httpAction } from "./_generated/server";
import { verifyHeygenSignature, verifyStreamSignature } from "../lib/care/clips/vendors";

const poke = makeFunctionReference<"action", { provider: string; jobId?: string; streamUid?: string }, null>("careClipsNode:pokeByJob");

export const heygenWebhook = httpAction(async (ctx, req) => {
  const raw = await req.text();
  if (raw.length > 100_000) return new Response("Too large", { status: 413 });
  if (!(await verifyHeygenSignature(raw, req.headers.get("signature"), process.env.HEYGEN_WEBHOOK_SECRET))) return new Response("Unauthorized", { status: 401 });
  let videoId: string | undefined;
  try {
    const body = JSON.parse(raw) as { event_type?: string; event_data?: { video_id?: string } };
    if (body.event_type?.startsWith("avatar_video.")) videoId = body.event_data?.video_id;
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (videoId && /^[A-Za-z0-9_-]{6,80}$/.test(videoId)) await ctx.scheduler.runAfter(0, poke, { provider: "heygen", jobId: videoId });
  return new Response(null, { status: 200 });
});

export const streamWebhook = httpAction(async (ctx, req) => {
  const raw = await req.text();
  if (raw.length > 100_000) return new Response("Too large", { status: 413 });
  const ok = await verifyStreamSignature(raw, req.headers.get("webhook-signature"), process.env.CLOUDFLARE_STREAM_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
  if (!ok) return new Response("Unauthorized", { status: 401 });
  let uid: string | undefined;
  try {
    uid = (JSON.parse(raw) as { uid?: string }).uid;
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (uid && /^[a-f0-9]{32}$/i.test(uid)) await ctx.scheduler.runAfter(0, poke, { provider: "heygen", streamUid: uid });
  return new Response(null, { status: 200 });
});
