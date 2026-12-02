import { callPartnerGateway, isPartnerGatewayConfigured } from "@/lib/partner-api/gateway";
import { API_MAJOR_VERSION, PUBLIC_CORS } from "@/lib/partner-api/public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /v1/health — no key needed. 200 `ok` when the API, the gateway and the database answer;
 * 503 `degraded` otherwise. Used by the status page, uptime monitors and the SDKs' health().
 */
export async function GET() {
  const started = Date.now();
  let ok = false;
  if (isPartnerGatewayConfigured()) {
    try {
      const result = await Promise.race([
        callPartnerGateway<{ ok: boolean }>("ping", {}),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
      ]);
      ok = Boolean(result?.ok);
    } catch {
      ok = false;
    }
  }
  return Response.json(
    { object: "health", status: ok ? "ok" : "degraded", time: new Date().toISOString(), version: API_MAJOR_VERSION, latency_ms: Date.now() - started },
    {
      status: ok ? 200 : 503,
      headers: { ...PUBLIC_CORS, "Cache-Control": "no-store", "X-Rehabify-Api-Version": API_MAJOR_VERSION },
    }
  );
}

export async function HEAD() {
  const res = await GET();
  return new Response(null, { status: res.status, headers: res.headers });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: PUBLIC_CORS });
}
