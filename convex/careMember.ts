/**
 * The member's way in (Rehabify Care, build prompt P5): open a link, read the notice and consent,
 * prove the phone number, then a session starts. Members have no Rehabify login.
 *
 * Only our Next.js routes call these (server secret). The browser never sees the session token:
 * it's an httpOnly cookie the route reads and passes here; Convex stores only its hash. Phone
 * checks: "Verify with WhatsApp" (the member sends a code to Joy, who confirms it came from the
 * expected number; joyOperations care_verify) or a 6-digit SMS code through Twilio.
 *
 * Fail safe: anything unclear (under 18, cover not active) becomes a clinician case, never a
 * silent block. Demo sessions use no real data, skip the phone check and are deleted after a day.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { assertServerCaller } from "./helpers/serverSecret";
import {
  appendCareEvent,
  getCareFlags,
  getMemberSessionFromToken,
  logCareAudit,
  requireMemberSession,
  resolveAccessLink,
  SESSION_ENDED,
} from "./helpers/careOrg";
import { recordBillable } from "./helpers/careCases";
import { wipeSession } from "./careDemo";
import { TRANSLATED_LOCALES, translationFor } from "../lib/care/i18n/translations";
import { allocateRehabifyId, ensureUserNumbers } from "./helpers/rehabifyIds";
import { sha256Hex } from "./helpers/exerciseCrypto";
import { joyWhatsAppNumber } from "./helpers/partnerShared";
import { normalizeNigerianPhone } from "../lib/care/hmoApplication";
import { MEMBER_CONSENTS, MEMBER_NOTICE_VERSION, type MemberConsentKey } from "../lib/care/memberNotice";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const SESSION_TTL_MS = 72 * HOUR;
export const VERIFY_TTL_MS = 10 * MINUTE;
export const VERIFY_MAX_ATTEMPTS = 5;
export const VERIFY_SENDS_PER_HOUR = 3;
export const DEMO_TTL_MS = 24 * HOUR;
export const CLINICIAN_SLA_MS = 24 * HOUR;

type Ctx = QueryCtx | MutationCtx;

// ── Shared ──────────────────────────────────────────────────────────────────────────────────────

export function maskPhone(e164: string) {
  return e164.length > 8 ? `${e164.slice(0, 7)} *** ${e164.slice(-2)}` : "***";
}

export async function branding(ctx: Ctx, org: Doc<"organisations"> | null) {
  if (!org) return null;
  return {
    name: org.name,
    logoUrl: org.branding?.logoStorageId ? await ctx.storage.getUrl(org.branding.logoStorageId) : null,
    primaryColor: org.branding?.primaryColor ?? null,
    emergencyNumber: org.emergencyNumber ?? null,
    memberWhatsapp: org.memberContact?.whatsapp ?? null,
    memberPhone: org.memberContact?.phone ?? null,
  };
}

/**
 * The pathway version an organisation's new sessions start on: its first enabled, published one.
 * The sales demo HMO (organisations.isDemo, careDemo.ts) runs the newest version, signed off or
 * not, like the public demo: its members and sessions are demo rows. A test organisation
 * (organisations.isTest, set by an admin) runs the signed-off version when there is one, and the
 * newest draft until then; its sessions are real.
 */
async function pathwayVersionFor(ctx: Ctx, org: Doc<"organisations">): Promise<Id<"pathwayVersions"> | null> {
  if (org.isTest && !org.isDemo) {
    for (const id of org.enabledPathwayIds) {
      const p = await ctx.db.get(id);
      const published = p?.latestPublishedVersionId ? await ctx.db.get(p.latestPublishedVersionId) : null;
      if (published?.status === "published") return published._id;
      const newest = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", id)).order("desc").first();
      if (newest) return newest._id;
    }
    return null;
  }
  if (org.isDemo) {
    for (const id of org.enabledPathwayIds) {
      const newest = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", id)).order("desc").first();
      if (newest) return newest._id;
    }
    return null;
  }
  for (const id of org.enabledPathwayIds) {
    const p = await ctx.db.get(id);
    const version = p?.latestPublishedVersionId ? await ctx.db.get(p.latestPublishedVersionId) : null;
    if (version?.status === "published") return version._id;
  }
  return null;
}

