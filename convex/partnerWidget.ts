/**
 * Publishable keys (pk_test_… / pk_live_…) and the embeddable referral widget.
 *
 * Publishable keys are public by design: they ship inside a partner's web page. A key can do
 * exactly one thing — create a lead that the PATIENT consented to, for its own organisation and
 * environment — and only from the origins the partner allowed. Live keys need approved production
 * access and at least one https origin; sandbox keys work from any origin when none are set.
 *
 * Portal functions are Clerk-authenticated (requirePartnerAccess). The widget endpoints reach the
 * internal functions only through the HMAC-signed partner gateway (convex/partnerGateway.ts).
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requirePartnerAccess, requirePartnerEnvAccess } from "./helpers/partnerAccess";
import { hasEnvAccess, randomString, type PartnerEnv } from "./helpers/partnerShared";
import { createPatientLead } from "./helpers/partnerReferralCore";

const envV = v.union(v.literal("sandbox"), v.literal("live"));
const BASE62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const MAX_ACTIVE_PER_ENV = 5;
const MAX_ORIGINS = 20;
export const PUBLISHABLE_KEY_PATTERN = /^pk_(test|live)_[A-Za-z0-9]{24,64}$/;

/** Rehabify's own pages may always load a partner's widget (the portal's live preview). */
const FIRST_PARTY_ORIGINS = ["https://partners.physioaroundme.com", "https://physioaroundme.com", "https://www.physioaroundme.com"];

// ─── Origins ─────────────────────────────────────────────────────────────────

/**
 * Normalises one allowed origin. Accepts "https://www.example.com", "https://*.example.com" and,
 * for sandbox only, http://localhost:<port> / http://127.0.0.1:<port>. Paths are rejected.
 */
