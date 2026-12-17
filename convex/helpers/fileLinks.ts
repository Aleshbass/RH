/**
 * Links to private files that stop working (security audit, 10 Dec 2026). Convex's own file links
 * (ctx.storage.getUrl) never expire and open for anyone who has them, so licences, IDs, patient
 * documents, referral letters and chat files are served through /files/get (convex/fileLinks.ts)
 * with a signed link instead. The query that hands out the link has already checked the viewer may
 * see the file; the link then works for one to two hours (it changes on the hour, so a page keeps
 * the same link while it's open) and is useless after that.
 *
 * Public pictures (clinic photos, logos, profile photos, Learn images) keep the ordinary links.
 *
 * Signed with FILE_LINK_SECRET, or CONVEX_SERVER_SECRET when that isn't set (a separate key is
 * derived from it, so neither secret can stand in for the other). With neither, the ordinary link
 * is returned so nothing breaks.
 */
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

const HOUR = 60 * 60 * 1000;
const encoder = new TextEncoder();
const MAX_SERVED_BYTES = 18 * 1024 * 1024;
/** opsSettings row the hourly cron moves on (fileLinks.tick), so cached queries hand out fresh links */
export const FILE_LINK_CLOCK = "file_link_clock";

type StorageReader = {
  storage: { getUrl: (id: Id<"_storage">) => Promise<string | null> };
  db?: QueryCtx["db"];
};

/**
 * The hour links are signed for. Convex keeps a query's result until something it read changes;
 * reading the clock row makes every query with a file link refresh when the cron moves it.
 */
const clocks = new WeakMap<object, Promise<number>>();
function signingHour(db: QueryCtx["db"] | undefined) {
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  if (!db) return Promise.resolve(now);
  let hour = clocks.get(db);
  if (!hour) {
    hour = db
      .query("opsSettings")
      .withIndex("by_key", (q) => q.eq("key", FILE_LINK_CLOCK))
      .first()
      .then((row) => (typeof row?.value === "number" && row.value > now - 3 * HOUR ? Math.max(row.value, now - HOUR) : now));
    clocks.set(db, hour);
  }
  return hour;
}

function linkSecret(): string | null {
  const secret = process.env.FILE_LINK_SECRET ?? process.env.CONVEX_SERVER_SECRET;
  return secret && secret.length >= 32 ? secret : null;
}

function base64Url(bytes: ArrayBuffer) {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sign(secret: string, payload: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(`file-links-v1:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64Url(await crypto.subtle.sign("HMAC", key, encoder.encode(payload)));
}

const payloadOf = (id: string, exp: number, name: string, download: boolean) => `${id}|${exp}|${name}|${download ? 1 : 0}`;

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * A link to a private file that expires. Null when the file is gone (like ctx.storage.getUrl).
 * `name` is what a download is saved as.
 */
export async function privateFileUrl(
  ctx: StorageReader,
  storageId: Id<"_storage">,
  options: { name?: string | null; download?: boolean; ttlMs?: number } = {}
): Promise<string | null> {
  const site = process.env.CONVEX_SITE_URL;
  const secret = linkSecret();
  if (!site || !secret) return await ctx.storage.getUrl(storageId);
  if (ctx.db) {
    const meta = await ctx.db.system.get(storageId);
    if (!meta) return null;
    // Over what an HTTP response can carry (20 MB): the ordinary link
    if (meta.size > MAX_SERVED_BYTES) return await ctx.storage.getUrl(storageId);
  }

  // Signed for the hour (the same page keeps the same link): it works for one to two hours.
  // `ttlMs` asks for a short link instead, from a mutation that logs each open (Rehabify Care
  // application documents: five minutes).
  const exp = options.ttlMs ? Date.now() + options.ttlMs : (await signingHour(ctx.db)) + 2 * HOUR;
  const name = (options.name ?? "").replace(/[\r\n"]/g, " ").trim().slice(0, 120);
  const download = Boolean(options.download);
  const params = new URLSearchParams({ id: storageId, exp: String(exp), sig: await sign(secret, payloadOf(storageId, exp, name, download)) });
  if (name) params.set("n", name);
  if (download) params.set("dl", "1");
  return `${site}/files/get?${params.toString()}`;
}

export type FileLinkCheck =
  | { ok: true; id: string; name: string; download: boolean }
  | { ok: false; reason: "expired" | "invalid" };

/** Checks a /files/get link. */
export async function checkFileLink(params: URLSearchParams, now = Date.now()): Promise<FileLinkCheck> {
  const secret = linkSecret();
  const id = params.get("id") ?? "";
  const exp = Number(params.get("exp"));
  const sig = params.get("sig") ?? "";
  const name = params.get("n") ?? "";
  const download = params.get("dl") === "1";
  if (!secret || !id || !Number.isFinite(exp) || !sig) return { ok: false, reason: "invalid" };
  if (!sameText(sig, await sign(secret, payloadOf(id, exp, name, download)))) return { ok: false, reason: "invalid" };
  if (exp < now) return { ok: false, reason: "expired" };
  return { ok: true, id, name, download };
}