/**
 * The languages a member can choose. Nigerian languages are drafts until a native speaker reviews
 * them (lib/care/i18n/translations.ts), so before that they're offered only on demo and test
 * organisations and sales demo links.
 */
async function languagesFor(ctx: Ctx, org: Doc<"organisations">, demoLink: boolean): Promise<string[]> {
  const versionId = await pathwayVersionFor(ctx, org);
  const version = versionId ? await ctx.db.get(versionId) : null;
  const pathwayId = (version?.definition as { meta?: { id?: string } } | undefined)?.meta?.id;
  if (!pathwayId) return ["en"];
  const tryOut = demoLink || org.isDemo === true || org.isTest === true;
  return ["en", ...TRANSLATED_LOCALES.filter((l) => {
    const t = translationFor(pathwayId, l);
    return !!t && (t.review === "reviewed" || tryOut);
  })];
}

/** For demos: the newest version of any pathway, signed off or not (demos carry no real data). */
async function demoPathwayVersion(ctx: Ctx): Promise<Id<"pathwayVersions"> | null> {
  const latest = await ctx.db.query("pathwayVersions").order("desc").first();
  return latest?._id ?? null;
}

async function openClinicianCase(
  ctx: MutationCtx,
  session: Doc<"careSessions">,
  reasonCodes: string[],
  now: number
): Promise<string> {
  const caseRef = await allocateRehabifyId(ctx, "case");
  await ctx.db.insert("careCases", {
    caseRef,
    sessionId: session._id,
    orgId: session.orgId,
    patientId: session.patientId,
    trigger: "engine",
    mode: "video",
    priority: "normal",
    status: "open",
    summary: { reasonCodes },
    slaDueAt: now + CLINICIAN_SLA_MS,
    isDemo: session.isDemo,
    createdAt: now,
    updatedAt: now,
  });
  return caseRef;
}

type LinkState = "ok" | "not_found" | "revoked" | "expired" | "used_up" | "full" | "resume" | "completed" | "opening_soon" | "care_disabled";

/** A member link's session they can come back to: not finished, started within the last 72 hours. */
async function resumableSession(ctx: Ctx, linkId: Id<"accessLinks">, now: number) {
  const sessions = await ctx.db.query("careSessions").withIndex("by_access_link", (q) => q.eq("accessLinkId", linkId)).collect();
  const latest = sessions.sort((a, b) => b.startedAt - a.startedAt)[0];
  if (!latest) return { session: null, completed: false };
  const done = ["completed", "escalated_human", "escalated_urgent", "abandoned"].includes(latest.status);
  if (done) return { session: null, completed: true };
  return { session: latest.startedAt + SESSION_TTL_MS > now ? latest : null, completed: false };
}

// ── Opening a link ──────────────────────────────────────────────────────────────────────────────

