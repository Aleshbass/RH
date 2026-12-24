/**
 * How Joy's clip reaches the member's phone fastest (no member data is involved: every URL is the
 * clip's own, shared by everyone).
 *
 * Clips hosted on Cloudinary (VIDEO_HOST=cloudinary) play as ONE small progressive MP4 sized for the
 * connection: a single request, playback starts as soon as the first bytes arrive, and the file is
 * cached for a month, so a clip warmed up in advance plays at once. HLS (the clip's playbackUrl) stays
 * as the fallback, then the text card. Clips on other hosts (Cloudflare Stream) keep HLS.
 *
 * Measured 24 Dec 2026 on a simulated Nigerian 3G line (300 ms round trip, 1.2 Mbps): with HLS it took
 * 4 to 6 seconds from an answer to Joy speaking (master playlist, level playlist, then a 160 KB first
 * chunk, one after another, then a jump to bigger chunks). The same 9-second clip as a 360p MP4 is
 * 329 KB in one request (q_auto squeezes a talking head well below HLS's lowest level), 540p is
 * 474 KB, and her voice alone (for "Sound and picture") is 92 KB.
 */

export type ClipQuality = "540" | "360" | "audio";

/** What the Network Information API tells us (Chrome and Android; Safari has none). */
export type ConnectionHint = { effectiveType?: string; saveData?: boolean; downlink?: number };

const TRANSFORMS: Record<Exclude<ClipQuality, "audio">, string> = {
  "540": "c_scale,w_540,q_auto:good",
  "360": "c_scale,w_360,q_auto:good",
};

// https://res.cloudinary.com/<cloud>/video/upload/<transformations…>/v<version>/<public id>.m3u8
const CLOUDINARY_HLS = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/video\/upload\/(?:[^/]+\/)*?(v\d+\/[^?#]+)\.m3u8(?:[?#].*)?$/;

/** The clip as one progressive file at this quality, or null when the host can't serve one. */
export function fastClipUrl(hlsUrl: string, quality: ClipQuality): string | null {
  const m = CLOUDINARY_HLS.exec(hlsUrl);
  if (!m) return null;
  const [, cloud, path] = m;
  if (quality === "audio") return `https://res.cloudinary.com/${cloud}/video/upload/${path}.m4a`;
  return `https://res.cloudinary.com/${cloud}/video/upload/${TRANSFORMS[quality]}/${path}.mp4`;
}

/**
 * The quality to ask for: 540p normally, 360p with data saver or on anything slower than 4G,
 * Joy's voice alone in "Sound and picture", nothing in text-only.
 */
export function pickClipQuality(saver: string, connection?: ConnectionHint): ClipQuality | null {
  if (saver === "text") return null;
  if (saver === "audio") return "audio";
  if (saver === "low" || connection?.saveData) return "360";
  if (connection?.effectiveType && connection.effectiveType !== "4g") return "360";
  if (typeof connection?.downlink === "number" && connection.downlink > 0 && connection.downlink < 1.5) return "360";
  return "540";
}

/** The browser's connection hint, if it gives one. */
export function connectionHint(): ConnectionHint | undefined {
  if (typeof navigator === "undefined") return undefined;
  return (navigator as Navigator & { connection?: ConnectionHint }).connection;
}

/**
 * Downloads a clip into the browser's HTTP cache so the player starts it at once later. no-cors, so the
 * cached copy matches the player's own request exactly; low priority, so it never slows what's
 * playing now. Failures don't matter: the player simply downloads it itself.
 */
export function warmClip(url: string): void {
  fetch(url, { mode: "no-cors", credentials: "omit", priority: "low" } as RequestInit).catch(() => undefined);
}
