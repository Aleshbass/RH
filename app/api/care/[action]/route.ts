import { createHash, randomBytes } from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { checkRateLimit, createRateLimitResponse, getClientIp, type RateLimitTier } from "@/lib/rate-limiter";
import { convexServerSecret } from "@/lib/convex-server-secret";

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

const LIMITS: Record<string, RateLimitTier> = {
  open: "public_query",
  begin: "public_form",
  resume: "public_form",
  demo: "public_form",
  "verify-start": "public_form",
  "verify-check": "public_query",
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

  try {
    switch (action) {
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
  if (!sessionToken) return NextResponse.json(action === "session" ? null : { state: "ended" }, { headers: { "Cache-Control": "no-store" } });
  const serverSecret = convexServerSecret();
  try {
    if (action === "verify-status") {
      return NextResponse.json(await convex().query(refs.verificationStatus, { serverSecret, sessionToken }), { headers: { "Cache-Control": "no-store" } });
    }
    if (action === "session") {
      return NextResponse.json(await convex().query(refs.getSession, { serverSecret, sessionToken }), { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch (e) {
    return failure(e);
  }
}