/** What /care/<token> shows. Counts the open. */
export const openLink = mutation({
  args: { serverSecret: v.string(), token: v.string() },
  handler: async (ctx, args): Promise<{ state: LinkState; kind?: "member" | "cohort" | "demo"; org?: Awaited<ReturnType<typeof branding>>; maskedPhone?: string; languages?: string[] }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    if ((await getCareFlags(ctx, null)).careDisabled) return { state: "care_disabled" };
    const res = await resolveAccessLink(ctx, args.token, now);
    if (!res.ok) {
      if (res.reason !== "used_up") return { state: res.reason };
      // A personal link already used: they may come back to their check
      const tokenHash = await sha256Hex(args.token);
      const link = await ctx.db.query("accessLinks").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
      if (link?.kind === "member") {
        const { session, completed } = await resumableSession(ctx, link._id, now);
        const org = await ctx.db.get(link.orgId);
        if (session) return { state: "resume", kind: "member", org: await branding(ctx, org) };
        if (completed) return { state: "completed", kind: "member", org: await branding(ctx, org) };
      }
      if (link?.kind === "cohort") return { state: "full", kind: "cohort", org: await branding(ctx, await ctx.db.get(link.orgId)) };
      return { state: "used_up" };
    }
    const link = res.link;
    const org = await ctx.db.get(link.orgId);
    if (!org) return { state: "not_found" };
    const flags = await getCareFlags(ctx, org);
    if (link.kind !== "demo" && (!flags.orgOpen || !(await pathwayVersionFor(ctx, org)))) {
      return { state: "opening_soon", kind: link.kind, org: await branding(ctx, org) };
    }
    await ctx.db.patch(link._id, { openCount: link.openCount + 1 });
    let maskedPhone: string | undefined;
    if (link.kind === "member" && link.enroleeId) {
      const enrolee = await ctx.db.get(link.enroleeId);
      if (enrolee) maskedPhone = maskPhone(enrolee.phoneE164);
    }
    return { state: "ok", kind: link.kind, org: await branding(ctx, org), maskedPhone, languages: await languagesFor(ctx, org, link.kind === "demo") };
  },
});

// ── Starting a session ──────────────────────────────────────────────────────────────────────────

const consentsV = v.object({
  health_data: v.boolean(),
  share_with_clinician: v.boolean(),
  share_outcome_with_hmo: v.boolean(),
  whatsapp_followup: v.boolean(),
});

/**
 * After the notice: records the consents and starts the session (waiting for the phone check).
 * Under-18s go straight to a clinician. Demo links start a demo session instead.
 */
export const beginSession = mutation({
  args: {
    serverSecret: v.string(),
    token: v.string(),
    sessionTokenHash: v.string(),
    consents: consentsV,
    birthYear: v.number(),
    locale: v.string(),
  },
  handler: async (ctx, args): Promise<{ next: "verify" | "session" | "escalated"; caseRef?: string }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    if ((await getCareFlags(ctx, null)).careDisabled) throw new ConvexError("Rehabify Care is paused right now. Please call Rehabify on 0806 152 5811.");
    const res = await resolveAccessLink(ctx, args.token, now);
    if (!res.ok) throw new ConvexError("This link can't be used any more.");
    const link = res.link;
    const org = await ctx.db.get(link.orgId);
    if (!org) throw new ConvexError("This link can't be used any more.");
    const locale = ["en", "pcm", "yo", "ha", "ig"].includes(args.locale) ? args.locale : "en";

    if (link.kind === "demo") {
      const pathwayVersionId = await demoPathwayVersion(ctx);
      if (!pathwayVersionId) throw new ConvexError("The demo isn't ready yet.");
      await ctx.db.insert("careSessions", {
        orgId: org._id,
        accessLinkId: link._id,
        pathwayVersionId,
        status: "verified",
        locale,
        isDemo: true,
        sessionTokenHash: args.sessionTokenHash,
        sessionExpiresAt: now + DEMO_TTL_MS,
        verifiedAt: now,
        verifiedMethod: "none",
        eventSeq: 0,
        startedAt: now,
        lastActiveAt: now,
      });
      await ctx.db.patch(link._id, { usedCount: link.usedCount + 1, startedCount: link.startedCount + 1 });
      return { next: "session" };
    }

    if (!(await getCareFlags(ctx, org)).orgOpen) throw new ConvexError("Your HMO's Rehabify Care isn't open yet.");
    const pathwayVersionId = await pathwayVersionFor(ctx, org);
    if (!pathwayVersionId) throw new ConvexError("Your HMO's Rehabify Care isn't open yet.");
    for (const c of MEMBER_CONSENTS) {
      if (c.required && !args.consents[c.key]) throw new ConvexError("Please tick the two required boxes to continue.");
    }
    const year = new Date(now).getUTCFullYear();
    if (!Number.isInteger(args.birthYear) || args.birthYear < year - 120 || args.birthYear > year) throw new ConvexError("Enter the year you were born, e.g. 1985.");

    const sessionId = await ctx.db.insert("careSessions", {
      orgId: org._id,
      enroleeId: link.kind === "member" ? link.enroleeId : undefined,
      accessLinkId: link._id,
      pathwayVersionId,
      status: "consented",
      locale,
      isDemo: org.isDemo === true,
      sessionTokenHash: args.sessionTokenHash,
      sessionExpiresAt: now + SESSION_TTL_MS,
      birthYear: args.birthYear,
      eventSeq: 0,
      startedAt: now,
      lastActiveAt: now,
    });
    const granted = (Object.keys(args.consents) as MemberConsentKey[]).filter((k) => args.consents[k]);
    for (const type of granted) {
      await ctx.db.insert("careConsents", { type, version: MEMBER_NOTICE_VERSION, sessionId, orgId: org._id, grantedAt: now });
    }
    await appendCareEvent(ctx, sessionId, { type: "consent_given", payload: { consents: granted, version: MEMBER_NOTICE_VERSION }, actor: "member" }, now);

    // Under 18 (by year of birth, so possibly 17): a clinician, never the self-guided path
    if (year - args.birthYear < 18) {
      const session = (await ctx.db.get(sessionId))!;
      const caseRef = await openClinicianCase(ctx, session, ["UNDER_18"], now);
      await ctx.db.patch(sessionId, { status: "escalated_human" });
      await appendCareEvent(ctx, sessionId, { type: "escalated", payload: { reasonCodes: ["UNDER_18"], caseRef }, actor: "system" }, now);
      return { next: "escalated", caseRef };
    }
    return { next: "verify" };
  },
});

