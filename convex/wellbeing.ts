/**
 * Joy Wellbeing (owner, 11 Dec 2026): everyday health support on WhatsApp for people who came to
 * Rehabify directly. This module holds each person's profile and choices, what Joy asks RH
 * (joyOperations wellbeing_status / wellbeing_update), the automatic pause when a clinic or
 * independent physio takes them on, erasure, and the admin pages' reads and switches.
 *
 * The engine that decides what to send is wellbeingEngine.ts. Who may get it at all is
 * helpers/wellbeingRules.ts.
 */
import { ConvexError, v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { normalizePhone } from "./helpers/partnerShared";
import { wellbeingAudience, samePersonIds, type AudienceResult } from "./helpers/wellbeingRules";
import {
  DEFAULT_SETTINGS, WELLBEING_CONSENT_VERSION, loadWellbeingSettings, modeAllows, saveWellbeingSettings,
  validTime, type WellbeingSettings,
} from "./helpers/wellbeingRules";
import { nextSendAt } from "../lib/wellbeing/schedule";
import { ensureUserNumbers } from "./helpers/rehabifyIds";
import { contentLive, fillText } from "../lib/wellbeing/pick";
import { SCREENING_VALID_MS, programmeAllowed, screeningOutcome, type ScreeningQuestion } from "../lib/wellbeing/screening";
import { raiseCareSignal } from "./helpers/careSignals";
import { currentUser } from "./helpers/careAccess";
// A cycle with wellbeingEngine (which imports queueWellbeingEvent): fine, both are only used at call time
import { loadSpend, queueItem } from "./wellbeingEngine";
import { internal } from "./_generated/api";

// ─────────────────────────────────────────────────────────────────────────────
// Allowed answers
// ─────────────────────────────────────────────────────────────────────────────

export const SUPPORT_TYPES = ["weather", "heat", "movement", "hydration", "sleep", "checkins", "programmes"] as const;
export const DAY_PATTERNS = ["sitting", "standing", "walking", "manual", "mixed"] as const;
export const WORK_SETTINGS = ["indoors", "outdoors", "commuting", "mixed"] as const;
export const ACTIVITY_LEVELS = ["low", "some", "active", "very_active"] as const;
export const FREQUENCIES = ["daily", "3_week", "weekly"] as const;
export const GOALS = ["more_active", "less_stiffness", "better_sleep", "less_stress", "stronger", "weight", "posture", "stay_well"] as const;

const oneOf = <T extends readonly string[]>(list: T, value: unknown): T[number] | undefined =>
  typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T[number]) : undefined;

const someOf = <T extends readonly string[]>(list: T, value: unknown): T[number][] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const picked = [...new Set(value.filter((x): x is T[number] => typeof x === "string" && (list as readonly string[]).includes(x)))];
  return picked;
};

const clean = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : undefined;
};

const MAX_PAUSE_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// Profiles
// ─────────────────────────────────────────────────────────────────────────────

