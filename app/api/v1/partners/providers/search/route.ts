import type { NextRequest } from "next/server";
import { GET as listProviders } from "../route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Deprecated 2 December 2026 (see /docs/getting-started/versioning); removed no earlier than 1 December 2027.
const DEPRECATED_AT = Date.UTC(2026, 11, 2) / 1000;
const SUNSET = new Date(Date.UTC(2027, 11, 1)).toUTCString();

/** Deprecated alias of GET /v1/partners/providers, kept for early integrations. */
export async function GET(req: NextRequest) {
  const response = await listProviders(req);
  response.headers.set("Deprecation", `@${DEPRECATED_AT}`);
  response.headers.set("Sunset", SUNSET);
  response.headers.set("Link", '<https://api.physioaroundme.com/v1/partners/providers>; rel="successor-version"');
  return response;
}