/** Coming back to a personal link's check on a new device or browser: a new session cookie, and the phone check again. */
export const resumeSession = mutation({
  args: { serverSecret: v.string(), token: v.string(), sessionTokenHash: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const tokenHash = await sha256Hex(args.token);
    const link = await ctx.db.query("accessLinks").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
    if (!link || link.kind !== "member" || link.revokedAt) throw new ConvexError("This link can't be used any more.");
    const { session } = await resumableSession(ctx, link._id, now);
    if (!session) throw new ConvexError("This check has ended. Ask your HMO for a new link.");
    await ctx.db.patch(session._id, { sessionTokenHash: args.sessionTokenHash, reverifyRequired: true });
    await appendCareEvent(ctx, session._id, { type: "resume_started", actor: "member" }, now);
    return { next: "verify" as const };
  },
});

/** /care/demo: a demo session with synthetic data (no organisation, no phone check, deleted after a day). */
export const startPublicDemo = mutation({
  args: { serverSecret: v.string(), sessionTokenHash: v.string(), locale: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    if ((await getCareFlags(ctx, null)).careDisabled) throw new ConvexError("Rehabify Care is paused right now.");
    const pathwayVersionId = await demoPathwayVersion(ctx);
    if (!pathwayVersionId) throw new ConvexError("The demo isn't ready yet.");
    await ctx.db.insert("careSessions", {
      pathwayVersionId,
      status: "verified",
      locale: "en",
      isDemo: true,
      sessionTokenHash: args.sessionTokenHash,
      sessionExpiresAt: now + DEMO_TTL_MS,
      verifiedAt: now,
      verifiedMethod: "none",
      eventSeq: 0,
      startedAt: now,
      lastActiveAt: now,
    });
    return { next: "session" as const };
  },
});

// ── Phone check ─────────────────────────────────────────────────────────────────────────────────

const WA_ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";

function randomFrom(alphabet: string, length: number) {
  const limit = Math.floor(256 / alphabet.length) * alphabet.length;
  let out = "";
  const buf = new Uint8Array(1);
  while (out.length < length) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) out += alphabet[buf[0] % alphabet.length];
  }
  return out;
}

const waHash = (code: string) => sha256Hex(`care-wa:${code.toUpperCase()}`);
const smsHash = (sessionId: string, code: string) => sha256Hex(`care-sms:${sessionId}:${code}`);

const storeVerificationRef = makeFunctionReference<
  "mutation",
  { sessionToken: string; method: "whatsapp" | "sms"; code: string; enroleeRef?: string; phone?: string },
  { phoneE164: string; maskedPhone: string }
