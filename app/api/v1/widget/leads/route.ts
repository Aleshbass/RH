import type { NextRequest } from "next/server";
import { checkRateLimit, getClientIp, getRateLimitHeaders } from "@/lib/rate-limiter";
import { callPartnerGateway } from "@/lib/partner-api/gateway";
import { apiError, apiJson, coreError, internalError, newRequestId, readJsonObject, type ResponseContext } from "@/lib/partner-api/http";
import { PUBLIC_CORS, publishableKeyFrom, requestOrigin } from "@/lib/partner-api/public";
import { validateLead } from "@/lib/partner-api/validation";
import { publicAppUrl } from "@/lib/public-app-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function joyNumber(): string {
  return (process.env.NEXT_PUBLIC_JOY_WHATSAPP_NUMBER || "2348122615453").replace(/\D/g, "");
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: PUBLIC_CORS });
}

const DUPLICATE = { object: "lead", tracking_code: null, status: null, duplicate: true, tracking_url: null, whatsapp_intake_url: null };

/**
 * POST /v1/widget/leads — a patient asks for care through a partner's website (the embeddable
 * widget, or the partner's own form with a publishable key). The patient ticks consent
 * themselves. Allowed origins are enforced server-side; rate limited per IP (5 per 10 minutes)
 * and per key. Repeats within 24 hours never reveal an existing tracking code.
 */
export async function POST(req: NextRequest) {
  const ctx: ResponseContext = { requestId: newRequestId(), headers: { ...PUBLIC_CORS } };
  const ipLimit = await checkRateLimit(`widget-lead:${getClientIp(req)}`, "public_form");
  if (!ipLimit.success) {
    return apiError(ctx, 429, "rate_limit_exceeded", "Too many submissions. Please try again in a few minutes.", { headers: getRateLimitHeaders(ipLimit) });
  }
  const parsed = await readJsonObject(req);
  if (!parsed.ok) return apiError(ctx, 400, "invalid_json", "The request body must be a JSON object.");
  const body = parsed.value;
  const key = publishableKeyFrom(req, body);
  if (!key) return apiError(ctx, 401, "missing_publishable_key", "Send your publishable key as Authorization: Bearer pk_… or publishable_key.");
  if (key.startsWith("sk_")) {
    return apiError(ctx, 401, "secret_key_in_browser", "That's a secret key. Never use sk_ keys in a web page: revoke it in the Partner Portal and use a pk_ key.");
  }
  // Per-key ceiling (60 a minute) so one copied key can't flood a partner's queue.
  const keyLimit = await checkRateLimit(`widget-key:${key.slice(0, 40)}`, "public_query");
  if (!keyLimit.success) {
    return apiError(ctx, 429, "rate_limit_exceeded", "This website is sending too many requests. Please try again shortly.", { headers: getRateLimitHeaders(keyLimit) });
  }
  // Honeypot: real visitors never fill the hidden "website" field.
  if (typeof body.website === "string" && body.website.trim() !== "") return apiJson(ctx, DUPLICATE, 200);

  const validation = validateLead(body);
  if (!validation.ok) return apiError(ctx, 422, validation.code ?? "validation_error", validation.message, { param: validation.param });

  const reference = typeof body.partner_reference === "string" ? body.partner_reference.trim().slice(0, 100) : undefined;
  const pageUrlRaw = typeof body.page_url === "string" ? body.page_url : req.headers.get("referer") ?? "";
  let pageUrl: string | undefined;
  try {
    // Origin + path only: query strings can carry personal data.
    const u = new URL(pageUrlRaw);
    if (u.protocol === "https:" || u.protocol === "http:") pageUrl = `${u.origin}${u.pathname}`.slice(0, 300);
  } catch {
    pageUrl = undefined;
  }

  try {
    const result = await callPartnerGateway("widgetSubmitLead", {
      key,
      origin: requestOrigin(req) ?? undefined,
      pageUrl,
      partnerReference: reference || undefined,
      input: validation.input,
    });
    if (!result?.ok) return coreError(ctx, result);
    ctx.environment = result.environment;
    if (result.duplicate) return apiJson(ctx, { ...DUPLICATE, environment: result.environment }, 200);
    const code: string = result.trackingCode;
    return apiJson(
      ctx,
      {
        object: "lead",
        tracking_code: code,
        status: "received",
        duplicate: false,
        environment: result.environment,
        tracking_url: `${publicAppUrl()}/track/${encodeURIComponent(code)}`,
        whatsapp_intake_url: `https://wa.me/${joyNumber()}?text=${encodeURIComponent(`START ${code}`)}`,
      },
      201
    );
  } catch (error) {
    return internalError(ctx, error);
  }
}
