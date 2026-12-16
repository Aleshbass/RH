/**
 * Joy Wellbeing rules that read the database (one module, so the generated Convex api stays
 * small: it sits at TypeScript's depth limit). Three parts:
 *   1. Settings (opsSettings "wellbeing")
 *   2. Audience: who may get it at all
 *   3. Weather: the alert or briefing for someone today
 * Pure rules with no database live in lib/wellbeing/ (pick, schedule, screening, contentSeed).
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getOpsSetting, setOpsSetting } from "./opsSettings";
import { normalizePhone } from "./partnerShared";
import type { Doc, Id } from "../_generated/dataModel";
import { patientsByPhone } from "./whatsappLink";
import { geocodeNigerianLocation } from "../../lib/nigeria-locations";
import type { Forecast, WeatherDay } from "../../lib/weather/provider";
import { zonedDateKey } from "./lagosTime";
import { contentLive, fillText, seedFrom } from "../../lib/wellbeing/pick";

// ═════════════════════════════════════════════════════════════════════════════
// wellbeingSettings
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Joy Wellbeing settings (opsSettings key "wellbeing"), edited in Admin › Joy Wellbeing › Settings.
 * Ships "off": nothing reaches anyone until an admin picks Test (listed numbers only) or Live.
 */

export const WELLBEING_KEY = "wellbeing";
/** Version of the wording people agree to when they opt in (Joy shows it). Bump when it changes. */
export const WELLBEING_CONSENT_VERSION = "2026-12-11";

export type WellbeingMode = "off" | "test" | "live";

export type RateCard = Record<string, { marketing: number; utility: number; service: number }>;

export type WellbeingSettings = {
  mode: WellbeingMode;
  /** Numbers that get it in Test mode (E.164) */
  testPhones: string[];
  /** Owner, 11 Dec 2026: free first (inside WhatsApp's 24h window), at most 3 paid a week */
  maxPaidPerWeek: number;
  /** All wellbeing messages a week (free and paid), whatever the person picked */
  maxPerWeek: number;
  /** Stop paid sends for the month once estimated spend reaches this (US$) */
  monthlyBudgetUsd: number;
  /** Local hours messages may go out */
  quietStart: string; // "08:00"
  quietEnd: string; // "20:00"
  /** Share of people kept as a comparison group with no routine tips (0–30) */
  holdoutPct: number;
  /** Approved MARKETING template names at Meta, by kind. Empty: no paid sends of that kind. */
  templates: { tip: string; alert: string; invite: string; reengage: string };
  templateLanguage: string;
  /** US$ per message by country code (Meta rate card); "default" for the rest */
  rateCard: RateCard;
  weather: { heatIndexAlertC: number; rainMmAlert: number; aqiAlert: number };
  /** Pause running campaigns by themselves if Meta's quality rating drops */
  autoPauseOnQuality: boolean;
  /** The one-time invite to existing direct Joy users (owner OK after Test mode) */
  inviteSentAt?: number;
};

export const DEFAULT_SETTINGS: WellbeingSettings = {
  mode: "off",
  testPhones: [],
  maxPaidPerWeek: 3,
  maxPerWeek: 7,
  monthlyBudgetUsd: 50,
  quietStart: "08:00",
  quietEnd: "20:00",
  holdoutPct: 10,
  templates: { tip: "", alert: "", invite: "", reengage: "" },
  templateLanguage: "en",
  // Meta per-message rates, Nigeria (approx., Oct 2026). Check Meta's rate card and edit here.
  rateCard: {
    NG: { marketing: 0.0516, utility: 0.0067, service: 0 },
    default: { marketing: 0.06, utility: 0.01, service: 0 },
  },
  weather: { heatIndexAlertC: 41, rainMmAlert: 30, aqiAlert: 150 },
  autoPauseOnQuality: true,
};

export async function loadWellbeingSettings(ctx: QueryCtx): Promise<WellbeingSettings> {
  const saved = await getOpsSetting<Partial<WellbeingSettings>>(ctx, WELLBEING_KEY, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    templates: { ...DEFAULT_SETTINGS.templates, ...(saved.templates ?? {}) },
    rateCard: { ...DEFAULT_SETTINGS.rateCard, ...(saved.rateCard ?? {}) },
    weather: { ...DEFAULT_SETTINGS.weather, ...(saved.weather ?? {}) },
  };
}