>("careMember:storeVerificationInternal");

function smsConfigured() {
  return !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM_NUMBER));
}

/**
 * Starts a phone check. WhatsApp: returns a wa.me link with the code typed in, for the member to
 * send to Joy. SMS: texts a 6-digit code. Codes last 10 minutes; 3 per hour per session.
 */
export const startVerification = action({
  args: {
    serverSecret: v.string(),
    sessionToken: v.string(),
    method: v.union(v.literal("whatsapp"), v.literal("sms")),
    enroleeRef: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ maskedPhone: string; waUrl?: string; code?: string }> => {
    assertServerCaller(args.serverSecret);
    if (args.method === "sms" && !smsConfigured()) throw new ConvexError("Text-message codes aren't available right now. Please use WhatsApp.");
    const code = args.method === "sms" ? randomFrom("0123456789", 6) : randomFrom(WA_ALPHABET, 6);
    const stored = await ctx.runMutation(storeVerificationRef, {
      sessionToken: args.sessionToken,
      method: args.method,
      code,
      enroleeRef: args.enroleeRef,
      phone: args.phone,
    });
    if (args.method === "whatsapp") {
      const text = `Verify me: ${code}`;
      return { maskedPhone: stored.maskedPhone, code, waUrl: `https://wa.me/${joyWhatsAppNumber()}?text=${encodeURIComponent(text)}` };
    }
    const sid = process.env.TWILIO_ACCOUNT_SID!;
    const token = process.env.TWILIO_AUTH_TOKEN!;
    const body = new URLSearchParams({ To: stored.phoneE164, Body: `Your Rehabify code is ${code}. It works for 10 minutes. Don't share it with anyone.` });
    if (process.env.TWILIO_MESSAGING_SERVICE_SID) body.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
    else body.set("From", process.env.TWILIO_FROM_NUMBER!);
    try {
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
        method: "POST",
        headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      // Status only: never log the number or the code
      if (!res.ok) {
        console.error("care sms: Twilio refused", res.status);
        throw new ConvexError("We couldn't send a text right now. Please use WhatsApp, or try again in a minute.");
      }
    } catch (e) {
      if (e instanceof ConvexError) throw e;
      throw new ConvexError("We couldn't send a text right now. Please use WhatsApp, or try again in a minute.");
    }
    return { maskedPhone: stored.maskedPhone };
  },
});

export const storeVerificationInternal = internalMutation({
  args: {
    sessionToken: v.string(),
    method: v.union(v.literal("whatsapp"), v.literal("sms")),
    code: v.string(),
    enroleeRef: v.optional(v.string()),
    phone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const session = await requireMemberSession(ctx, args.sessionToken, now);
    // The public demo skips the phone check; the demo HMO's members do it for real
    if (session.isDemo && session.verifiedMethod === "none") throw new ConvexError("Demos don't need a phone check.");
    if (session.verifiedAt && !session.reverifyRequired) throw new ConvexError("Your number is already confirmed.");
    if (session.status !== "consented" && !session.reverifyRequired) throw new ConvexError(SESSION_ENDED);

    const recent = await ctx.db.query("careVerifications").withIndex("by_session", (q) => q.eq("sessionId", session._id).gt("createdAt", now - HOUR)).collect();
    if (recent.length >= VERIFY_SENDS_PER_HOUR) throw new ConvexError("You've asked for 3 codes in the last hour. Please wait a little, or message Rehabify for help.");

    const link = session.accessLinkId ? await ctx.db.get(session.accessLinkId) : null;
    if (!link) throw new ConvexError(SESSION_ENDED);
    let phoneE164: string | null = null;
    let enroleeRef: string | undefined;
    const enrolee = session.enroleeId ? await ctx.db.get(session.enroleeId) : null;
    if (enrolee) {
      // A personal link, or coming back to a check: the number on the roster
      phoneE164 = enrolee.phoneE164;
    } else if (link.kind === "cohort") {
      phoneE164 = normalizeNigerianPhone(args.phone ?? "");
      enroleeRef = (args.enroleeRef ?? "").trim().slice(0, 64);
      if (!phoneE164 || !enroleeRef) throw new ConvexError("Enter your member ID and a Nigerian phone number.");
      const org = await ctx.db.get(link.orgId);
      if ((org?.rosterCount ?? 0) > 0) {
        const match = await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", link.orgId).eq("enroleeRef", enroleeRef!)).first();
        // One message for "no such member" and "wrong phone", so neither can be probed
        if (!match || match.phoneE164 !== phoneE164) throw new ConvexError("We couldn't match that member ID and phone number. Check them, or ask your HMO.");
      }
    }
    if (!phoneE164) throw new ConvexError("We don't have a phone number for this link. Please ask your HMO.");

    for (const old of recent) if (old.status === "pending") await ctx.db.patch(old._id, { status: "expired" });
    await ctx.db.insert("careVerifications", {
      sessionId: session._id,
      method: args.method,
      phoneE164,
      enroleeRef,
      codeHash: args.method === "sms" ? await smsHash(session._id, args.code) : await waHash(args.code),
      expiresAt: now + VERIFY_TTL_MS,
      attempts: 0,
      status: "pending",
      createdAt: now,
    });
    await appendCareEvent(ctx, session._id, { type: "verification_started", payload: { method: args.method }, actor: "member" }, now);
    return { phoneE164, maskedPhone: maskPhone(phoneE164) };
  },
});

