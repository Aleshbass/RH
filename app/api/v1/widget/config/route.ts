import type { NextRequest } from "next/server";
import { checkRateLimit, getClientIp, getRateLimitHeaders } from "@/lib/rate-limiter";
import { callPartnerGateway } from "@/lib/partner-api/gateway";
import { apiError, apiJson, coreError, internalError, newRequestId, type ResponseContext } from "@/lib/partner-api/http";
import { PUBLIC_CORS, publishableKeyFrom, requestOrigin } from "@/lib/partner-api/public";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new Response(null, { status: 204, headers: PUBLIC_CORS });
}

/**
 * GET /v1/widget/config?key=pk_… — what the embeddable widget shows: the organisation's name and
 * logo, the environment and the care modes it offers. Publishable key + allowed origin required.
 */
export async function GET(req: NextRequest) {
  const ctx: ResponseContext = { requestId: newRequestId(), headers: { ...PUBLIC_CORS } };
  const limit = await checkRateLimit(`widget-config:${getClientIp(req)}`, "public_query");
  if (!limit.success) {
    return apiError(ctx, 429, "rate_limit_exceeded", "Too many requests. Please try again in a minute.", { headers: getRateLimitHeaders(limit) });
  }
  const key = publishableKeyFrom(req);
  if (!key) return apiError(ctx, 401, "missing_publishable_key", "Pass your publishable key (pk_test_… or pk_live_…) as ?key=.");
  if (key.startsWith("sk_")) {
    return apiError(ctx, 401, "secret_key_in_browser", "That's a secret key. Never use sk_ keys in a web page: revoke it in the Partner Portal and use a pk_ key.");
  }
  try {
    const result = await callPartnerGateway("widgetConfig", { key, origin: requestOrigin(req) ?? undefined });
    if (!result?.ok) return coreError(ctx, result);
    ctx.environment = result.environment;
    return apiJson(
      ctx,
      {
        object: "widget_config",
        environment: result.environment,
        partner: {
          name: result.partner.name,
          logo_url: result.partner.logoUrl,
          care_modes: result.partner.supportedCareModes,
        },
        privacy_notice_url: "https://physioaroundme.com/privacy-policy",
        privacy_notice_version: "2026-09-01",
      },
      200,
      { "Cache-Control": "private, max-age=60" }
    );
  } catch (error) {
    return internalError(ctx, error);
  }
}
