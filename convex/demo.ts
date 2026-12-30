/**
 * Demo accounts for sales calls (owner, 8 Dec 2026: "something we can always reset so they can
 * see how it works ... with all the current features").
 *
 * - Five sign-ins (clinic owner, clinic physio, front desk, independent physio, patient) are real
 *   Clerk users on DEMO_EMAIL_DOMAIN, made once by Set up. Admin › Demo opens any of them with a
 *   one-time link (no passwords).
 * - Reset wipes everything filed under the demo clinic, the demo physios and their patients, then
 *   builds the made-up world again (demoData.ts) with visits moved to this week. It runs every
 *   night and from the admin button. Users rows are made again with the same Clerk ids, so the
 *   logins keep working.
 * - Every demo row is flagged (users.isDemo, clinics.isDemo): helpers/demo.ts keeps them out of
 *   search, Joy, public pages, payouts, plan renewals, phone pushes and emails.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireFullAdmin } from "./helpers/adminAccess";
import { currentUser } from "./helpers/careAccess";
import { getOpsSetting, OPS_KEYS, setOpsSetting } from "./helpers/opsSettings";
import { DEMO_EMAIL_DOMAIN } from "./helpers/demo";
import { publicAppUrl } from "./helpers/appUrl";
import { randomString } from "./helpers/partnerShared";
import { normalizeNigerianPhone } from "../lib/care/hmoApplication";
import { CARE_DEMO_MEMBERS, CARE_DEMO_ORG, seedCareDemo, wipeCareDemoStep } from "./careDemo";
import {
  ACCOUNTS,
  CLINIC,
  CONDITIONS,
  MESSAGES,
  PATIENTS,
  SECOND_CLINICIAN,
  SOLO_PRICES,
  STANDARD_HOURS,
  type AccountKey,
  type DemoPatient,
} from "./demoData";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const LAGOS_OFFSET = HOUR; // UTC+1, no daylight saving
const LINK_SECONDS = 1800;

type DemoState = {
  clerkIds: Partial<Record<AccountKey, string>>;
  clinicId?: Id<"clinics">;
  /** Every users row the last seed made (accounts, second clinician, patients) */
  userIds?: Id<"users">[];
  /** The physios whose practice rows a reset clears */
  physioIds?: Id<"users">[];
  accountUserIds?: Partial<Record<AccountKey, Id<"users">>>;
  lastResetAt?: number;
  resetting?: boolean;
  /** Links for showing sign-up and onboarding: each valid for SIGNUP_LINK_HOURS */
  signupCodes?: { code: string; expiresAt: number }[];
  /** Accounts made through those links: deleted (sign-in too) by the next reset */
  signupUserIds?: Id<"users">[];
  /** Rehabify Care demo (careDemo.ts): the HMO, its member links (demo-only tokens) and the presenter's number */
  care?: {
    orgId?: Id<"organisations">;
    links?: { name: string; ref: string; token: string }[];
    cohortToken?: string;
    presenterPhone?: string;
  };
};

const SIGNUP_LINK_HOURS = 3;

const emailFor = (first: string, last: string) => `${first}.${last}@${DEMO_EMAIL_DOMAIN}`.toLowerCase();

async function readState(ctx: QueryCtx): Promise<DemoState> {
  return await getOpsSetting<DemoState>(ctx, OPS_KEYS.demoState, { clerkIds: {} });
}

// ─────────────────────────────────────────────────────────────────────────────
// Who's signed in, and the admin page
// ─────────────────────────────────────────────────────────────────────────────

/** For the "Demo account" ribbon. */
export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? { isDemo: user.isDemo === true } : null;
  },
});