export async function profileFor(ctx: QueryCtx, userId: Id<"users">): Promise<Doc<"wellbeingProfiles"> | null> {
  return await ctx.db.query("wellbeingProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).first();
}

/** What Joy shows about the profile (no health answers). */
function profileView(profile: Doc<"wellbeingProfiles"> | null) {
  if (!profile) return null;
  return {
    status: profile.status,
    consent_at: profile.consentAt ?? null,
    paused_until: profile.pausedUntil ?? null,
    city: profile.city ?? null,
    country: profile.country ?? null,
    has_location: profile.lat !== undefined && profile.lng !== undefined,
    occupation: profile.occupation ?? null,
    day_pattern: profile.dayPattern ?? null,
    work_setting: profile.workSetting ?? null,
    activity_level: profile.activityLevel ?? null,
    goals: profile.goals ?? [],
    support_types: profile.supportTypes ?? [],
    frequency: profile.frequency ?? null,
    send_time: profile.sendTime ?? null,
  };
}

/**
 * What Joy needs before it offers or runs wellbeing for this person (op wellbeing_status, and the
 * `wellbeing` block of patient_care_summary).
 */
export async function wellbeingStatusForJoy(ctx: QueryCtx, patient: Doc<"users">, senderPhone?: string | null) {
  const settings = await loadWellbeingSettings(ctx);
  const profile = await profileFor(ctx, patient._id);
  const phone = normalizePhone(senderPhone ?? undefined) ?? profile?.phone ?? patient.phoneNumber ?? null;
  const audience = await wellbeingAudience(ctx, patient, phone);
  const enabled = modeAllows(settings, phone);
  return {
    enabled, // the switch lets this number in (Live, or Test and listed)
    eligible: audience.eligible,
    audience: audience.audience,
    in_care: audience.inCare,
    can_programmes: audience.canProgrammes,
    // Joy offers or answers wellbeing only when both are true
    available: enabled && audience.eligible,
    consent_version: WELLBEING_CONSENT_VERSION,
    profile: profileView(profile),
  };
}

function profilePatchFrom(data: Record<string, unknown>) {
  const patch: Partial<Doc<"wellbeingProfiles">> = {};
  const set = <K extends keyof Doc<"wellbeingProfiles">>(key: K, value: Doc<"wellbeingProfiles">[K] | undefined) => {
    if (value !== undefined) patch[key] = value;
  };
  set("city", clean(data.city, 80));
  set("state", clean(data.state, 80));
  set("country", clean(data.country, 2)?.toUpperCase());
  if (typeof data.lat === "number" && typeof data.lng === "number" && Math.abs(data.lat) <= 90 && Math.abs(data.lng) <= 180) {
    patch.lat = Math.round(data.lat * 1000) / 1000;
    patch.lng = Math.round(data.lng * 1000) / 1000;
  }
  set("timezone", clean(data.timezone, 60));
  set("occupation", clean(data.occupation, 80));
  set("dayPattern", oneOf(DAY_PATTERNS, data.day_pattern));
  set("workSetting", oneOf(WORK_SETTINGS, data.work_setting));
  set("activityLevel", oneOf(ACTIVITY_LEVELS, data.activity_level));
  set("goals", someOf(GOALS, data.goals)?.slice(0, 4));
  set("supportTypes", someOf(SUPPORT_TYPES, data.support_types));
  set("frequency", oneOf(FREQUENCIES, data.frequency));
  set("sendTime", validTime(data.send_time) ?? undefined);
  set("language", clean(data.language, 8));
  return patch;
}

async function cancelQueued(ctx: MutationCtx, userId: Id<"users">, reason: string) {
  const queued = await ctx.db
    .query("wellbeingSends")
    .withIndex("by_user_and_queued", (q) => q.eq("userId", userId))
    .order("desc")
    .take(50);
  for (const send of queued) {
    if (send.status === "queued") await ctx.db.patch(send._id, { status: "cancelled", skipReason: reason });
  }
}

function scheduleFrom(profile: Pick<Doc<"wellbeingProfiles">, "timezone" | "sendTime" | "frequency">, settings: WellbeingSettings, now: number) {
  return nextSendAt(profile, { start: settings.quietStart, end: settings.quietEnd }, now);
}

/**
 * A change from Joy (op wellbeing_update). `action`:
 *  - consent   the person said yes: profile created (status onboarding), consent recorded
 *  - profile   answers to the questions (any subset of the profile fields)
 *  - activate  questions done (or skipped): messages start
 *  - pause     { days } 1–90
 *  - resume
 *  - stop      opted out: nothing more is sent; booking and visit messages are not affected
 *  - inbound   they wrote to Joy (keeps the free 24h window and the "ignored" count right)
 */
export async function updateWellbeingFromJoy(
  ctx: MutationCtx,
  patient: Doc<"users">,
  senderPhone: string | null,
  data: Record<string, unknown>
) {
  const now = Date.now();
  const settings = await loadWellbeingSettings(ctx);
  const action = String(data.action ?? "");
  const phone = normalizePhone(senderPhone ?? undefined);
  let profile = await profileFor(ctx, patient._id);

  if (action === "stop") {
    // Always allowed, whatever the switch or audience says
    if (profile) {
      await ctx.db.patch(profile._id, { status: "opted_out", optedOutAt: now, statusReason: "user", updatedAt: now, nextDueAt: undefined });
      await cancelQueued(ctx, patient._id, "opted_out");
    }
    return { ok: true, profile: profileView(profile ? await ctx.db.get(profile._id) : null) };
  }
  if (action === "inbound") {
    if (profile) await ctx.db.patch(profile._id, { lastInboundAt: now, ignoredInARow: 0 });
    return { ok: true };
  }

  const audience: AudienceResult = await wellbeingAudience(ctx, patient, phone ?? profile?.phone);
  if (!audience.eligible) {
    if (profile && profile.status !== "opted_out" && profile.status !== "paused_care") {
      await ctx.db.patch(profile._id, { status: "paused_care", statusReason: audience.reason, audience: audience.audience, updatedAt: now, nextDueAt: undefined });
      await cancelQueued(ctx, patient._id, "care_link");
    }
    return { ok: false, reason: "not_eligible" as const };
  }
  if (!modeAllows(settings, phone ?? profile?.phone)) return { ok: false, reason: "not_enabled" as const };

  if (action === "consent") {
    if (data.consent_version !== WELLBEING_CONSENT_VERSION) return { ok: false, reason: "consent_version" as const };
    const fields = {
      audience: audience.audience,
      phone: phone ?? profile?.phone,
      consentAt: now,
      consentVersion: WELLBEING_CONSENT_VERSION,
      consentChannel: "whatsapp",
      optedOutAt: undefined,
      statusReason: undefined,
      source: clean(data.source, 40) ?? profile?.source,
      updatedAt: now,
    };
    if (profile) {
      await ctx.db.patch(profile._id, { ...fields, status: "onboarding" });
    } else {
      await ensureUserNumbers(ctx, patient._id);
      const id = await ctx.db.insert("wellbeingProfiles", {
        userId: patient._id,
        ...fields,
        status: "onboarding",
        timezone: "Africa/Lagos",
        holdout: Math.random() * 100 < settings.holdoutPct,
        createdAt: now,
      });
      profile = await ctx.db.get(id);
    }
    return { ok: true, profile: profileView(await ctx.db.get(profile!._id)) };
  }

  if (!profile || !profile.consentAt || profile.status === "opted_out") return { ok: false, reason: "no_consent" as const };

  if (action === "profile") {
    const patch = profilePatchFrom(data);
    await ctx.db.patch(profile._id, { ...patch, audience: audience.audience, updatedAt: now });
    const fresh = (await ctx.db.get(profile._id))!;
    if (fresh.status === "active") await ctx.db.patch(fresh._id, { nextDueAt: scheduleFrom(fresh, settings, now) });
    return { ok: true, profile: profileView(await ctx.db.get(profile._id)) };
  }
  if (action === "activate" || action === "resume") {
    const patch = profilePatchFrom(data);
    const merged = { ...profile, ...patch };
    await ctx.db.patch(profile._id, {
      ...patch,
      status: "active",
      statusReason: undefined,
      pausedUntil: undefined,
      ignoredInARow: 0,
      supportTypes: merged.supportTypes?.length ? merged.supportTypes : ["movement", "hydration", "sleep", "checkins"],
      frequency: merged.frequency ?? "3_week",
      nextDueAt: scheduleFrom(merged, settings, now),
      updatedAt: now,
    });
    return { ok: true, profile: profileView(await ctx.db.get(profile._id)) };
  }
  if (action === "pause") {
    const days = Math.min(MAX_PAUSE_DAYS, Math.max(1, Math.round(Number(data.days) || 7)));
    await ctx.db.patch(profile._id, { status: "paused", statusReason: "user", pausedUntil: now + days * DAY, nextDueAt: now + days * DAY, updatedAt: now });
    await cancelQueued(ctx, patient._id, "paused");
    return { ok: true, profile: profileView(await ctx.db.get(profile._id)) };
  }
  throw new ConvexError("Unknown wellbeing action");
}

// ─────────────────────────────────────────────────────────────────────────────
// A clinic or independent physio takes the person on: wellbeing stops, quietly
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Call after inserting a patientPhysiotherapistRelationships row (or setting users.clinicId).
 * Cheap when the person has no wellbeing profile (one indexed read per record on the phone).
 * Rehabify-sourced relationships keep wellbeing on (everyday support only while in care).
 */
export async function noteCareLinkForWellbeing(ctx: MutationCtx, patientId: Id<"users">) {
  const ids = await samePersonIds(ctx, patientId);
  for (const id of ids) {
    const profile = await profileFor(ctx, id);
    if (!profile || profile.status === "opted_out" || profile.status === "paused_care") continue;
    const user = await ctx.db.get(id);
    if (!user) continue;
    const audience = await wellbeingAudience(ctx, user, profile.phone);
    if (audience.eligible) {
      if (audience.audience !== profile.audience) await ctx.db.patch(profile._id, { audience: audience.audience, updatedAt: Date.now() });
      continue;
    }
    await ctx.db.patch(profile._id, {
      status: "paused_care",
      statusReason: audience.reason,
      audience: audience.audience,
      nextDueAt: undefined,
      updatedAt: Date.now(),
    });
    await cancelQueued(ctx, id, "care_link");
    await queueWellbeingEvent(ctx, id, "wellbeing.changed", { patient_id: id, status: "paused_care" });
  }
}

/** A small event to Joy through the normal outbox (low volume: status changes, erasure). */
export async function queueWellbeingEvent(ctx: MutationCtx, patientId: Id<"users">, eventType: string, data: Record<string, unknown>) {
  const now = Date.now();
  const eventId = `${eventType}-${patientId}-${now}`;
  const payload = { event_id: eventId, event_type: eventType, api_version: "1", occurred_at: new Date(now).toISOString(), data };
  await ctx.db.insert("joyEventOutbox", { eventId, eventType, payload, status: "pending", attempts: 0, createdAt: now, updatedAt: now });
}

/** The daily safety net: anyone whose audience changed without a hook (paged, 200 at a time). */
export const sweepAudience = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const page = await ctx.db.query("wellbeingProfiles").paginate({ cursor: args.cursor ?? null, numItems: 200 });
    for (const profile of page.page) {
      if (profile.status === "opted_out" || profile.status === "paused_care") continue;
      const user = await ctx.db.get(profile.userId);
      if (!user) continue;
      const audience = await wellbeingAudience(ctx, user, profile.phone);
      if (!audience.eligible) {
        await ctx.db.patch(profile._id, { status: "paused_care", statusReason: audience.reason, audience: audience.audience, nextDueAt: undefined, updatedAt: Date.now() });
        await cancelQueued(ctx, profile.userId, "care_link");
        await queueWellbeingEvent(ctx, profile.userId, "wellbeing.changed", { patient_id: profile.userId, status: "paused_care" });
      } else if (audience.audience !== profile.audience) {
        await ctx.db.patch(profile._id, { audience: audience.audience, updatedAt: Date.now() });
      }
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, internalSweepRef(), { cursor: page.continueCursor });
  },
});