/** The 6-digit SMS code the member typed. Five tries per code. */
export const checkSmsCode = mutation({
  args: { serverSecret: v.string(), sessionToken: v.string(), code: v.string() },
  handler: async (ctx, args): Promise<{ verified: boolean; next?: "session" | "escalated" | "over_cap"; attemptsLeft?: number }> => {
    assertServerCaller(args.serverSecret);
    const now = Date.now();
    const session = await requireMemberSession(ctx, args.sessionToken, now);
    const latest = (await ctx.db.query("careVerifications").withIndex("by_session", (q) => q.eq("sessionId", session._id)).order("desc").first());
    if (!latest || latest.method !== "sms" || latest.status !== "pending") throw new ConvexError("Ask for a new code first.");
    if (latest.expiresAt <= now) {
      await ctx.db.patch(latest._id, { status: "expired" });
      throw new ConvexError("That code has expired. Ask for a new one.");
    }
    if (latest.attempts >= VERIFY_MAX_ATTEMPTS) throw new ConvexError("Too many wrong codes. Wait an hour, or message Rehabify for help.");
    if (!/^\d{6}$/.test(args.code.trim()) || (await smsHash(session._id, args.code.trim())) !== latest.codeHash) {
      const attempts = latest.attempts + 1;
      await ctx.db.patch(latest._id, { attempts, status: attempts >= VERIFY_MAX_ATTEMPTS ? "failed" : "pending" });
      return { verified: false, attemptsLeft: Math.max(VERIFY_MAX_ATTEMPTS - attempts, 0) };
    }
    const next = await completeVerification(ctx, latest, now);
    return { verified: true, next };
  },
});

/**
 * Joy's side of "Verify with WhatsApp" (joyOperations care_verify): the code arrived from
 * `senderPhone`. It must be the number the check expects.
 */
export async function confirmWhatsAppCode(ctx: MutationCtx, args: { code: string; senderPhone: string }) {
  const now = Date.now();
  const code = args.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return { verified: false, reason: "invalid" as const };
  const hash = await waHash(code);
  const pending = await ctx.db.query("careVerifications").withIndex("by_code_hash", (q) => q.eq("codeHash", hash)).collect();
  const match = pending.find((p) => p.status === "pending" && p.method === "whatsapp" && p.expiresAt > now);
  if (!match) return { verified: false, reason: "expired_or_unknown" as const };
  if (match.phoneE164 !== args.senderPhone) {
    const attempts = match.attempts + 1;
    await ctx.db.patch(match._id, { attempts, status: attempts >= VERIFY_MAX_ATTEMPTS ? "failed" : "pending" });
    return { verified: false, reason: "wrong_number" as const };
  }
  const next = await completeVerification(ctx, match, now);
  return { verified: true, next };
}