export const status = query({
  args: {},
  handler: async (ctx) => {
    await requireFullAdmin(ctx);
    const state = await readState(ctx);
    const clinic = state.clinicId ? await ctx.db.get(state.clinicId) : null;
    const accounts = [];
    for (const a of ACCOUNTS) {
      accounts.push({
        key: a.key,
        label: a.label,
        what: a.what,
        name: `${a.first} ${a.last}`,
        email: emailFor(a.first, a.last),
        hasLogin: Boolean(state.clerkIds[a.key]),
      });
    }
    let visits = 0;
    let notes = 0;
    for (const physioId of state.physioIds ?? []) {
      visits += (await ctx.db.query("appointments").withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", physioId)).take(1000)).length;
    }
    const patientIds = (state.userIds ?? []).slice(ACCOUNTS.length);
    for (const patientId of patientIds) {
      notes += (await ctx.db.query("sessionLogs").withIndex("by_patient_id_and_date", (q) => q.eq("patientId", patientId)).take(200)).length;
    }
    let invoices = 0;
    if (clinic) invoices += (await ctx.db.query("invoices").withIndex("by_clinic_id", (q) => q.eq("clinicId", clinic._id)).take(1000)).length;
    const signups = [];
    for (const id of state.signupUserIds ?? []) {
      const u = await ctx.db.get(id);
      if (u) signups.push({ name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "New account", email: u.email ?? "", role: u.role ?? "not chosen yet" });
    }
    const liveCode = (state.signupCodes ?? []).filter((c) => c.expiresAt > Date.now()).sort((a, b) => b.expiresAt - a.expiresAt)[0];
    return {
      signups,
      signupLink: liveCode ? { url: `${publicAppUrl()}/demo/signup#c=${liveCode.code}`, expiresAt: liveCode.expiresAt } : null,
      ready: Boolean(clinic) && ACCOUNTS.every((a) => state.clerkIds[a.key]),
      lastResetAt: state.lastResetAt ?? null,
      resetting: state.resetting === true,
      clinicName: clinic?.name ?? null,
      accounts,
      counts: { patients: patientIds.length, visits, notes, invoices },
      care: state.care?.orgId
        ? {
            orgName: CARE_DEMO_ORG.name,
            portalUrl: `${publicAppUrl()}/hmo/${state.care.orgId}`,
            memberLinks: (state.care.links ?? []).map((l) => ({ name: l.name, ref: l.ref, url: `${publicAppUrl()}/care/${l.token}` })),
            cohortUrl: state.care.cohortToken ? `${publicAppUrl()}/care/${state.care.cohortToken}` : null,
            publicDemoUrl: `${publicAppUrl()}/care/demo`,
            presenterPhone: state.care.presenterPhone ?? null,
          }
        : null,
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Set up, reset and sign-in links (full admins)
// ─────────────────────────────────────────────────────────────────────────────

/** Checks the caller is a full admin and logs what they did. Runs with their login. */
export const authorize = internalMutation({
  args: { action: v.string(), detail: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.action,
      targetEntityType: "demo",
      targetEntityId: args.detail ?? "demo",
      timestamp: Date.now(),
    });
    return { adminId: admin._id };
  },
});

export const readStateInternal = internalQuery({
  args: {},
  handler: async (ctx) => await readState(ctx),
});

export const writeState = internalMutation({
  args: { patch: v.any() },
  handler: async (ctx, args) => {
    const state = await readState(ctx);
    await setOpsSetting(ctx, OPS_KEYS.demoState, { ...state, ...(args.patch as Partial<DemoState>) });
  },
});

const authorizeRef = makeFunctionReference<"mutation", { action: string; detail?: string }, { adminId: Id<"users"> }>("demo:authorize");
const readStateRef = makeFunctionReference<"query", Record<string, never>, DemoState>("demo:readStateInternal");
const writeStateRef = makeFunctionReference<"mutation", { patch: Partial<DemoState> }, null>("demo:writeState");
const targetsRef = makeFunctionReference<"query", Record<string, never>, { clinicId: Id<"clinics"> | null; userIds: Id<"users">[]; physioIds: Id<"users">[] }>(
  "demo:wipeTargets"
);
const practiceStepRef = makeFunctionReference<"mutation", { physioId: Id<"users"> }, { done: boolean }>("demo:wipePracticeStep");
const extrasStepRef = makeFunctionReference<"mutation", { userId: Id<"users"> }, { done: boolean }>("demo:wipeExtrasStep");
const personStepRef = makeFunctionReference<"mutation", { userId: Id<"users"> }, { deleted: number; done: boolean }>("adminClinicWipe:wipePersonStep");
const clinicStepRef = makeFunctionReference<"mutation", { clinicId: Id<"clinics"> }, { deleted: number; done: boolean }>("adminClinicWipe:wipeClinicStep");
const signupTargetsRef = makeFunctionReference<"query", Record<string, never>, { clerkIds: string[]; clinicIds: Id<"clinics">[] }>("demo:signupTargets");
const deleteLoginRef = makeFunctionReference<"action", { clerkId: string }, unknown>("users:deleteClerkLogin");
const seedRef = makeFunctionReference<
  "mutation",
  { clerkIds: Record<string, string>; careTokens: { members: string[]; cohort: string }; presenterPhone?: string },
  {
    clinicId: Id<"clinics">;
    userIds: Id<"users">[];
    physioIds: Id<"users">[];
    accountUserIds: Record<string, Id<"users">>;
    care: { orgId: Id<"organisations">; links: { name: string; ref: string; token: string }[]; cohortToken: string };
  }
>("demo:seedWorld");
const careWipeRef = makeFunctionReference<"mutation", { physioIds: Id<"users">[] }, { done: boolean }>("demo:wipeCareStep");

/** A link token for the demo HMO's members (real randomness, made here in the action). */
function demoToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(30));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** The Clerk user for this demo email: made if missing, found if it already exists. */
async function clerkUserFor(email: string, first: string, last: string): Promise<string> {
  const key = process.env.CLERK_SECRET_KEY;
  if (!key) throw new ConvexError("Sign-ins can't be made: CLERK_SECRET_KEY isn't set.");
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const found = await fetch(`https://api.clerk.com/v1/users?email_address=${encodeURIComponent(email)}`, { headers });
  if (found.ok) {
    const rows = (await found.json()) as { id?: string }[];
    if (rows[0]?.id) return rows[0].id;
  }
  const res = await fetch("https://api.clerk.com/v1/users", {
    method: "POST",
    headers,
    body: JSON.stringify({ email_address: [email], first_name: first, last_name: last, skip_password_requirement: true, skip_password_checks: true }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; errors?: { long_message?: string; message?: string }[] };
  if (!res.ok || !body.id) {
    const why = body.errors?.[0]?.long_message ?? body.errors?.[0]?.message ?? `status ${res.status}`;
    throw new ConvexError(`Couldn't make the ${first} ${last} sign-in: ${why}`);
  }
  return body.id;
}

/** Wipes the last demo world and builds it again. */
async function runReset(ctx: { runQuery: any; runMutation: any; runAction: any }) {
  const state: DemoState = await ctx.runQuery(readStateRef, {});
  if (!ACCOUNTS.every((a) => state.clerkIds[a.key])) throw new ConvexError("Set up the demo first.");
  await ctx.runMutation(writeStateRef, { patch: { resetting: true } });
  try {
    // Read before the wipe: the sign-up accounts' Clerk logins and any clinic they made
    const signups = await ctx.runQuery(signupTargetsRef, {});
    const targets = await ctx.runQuery(targetsRef, {});
    // The demo HMO first: its rows point at the HMO admin and the demo physios
    for (let i = 0; i < 400 && !(await ctx.runMutation(careWipeRef, { physioIds: targets.physioIds })).done; i++);
    for (const physioId of targets.physioIds) {
      for (let i = 0; i < 50 && !(await ctx.runMutation(practiceStepRef, { physioId })).done; i++);
    }
    for (const userId of targets.userIds) {
      for (let i = 0; i < 20 && !(await ctx.runMutation(extrasStepRef, { userId })).done; i++);
      for (let i = 0; i < 50 && !(await ctx.runMutation(personStepRef, { userId })).done; i++);
    }
    for (const clinicId of [...(targets.clinicId ? [targets.clinicId] : []), ...signups.clinicIds]) {
      for (let i = 0; i < 50 && !(await ctx.runMutation(clinicStepRef, { clinicId })).done; i++);
    }
    for (const clerkId of signups.clerkIds) {
      await ctx.runAction(deleteLoginRef, { clerkId }).catch(() => undefined);
    }
    const careTokens = { members: CARE_DEMO_MEMBERS.map(() => demoToken()), cohort: demoToken() };
    const seeded = await ctx.runMutation(seedRef, { clerkIds: state.clerkIds as Record<string, string>, careTokens, presenterPhone: state.care?.presenterPhone });
    await ctx.runMutation(writeStateRef, {
      patch: {
        clinicId: seeded.clinicId,
        userIds: seeded.userIds,
        physioIds: seeded.physioIds,
        accountUserIds: seeded.accountUserIds,
        lastResetAt: Date.now(),
        resetting: false,
        signupUserIds: [],
        care: { ...seeded.care, presenterPhone: state.care?.presenterPhone },
      },
    });
  } catch (err) {
    await ctx.runMutation(writeStateRef, { patch: { resetting: false } });
    throw err;
  }
}

/** First time: make the five sign-ins, then build the world. Safe to run again. */
export const setUp = action({
  args: {},
  handler: async (ctx): Promise<{ accounts: number }> => {
    await ctx.runMutation(authorizeRef, { action: "demo_set_up" });
    const state = await ctx.runQuery(readStateRef, {});
    const clerkIds = { ...state.clerkIds };
    for (const a of ACCOUNTS) {
      if (!clerkIds[a.key]) clerkIds[a.key] = await clerkUserFor(emailFor(a.first, a.last), a.first, a.last);
    }
    await ctx.runMutation(writeStateRef, { patch: { clerkIds } });
    await runReset(ctx);
    return { accounts: ACCOUNTS.length };
  },
});

/** The same as Set up, for the command line on a deploy (npx convex run --prod demo:setUpInternal). */
export const setUpInternal = internalAction({
  args: {},
  handler: async (ctx): Promise<{ accounts: number }> => {
    const state = await ctx.runQuery(readStateRef, {});
    const clerkIds = { ...state.clerkIds };
    for (const a of ACCOUNTS) {
      if (!clerkIds[a.key]) clerkIds[a.key] = await clerkUserFor(emailFor(a.first, a.last), a.first, a.last);
    }
    await ctx.runMutation(writeStateRef, { patch: { clerkIds } });
    await runReset(ctx);
    return { accounts: ACCOUNTS.length };
  },
});

export const reset = action({
  args: {},
  handler: async (ctx): Promise<{ started: boolean }> => {
    await ctx.runMutation(authorizeRef, { action: "demo_reset" });
    await runReset(ctx);
    return { started: true };
  },
});

/** Every night (crons.ts): a fresh demo each morning, with today's diary full. */
export const nightlyReset = internalAction({
  args: {},
  handler: async (ctx) => {
    const state = await ctx.runQuery(readStateRef, {});
    if (!ACCOUNTS.every((a) => state.clerkIds[a.key])) return;
    await runReset(ctx);
  },
});

/** A one-time, 30-minute link that signs in as a demo account. */
export const loginLink = action({
  args: { account: v.string() },
  handler: async (ctx, args): Promise<{ url: string; name: string; minutes: number }> => {
    const account = ACCOUNTS.find((a) => a.key === args.account);
    if (!account) throw new ConvexError("No such demo account.");
    await ctx.runMutation(authorizeRef, { action: "demo_login_link", detail: account.key });
    const state = await ctx.runQuery(readStateRef, {});
    const clerkId = state.clerkIds[account.key];
    if (!clerkId) throw new ConvexError("Set up the demo first.");
    const key = process.env.CLERK_SECRET_KEY;
    if (!key) throw new ConvexError("Sign-in links aren't set up yet.");
    const res = await fetch("https://api.clerk.com/v1/sign_in_tokens", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: clerkId, expires_in_seconds: LINK_SECONDS }),
    });
    if (!res.ok) throw new ConvexError("The sign-in link couldn't be made. Try again in a moment.");
    const { token } = (await res.json()) as { token?: string };
    if (!token) throw new ConvexError("The sign-in link couldn't be made. Try again in a moment.");
    const name = `${account.first} ${account.last} (${account.label.toLowerCase()})`;
    // In the #fragment, so the one-time token never reaches a server log
    const hash = new URLSearchParams({ t: token, n: name }).toString();
    return { url: `${publicAppUrl()}/demo/open#${hash}`, name, minutes: LINK_SECONDS / 60 };
  },
});

/** The demo HMO, deleted a batch at a time before each reset (careDemo.ts). */
export const wipeCareStep = internalMutation({
  args: { physioIds: v.array(v.id("users")) },
  handler: async (ctx, args) => wipeCareDemoStep(ctx, args.physioIds),
});

/**
 * The presenter's own WhatsApp number on every demo member, so "Verify with WhatsApp" works while
 * recording. Kept for later resets. Empty clears it.
 */
export const setCarePresenterPhone = mutation({
  args: { phone: v.string() },
  handler: async (ctx, args) => {
    await requireFullAdmin(ctx);
    const state = await readState(ctx);
    const raw = args.phone.trim();
    const phone = raw ? normalizeNigerianPhone(raw) : null;
    if (raw && !phone) throw new ConvexError("Check the number, e.g. 0803 123 4567.");
    await setOpsSetting(ctx, OPS_KEYS.demoState, { ...state, care: { ...(state.care ?? {}), presenterPhone: phone ?? undefined } });
    const orgId = state.care?.orgId;
    if (orgId) {
      for (const m of CARE_DEMO_MEMBERS) {
        const member = await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", orgId).eq("enroleeRef", m.ref)).first();
        if (member) await ctx.db.patch(member._id, { phoneE164: phone ?? m.phone, updatedAt: Date.now() });
      }
    }
    return { phone };
  },
});

/** A link for showing sign-up and onboarding: accounts made through it are demo accounts. */
export const makeSignupLink = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = await requireFullAdmin(ctx);
    const state = await readState(ctx);
    const now = Date.now();
    const code = randomString(16, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");
    const expiresAt = now + SIGNUP_LINK_HOURS * HOUR;
    const signupCodes = [...(state.signupCodes ?? []).filter((c) => c.expiresAt > now), { code, expiresAt }];
    await setOpsSetting(ctx, OPS_KEYS.demoState, { ...state, signupCodes });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "demo_signup_link",
      targetEntityType: "demo",
      targetEntityId: "signup",
      timestamp: now,
    });
    return { url: `${publicAppUrl()}/demo/signup#c=${code}`, expiresAt };
  },
});

