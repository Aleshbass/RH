/**
 * Serves private files from expiring links (helpers/fileLinks.ts): GET /files/get?id&exp&sig.
 * The link was handed out by a query that checked the viewer may see the file; here only the
 * signature and the time are checked.
 */
import type { Id } from "./_generated/dataModel";
import { httpAction, internalMutation } from "./_generated/server";
import { checkFileLink, FILE_LINK_CLOCK } from "./helpers/fileLinks";
import { setOpsSetting } from "./helpers/opsSettings";

const HOUR = 60 * 60 * 1000;
/** Types a browser may show in the tab; anything else (HTML, SVG, scripts…) only downloads */
const SHOWN_INLINE = /^(image\/(png|jpe?g|gif|webp|heic|heif|avif)|application\/pdf|audio\/[\w.+-]+|video\/[\w.+-]+|text\/plain)$/i;

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Access-Control-Allow-Origin": "*",
};

function page(status: number, title: string, body: string) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#0b1f12"><h1 style="font-size:1.25rem">${title}</h1><p style="color:#4b5b52;line-height:1.5">${body}</p></body></html>`;
  return new Response(html, { status, headers: { ...BASE_HEADERS, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function disposition(kind: "inline" | "attachment", name: string) {
  if (!name) return kind;
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

export const getFile = httpAction(async (ctx, request) => {
  const check = await checkFileLink(new URL(request.url).searchParams);
  if (!check.ok) {
    return check.reason === "expired"
      ? page(410, "This link has expired", "Links to private files work for a short time only. Go back to Rehabify and open the file again.")
      : page(403, "This link doesn’t work", "Go back to Rehabify and open the file from there.");
  }
  let blob: Blob | null = null;
  try {
    blob = await ctx.storage.get(check.id as Id<"_storage">);
  } catch {
    blob = null;
  }
  if (!blob) return page(404, "File not found", "It may have been removed. Go back to Rehabify to see what’s there now.");

  const type = blob.type || "application/octet-stream";
  const headers: Record<string, string> = {
    ...BASE_HEADERS,
    "Content-Type": type,
    "Content-Disposition": disposition(check.download || !SHOWN_INLINE.test(type) ? "attachment" : "inline", check.name),
    "Cache-Control": "private, max-age=600",
    "Accept-Ranges": "bytes",
  };

  // Part of the file (audio and video players on phones ask for ranges)
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("Range") ?? "");
  if (range && (range[1] || range[2])) {
    const size = blob.size;
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...BASE_HEADERS, "Content-Range": `bytes */${size}` } });
    }
    start = Math.max(0, start);
    return new Response(blob.slice(start, end + 1), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(blob, { status: 200, headers: { ...headers, "Content-Length": String(blob.size) } });
});

/** Hourly (crons.ts): moves the clock so queries with file links hand out fresh ones. */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    await setOpsSetting(ctx, FILE_LINK_CLOCK, Math.floor(Date.now() / HOUR) * HOUR);
  },
});
