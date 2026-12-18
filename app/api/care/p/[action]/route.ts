import { NextResponse, type NextRequest } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { checkRateLimit, createRateLimitResponse, getClientIp, type RateLimitTier } from "@/lib/rate-limiter";
import { convexServerSecret } from "@/lib/convex-server-secret";
import { cleanAnswer, CONTACT_CHANNELS, BEST_TIMES } from "@/lib/care/session/view";

/**
 * Rehabify Care plans and check-ins (build prompts P9 and P10). The member isn't signed in: the
 * token from their link (/care/plan/<token> or /care/followup/<token>) is the key, sent in the
 * body (never in a query string, so it stays out of logs). Convex keeps only its hash.
 *
 *   POST view            { token }                                    the plan page
 *   POST log             { token, itemIndex, painScore? }             an exercise done today, or today's pain (itemIndex -1)
 *   POST help            { token, channel, bestTime?, note? }         "Talk to a clinician" from the plan
 *   POST grant           { token, version, clipIds }                  keys for the plan's 3D demonstrations
 *   POST checkin         { token }                                    the check-in page
 *   POST checkin-submit  { token, answers, adherence, satisfaction? } the check-in's answers
 */
export const dynamic = "force-dynamic";

type Any = Record<string, unknown>;
const plans = <T extends "query" | "mutation">(kind: T, name: string) => makeFunctionReference<T, Any, Any>(`carePlans:${name}`);
const followUps = <T extends "query" | "mutation">(kind: T, name: string) => makeFunctionReference<T, Any, Any>(`careFollowUps:${name}`);
const refs = {
  view: plans("query", "planView"),
  log: plans("mutation", "logFromPlan"),
  help: followUps("mutation", "requestClinicianFromPlan"),
  checkin: followUps("query", "checkInView"),
  submit: followUps("mutation", "submitCheckIn"),
  grant: makeFunctionReference<"mutation", Any, Any>("exerciseLibrary:requestViewerGrant"),
};

const LIMITS: Record<string, RateLimitTier> = {
  view: "public_query",
  log: "public_query",
  help: "public_query",
  grant: "public_query",
  checkin: "public_query",
  "checkin-submit": "public_form",
};

const convex = () => new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!.trim());
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

function failure(e: unknown) {
  const data = (e as { data?: unknown })?.data;
  if (typeof data !== "string") console.error("care plan api failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown");
  return NextResponse.json({ error: typeof data === "string" ? data : "Something went wrong. Please try again." }, { status: typeof data === "string" ? 400 : 500 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const tier = LIMITS[action];
  if (!tier) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const limit = await checkRateLimit(`care-plan:${action}:${getClientIp(req)}`, tier);
  if (!limit.success) return createRateLimitResponse({ rateLimitResult: limit, customMessage: "Too many tries. Please wait a few minutes." });

  const body = ((await req.json().catch(() => ({}))) ?? {}) as Any;
  const token = str(body.token, 128);
  if (!token) return NextResponse.json({ error: "This link isn't complete. Open it from Joy's message again." }, { status: 400 });
  const serverSecret = convexServerSecret();
  const noStore = { headers: { "Cache-Control": "no-store" } };

  try {
    switch (action) {
      case "view":
        return NextResponse.json(await convex().query(refs.view, { serverSecret, token }), noStore);
      case "log": {
        const itemIndex = Number(body.itemIndex);
        const painScore = body.painScore === undefined || body.painScore === null ? undefined : Number(body.painScore);
        return NextResponse.json(await convex().mutation(refs.log, { serverSecret, token, itemIndex, ...(painScore !== undefined ? { painScore } : {}) }));
      }
      case "help": {
        const channel = (CONTACT_CHANNELS as readonly string[]).includes(body.channel as string) ? body.channel : "whatsapp_call";
        const bestTime = (BEST_TIMES as readonly string[]).includes(body.bestTime as string) ? body.bestTime : undefined;
        return NextResponse.json(await convex().mutation(refs.help, { serverSecret, token, channel, bestTime, note: str(body.note, 500) || undefined }));
      }
      case "grant": {
        const clipIds = Array.isArray(body.clipIds) ? body.clipIds.filter((c): c is string => typeof c === "string").slice(0, 12) : [];
        return NextResponse.json(await convex().mutation(refs.grant, { version: str(body.version, 20), clipIds, care: { token } }), noStore);
      }
      case "checkin":
        return NextResponse.json(await convex().query(refs.checkin, { serverSecret, token }), noStore);
      case "checkin-submit": {
        const raw = (body.answers ?? {}) as Any;
        const answers: Any = {};
        for (const [nodeId, value] of Object.entries(raw).slice(0, 10)) {
          const a = cleanAnswer(value);
          if (a !== null) answers[nodeId.slice(0, 64)] = a;
        }
        const satisfaction = body.satisfaction === undefined || body.satisfaction === null ? undefined : Number(body.satisfaction);
        return NextResponse.json(
          await convex().mutation(refs.submit, { serverSecret, token, answers, adherence: str(body.adherence, 20), ...(satisfaction !== undefined ? { satisfaction } : {}) })
        );
      }
    }
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch (e) {
    return failure(e);
  }
}