/**
 * Called by the browser right after an account is made through a sign-up link
 * (components/demo/DemoSignupClaim.tsx): marks it a demo account. Only a brand-new account, never
 * a team member's or an older one, so a stray code can't flag a real person.
 */
export const claimSignup = mutation({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user) return { claimed: false, reason: "not_signed_in" };
    if (user.isDemo) return { claimed: true };
    const state = await readState(ctx);
    const now = Date.now();
    const valid = (state.signupCodes ?? []).some((c) => c.code === args.code.trim() && c.expiresAt > now);
    if (!valid) return { claimed: false, reason: "expired" };
    const team = new Set(["admin", "blog_editor", "learn_instructor"]);
    if (team.has(user.role ?? "") || now - user._creationTime > SIGNUP_LINK_HOURS * HOUR || String(user.clerkId).startsWith("user_") === false) {
      return { claimed: false, reason: "not_new" };
    }
    await ctx.db.patch(user._id, { isDemo: true });
    await setOpsSetting(ctx, OPS_KEYS.demoState, { ...state, signupUserIds: [...(state.signupUserIds ?? []), user._id] });
    return { claimed: true };
  },
});

export const signupTargets = internalQuery({
  args: {},
  handler: async (ctx) => {
    const state = await readState(ctx);
    const clerkIds: string[] = [];
    const clinicIds: Id<"clinics">[] = [];
    for (const id of state.signupUserIds ?? []) {
      const u = await ctx.db.get(id);
      if (!u || !u.isDemo || u.role === "admin") continue;
      if (String(u.clerkId).startsWith("user_")) clerkIds.push(u.clerkId);
      for (const c of await ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", u._id)).take(5)) clinicIds.push(c._id);
    }
    return { clerkIds, clinicIds };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Wiping the last demo world
// ─────────────────────────────────────────────────────────────────────────────

/** A patient the demo may delete: flagged demo, or a no-login record cared for only by demo physios. */
async function safeToWipe(ctx: QueryCtx, user: Doc<"users">, demoPhysios: Set<string>, clinicId: Id<"clinics"> | null) {
  if (user.isDemo === true) return true;
  if (user.role !== "patient" || String(user.clerkId).startsWith("user_")) return false;
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", user._id)).take(50);
  return rels.length > 0 && rels.every((r) => demoPhysios.has(r.physiotherapistId) || (clinicId !== null && r.clinicId === clinicId));
}

export const wipeTargets = internalQuery({
  args: {},
  handler: async (ctx) => {
    const state = await readState(ctx);
    const clinic = state.clinicId ? await ctx.db.get(state.clinicId) : null;
    const clinicId = clinic && clinic.isDemo ? clinic._id : null;
    const physioIds = new Set<Id<"users">>([...(state.physioIds ?? []), ...(state.signupUserIds ?? [])]);
    const ids = new Set<Id<"users">>();
    const consider = async (id: Id<"users">) => {
      if (ids.has(id)) return;
      const user = await ctx.db.get(id);
      if (user && user.role !== "admin" && (await safeToWipe(ctx, user, physioIds as Set<string>, clinicId))) ids.add(id);
    };
    for (const id of [...(state.userIds ?? []), ...(state.signupUserIds ?? [])]) await consider(id);
    // People added during a demo: the clinic's members and patients, and the demo physios' patients
    if (clinicId) {
      for (const u of await ctx.db.query("users").withIndex("by_clinic_id", (q) => q.eq("clinicId", clinicId)).take(500)) await consider(u._id);
      for (const r of await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).take(1000)) {
        await consider(r.patientId);
      }
    }
    for (const physioId of physioIds) {
      for (const r of await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", physioId)).take(1000)) {
        await consider(r.patientId);
      }
    }
    // Patients first, then the team (their rows hang off the team's)
    const users = await Promise.all([...ids].map((id) => ctx.db.get(id)));
    const ordered = users
      .filter((u): u is Doc<"users"> => Boolean(u))
      .sort((a, b) => (a.role === "patient" ? 0 : 1) - (b.role === "patient" ? 0 : 1))
      .map((u) => u._id);
    return { clinicId, userIds: ordered, physioIds: [...physioIds] };
  },
});

/** A solo physio's practice rows (packages, HMO, forms, letters, booking page…), which the clinic wipe doesn't cover. */
const PRACTICE_ROWS: [string, string][] = [
  ["clinicFormRequests", "by_physio_and_patient"],
  ["clinicForms", "by_physio"],
  ["hmoClaimLines", "by_physio_and_batch"],
  ["hmoClaimBatches", "by_physio"],
  ["hmoAuthorisations", "by_physio_and_patient"],
  ["hmoCovers", "by_physio_and_patient"],
  ["clinicHmos", "by_physio"],
  ["packageUses", "by_physio"],
  ["patientPackages", "by_physio_and_patient"],
  ["clinicPackages", "by_physio"],
  ["clinicVouchers", "by_physio"],
  ["referralRoutePayments", "by_physio"],
  ["referralRoutePatients", "by_physio"],
  ["referralRoutes", "by_physio"],
  ["clinicLetters", "by_physio_and_patient"],
  ["clinicLetterTemplates", "by_physio"],
  ["clinicPolicies", "by_physio"],
  ["clinicVisitFees", "by_physio"],
  ["clinicWaitlist", "by_physio_and_status"],
  ["clinicWebRequests", "by_physio_and_status"],
  ["clinicPublicPages", "by_physio"],
];

export const wipePracticeStep = internalMutation({
  args: { physioId: v.id("users") },
  handler: async (ctx, args) => {
    let budget = 1500;
    for (const [table, index] of PRACTICE_ROWS) {
      const rows = await (ctx.db.query(table as "clinicForms") as any)
        .withIndex(index, (q: any) => q.eq("physioId", args.physioId))
        .take(Math.min(200, budget));
      for (const row of rows) await ctx.db.delete(row._id);
      budget -= rows.length;
      if (budget <= 0) return { done: false };
    }
    return { done: true };
  },
});

/** Rows the clinic wipe doesn't know about: conversations, record views, calendar links, newer tables. */
export const wipeExtrasStep = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const id = args.userId;
    let n = 0;
    const del = async (rows: { _id: any }[]) => {
      for (const r of rows) await ctx.db.delete(r._id);
      n += rows.length;
    };
    for (const index of ["by_participant1", "by_participant2"] as const) {
      const convs = await ctx.db
        .query("conversations")
        .withIndex(index, (q: any) => q.eq(index === "by_participant1" ? "participant1Id" : "participant2Id", id))
        .take(50);
      for (const c of convs) {
        await del(await ctx.db.query("messages").withIndex("by_conversation_id_and_timestamp", (q) => q.eq("conversationId", c._id)).take(300));
        await ctx.db.delete(c._id);
      }
    }
    await del(await ctx.db.query("recordAccessLog").withIndex("by_patient", (q) => q.eq("patientId", id)).take(300));
    await del(await ctx.db.query("recordAccessLog").withIndex("by_viewer", (q) => q.eq("viewerId", id)).take(300));
    await del(await ctx.db.query("calendarFeeds").withIndex("by_user", (q) => q.eq("userId", id)).take(20));
    await del(await ctx.db.query("licenceRenewals").withIndex("by_user", (q) => q.eq("userId", id)).take(20));
    await del(await ctx.db.query("incidents").withIndex("by_reporter", (q) => q.eq("reportedBy", id)).take(50));
    await del(await ctx.db.query("patientReferralCodes").withIndex("by_user", (q) => q.eq("userId", id)).take(5));
    await del(await ctx.db.query("promoRedemptions").withIndex("by_patient", (q) => q.eq("patientId", id)).take(50));
    await del(await ctx.db.query("adminSecurity").withIndex("by_user", (q) => q.eq("userId", id)).take(5));
    // Self-guided programmes started during a demo (demo accounts can start the drafts)
    await del(await ctx.db.query("selfGuidedCheckIns").withIndex("by_patient", (q) => q.eq("patientId", id)).take(100));
    await del(await ctx.db.query("selfGuidedEnrolments").withIndex("by_patient", (q) => q.eq("patientId", id)).take(20));
    for (const r of await ctx.db.query("marketplaceReviews").withIndex("by_patient", (q) => q.eq("patientId", id)).take(50)) {
      await del(await ctx.db.query("reviewReports").withIndex("by_review", (q) => q.eq("reviewId", r._id)).take(50));
    }
    return { done: n < 300 };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Building the world
// ─────────────────────────────────────────────────────────────────────────────

/** Midnight in Lagos today, as UTC milliseconds. */
function lagosMidnight(now: number) {
  const local = new Date(now + LAGOS_OFFSET);
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - LAGOS_OFFSET;
}

/** A time `days` from today at `hour` (Lagos), moved off Sundays. */
function at(midnight: number, days: number, hour: number, minute = 0) {
  let t = midnight + days * DAY + (hour * 60 + minute) * 60 * 1000;
  if (new Date(t + LAGOS_OFFSET).getUTCDay() === 0) t += days < 0 ? -DAY : DAY;
  return t;
}

const dob = (age: number, i: number) => `${new Date().getUTCFullYear() - age}-${String((i % 12) + 1).padStart(2, "0")}-${String(((i * 7) % 27) + 1).padStart(2, "0")}`;

/** Makes the users row for a Clerk id, or brings back the one already there (e.g. made by a sign-in during the reset). */
async function upsertUser(ctx: MutationCtx, clerkId: string, fields: Partial<Doc<"users">>) {
  const existing = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", clerkId)).collect();
  for (const extra of existing.slice(1)) await ctx.db.delete(extra._id);
  const row = { clerkId, onboarded: true, isDemo: true, status: "active" as const, ...fields };
  if (existing[0]) {
    await ctx.db.replace(existing[0]._id, row as Doc<"users">);
    return existing[0]._id;
  }
  return await ctx.db.insert("users", row as Doc<"users">);
}

async function approve(ctx: MutationCtx, userId: Id<"users">, now: number) {
  await ctx.db.insert("accountApprovalStatus", { userId, status: "approved", submittedAt: now - 60 * DAY, reviewedAt: now - 59 * DAY, comments: "Demo account" });
}

export const seedWorld = internalMutation({
  args: { clerkIds: v.record(v.string(), v.string()), careTokens: v.object({ members: v.array(v.string()), cohort: v.string() }), presenterPhone: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    const midnight = lagosMidnight(now);
    const clerk = args.clerkIds as Record<AccountKey, string>;
    const acct = (key: AccountKey) => ACCOUNTS.find((a) => a.key === key)!;
    const userIds: Id<"users">[] = [];
    let staffN = 900001;
    let patientN = 900001;
    const prefs = { language: "en", timezone: "Africa/Lagos" };

    // ── The team ──
    const person = (key: AccountKey, extra: Partial<Doc<"users">>) =>
      upsertUser(ctx, clerk[key], { firstName: acct(key).first, lastName: acct(key).last, email: emailFor(acct(key).first, acct(key).last), role: acct(key).role, preferences: prefs, ...extra } as Partial<Doc<"users">>);

    const ownerId = await person("owner", { staffNumber: `RH-C-${staffN++}`, hasCompletedOnboarding: true });
    const clinicId = await ctx.db.insert("clinics", {
      name: CLINIC.name,
      ownerId,
      city: CLINIC.city,
      address: CLINIC.address,
      contactEmail: `hello@${DEMO_EMAIL_DOMAIN}`,
      status: "active",
      clinicNumber: CLINIC.number,
      priceList: CLINIC.priceList,
      joyAutoInvite: false,
      isDemo: true,
    });
    const ownerProfileId = await ctx.db.insert("clinicOwnerProfiles", { userId: ownerId, clinicId });
    await ctx.db.patch(ownerId, { clinicId, clinicOwnerProfileId: ownerProfileId });
    await approve(ctx, ownerId, now);

    const physioProfile = async (userId: Id<"users">, extra: Record<string, unknown>) => {
      const id = await ctx.db.insert("physiotherapistProfiles", {
        userId,
        licenseExpiryDate: `${new Date(now).getUTCFullYear() + 1}-12-31`,
        certificationBoard: "MRTB",
        yearsOfExperience: 7,
        availabilitySchedule: STANDARD_HOURS,
        languagesSpoken: ["English", "Yoruba"],
        isAvailableOnMarketplace: false,
        offersOnlineSessions: true,
        offersInPersonSessions: true,
        ...extra,
      });
      await ctx.db.patch(userId, { physiotherapistProfileId: id });
      await approve(ctx, userId, now);
      return id;
    };

    const tundeId = await person("clinician", { clinicId, staffNumber: `RH-C-${staffN++}`, hasCompletedOnboarding: true, onboardingVersion: 6 });
    const tundeProfile = await physioProfile(tundeId, {
      clinicId,
      licenseNumber: "PT-900112",
      specializations: ["Sports injuries", "Knee rehabilitation", "Post-surgery rehab"],
      bio: "Sports and orthopaedic physiotherapist at Harbour Physio. Loves getting people back to the game.",
      location: "Lekki Phase 1, Lagos",
      gender: "male",
    });
    const ifeomaId = await upsertUser(ctx, `rh_demo_staff_${clinicId}`, {
      firstName: SECOND_CLINICIAN.first,
      lastName: SECOND_CLINICIAN.last,
      email: emailFor(SECOND_CLINICIAN.first, SECOND_CLINICIAN.last),
      role: "physiotherapist",
      clinicId,
      staffNumber: `RH-C-${staffN++}`,
      hasCompletedOnboarding: true,
      onboardingVersion: 6,
      preferences: prefs,
    });
    await physioProfile(ifeomaId, {
      clinicId,
      licenseNumber: "PT-900287",
      specializations: ["Neck and back pain", "Women's health"],
      bio: "Musculoskeletal physiotherapist with a special interest in desk workers' aches and pains.",
      location: "Lekki Phase 1, Lagos",
      gender: "female",
      languagesSpoken: ["English", "Igbo"],
    });
    const graceId = await person("frontdesk", { clinicId, staffNumber: `RH-C-${staffN++}` });
    const kemiId = await person("solo", { staffNumber: `RH-C-${staffN++}`, hasCompletedOnboarding: true, onboardingVersion: 6 });
    const kemiProfile = await physioProfile(kemiId, {
      practiceMode: "independent",
      licenseNumber: "PT-900341",
      specializations: ["Back and neck pain", "Sports injuries", "Orthopaedic rehab"],
      bio: "Independent physiotherapist in Ikeja. Home visits and video sessions across Lagos.",
      location: "Ikeja GRA, Lagos",
      gender: "female",
      yearsOfExperience: 9,
    });
    userIds.push(ownerId, tundeId, graceId, kemiId);
    const physioIdsByKey = { tunde: tundeId, ifeoma: ifeomaId, kemi: kemiId };

    // ── Practice set-up: packages and HMOs ──
    const clinicPack = await ctx.db.insert("clinicPackages", { clinicId, name: "6-session rehab pack", sessions: 6, priceNaira: 80000, active: true, createdAt: now, updatedAt: now });
    const soloPack = await ctx.db.insert("clinicPackages", { physioId: kemiId, name: "4 follow-up sessions", sessions: 4, priceNaira: 44000, active: true, createdAt: now, updatedAt: now });
    const clinicHmo = await ctx.db.insert("clinicHmos", {
      clinicId,
      name: "Lagoon Health HMO",
      tariffs: [
        { name: "Initial assessment", priceNaira: 20000 },
        { name: "Follow-up session", priceNaira: 12000 },
      ],
      active: true,
      createdAt: now,
      updatedAt: now,
    });
    const soloHmo = await ctx.db.insert("clinicHmos", {
      physioId: kemiId,
      name: "Crestline Care HMO",
      tariffs: [
        { name: "Initial assessment", priceNaira: 18000 },
        { name: "Follow-up session", priceNaira: 10000 },
      ],
      active: true,
      createdAt: now,
      updatedAt: now,
    });

    // Library exercises with 3D animations, by condition
    const library = (await ctx.db.query("exercises").take(800)).filter((e) => e.isPublic && e.animationSlug);
    const pickExercises = (tag: string, names: string[]) => {
      const byTag = library.filter((e) => e.conditions.includes(tag));
      const chosen = (byTag.length >= 3 ? byTag : library).slice(0, 4);
      return names.map((name, i) => {
        const ex = chosen[i];
        return ex
          ? { exerciseId: ex._id, name: ex.name, sets: ex.defaultSets || 3, reps: ex.defaultReps || 10, frequency: "Daily", key: `k${i}` }
          : { name, sets: 3, reps: 10, frequency: "Daily", key: `k${i}` };
      });
    };

    // ── Patients ──
    let invoiceN = 1;
    let soloInvoiceN = 1;
    const reviewsByPhysio = new Map<Id<"users">, number[]>();
    let chidiId: Id<"users"> | null = null;

    for (const [i, p] of PATIENTS.entries()) {
      const physioId = physioIdsByKey[p.physio];
      const atClinic = p.physio !== "kemi";
      const cond = CONDITIONS[p.condition];
      const patientId = await upsertUser(ctx, p.login ? clerk.patient : `rh_demo_patient_${i}_${now}`, {
        firstName: p.first,
        lastName: p.last,
        email: emailFor(p.first, p.last),
        role: "patient",
        patientNumber: `RH-P-${patientN++}`,
        preferences: prefs,
        ...(atClinic ? { clinicId } : {}),
      });
      if (p.login) chidiId = patientId;
      userIds.push(patientId);
      const profileId = await ctx.db.insert("patientProfiles", {
        userId: patientId,
        ...(atClinic ? { clinicId } : {}),
        dateOfBirth: dob(p.age, i),
        gender: p.gender,
        city: "Lagos",
        mainComplaint: cond.label,
      });
      await ctx.db.patch(patientId, { patientProfileId: profileId });
      for (const [document, version] of [
        ["terms", "2026-12-05"],
        ["privacy", "2026-10-26"],
      ] as const) {
        await ctx.db.insert("policyAcceptances", { userId: patientId, name: `${p.first} ${p.last}`, document, version, channel: "web", acceptedAt: now - 60 * DAY });
      }

      const startedAt = at(midnight, -7 * p.past - 1, p.hour);
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: physioId,
        ...(atClinic ? { clinicId } : {}),
        status: "active",
        isPrimaryPhysiotherapist: true,
        startDate: startedAt,
        source: atClinic ? "clinic_direct" : "invite",
      });
      const episodeId = await ctx.db.insert("careEpisodes", {
        patientId,
        physiotherapistId: physioId,
        ...(atClinic ? { clinicId } : {}),
        status: "active",
        source: atClinic ? "clinic" : "invite",
        condition: cond.label,
        plannedSessions: 8,
        startedAt,
        createdAt: startedAt,
        updatedAt: now,
      });

      // Visits: weekly in the past (completed), and the next one this week
      const online = p.mode === "online";
      const home = p.mode === "home";
      const prices = atClinic
        ? { first: CLINIC.priceList[0].priceNaira, next: home ? CLINIC.priceList[2].priceNaira : CLINIC.priceList[1].priceNaira }
        : { first: SOLO_PRICES.initial, next: SOLO_PRICES.followUp };
      const visit = async (start: number, first: boolean, status: "completed" | "confirmed" | "scheduled") =>
        await ctx.db.insert("appointments", {
          patientId,
          physiotherapistId: physioId,
          ...(atClinic ? { clinicId } : {}),
          startTime: start,
          endTime: start + (first ? 60 : 45) * 60 * 1000,
          serviceType: first ? "Initial assessment" : home ? "Home visit" : "Follow-up session",
          status,
          appointmentType: online ? "telehealth" : "in-person",
          isOnline: online,
          location: online ? "Video call" : home ? "Patient's home" : atClinic ? CLINIC.address : "Ikeja GRA, Lagos",
        });

      const completed: { id: Id<"appointments">; start: number; first: boolean }[] = [];
      for (let k = p.past; k >= 1; k--) {
        const start = at(midnight, -7 * k, p.hour);
        completed.push({ id: await visit(start, k === p.past, "completed"), start, first: k === p.past });
      }
      await visit(at(midnight, p.next, p.hour), p.past === 0, p.next === 0 ? "confirmed" : "scheduled");

      // Notes for each completed visit; the latest shared with the patient for some
      for (const [j, c] of completed.entries()) {
        const last = j === completed.length - 1;
        const share = last && (p.login || p.review);
        await ctx.db.insert("sessionLogs", {
          appointmentId: c.id,
          patientId,
          physiotherapistId: physioId,
          ...(atClinic ? { clinicId } : {}),
          sessionDate: c.start,
          noteType: c.first ? "initial_assessment" : "treatment_note",
          subjectiveAssessment: c.first ? cond.subjective : `Feeling ${j > 1 ? "much " : ""}better since last visit. Doing the exercises most days.`,
          objectiveAssessment: c.first ? cond.objective : "Movement improving; less pain at end of range. Exercise technique good.",
          treatmentAdministered: cond.treatment,
          planForNextSession: cond.plan,
          diagnosis: cond.diagnosis,
          goals: cond.goals,
          signedAt: c.start + HOUR,
          ...(share
            ? { sharedWithPatientAt: c.start + 2 * HOUR, patientMessage: `Good work this week, ${p.first}. Keep going with your programme and tell me how it feels.` }
            : {}),
        });
      }

      // Exercise programme, logs and check-ins
      const items = pickExercises(cond.tag, cond.exercises);
      const programId = await ctx.db.insert("exercisePrograms", {
        patientId,
        createdBy: physioId,
        ...(atClinic ? { clinicId } : { coverage: "physio" }),
        episodeId,
        title: `${cond.label}: home programme`,
        goals: [cond.goals],
        items,
        status: "active",
        createdAt: startedAt + HOUR,
        updatedAt: now - 2 * DAY,
      });
      for (let d = 1; d <= Math.min(6, p.past * 2); d++) {
        for (let item = 0; item < items.length; item += d % 2 === 0 ? 1 : 2) {
          await ctx.db.insert("exerciseProgramLogs", {
            programId,
            patientId,
            itemIndex: item,
            itemKey: items[item].key,
            setsDone: items[item].sets,
            painScore: Math.max(1, 5 - Math.floor(d / 2)),
            difficulty: d > 3 ? "ok" : "hard",
            source: "app",
            createdAt: now - d * DAY + 8 * HOUR,
          });
        }
      }
      for (let k = Math.min(3, p.past); k >= 1; k--) {
        const pain = p.condition === "stroke" && k === 1 ? 7 : Math.max(1, 7 - (p.past - k + 1) * 2);
        await ctx.db.insert("patientCheckIns", {
          patientId,
          physiotherapistId: physioId,
          episodeId,
          painScore: pain,
          functionScore: Math.min(10, 4 + (p.past - k) * 2),
          exercisesDone: pain >= 7 ? "some" : "all",
          mood: pain >= 7 ? "low" : pain <= 3 ? "great" : "good",
          flagged: pain >= 7,
          ...(pain >= 7 ? { note: "Knee and hip feel stiff after a long day standing." } : {}),
          createdAt: now - (k * 7 - 3) * DAY,
        });
      }

      // Invoices: one per completed visit; the last unpaid for some
      for (const [j, c] of completed.entries()) {
        const amount = (c.first ? prices.first : prices.next) * 100;
        const unpaid = p.unpaid && j === completed.length - 1;
        const number = atClinic ? `INV-HPC-${String(invoiceN++).padStart(4, "0")}` : `INV-KL-${String(soloInvoiceN++).padStart(4, "0")}`;
        await ctx.db.insert("invoices", {
          patientId,
          physiotherapistId: atClinic ? ownerId : kemiId,
          ...(atClinic ? { clinicId, issuedById: physioId, patientSource: "clinic_direct" } : {}),
          invoiceNumber: number,
          issueDate: c.start,
          dueDate: c.start + 7 * DAY,
          items: [{ description: `${c.first ? "Initial assessment" : home ? "Home visit" : "Follow-up session"} (${cond.label})`, quantity: 1, unitPrice: amount, totalPrice: amount }],
          subtotalAmount: amount,
          platformFeeAmount: 0,
          totalAmount: amount,
          currency: "NGN",
          status: unpaid ? "sent" : "paid",
          ...(unpaid ? {} : { paidAmount: amount, paymentDate: c.start + HOUR, paymentMethod: ["cash", "bank_transfer", "pos"][(i + j) % 3] }),
          relatedAppointmentIds: [c.id],
        });
      }

      if (p.pack) {
        await ctx.db.insert("patientPackages", {
          ...(atClinic ? { clinicId, packageId: clinicPack } : { physioId: kemiId, packageId: soloPack }),
          patientId,
          name: atClinic ? "6-session rehab pack" : "4 follow-up sessions",
          sessionsTotal: atClinic ? 6 : 4,
          sessionsUsed: Math.min(2, p.past),
          priceKobo: (atClinic ? 80000 : 44000) * 100,
          soldAt: startedAt,
          soldBy: physioId,
          status: "active",
          expiresAt: now + 60 * DAY,
        });
      }

      if (p.hmo) {
        const hmoId = atClinic ? clinicHmo : soloHmo;
        const scope = atClinic ? { clinicId } : { physioId: kemiId };
        const coverId = await ctx.db.insert("hmoCovers", {
          ...scope,
          patientId,
          hmoId,
          enrolleeId: `${atClinic ? "LHH" : "CCH"}-26-${4100 + i}`,
          active: true,
          createdAt: startedAt,
          createdBy: physioId,
          updatedAt: startedAt,
        });
        for (const c of completed) {
          const amount = (c.first ? (atClinic ? 20000 : 18000) : atClinic ? 12000 : 10000) * 100;
          await ctx.db.insert("hmoClaimLines", {
            ...scope,
            hmoId,
            patientId,
            coverId,
            appointmentId: c.id,
            serviceDate: c.start,
            serviceName: c.first ? "Initial assessment" : "Follow-up session",
            amountKobo: amount,
            copayKobo: 0,
            claimKobo: amount,
            createdAt: c.start + HOUR,
            createdBy: physioId,
          });
        }
      }

      if (p.review && completed.length) {
        await ctx.db.insert("marketplaceReviews", {
          physiotherapistId: physioId,
          patientId,
          appointmentId: completed[completed.length - 1].id,
          overallRating: p.review.rating,
          reviewText: p.review.text,
          isVerifiedBooking: true,
          status: "approved",
          createdAt: completed[completed.length - 1].start + DAY,
        });
        reviewsByPhysio.set(physioId, [...(reviewsByPhysio.get(physioId) ?? []), p.review.rating]);
      }
    }

    // Ratings on the physio profiles, from the reviews above
    for (const [physioId, ratings] of reviewsByPhysio) {
      const profileId = physioId === tundeId ? tundeProfile : physioId === kemiId ? kemiProfile : null;
      if (profileId) {
        await ctx.db.patch(profileId, { averageRating: Math.round((ratings.reduce((s, r) => s + r, 0) / ratings.length) * 10) / 10, reviewCount: ratings.length });
      }
    }

    // A conversation between Kemi and Chidi
    if (chidiId) {
      const t0 = now - 5 * HOUR;
      const conversationId = await ctx.db.insert("conversations", {
        participant1Id: chidiId,
        participant2Id: kemiId,
        lastMessageAt: t0 + MESSAGES.length * 20 * 60 * 1000,
        unreadCount1: 0,
        unreadCount2: 0,
        createdAt: t0,
        updatedAt: t0 + MESSAGES.length * 20 * 60 * 1000,
      });
      for (const [k, m] of MESSAGES.entries()) {
        await ctx.db.insert("messages", {
          conversationId,
          senderId: m.fromPatient ? chidiId : kemiId,
          receiverId: m.fromPatient ? kemiId : chidiId,
          content: m.text,
          contentType: "text",
          timestamp: t0 + (k + 1) * 20 * 60 * 1000,
          isReadByReceiver: true,
        });
      }
    }

    userIds.push(ifeomaId);
    // ── Rehabify Care: the HMO admin and the demo HMO (careDemo.ts) ──
    const hmoId = await person("hmo", { hasCompletedOnboarding: true });
    const care = await seedCareDemo(ctx, { hmoAdminId: hmoId, clinicianId: kemiId, tokens: args.careTokens, presenterPhone: args.presenterPhone, now });
    const accountUserIds: Record<string, Id<"users">> = { owner: ownerId, clinician: tundeId, frontdesk: graceId, solo: kemiId, hmo: hmoId };
    if (chidiId) accountUserIds.patient = chidiId;
    // Accounts first, then the second clinician, then patients (status counts patients from here)
    const patients = userIds.filter((id) => ![ownerId, tundeId, graceId, kemiId, ifeomaId, hmoId].includes(id));
    return {
      clinicId,
      userIds: [ownerId, tundeId, graceId, kemiId, ifeomaId, hmoId, ...patients],
      physioIds: [tundeId, ifeomaId, kemiId],
      accountUserIds,
      care,
    };
  },
});