// `internal` typed loosely: the generated api is near TS's depth limit (TS2589)
function internalSweepRef(): any {
  return (internal as any).wellbeing.sweepAudience;
}

// ─────────────────────────────────────────────────────────────────────────────
// Erasure (users.erasePersonalData)
// ─────────────────────────────────────────────────────────────────────────────

/** Deletes the person's wellbeing data. Send rows keep only anonymous counts and cost. */
export async function eraseWellbeingData(ctx: MutationCtx, userId: Id<"users">) {
  const profile = await profileFor(ctx, userId);
  if (profile) await ctx.db.delete(profile._id);
  for (const row of await ctx.db.query("wellbeingScreeningResults").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) {
    await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) {
    await ctx.db.delete(row._id);
  }
  for (const row of await ctx.db.query("wellbeingActivityLogs").withIndex("by_user", (q) => q.eq("userId", userId)).collect()) {
    await ctx.db.delete(row._id);
  }
  const sends = await ctx.db.query("wellbeingSends").withIndex("by_user_and_queued", (q) => q.eq("userId", userId)).collect();
  for (const send of sends) {
    await ctx.db.patch(send._id, {
      userId: undefined,
      profileId: undefined,
      text: undefined,
      wamid: undefined,
      ...(send.status === "queued" ? { status: "cancelled" as const, skipReason: "erased" } : {}),
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Joy Wellbeing
// ─────────────────────────────────────────────────────────────────────────────

const STATUSES = ["invited", "onboarding", "active", "paused", "paused_care", "opted_out"] as const;

export const adminOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeing:adminOverview");
    const settings = await loadWellbeingSettings(ctx);
    const counts: Record<string, number> = {};
    for (const status of STATUSES) {
      const rows = await ctx.db.query("wellbeingProfiles").withIndex("by_status", (q) => q.eq("status", status)).take(10_000);
      counts[status] = rows.length;
    }
    const since = Date.now() - 30 * DAY;
    const sends = await ctx.db.query("wellbeingSends").withIndex("by_queued", (q) => q.gte("queuedAt", since)).take(20_000);
    const by = (s: string) => sends.filter((x) => x.status === s).length;
    const sent = sends.filter((x) => ["sent", "delivered", "read"].includes(x.status));
    const paid = sent.filter((x) => x.path === "template");
    const cost = sends.reduce((sum, x) => sum + (x.costUsd ?? 0), 0);
    const replied = sends.filter((x) => x.repliedAt || x.tappedAt).length;
    const conversions = sends.filter((x) => x.conversionBookingId).length;
    const programmes = {
      active: (await ctx.db.query("wellbeingEnrolments").withIndex("by_status", (q) => q.eq("status", "active")).take(10_000)).length,
      completed: (await ctx.db.query("wellbeingEnrolments").withIndex("by_status", (q) => q.eq("status", "completed")).take(10_000)).length,
    };
    return {
      mode: settings.mode,
      testPhones: settings.testPhones.length,
      profiles: counts,
      last30: {
        queued: sends.length,
        sent: sent.length,
        delivered: by("delivered") + by("read"),
        read: by("read"),
        failed: by("failed"),
        skipped: by("skipped") + by("cancelled"),
        free: sent.length - paid.length,
        paid: paid.length,
        replied,
        conversions,
        costUsd: Math.round(cost * 100) / 100,
      },
      programmes,
      budgetUsd: settings.monthlyBudgetUsd,
    };
  },
});

export const adminUsers = query({
  args: { status: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeing:adminUsers");
    const base = args.status && (STATUSES as readonly string[]).includes(args.status)
      ? ctx.db.query("wellbeingProfiles").withIndex("by_status", (q) => q.eq("status", args.status as (typeof STATUSES)[number]))
      : ctx.db.query("wellbeingProfiles");
    const page = await base.order("desc").paginate(args.paginationOpts);
    const rows = await Promise.all(
      page.page.map(async (p) => {
        const user = await ctx.db.get(p.userId);
        // Someone a clinic now looks after shows by Rehabify ID only (clinic patient privacy)
        const masked = p.status === "paused_care";
        return {
          id: p._id,
          userId: p.userId,
          rhId: user?.patientNumber ?? null,
          name: masked ? null : [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null,
          status: p.status,
          statusReason: p.statusReason ?? null,
          audience: p.audience,
          city: masked ? null : p.city ?? null,
          supportTypes: masked ? [] : p.supportTypes ?? [],
          frequency: p.frequency ?? null,
          lastSentAt: p.lastSentAt ?? null,
          lastInboundAt: p.lastInboundAt ?? null,
          consentAt: p.consentAt ?? null,
          createdAt: p.createdAt,
        };
      })
    );
    return { ...page, page: rows };
  },
});

export const adminUser = query({
  args: { profileId: v.id("wellbeingProfiles") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeing:adminUser");
    const profile = await ctx.db.get(args.profileId);
    if (!profile) return null;
    const user = await ctx.db.get(profile.userId);
    const masked = profile.status === "paused_care";
    const sends = await ctx.db
      .query("wellbeingSends")
      .withIndex("by_user_and_queued", (q) => q.eq("userId", profile.userId))
      .order("desc")
      .take(30);
    const enrolments = await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", profile.userId)).collect();
    return {
      id: profile._id,
      rhId: user?.patientNumber ?? null,
      name: masked ? null : [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null,
      masked,
      profile: masked ? { status: profile.status, statusReason: profile.statusReason ?? null } : { ...profileView(profile), statusReason: profile.statusReason ?? null, audience: profile.audience, source: profile.source ?? null, holdout: Boolean(profile.holdout) },
      sends: masked
        ? []
        : sends.map((s) => ({
            id: s._id, kind: s.kind, status: s.status, path: s.path ?? null, skipReason: s.skipReason ?? null,
            text: s.text ?? null, queuedAt: s.queuedAt, sentAt: s.sentAt ?? null, readAt: s.readAt ?? null,
            costUsd: s.costUsd ?? null, replied: Boolean(s.repliedAt || s.tappedAt),
          })),
      enrolments: masked ? [] : enrolments.map((e) => ({ id: e._id, programmeId: e.programmeId, status: e.status, day: e.day, startedAt: e.startedAt })),
    };
  },
});

export const adminSetUserStatus = mutation({
  args: { profileId: v.id("wellbeingProfiles"), action: v.union(v.literal("pause"), v.literal("resume")) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "wellbeing:adminSetUserStatus");
    const profile = await ctx.db.get(args.profileId);
    if (!profile) throw new ConvexError("Not found.");
    const now = Date.now();
    if (args.action === "pause") {
      if (profile.status !== "active" && profile.status !== "onboarding") return { ok: false };
      await ctx.db.patch(profile._id, { status: "paused", statusReason: "admin", pausedUntil: undefined, nextDueAt: undefined, updatedAt: now });
      await cancelQueued(ctx, profile.userId, "admin_paused");
      return { ok: true };
    }
    // Resume only someone who agreed and is still eligible
    if (profile.status !== "paused" || !profile.consentAt) return { ok: false };
    const user = await ctx.db.get(profile.userId);
    if (!user || !(await wellbeingAudience(ctx, user, profile.phone)).eligible) return { ok: false };
    const settings = await loadWellbeingSettings(ctx);
    await ctx.db.patch(profile._id, { status: "active", statusReason: undefined, pausedUntil: undefined, nextDueAt: scheduleFrom(profile, settings, now), updatedAt: now });
    return { ok: true };
  },
});

export const adminSettings = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeing:adminSettings");
    return { settings: await loadWellbeingSettings(ctx), defaults: DEFAULT_SETTINGS, consentVersion: WELLBEING_CONSENT_VERSION };
  },
});