export async function saveWellbeingSettings(ctx: MutationCtx, next: WellbeingSettings, by?: Id<"users">) {
  await setOpsSetting(ctx, WELLBEING_KEY, next, by);
}

/** Whether this number may get wellbeing right now (Live, or Test with the number listed). */
export function modeAllows(settings: WellbeingSettings, phone: string | null | undefined): boolean {
  if (settings.mode === "live") return true;
  if (settings.mode !== "test") return false;
  const p = normalizePhone(phone ?? undefined);
  return Boolean(p) && settings.testPhones.some((t) => normalizePhone(t) === p);
}

/** US$ for one message of this Meta category in this country. */
export function messageCost(settings: WellbeingSettings, country: string | undefined, category: string | undefined): number {
  const card = settings.rateCard[(country ?? "").toUpperCase()] ?? settings.rateCard.default ?? DEFAULT_SETTINGS.rateCard.default;
  const key = (category ?? "marketing").toLowerCase();
  if (key === "service") return card.service;
  if (key === "utility") return card.utility;
  return card.marketing;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export function validTime(value: unknown): string | null {
  return typeof value === "string" && HHMM.test(value.trim()) ? value.trim() : null;
}

// ═════════════════════════════════════════════════════════════════════════════
// wellbeingAudience
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Who may get Joy Wellbeing (owner, 11 Dec 2026): only people who came to Rehabify directly.
 *
 *  - clinic       a clinic looks after them now, or did in the last 12 months → never
 *  - independent  an independent physio's own patient (not Rehabify-sourced), same window → never
 *  - direct_patient  Rehabify Care, a marketplace or Joy booking → yes (everyday support only while
 *                    in active treatment: no programmes or challenges until discharge)
 *  - prospect     a Joy or website user with no care yet → yes
 *
 * Not rehabifyLink() (clinicPatientPrivacy.ts): that returns "own" straight away for a joy-whatsapp
 * user, so it never sees a clinic link made later. This reads every relationship of every patient
 * record on the same phone, because a clinic adding someone makes a separate record first.
 */

export type WellbeingAudience = "direct_patient" | "prospect" | "clinic" | "independent";

/** Relationship sources that mean Rehabify sent the patient (rehabifyFollowUps.isRehabifyCare). */
const REHABIFY_SOURCES = new Set(["marketplace", "joy_whatsapp", "booking_link"]);
/** A clinic or independent link that ended less than this long ago still counts. */
export const CARE_LINK_LOOKBACK_MS = 365 * 24 * 60 * 60 * 1000;

export type AudienceResult = {
  audience: WellbeingAudience;
  eligible: boolean;
  /** In active Rehabify Care treatment: everyday support only */
  inCare: boolean;
  /** Programmes and challenges allowed (eligible and not in active treatment) */
  canProgrammes: boolean;
  reason: string;
};

type Rel = Doc<"patientPhysiotherapistRelationships">;

function recent(rel: Rel, now: number): boolean {
  if (rel.status === "active") return true;
  const ended = rel.endDate ?? rel.startDate;
  return now - ended < CARE_LINK_LOOKBACK_MS;
}

/** Every patient record that is this person: the record itself plus any with the same phone. */
export async function samePersonRecords(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  phone?: string | null
): Promise<Doc<"users">[]> {
  const found = new Map<string, Doc<"users">>([[user._id, user]]);
  const phones = new Set<string>();
  for (const raw of [phone, user.phoneNumber, user.whatsappLinkedPhone]) {
    const p = normalizePhone(raw ?? undefined);
    if (p) phones.add(p);
  }
  for (const p of phones) {
    for (const row of await patientsByPhone(ctx, p)) found.set(row._id, row);
    for (const row of await ctx.db.query("users").withIndex("by_whatsapp_linked_phone", (q) => q.eq("whatsappLinkedPhone", p)).take(10)) {
      if (row.role === "patient") found.set(row._id, row);
    }
  }
  return [...found.values()];
}

/** The rule, from already-read rows (pure, for tests). */
export function audienceFrom(
  records: { user: Pick<Doc<"users">, "clerkId" | "clinicId">; relationships: Rel[]; hasRehabifyBooking: boolean }[],
  now: number
): AudienceResult {
  let direct = false;
  let inCare = false;
  for (const { user, relationships, hasRehabifyBooking } of records) {
    const clerk = String(user.clerkId ?? "");
    if (user.clinicId || clerk.startsWith("clinic_patient_")) {
      return { audience: "clinic", eligible: false, inCare: false, canProgrammes: false, reason: "clinic_record" };
    }
    for (const rel of relationships) {
      if (!recent(rel, now)) {
        if (REHABIFY_SOURCES.has(rel.source ?? "")) direct = true;
        continue;
      }
      if (rel.clinicId) return { audience: "clinic", eligible: false, inCare: false, canProgrammes: false, reason: "clinic_link" };
      if (REHABIFY_SOURCES.has(rel.source ?? "")) {
        direct = true;
        if (rel.status === "active") inCare = true;
      } else {
        return { audience: "independent", eligible: false, inCare: false, canProgrammes: false, reason: "independent_link" };
      }
    }
    if (clerk.startsWith("physio_patient_") && relationships.length === 0) {
      // A physio's placeholder whose relationship rows are gone: still the physio's patient
      return { audience: "independent", eligible: false, inCare: false, canProgrammes: false, reason: "independent_record" };
    }
    if (hasRehabifyBooking) direct = true;
  }
  if (direct) return { audience: "direct_patient", eligible: true, inCare, canProgrammes: !inCare, reason: inCare ? "in_care" : "direct" };
  return { audience: "prospect", eligible: true, inCare: false, canProgrammes: true, reason: "prospect" };
}

/** Who this person is for Joy Wellbeing, reading everything needed. */
export async function wellbeingAudience(
  ctx: QueryCtx | MutationCtx,
  user: Doc<"users">,
  phone?: string | null,
  now = Date.now()
): Promise<AudienceResult> {
  if (user.role !== "patient") return { audience: "clinic", eligible: false, inCare: false, canProgrammes: false, reason: "not_patient" };
  const records = await samePersonRecords(ctx, user, phone);
  const rows = [];
  for (const record of records) {
    const relationships = await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient", (q) => q.eq("patientId", record._id))
      .take(50);
    const hasRehabifyBooking = Boolean(
      await ctx.db.query("marketplaceBookings").withIndex("by_patient", (q) => q.eq("patientId", record._id)).first()
    );
    rows.push({ user: record, relationships, hasRehabifyBooking });
  }
  return audienceFrom(rows, now);
}

/** The ids of every record on the same phone, for pausing a profile when a clinic link appears. */
export async function samePersonIds(ctx: QueryCtx | MutationCtx, userId: Id<"users">): Promise<Id<"users">[]> {
  const user = await ctx.db.get(userId);
  if (!user) return [userId];
  return (await samePersonRecords(ctx, user)).map((u) => u._id);
}

// ═════════════════════════════════════════════════════════════════════════════
// wellbeingWeather
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Joy Wellbeing weather (Phase 3): which grid cell a person's weather comes from, and the alert or
 * daily briefing for them today. The wording is always a signed-off content item:
 *   - topic "heat",    tag "alert"     → heat alert (feels-like at or over the admin threshold)
 *   - topic "weather", tag "rain"      → heavy rain alert
 *   - topic "weather", tag "air"       → poor air / harmattan dust alert
 *   - topic "weather", tag "briefing"  → the daily briefing (opt-in "weather")
 * Items may also carry a work-setting tag (outdoors, commuting, indoors) to fit the person's day.
 * Placeholders: {t_max} {t_min} {feels_like} {rain_chance} {rain_mm} {uv} {aqi}, plus {name} {city}.
 */

const STALE_MS = 12 * 60 * 60 * 1000;

export function cellFor(profile: { lat?: number; lng?: number; city?: string }): { cell: string; lat: number; lng: number } | null {
  if (typeof profile.lat === "number" && typeof profile.lng === "number") {
    const lat = Math.round(profile.lat * 10) / 10;
    const lng = Math.round(profile.lng * 10) / 10;
    return { cell: `${lat.toFixed(1)},${lng.toFixed(1)}`, lat, lng };
  }
  const place = profile.city ? geocodeNigerianLocation(profile.city) : null;
  if (!place) return null;
  const lat = Math.round(place.lat * 10) / 10;
  const lng = Math.round(place.lng * 10) / 10;
  return { cell: `${lat.toFixed(1)},${lng.toFixed(1)}`, lat, lng };
}

export function wantsWeather(profile: { supportTypes?: string[] }): boolean {
  return (profile.supportTypes ?? []).some((s) => s === "weather" || s === "heat");
}

export type WeatherTrigger = "heat" | "rain" | "air" | "briefing" | null;

/** Which weather message today calls for, if any (pure; tested). */
export function weatherTrigger(
  day: WeatherDay | undefined,
  forecast: Pick<Forecast, "aqi" | "dust">,
  support: string[],
  thresholds: WellbeingSettings["weather"]
): WeatherTrigger {
  if (!day) return null;
  const heat = support.includes("heat") || support.includes("weather");
  if (heat && day.feelsMaxC >= thresholds.heatIndexAlertC) return "heat";
  if (support.includes("weather") && day.rainMm >= thresholds.rainMmAlert) return "rain";
  if (support.includes("weather") && typeof forecast.aqi === "number" && forecast.aqi >= thresholds.aqiAlert) return "air";
  if (support.includes("weather")) return "briefing";
  return null;
}

export function fillWeather(text: string, day: WeatherDay, forecast: Pick<Forecast, "aqi">): string {
  return text
    .replace(/\{t_max\}/g, String(Math.round(day.tMaxC)))
    .replace(/\{t_min\}/g, String(Math.round(day.tMinC)))
    .replace(/\{feels_like\}/g, String(Math.round(day.feelsMaxC)))
    .replace(/\{rain_chance\}/g, String(day.rainChance))
    .replace(/\{rain_mm\}/g, String(Math.round(day.rainMm)))
    .replace(/\{uv\}/g, String(Math.round(day.uvMax)))
    .replace(/\{aqi\}/g, typeof forecast.aqi === "number" ? String(forecast.aqi) : "high");
}

const TOPIC_TAG: Record<Exclude<WeatherTrigger, null>, [string, string]> = {
  heat: ["heat", "alert"],
  rain: ["weather", "rain"],
  air: ["weather", "air"],
  briefing: ["weather", "briefing"],
};

type WeatherItem = {
  kind: string;
  dedupeKey: string;
  text: string;
  contentId: Id<"wellbeingContent">;
  media: { key: string; type: string } | null;
  templateKind: "alert" | "tip";
  templateParams: string[];
};

/** Today's weather message for this person, if their choices and the forecast call for one. */
export async function weatherItemFor(
  ctx: QueryCtx,
  profile: Doc<"wellbeingProfiles">,
  settings: WellbeingSettings,
  names: { name: string | null; city: string | null },
  now: number
): Promise<WeatherItem | null> {
  if (!wantsWeather(profile)) return null;
  const place = cellFor(profile);
  if (!place) return null;
  const row = await ctx.db.query("weatherCache").withIndex("by_cell", (q) => q.eq("cell", place.cell)).first();
  if (!row || now - row.fetchedAt > STALE_MS) return null;
  const forecast = row.forecast as Forecast;
  const today = zonedDateKey(now, profile.timezone || "Africa/Lagos");
  const day = forecast.days?.find((d) => d.date === today);
  const trigger = weatherTrigger(day, forecast, profile.supportTypes ?? [], settings.weather);
  if (!trigger || !day) return null;
  const [topic, tag] = TOPIC_TAG[trigger];
  const candidates = (await ctx.db.query("wellbeingContent").withIndex("by_topic", (q) => q.eq("topic", topic)).take(100))
    .filter((c) => contentLive(c) && (c.tags ?? []).includes(tag));
  if (candidates.length === 0) return null;
  // Prefer wording made for their kind of day
  const setting = profile.workSetting;
  const fitted = candidates.filter((c) => setting && (c.tags ?? []).includes(setting));
  const pool = fitted.length ? fitted : candidates.filter((c) => !["outdoors", "commuting", "indoors"].some((t) => (c.tags ?? []).includes(t)));
  const list = pool.length ? pool : candidates;
  const content = list[seedFrom(`${profile.userId}:${today}`) % list.length];
  const text = fillText(fillWeather(content.body, day, forecast), names);
  const alert = trigger !== "briefing";
  return {
    kind: alert ? "alert" : "weather",
    dedupeKey: `${alert ? "alert" : "brief"}:${profile.userId}:${today}`,
    text,
    contentId: content._id,
    media: content.kind !== "text" && content.mediaKey ? { key: content.mediaKey, type: content.kind } : null,
    templateKind: alert ? "alert" : "tip",
    templateParams: [names.name ?? "there", alert ? content.title.slice(0, 60) : `Weather for ${names.city ?? "today"}`.slice(0, 60)],
  };
}