/**
 * Recording the sales demo (command line only): confirms the newest waiting "Verify with WhatsApp"
 * of a made-up demo HMO member, as if the code had arrived from their number. Refuses anything that
 * isn't a demo session of the demo HMO, so it can never verify a real member.
 */
export const confirmDemoVerificationInternal = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const recent = await ctx.db.query("careSessions").withIndex("by_demo_started", (q) => q.eq("isDemo", true).gt("startedAt", now - HOUR)).order("desc").take(20);
    for (const session of recent) {
      const org = session.orgId ? await ctx.db.get(session.orgId) : null;
      if (!org?.isDemo || session.verifiedAt) continue;
      const pending = (await ctx.db.query("careVerifications").withIndex("by_session", (q) => q.eq("sessionId", session._id)).collect()).find(
        (v) => v.status === "pending" && v.expiresAt > now
      );
      if (!pending) continue;
      const next = await completeVerification(ctx, pending, now);
      return { verified: true, next };
    }
    return { verified: false };
  },
});

/** Polled by the page while the member is on WhatsApp. */
export const verificationStatus = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, Date.now());
    if (!session) return { state: "ended" as const };
    if (session.verifiedAt && !session.reverifyRequired) return { state: "verified" as const, status: session.status };
    if (session.status === "escalated_human" || session.status === "escalated_urgent") return { state: "escalated" as const, status: session.status };
    return { state: "pending" as const, status: session.status };
  },
});

/**
 * The phone is proven: eligibility, then the session is ready. Members are linked to a Rehabify
 * patient record (RH-P), created for them on first use. A matching phone on an existing account
 * is not reused: those numbers were typed in, never verified.
 */