const rateValidator = v.object({ marketing: v.number(), utility: v.number(), service: v.number() });

export const adminSaveSettings = mutation({
  args: {
    mode: v.union(v.literal("off"), v.literal("test"), v.literal("live")),
    testPhones: v.array(v.string()),
    maxPaidPerWeek: v.number(),
    maxPerWeek: v.number(),
    monthlyBudgetUsd: v.number(),
    quietStart: v.string(),
    quietEnd: v.string(),
    holdoutPct: v.number(),
    templates: v.object({ tip: v.string(), alert: v.string(), invite: v.string(), reengage: v.string() }),
    templateLanguage: v.string(),
    rateCard: v.record(v.string(), rateValidator),
    weather: v.object({ heatIndexAlertC: v.number(), rainMmAlert: v.number(), aqiAlert: v.number() }),
    autoPauseOnQuality: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "wellbeing:adminSaveSettings");
    const current = await loadWellbeingSettings(ctx);
    const quietStart = validTime(args.quietStart);
    const quietEnd = validTime(args.quietEnd);
    if (!quietStart || !quietEnd || quietStart >= quietEnd) throw new ConvexError("Quiet hours must be HH:MM, start before end.");
    const phones = args.testPhones.map((p) => normalizePhone(p)).filter((p): p is string => Boolean(p));
    if (args.testPhones.some((p) => p.trim() && !normalizePhone(p))) throw new ConvexError("A test number isn't a valid phone number.");
    const clampN = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
    const next: WellbeingSettings = {
      ...current,
      mode: args.mode,
      testPhones: [...new Set(phones)].slice(0, 50),
      maxPaidPerWeek: clampN(args.maxPaidPerWeek, 0, 7),
      maxPerWeek: clampN(args.maxPerWeek, 1, 14),
      monthlyBudgetUsd: Math.max(0, Math.round(args.monthlyBudgetUsd * 100) / 100),
      quietStart,
      quietEnd,
      holdoutPct: clampN(args.holdoutPct, 0, 30),
      templates: {
        tip: args.templates.tip.trim(), alert: args.templates.alert.trim(),
        invite: args.templates.invite.trim(), reengage: args.templates.reengage.trim(),
      },
      templateLanguage: args.templateLanguage.trim() || "en",
      rateCard: args.rateCard,
      weather: args.weather,
      autoPauseOnQuality: args.autoPauseOnQuality,
    };
    await saveWellbeingSettings(ctx, next, user._id);
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Programmes on WhatsApp (Phase 4): list, screening, join, pause or stop
// ─────────────────────────────────────────────────────────────────────────────

async function latestScreening(ctx: QueryCtx, userId: Id<"users">, now: number) {
  return (await ctx.db.query("wellbeingScreeningResults").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(5))
    .find((r) => r.expiresAt > now) ?? null;
}

/** Programmes this person may join now (op wellbeing_programmes). */
export async function programmesForJoy(ctx: QueryCtx, patient: Doc<"users">, senderPhone: string | null) {
  const now = Date.now();
  const status = await wellbeingStatusForJoy(ctx, patient, senderPhone);
  const enrolments = await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", patient._id)).collect();
  const current = enrolments.find((e) => e.status === "active" || e.status === "paused") ?? null;
  const currentProgramme = current ? await ctx.db.get(current.programmeId) : null;
  if (!status.available || !status.can_programmes) {
    return { allowed: false, reason: status.available ? "in_care" : "not_available", programmes: [], current: null, screening: null };
  }
  const screening = await latestScreening(ctx, patient._id, now);
  const live = (await ctx.db.query("wellbeingProgrammes").withIndex("by_status", (q) => q.eq("status", "approved")).take(50))
    .filter((p) => contentLive(p) && (p.kind !== "challenge" || !p.startsAt || p.startsAt <= now + 7 * DAY));
  return {
    allowed: true,
    reason: null,
    screening: screening ? { outcome: screening.outcome, form_id: screening.formId, expires_at: screening.expiresAt } : null,
    current: current && currentProgramme
      ? { enrolment_id: current._id, programme_id: current.programmeId, title: currentProgramme.title, status: current.status, day: current.day, days: currentProgramme.days.length }
      : null,
    programmes: live.map((p) => ({
      programme_id: p._id,
      title: p.title,
      kind: p.kind,
      summary: p.summary,
      days: p.days.length,
      screening_form_id: p.screeningFormId ?? null,
      // Needs (re)screening on this programme's questions before joining
      needs_screening: !screening || screening.formId !== p.screeningFormId,
      allowed: screening && screening.formId === p.screeningFormId ? programmeAllowed(p, screening) : null,
    })),
  };
}

/** The questions only (never the rules) for Joy to ask one at a time (op wellbeing_screening_form). */
export async function screeningFormForJoy(ctx: QueryCtx, formId: string) {
  const id = ctx.db.normalizeId("wellbeingScreeningForms", formId);
  const form = id ? await ctx.db.get(id) : null;
  if (!form || !contentLive(form)) return { ok: false as const };
  const questions = (form.questions as ScreeningQuestion[]).map((q) => ({
    key: q.key, text: q.text, answers: q.answers.map((a) => ({ key: a.key, label: a.label })),
  }));
  return { ok: true as const, form_id: form._id, questions };
}

const URGENT_REPLY =
  "Thank you for telling me. Chest pain needs a doctor's check before any exercise. If you have chest pain now, or it is severe, call Rehabify on 0806 152 5811 or go to the nearest hospital straight away.";
const REFER_REPLY =
  "Thanks for answering. From your answers, it's best to see a physio before starting a movement programme, so they can check what's safe for you. Would you like me to help you book a consultation?";

/** Answers in, outcome out (op wellbeing_screening_submit). { form_id, answers: { key: answerKey } } */
export async function submitScreeningFromJoy(ctx: MutationCtx, patient: Doc<"users">, data: Record<string, unknown>) {
  const now = Date.now();
  const id = ctx.db.normalizeId("wellbeingScreeningForms", String(data.form_id ?? ""));
  const form = id ? await ctx.db.get(id) : null;
  if (!form || !contentLive(form)) return { ok: false as const, reason: "form" };
  const profile = await profileFor(ctx, patient._id);
  if (!profile?.consentAt || profile.status === "opted_out") return { ok: false as const, reason: "no_consent" };
  const answers = (data.answers && typeof data.answers === "object" ? data.answers : {}) as Record<string, string>;
  const result = screeningOutcome(form.questions as ScreeningQuestion[], answers);
  await ctx.db.insert("wellbeingScreeningResults", {
    userId: patient._id, formId: form._id, formVersion: form.version, answers, outcome: result.outcome,
    restrictTags: result.restrictTags, at: now, expiresAt: now + SCREENING_VALID_MS,
  });
  if (result.outcome === "refer" || result.outcome === "urgent") {
    await raiseCareSignal(ctx, {
      kind: "wellbeing",
      patientId: patient._id,
      detail: result.outcome === "urgent" ? "Wellbeing screening: chest pain or an urgent answer. Reach out today." : "Wellbeing screening suggests a physio check before a programme.",
    });
  }
  return {
    ok: true as const,
    outcome: result.outcome,
    // Joy says this as it is (signed-off wording lives here, not in the model)
    message: result.outcome === "urgent" ? URGENT_REPLY : result.outcome === "refer" ? REFER_REPLY : null,
    offer_booking: result.outcome === "refer",
  };
}

/** Join a programme (op wellbeing_enrol). { programme_id } */
export async function enrolFromJoy(ctx: MutationCtx, patient: Doc<"users">, senderPhone: string | null, data: Record<string, unknown>) {
  const now = Date.now();
  const status = await wellbeingStatusForJoy(ctx, patient, senderPhone);
  if (!status.available || !status.can_programmes) return { ok: false as const, reason: status.available ? "in_care" : "not_available" };
  const profile = await profileFor(ctx, patient._id);
  if (!profile || profile.status !== "active") return { ok: false as const, reason: "not_active" };
  const id = ctx.db.normalizeId("wellbeingProgrammes", String(data.programme_id ?? ""));
  const programme = id ? await ctx.db.get(id) : null;
  if (!programme || !contentLive(programme)) return { ok: false as const, reason: "programme" };
  const screening = await latestScreening(ctx, patient._id, now);
  if (!screening || screening.formId !== programme.screeningFormId) return { ok: false as const, reason: "needs_screening" };
  if (!programmeAllowed(programme, screening)) return { ok: false as const, reason: screening.outcome === "refer" || screening.outcome === "urgent" ? "refer" : "not_suitable" };
  const existing = (await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", patient._id)).collect())
    .filter((e) => e.status === "active" || e.status === "paused");
  for (const e of existing) await ctx.db.patch(e._id, { status: "stopped", stoppedAt: now, stopReason: "switched" });
  const enrolmentId = await ctx.db.insert("wellbeingEnrolments", { userId: patient._id, programmeId: programme._id, status: "active", day: 1, startedAt: now });
  // Day 1 at their next slot (today if their time hasn't passed yet)
  const settings = await loadWellbeingSettings(ctx);
  await ctx.db.patch(profile._id, { nextDueAt: Math.min(profile.nextDueAt ?? Infinity, scheduleFrom({ ...profile, frequency: "daily" }, settings, now)), updatedAt: now });
  return { ok: true as const, enrolment_id: enrolmentId, title: programme.title, days: programme.days.length };
}

/** Pause, resume or stop their programme (op wellbeing_programme_action). { action } */
export async function programmeActionFromJoy(ctx: MutationCtx, patient: Doc<"users">, data: Record<string, unknown>) {
  const now = Date.now();
  const action = String(data.action ?? "");
  const current = (await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", patient._id)).collect())
    .find((e) => e.status === "active" || e.status === "paused");
  if (!current) return { ok: false as const, reason: "none" };
  if (action === "pause" && current.status === "active") await ctx.db.patch(current._id, { status: "paused" });
  else if (action === "resume" && current.status === "paused") await ctx.db.patch(current._id, { status: "active" });
  else if (action === "stop") await ctx.db.patch(current._id, { status: "stopped", stoppedAt: now, stopReason: String(data.reason ?? "user").slice(0, 40) });
  else return { ok: false as const, reason: "action" };
  return { ok: true as const, status: action === "stop" ? "stopped" : action === "pause" ? "paused" : "active" };
}

// ─────────────────────────────────────────────────────────────────────────────
// The one-time invite to people already on Joy (owner, 11 Dec 2026: after Test mode passes)
// ─────────────────────────────────────────────────────────────────────────────

const INVITE_TEXT =
  "Hi {name}, it's Joy from Rehabify 💚 I can now send you short, free everyday health tips here: movement, hydration, sleep, and heat or weather alerts for your area. Would you like them?";

/** Who the invite would reach now (first 2,000 Joy users looked at). */
export const adminInvitePreview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "wellbeing:adminInvitePreview");
    const settings = await loadWellbeingSettings(ctx);
    const users = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.gte("clerkId", "joy-whatsapp:").lt("clerkId", "joy-whatsapp;"))
      .take(2000);
    let eligible = 0;
    let allowedNow = 0;
    for (const user of users) {
      if (user.role !== "patient" || user.deletedAt) continue;
      if (await profileFor(ctx, user._id)) continue;
      const phone = normalizePhone(user.phoneNumber ?? user.whatsappLinkedPhone ?? undefined);
      if (!phone) continue;
      if (!(await wellbeingAudience(ctx, user, phone)).eligible) continue;
      eligible++;
      if (modeAllows(settings, phone)) allowedNow++;
    }
    return { looked: users.length, eligible, allowedNow, mode: settings.mode, sentAt: settings.inviteSentAt ?? null, template: settings.templates.invite };
  },
});