export function normalizeAllowedOrigin(raw: string, env: PartnerEnv): { ok: true; origin: string } | { ok: false; error: string } {
  const value = raw.trim().replace(/\/+$/, "").toLowerCase();
  if (!value) return { ok: false, error: "Enter an origin, for example https://www.example.com." };
  const match = /^(https?):\/\/(\*\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?$/.exec(value);
  if (!match) return { ok: false, error: `"${raw.trim()}" isn't an origin. Use the scheme and host only, for example https://www.example.com.` };
  const [, scheme, wildcard, host, port] = match;
  const local = host === "localhost" || host === "127.0.0.1";
  if (scheme === "http" && !local) return { ok: false, error: `"${raw.trim()}" must use https.` };
  if (local && env === "live") return { ok: false, error: "Live keys can't allow localhost. Use a sandbox key for local development." };
  if (wildcard && (local || host.split(".").length < 2)) return { ok: false, error: `"${raw.trim()}" is too broad. Use a wildcard under your own domain, like https://*.example.com.` };
  if (!local && !host.includes(".")) return { ok: false, error: `"${raw.trim()}" needs a full domain name.` };
  if (port && Number(port) > 65535) return { ok: false, error: `"${raw.trim()}" has an invalid port.` };
  return { ok: true, origin: `${scheme}://${wildcard ?? ""}${host}${port ? `:${port}` : ""}` };
}

export function originAllowed(origin: string | null, allowed: string[], env: PartnerEnv): boolean {
  if (origin && FIRST_PARTY_ORIGINS.includes(origin.toLowerCase())) return true;
  if (allowed.length === 0) return env === "sandbox"; // sandbox without a list: any origin (and server-side tests)
  if (!origin) return false;
  const o = origin.toLowerCase();
  return allowed.some((pattern) => {
    if (!pattern.includes("*.")) return pattern === o;
    const [scheme, rest] = pattern.split("://*.");
    if (!o.startsWith(`${scheme}://`)) return false;
    const host = o.slice(scheme.length + 3);
    return host.endsWith(`.${rest}`) && host.length > rest.length + 1;
  });
}

function cleanOrigins(raw: string[], env: PartnerEnv): string[] {
  if (raw.length > MAX_ORIGINS) throw new ConvexError(`Add at most ${MAX_ORIGINS} origins per key.`);
  const out = new Set<string>();
  for (const item of raw) {
    if (!item.trim()) continue;
    const checked = normalizeAllowedOrigin(item, env);
    if (!checked.ok) throw new ConvexError(checked.error);
    out.add(checked.origin);
  }
  if (env === "live" && out.size === 0) throw new ConvexError("Live keys need at least one allowed origin, for example https://www.example.com.");
  return [...out];
}

function keyView(k: Doc<"partnerPublishableKeys">) {
  return {
    _id: k._id,
    name: k.name,
    key: k.key,
    environment: k.environment,
    allowedOrigins: k.allowedOrigins,
    status: k.status,
    createdAt: k.createdAt,
    lastUsedAt: k.lastUsedAt ?? null,
    revokedAt: k.revokedAt ?? null,
  };
}

// ─── Portal (signed-in partner) ──────────────────────────────────────────────

export const listPublishableKeys = query({
  args: { partnerCode: v.string(), environment: envV },
  handler: async (ctx, args) => {
    const { partner } = await requirePartnerAccess(ctx, args.partnerCode);
    const keys = await ctx.db
      .query("partnerPublishableKeys")
      .withIndex("by_partner_env", (q) => q.eq("partnerId", partner.code).eq("environment", args.environment))
      .order("desc")
      .take(50);
    return keys.map(keyView);
  },
});

export const createPublishableKey = mutation({
  args: { partnerCode: v.string(), environment: envV, name: v.string(), allowedOrigins: v.array(v.string()) },
  handler: async (ctx, args) => {
    const { partner, actor } = await requirePartnerEnvAccess(ctx, args.partnerCode, args.environment, { forWrite: true });
    const allowedOrigins = cleanOrigins(args.allowedOrigins, args.environment);
    const active = (
      await ctx.db
        .query("partnerPublishableKeys")
        .withIndex("by_partner_env", (q) => q.eq("partnerId", partner.code).eq("environment", args.environment))
        .collect()
    ).filter((k) => k.status === "active");
    if (active.length >= MAX_ACTIVE_PER_ENV) {
      throw new ConvexError(`You can have at most ${MAX_ACTIVE_PER_ENV} active ${args.environment} publishable keys. Revoke one first.`);
    }
    const key = `${args.environment === "live" ? "pk_live_" : "pk_test_"}${randomString(32, BASE62)}`;
    const now = Date.now();
    const id = await ctx.db.insert("partnerPublishableKeys", {
      partnerId: partner.code,
      name: args.name.trim().slice(0, 60) || "Website widget",
      key,
      environment: args.environment,
      allowedOrigins,
      status: "active",
      createdAt: now,
      createdBy: actor,
      updatedAt: now,
    });
    await logWidgetActivity(ctx, partner.code, args.environment, "publishable_key.created", { name: args.name, origins: allowedOrigins.length });
    return keyView((await ctx.db.get(id))!);
  },
});

export const updatePublishableKey = mutation({
  args: {
    partnerCode: v.string(),
    keyId: v.id("partnerPublishableKeys"),
    name: v.optional(v.string()),
    allowedOrigins: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const { partner } = await requirePartnerAccess(ctx, args.partnerCode);
    const key = await ctx.db.get(args.keyId);
    if (!key || key.partnerId !== partner.code) throw new ConvexError("Publishable key not found.");
    if (key.status === "revoked") throw new ConvexError("This key is revoked. Create a new one instead.");
    await requirePartnerEnvAccess(ctx, args.partnerCode, key.environment, { forWrite: true });
    const patch: Partial<Doc<"partnerPublishableKeys">> = { updatedAt: Date.now() };
    if (args.name !== undefined) patch.name = args.name.trim().slice(0, 60) || key.name;
    if (args.allowedOrigins !== undefined) patch.allowedOrigins = cleanOrigins(args.allowedOrigins, key.environment);
    await ctx.db.patch(key._id, patch);
    await logWidgetActivity(ctx, partner.code, key.environment, "publishable_key.updated", { origins: (patch.allowedOrigins ?? key.allowedOrigins).length });
    return keyView((await ctx.db.get(key._id))!);
  },
});

export const revokePublishableKey = mutation({
  args: { partnerCode: v.string(), keyId: v.id("partnerPublishableKeys") },
  handler: async (ctx, args) => {
    const { partner, actor } = await requirePartnerAccess(ctx, args.partnerCode);
    const key = await ctx.db.get(args.keyId);
    if (!key || key.partnerId !== partner.code) throw new ConvexError("Publishable key not found.");
    if (key.status !== "revoked") {
      const now = Date.now();
      await ctx.db.patch(key._id, { status: "revoked", revokedAt: now, revokedBy: actor, updatedAt: now });
      await logWidgetActivity(ctx, partner.code, key.environment, "publishable_key.revoked", { name: key.name });
    }
    return { success: true };
  },
});

async function logWidgetActivity(ctx: { db: any }, partnerCode: string, env: PartnerEnv, eventType: string, details: Record<string, unknown>) {
  await ctx.db.insert("partnerActivityLogs", {
    partnerId: partnerCode,
    environment: env,
    eventId: `evt_portal_${Date.now()}_${randomString(6, BASE62)}`,
    eventType,
    direction: "inbound",
    url: "/partners/portal",
    method: "POST",
    statusCode: 200,
    latencyMs: 0,
    status: "success",
    requestPayload: details,
    occurredAt: Date.now(),
  });
}

// ─── Widget endpoints (via the partner gateway only) ─────────────────────────

type WidgetFail = { ok: false; status: number; code: string; message: string };
const widgetFail = (status: number, code: string, message: string): WidgetFail => ({ ok: false, status, code, message });

async function resolveWidgetKey(ctx: { db: any }, rawKey: string, origin: string | null) {
  const key = rawKey.trim();
  if (!PUBLISHABLE_KEY_PATTERN.test(key)) return { fail: widgetFail(401, "invalid_publishable_key", "The publishable key is invalid or has been revoked.") };
  const row: Doc<"partnerPublishableKeys"> | null = await ctx.db
    .query("partnerPublishableKeys")
    .withIndex("by_key", (q: any) => q.eq("key", key))
    .first();
  if (!row || row.status !== "active") return { fail: widgetFail(401, "invalid_publishable_key", "The publishable key is invalid or has been revoked.") };
  const partner: Doc<"partners"> | null = await ctx.db
    .query("partners")
    .withIndex("by_code", (q: any) => q.eq("code", row.partnerId))
    .first();
  if (!partner || !hasEnvAccess(partner, row.environment)) {
    return {
      fail:
        row.environment === "live"
          ? widgetFail(403, "production_access_required", "This organisation can't take live referrals yet.")
          : widgetFail(403, "partner_inactive", "This partner organisation is not active."),
    };
  }
  if (!originAllowed(origin, row.allowedOrigins, row.environment)) {
    return { fail: widgetFail(403, "origin_not_allowed", "This website isn't allowed to use this publishable key. Add its origin in the Partner Portal.") };
  }
  return { row, partner };
}

/** Branding for the widget. Exposes no counters, ids or contact details. */
export const widgetConfig = internalQuery({
  // The gateway drops nulls, so a missing origin (server-side call) arrives as undefined.
  args: { key: v.string(), origin: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const resolved = await resolveWidgetKey(ctx, args.key, args.origin ?? null);
    if (resolved.fail) return resolved.fail;
    const { row, partner } = resolved;
    return {
      ok: true as const,
      environment: row.environment,
      partner: {
        name: partner.name,
        logoUrl: partner.logoUrl ?? null,
        type: partner.type,
        supportedCareModes: partner.supportedCareModes ?? ["remote", "face_to_face"],
      },
    };
  },
});

export const widgetSubmitLead = internalMutation({
  args: {
    key: v.string(),
    origin: v.optional(v.string()),
    pageUrl: v.optional(v.string()),
    partnerReference: v.optional(v.string()),
    input: v.object({
      firstName: v.string(),
      lastName: v.optional(v.string()),
      phone: v.optional(v.string()),
      email: v.optional(v.string()),
      city: v.optional(v.string()),
      state: v.optional(v.string()),
      preferredLanguage: v.optional(v.string()),
      reason: v.optional(v.string()),
      preferredCareMode: v.optional(v.string()),
      preferredContactChannel: v.optional(v.string()),
      consentGranted: v.boolean(),
      privacyNoticeVersion: v.optional(v.string()),
    }),
  },
  handler: async (ctx, args) => {
    const origin = args.origin ?? null;
    const resolved = await resolveWidgetKey(ctx, args.key, origin);
    if (resolved.fail) return resolved.fail;
    const { row, partner } = resolved;
    const now = Date.now();
    if (!row.lastUsedAt || row.lastUsedAt < now - 60_000) await ctx.db.patch(row._id, { lastUsedAt: now });
    const result = await createPatientLead(ctx, partner, row.environment, args.input, {
      kind: "widget",
      keyId: row._id,
      origin,
      partnerReference: args.partnerReference?.trim().slice(0, 100) || undefined,
      pageUrl: args.pageUrl,
    });
    return result.ok ? { ...result, partnerName: partner.name } : result;
  },
});