async function completeVerification(
  ctx: MutationCtx,
  verification: Doc<"careVerifications">,
  now: number
): Promise<"session" | "escalated" | "over_cap"> {
  const session = (await ctx.db.get(verification.sessionId))!;
  const link = session.accessLinkId ? await ctx.db.get(session.accessLinkId) : null;
  const org = session.orgId ? await ctx.db.get(session.orgId) : null;
  if (!link || !org) throw new ConvexError(SESSION_ENDED);
  const resuming = !!session.reverifyRequired;

  await ctx.db.patch(verification._id, { status: "verified", verifiedAt: now });

  if (resuming) {
    await ctx.db.patch(session._id, { reverifyRequired: undefined, verifiedAt: now, verifiedMethod: verification.method, lastActiveAt: now });
    await appendCareEvent(ctx, session._id, { type: "reverified", payload: { method: verification.method }, actor: "member" }, now);
    return "session";
  }

  // Cohort places: the cap is checked when the place is actually taken
  if (link.kind === "cohort" && link.maxUses !== undefined && link.usedCount >= link.maxUses) {
    await appendCareEvent(ctx, session._id, { type: "over_cap", actor: "system" }, now);
    await ctx.db.patch(session._id, { status: "abandoned" });
    return "over_cap";
  }

  let enrolee = session.enroleeId ? await ctx.db.get(session.enroleeId) : null;
  if (!enrolee && link.kind === "cohort" && verification.enroleeRef) {
    const ref = verification.enroleeRef;
    enrolee = await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", org._id).eq("enroleeRef", ref)).first();
    if (!enrolee) {
      const id = await ctx.db.insert("enrolees", {
        orgId: org._id,
        enroleeRef: ref,
        phoneE164: verification.phoneE164,
        status: "active",
        shareOutcomesWithHmo: false,
        createdAt: now,
        updatedAt: now,
      });
      enrolee = await ctx.db.get(id);
      await ctx.db.patch(org._id, { rosterCount: (org.rosterCount ?? 0) + 1 });
    }
  }
  if (!enrolee) throw new ConvexError(SESSION_ENDED);

  let patientId = enrolee.patientId;
  if (!patientId) {
    patientId = await ctx.db.insert("users", {
      clerkId: `care_member_${session._id}`,
      role: "patient",
      onboarded: false,
      recordOnly: true,
      phoneNumber: verification.phoneE164,
      ...(org.isDemo ? { isDemo: true } : {}),
    });
    await ensureUserNumbers(ctx, patientId);
    // Billed to the HMO once per member (P11)
    await recordBillable(ctx, { orgId: org._id, kind: "member_activated", sessionId: session._id, patientId, isDemo: session.isDemo }, now);
  }
  const shareOutcome = !!(await ctx.db
    .query("careConsents")
    .withIndex("by_session", (q) => q.eq("sessionId", session._id))
    .collect()).find((c) => c.type === "share_outcome_with_hmo" && !c.withdrawnAt);
  await ctx.db.patch(enrolee._id, { patientId, shareOutcomesWithHmo: shareOutcome || enrolee.shareOutcomesWithHmo, updatedAt: now });
  for (const c of await ctx.db.query("careConsents").withIndex("by_session", (q) => q.eq("sessionId", session._id)).collect()) {
    if (!c.patientId) await ctx.db.patch(c._id, { patientId });
  }

  await ctx.db.patch(link._id, {
    usedCount: link.usedCount + 1,
    verifiedCount: link.verifiedCount + 1,
    startedCount: link.startedCount + 1,
  });

  const coverEnded = enrolee.status !== "active" || (enrolee.validUntil !== undefined && enrolee.validUntil < new Date(now).toISOString().slice(0, 10));
  await ctx.db.patch(session._id, {
    patientId,
    enroleeId: enrolee._id,
    verifiedAt: now,
    verifiedMethod: verification.method,
    status: coverEnded ? "escalated_human" : "verified",
    lastActiveAt: now,
  });
  await appendCareEvent(ctx, session._id, { type: "verified", payload: { method: verification.method }, actor: "member" }, now);
  await logCareAudit(ctx, { actorKind: "member", orgId: org._id, action: "member_verified", entity: "careSession", entityId: session._id, metadata: { method: verification.method } }, now);

  if (coverEnded) {
    // Unclear cover is a person's call, not a silent block
    const fresh = (await ctx.db.get(session._id))!;
    const caseRef = await openClinicianCase(ctx, fresh, ["COVER_NOT_ACTIVE"], now);
    await appendCareEvent(ctx, session._id, { type: "escalated", payload: { reasonCodes: ["COVER_NOT_ACTIVE"], caseRef }, actor: "system" }, now);
    return "escalated";
  }
  return "session";
}

// ── The session ─────────────────────────────────────────────────────────────────────────────────

/** What /care/session shows (P7 builds the guided check on it). */
export const getSession = query({
  args: { serverSecret: v.string(), sessionToken: v.string() },
  handler: async (ctx, args) => {
    assertServerCaller(args.serverSecret);
    const session = await getMemberSessionFromToken(ctx, args.sessionToken, Date.now());
    if (!session) return null;
    const org = session.orgId ? await ctx.db.get(session.orgId) : null;
    const caseRow = await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", session._id)).first();
    return {
      status: session.status,
      isDemo: session.isDemo,
      locale: session.locale,
      verified: !!session.verifiedAt && !session.reverifyRequired,
      org: await branding(ctx, org),
      caseRef: caseRow?.caseRef ?? null,
      expiresAt: session.sessionExpiresAt,
    };
  },
});

// ── Demo clean-up ───────────────────────────────────────────────────────────────────────────────

/** Hourly: demo sessions older than a day are deleted with everything attached to them. */
export const purgeDemoSessions = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - DEMO_TTL_MS;
    const old = await ctx.db
      .query("careSessions")
      .withIndex("by_demo_started", (q) => q.eq("isDemo", true).lt("startedAt", cutoff))
      .take(50);
    // Everything attached: events, cases and notes, consents, phone checks, plans, check-ins, links
    for (const s of old) await wipeSession(ctx, s);
    return { deleted: old.length };
  },
});