export const adminSendInvites = mutation({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireAdmin(ctx, "wellbeing:adminSendInvites");
    const settings = await loadWellbeingSettings(ctx);
    if (settings.mode === "off") throw new ConvexError("Switch Joy Wellbeing to Test or Live first.");
    if (settings.mode === "live") {
      if (settings.inviteSentAt) throw new ConvexError("The one-time invite has already gone out.");
      if (!settings.templates.invite) throw new ConvexError("Add the approved invite template name in Settings first.");
      await saveWellbeingSettings(ctx, { ...settings, inviteSentAt: Date.now() }, user._id);
    }
    await ctx.scheduler.runAfter(0, (internal as any).wellbeing.inviteBatch, {});
    return { ok: true, mode: settings.mode };
  },
});

/** 100 Joy users at a time: a profile marked "invited" and one invite message each. */
export const inviteBatch = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const now = Date.now();
    const settings = await loadWellbeingSettings(ctx);
    if (settings.mode === "off") return;
    const page = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.gte("clerkId", "joy-whatsapp:").lt("clerkId", "joy-whatsapp;"))
      .paginate({ cursor: args.cursor ?? null, numItems: 100 });
    const spend = await loadSpend(ctx, now);
    for (const user of page.page) {
      if (user.role !== "patient" || user.deletedAt) continue;
      if (await profileFor(ctx, user._id)) continue;
      const phone = normalizePhone(user.phoneNumber ?? user.whatsappLinkedPhone ?? undefined);
      if (!phone || !modeAllows(settings, phone)) continue;
      const audience = await wellbeingAudience(ctx, user, phone, now);
      if (!audience.eligible) continue;
      const id = await ctx.db.insert("wellbeingProfiles", {
        userId: user._id, phone, audience: audience.audience, status: "invited", invitedAt: now, source: "invite",
        timezone: "Africa/Lagos", holdout: Math.random() * 100 < settings.holdoutPct, createdAt: now, updatedAt: now,
      });
      const profile = (await ctx.db.get(id))!;
      const name = (user.firstName ?? "").trim().split(/\s+/)[0] || null;
      await queueItem(ctx, profile, {
        kind: "invite",
        dedupeKey: `invite:${user._id}`,
        text: fillText(INVITE_TEXT, { name, city: null }),
        buttons: [
          { id: "wb:optin:{send}", title: "Yes please" },
          { id: "wb:noinvite:{send}", title: "No thanks" },
        ],
        replies: { "wb:noinvite:{send}": "No problem, I won't send them. If you change your mind, just message me TIPS." },
        templateKind: "invite",
        templateParams: [name ?? "there"],
      }, settings, spend, { paidThisWeek: 0 }, now);
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, (internal as any).wellbeing.inviteBatch, { cursor: page.continueCursor });
    else await ctx.scheduler.runAfter(0, (internal as any).wellbeingEngine.dispatch, {});
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Patient dashboard: "Daily health tips on WhatsApp" (shown only to people who may get them)
// ─────────────────────────────────────────────────────────────────────────────

export const myTipsCard = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "patient") return null;
    const settings = await loadWellbeingSettings(ctx);
    // Live only: Test mode is for the team's own numbers, from WhatsApp
    if (settings.mode !== "live") return null;
    const profile = await profileFor(ctx, user._id);
    if (profile && (profile.status === "active" || profile.status === "onboarding" || profile.status === "opted_out")) {
      return { state: profile.status === "opted_out" ? ("stopped" as const) : ("on" as const) };
    }
    const audience = await wellbeingAudience(ctx, user);
    if (!audience.eligible) return null;
    return { state: "offer" as const };
  },
});
