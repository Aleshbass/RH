import { createHash, randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { checkRateLimit, createRateLimitResponse, getClientIp, type RateLimitTier } from "@/lib/rate-limiter";
import { convexServerSecret } from "@/lib/convex-server-secret";
import { cleanAnswer, CONTACT_CHANNELS, BEST_TIMES } from "@/lib/care/session/view";

/**
 * Rehabify Care member API (build prompt P5). The browser calls these; they call Convex with the
 * server secret. The member's session token lives only in an httpOnly cookie (never readable by
 * page scripts); Convex stores only its hash. Tokens never appear in logs or analytics.
 *
 *   POST open          { token }                                   what /care/<token> shows
 *   POST begin         { token, consents, birthYear, locale }      start the session (sets the cookie)
 *   POST resume        { token }                                   come back to a check (sets the cookie)
 *   POST demo          { }                                         /care/demo session (sets the cookie)
 *   POST verify-start  { method, enroleeRef?, phone? }             start the phone check
 *   POST verify-check  { code }                                    the SMS code
 *   GET  verify-status                                             polled while on WhatsApp
 *   GET  session                                                   the session for /care/session
 *
 * The guided check (P7; convex/careSession.ts):
 *   GET  check                                                     the current question or outcome
 *   GET  facilities?state=                                         urgent screen: the HMO's facilities in a state
 *   POST check-start   { }                                         the Start tap
 *   POST answer        { nodeId, answer, clientEventId }           one answer (a repeated clientEventId is ignored)
 *   POST undo          { clientEventId }                           "Change my last answer"
 *   POST help          { channel, bestTime?, phone?, clientEventId } "Talk to a clinician"
 *   POST urgent        { clientEventId }                           "I need urgent help" inside a check
 *   POST telemetry     { items }                                   player events, no health data
 *
 * After the check (P9):
 *   POST plan-link     { }                                         "Open my plan": a link to /care/plan/<token>
 *   POST case-update   { action: cancel | note, note? }            the member cancels their request or adds a note
 */
export const dynamic = "force-dynamic";

const COOKIE = "rh_care_s";
const SESSION_MAX_AGE_S = 72 * 60 * 60;

type Any = Record<string, unknown>;
const ref = <T extends "query" | "mutation" | "action">(kind: T, name: string) => makeFunctionReference<T, Any, Any>(`careMember:${name}`);
const refs = {
  openLink: ref("mutation", "openLink"),
  beginSession: ref("mutation", "beginSession"),
  resumeSession: ref("mutation", "resumeSession"),
  startPublicDemo: ref("mutation", "startPublicDemo"),
  startVerification: ref("action", "startVerification"),
  checkSmsCode: ref("mutation", "checkSmsCode"),
  verificationStatus: ref("query", "verificationStatus"),
  getSession: ref("query", "getSession"),
};
const checkRef = <T extends "query" | "mutation">(kind: T, name: string) => makeFunctionReference<T, Any, Any>(`careSession:${name}`);
const check = {
  view: checkRef("query", "view"),
  facilities: checkRef("query", "urgentFacilities"),
  start: checkRef("mutation", "start"),
  answer: checkRef("mutation", "answer"),
  undo: checkRef("mutation", "undo"),
  help: checkRef("mutation", "requestHuman"),
  urgent: checkRef("mutation", "urgentHelp"),
  track: checkRef("mutation", "track"),
};
const after = {
  planLink: makeFunctionReference<"mutation", Any, Any>("carePlans:linkForSession"),
  caseUpdate: makeFunctionReference<"mutation", Any, Any>("careClinician:memberCaseUpdate"),
};
const CHECK_ACTIONS = new Set(["check-start", "answer", "undo", "help", "urgent", "telemetry", "plan-link", "case-update"]);

const LIMITS: Record<string, RateLimitTier> = {
  open: "public_query",
  begin: "public_form",
  resume: "public_form",
  demo: "public_form",
  "verify-start": "public_form",
  "verify-check": "public_query",
  // The check: generous, and never tight enough to stop "Talk to a clinician" or "I need urgent help"
  "check-start": "public_query",
  answer: "public_query",
  undo: "public_query",
  help: "public_query",
  urgent: "public_query",
  telemetry: "public_query",
  "plan-link": "public_query",
  "case-update": "public_form",
};

const convex = () => new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!.trim());
const newSessionToken = () => randomBytes(32).toString("base64url");
const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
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

function withSessionCookie(res: NextResponse, token: string) {
  res.cookies.set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  });
  return res;
}

