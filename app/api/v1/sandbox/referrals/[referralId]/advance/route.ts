import type { NextRequest } from "next/server";
import { authenticatePartner, logPartnerRequest } from "@/lib/partner-api/auth";
import { callPartnerGateway } from "@/lib/partner-api/gateway";
import { apiError, readJsonObject } from "@/lib/partner-api/http";
import { errorBody, runIdempotent } from "@/lib/partner-api/idempotency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TARGETS = ["contacted", "booked", "in_treatment", "completed", "not_suitable", "cancelled", "closed"];

/**
 * POST /v1/sandbox/referrals/{id}/advance — move a sandbox referral forward through its
 * lifecycle. Fires exactly the webhooks a real transition fires. Honours Idempotency-Key.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ referralId: string }> }) {
  const auth = await authenticatePartner(req);
  if (!auth.ok) return auth.response;
  const { partner, ctx } = auth;
  if (partner.environment !== "sandbox") {
    return apiError(ctx, 403, "sandbox_only", "This endpoint is available with sandbox (sk_test_) keys only.");
  }
  const identifier = ((await props.params).referralId ?? "").trim();
  const parsed = await readJsonObject(req);
  if (!parsed.ok) return apiError(ctx, 400, "invalid_json", "The request body must be a JSON object.");
  const status = parsed.value.status;
  let trackingCode: string | undefined;
  let errorCode: string | undefined;
  const response = await runIdempotent(req, partner, ctx, `POST /sandbox/referrals/${identifier}/advance`, parsed.value, async () => {
    if (typeof status !== "string" || !TARGETS.includes(status)) {
      errorCode = "validation_error";
      return errorBody(ctx, 422, "validation_error", `status must be one of: ${TARGETS.join(", ")}.`, { param: "status" });
    }
    const result = await callPartnerGateway("sandboxAdvanceReferral", { partnerCode: partner.code, identifier, status });
    if (!result?.ok) {
      errorCode = result?.code ?? "internal_error";
      return errorBody(ctx, result?.status ?? 500, errorCode!, result?.message ?? "Could not advance the referral.", { param: result?.param });
    }
    trackingCode = result.referral?.tracking_code;
    return { status: 200, body: result.referral };
  });
  return logPartnerRequest(req, auth, response, { eventType: "api.sandbox_advance", trackingCode, errorCode });
}
