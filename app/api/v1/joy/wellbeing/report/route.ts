import { z } from "zod";
import { actorSchema, authenticatedJson, errorResponse, success } from "@/lib/joy-integration/http";
import { callJoyConvexGateway } from "@/lib/joy-integration/convex-gateway";

export const runtime = "nodejs";

/**
 * Joy Wellbeing (11 Dec 2026): what happened to the messages RH asked Joy to send (sent, skipped,
 * delivered, read, failed, tapped, replied) and Meta's pricing for each. Joy posts them in batches
 * of up to 100. Recorded by convex/wellbeingEngine.recordReports.
 */
const item = z.object({
  send_id: z.string().min(1).max(64),
  status: z.enum(["sent", "skipped", "failed", "delivered", "read", "tapped", "replied"]),
  path: z.enum(["free_form", "template"]).optional(),
  template: z.string().max(128).optional(),
  wamid: z.string().max(256).optional(),
  pricing_category: z.string().max(40).optional(),
  billable: z.boolean().optional(),
  error_code: z.string().max(40).optional(),
  skip_reason: z.string().max(60).optional(),
  action: z.string().max(40).optional(),
  at: z.number().int().positive(),
}).strict();

const schema = z.object({
  items: z.array(item).min(1).max(100),
  actor: actorSchema.optional(),
}).strict();

export async function POST(request: Request) {
  let requestId = request.headers.get("X-Request-Id") ?? "unknown";
  try {
    const authenticated = await authenticatedJson(request, schema);
    requestId = authenticated.requestId;
    const result = await callJoyConvexGateway("wellbeing_report", { items: authenticated.data.items });
    return success(requestId, result as Record<string, unknown>);
  } catch (error) {
    return errorResponse(requestId, error);
  }
}