/** A ConvexError's message for the member, or a plain fallback (never the internals). */
function failure(e: unknown, status = 400) {
  const data = (e as { data?: unknown })?.data;
  const message = typeof data === "string" ? data : "Something went wrong. Please try again.";
  if (typeof data !== "string") console.error("care member api failed:", e instanceof Error ? e.message.slice(0, 200) : "unknown");
  return NextResponse.json({ error: message }, { status: typeof data === "string" ? status : 500 });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const tier = LIMITS[action];
  if (!tier) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const limit = await checkRateLimit(`care:${action}:${getClientIp(req)}`, tier);
  if (!limit.success) return createRateLimitResponse({ rateLimitResult: limit, customMessage: "Too many tries. Please wait a few minutes." });

  const body = ((await req.json().catch(() => ({}))) ?? {}) as Any;
  const serverSecret = convexServerSecret();
  const sessionToken = req.cookies.get(COOKIE)?.value ?? "";

  if (CHECK_ACTIONS.has(action) && !sessionToken) {
    return NextResponse.json({ error: "This session has ended. Please open your link again." }, { status: 401 });
  }
  const clientEventId = str(body.clientEventId, 64);

  try {
    switch (action) {
      case "check-start":
        return NextResponse.json(await convex().mutation(check.start, { serverSecret, sessionToken }));
      case "answer": {
        const answer = cleanAnswer(body.answer);
        if (answer === null) return NextResponse.json({ error: "That answer didn't go through. Please try again." }, { status: 400 });
        return NextResponse.json(await convex().mutation(check.answer, { serverSecret, sessionToken, nodeId: str(body.nodeId, 64), answer, clientEventId }));
      }
      case "undo":
        return NextResponse.json(await convex().mutation(check.undo, { serverSecret, sessionToken, clientEventId }));
      case "help": {
        const channel = (CONTACT_CHANNELS as readonly string[]).includes(body.channel as string) ? body.channel : "whatsapp_call";
        const bestTime = (BEST_TIMES as readonly string[]).includes(body.bestTime as string) ? body.bestTime : undefined;
        return NextResponse.json(
          await convex().mutation(check.help, { serverSecret, sessionToken, channel, bestTime, phone: str(body.phone, 30) || undefined, clientEventId })
        );
      }
      case "urgent":
        return NextResponse.json(await convex().mutation(check.urgent, { serverSecret, sessionToken, clientEventId }));
      case "telemetry": {
        const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];
        if (items.length) await convex().mutation(check.track, { serverSecret, sessionToken, items });
        return new NextResponse(null, { status: 204 });
      }
      case "plan-link": {
        const token = newSessionToken();
        await convex().mutation(after.planLink, { serverSecret, sessionToken, tokenHash: hashToken(token) });
        return NextResponse.json({ url: `/care/plan/${token}` });
      }
      case "case-update": {
        const updateAction = body.action === "cancel" ? "cancel" : "note";
        return NextResponse.json(await convex().mutation(after.caseUpdate, { serverSecret, sessionToken, action: updateAction, note: str(body.note, 1000) || undefined }));
      }
      case "open":
        return NextResponse.json(await convex().mutation(refs.openLink, { serverSecret, token: str(body.token, 128) }));
      case "begin": {
        const token = newSessionToken();
        const c = (body.consents ?? {}) as Any;
        const result = await convex().mutation(refs.beginSession, {
          serverSecret,
          token: str(body.token, 128),
          sessionTokenHash: hashToken(token),
          consents: {
            health_data: c.health_data === true,
            share_with_clinician: c.share_with_clinician === true,
            share_outcome_with_hmo: c.share_outcome_with_hmo === true,
            whatsapp_followup: c.whatsapp_followup === true,
          },
          birthYear: Number(body.birthYear),
          locale: str(body.locale, 8) || "en",
        });
        return withSessionCookie(NextResponse.json(result), token);
      }
      case "resume": {
        const token = newSessionToken();
        const result = await convex().mutation(refs.resumeSession, { serverSecret, token: str(body.token, 128), sessionTokenHash: hashToken(token) });
        return withSessionCookie(NextResponse.json(result), token);
      }
      case "demo": {
        const token = newSessionToken();
        const result = await convex().mutation(refs.startPublicDemo, { serverSecret, sessionTokenHash: hashToken(token), locale: "en" });
        return withSessionCookie(NextResponse.json(result), token);
      }
      case "verify-start": {
        if (!sessionToken) return NextResponse.json({ error: "This session has ended. Please open your link again." }, { status: 401 });
        const method = body.method === "sms" ? "sms" : "whatsapp";
        return NextResponse.json(
          await convex().action(refs.startVerification, {
            serverSecret,
            sessionToken,
            method,
            enroleeRef: str(body.enroleeRef, 64) || undefined,
            phone: str(body.phone, 30) || undefined,
          })
        );
      }
      case "verify-check": {
        if (!sessionToken) return NextResponse.json({ error: "This session has ended. Please open your link again." }, { status: 401 });
        return NextResponse.json(await convex().mutation(refs.checkSmsCode, { serverSecret, sessionToken, code: str(body.code, 12) }));
      }
    }
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch (e) {
    return failure(e);
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const sessionToken = req.cookies.get(COOKIE)?.value ?? "";
  if (!sessionToken) {
    const empty = action === "session" || action === "check" ? null : action === "facilities" ? [] : { state: "ended" };
    return NextResponse.json(empty, { headers: { "Cache-Control": "no-store" } });
  }
  const serverSecret = convexServerSecret();
  try {
    if (action === "verify-status") {
      return NextResponse.json(await convex().query(refs.verificationStatus, { serverSecret, sessionToken }), { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "session") {
      return NextResponse.json(await convex().query(refs.getSession, { serverSecret, sessionToken }), { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "check") {
      return NextResponse.json(await convex().query(check.view, { serverSecret, sessionToken }), { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "facilities") {
      const state = str(req.nextUrl.searchParams.get("state"), 40);
      return NextResponse.json(await convex().query(check.facilities, { serverSecret, sessionToken, state }), { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch (e) {
    return failure(e);
  }
}
