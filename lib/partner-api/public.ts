/**
 * Shared bits for the browser-callable endpoints (health, status, changelog, widget, public
 * lead capture). These carry no secrets, so they answer any origin; the widget endpoints
 * enforce the publishable key's allowed origins server-side from the Origin header.
 */
export const PUBLIC_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};

/** Partner API version, also sent as X-Rehabify-Api-Version. Dated entries live in lib/partner-api/changelog.ts. */
export const API_MAJOR_VERSION = "v1";

/** Publishable key from `Authorization: Bearer pk_…`, the `key` query parameter or a JSON body field. */
export function publishableKeyFrom(req: Request, body?: Record<string, unknown>): string {
  const header = req.headers.get("authorization");
  if (header && /^bearer\s+pk_/i.test(header)) return header.replace(/^bearer\s+/i, "").trim();
  const fromQuery = new URL(req.url).searchParams.get("key");
  if (fromQuery) return fromQuery.trim();
  const fromBody = body?.publishable_key ?? body?.key;
  return typeof fromBody === "string" ? fromBody.trim() : "";
}

/** The calling page's origin as the browser sent it (null for server-side calls). */
export function requestOrigin(req: Request): string | null {
  const origin = req.headers.get("origin");
  if (!origin || origin === "null" || origin.length > 200) return null;
  return origin;
}
