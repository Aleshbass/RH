/**
 * Joy Wellbeing engine (owner, 11 Dec 2026). Every 15 minutes `tick` looks at people whose next
 * slot has come, re-checks they may still get it, picks at most one message and queues it in
 * wellbeingSends. Every 2 minutes `dispatch` posts queued messages to Joy in signed batches of up to
 * 100 (Joy's /api/integrations/rh/wellbeing/batch; a separate pipe from joyEventOutbox so booking
 * events never wait behind tips). Joy reports what happened (recordReports, via the gateway).
 *
 * Limits (owner): one wellbeing message a day at most, free first (inside WhatsApp's 24h window),
 * at most 3 paid a week, and a monthly budget. Joy also yields to any other proactive message that
 * day (its per-phone counter) and never sends mid-booking, mid-check-in or during a handover.
 */
import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getOpsSetting, setOpsSetting } from "./helpers/opsSettings";
import { wellbeingAudience } from "./helpers/wellbeingRules";
import { loadWellbeingSettings, messageCost, modeAllows, type WellbeingSettings } from "./helpers/wellbeingRules";
import { monthKey, nextSendAt, sendDays, weekKey } from "../lib/wellbeing/schedule";
import { zonedDateKey } from "./helpers/lagosTime";
import { contentLive, fillText, pickContent, seedFrom, segmentMatches } from "../lib/wellbeing/pick";
import { weatherItemFor } from "./helpers/wellbeingRules";
import { queueWellbeingEvent } from "./wellbeing";
import { r2Config, r2Presign } from "./helpers/r2";
import { fetchForecast } from "../lib/weather/provider";
import { cellFor, wantsWeather } from "./helpers/wellbeingRules";
import { inQuietWindow } from "../lib/wellbeing/schedule";

const DAY = 24 * 60 * 60 * 1000;
const SPEND_KEY = "wellbeing_spend";
const TICK_PAGE = 100;
/** A queued message Joy hasn't taken within this long is dropped (the moment has passed). */
const QUEUE_TTL_MS = 6 * 60 * 60 * 1000;
const RECENT_CONTENT_DAYS = 60;

// `internal` loosely typed: the generated api sits near TS's depth limit (TS2589)
const I: any = internal;

export type Spend = { month: string; usd: number };

export async function loadSpend(ctx: QueryCtx, now: number): Promise<Spend> {
  const saved = await getOpsSetting<Spend | null>(ctx, SPEND_KEY, null);
  const month = monthKey(now);
  return saved && saved.month === month ? saved : { month, usd: 0 };
}

async function addSpend(ctx: MutationCtx, delta: number, now: number) {
  if (!delta) return;
  const spend = await loadSpend(ctx, now);
  await setOpsSetting(ctx, SPEND_KEY, { month: spend.month, usd: Math.max(0, Math.round((spend.usd + delta) * 10000) / 10000) });
}

function firstName(user: Doc<"users"> | null): string | null {
  const name = (user?.firstName ?? "").trim();
  return name && name.toLowerCase() !== "deleted" ? name.split(/\s+/)[0] : null;
}

export type Item = {
  kind: string;
  dedupeKey: string;
  text: string;
  contentId?: Id<"wellbeingContent">;
  campaignId?: Id<"wellbeingCampaigns">;
  buttons?: { id: string; title: string }[];
  replies?: Record<string, string>;
  /** R2 key (wellbeing/…) turned into a short-lived link when Joy gets the batch */
  media?: { key: string; type: string; caption?: string } | null;
  templateKind: "tip" | "alert" | "invite" | "reengage";
  templateParams: string[];
  enrolmentId?: Id<"wellbeingEnrolments">;
  day?: number;
};

/** Buttons for a content item (check-ins): ids are filled with the send id when Joy gets it. */
function contentButtons(content: Doc<"wellbeingContent">) {
  const buttons = (content.buttons ?? []).slice(0, 3);
  return {
    buttons: buttons.map((b) => ({ id: `wb:${b.action}:{send}`, title: b.title.slice(0, 20) })),
    replies: Object.fromEntries(buttons.filter((b) => b.reply).map((b) => [`wb:${b.action}:{send}`, b.reply!])),
  };
}

export function mediaOf(content: Doc<"wellbeingContent">) {
  if (content.kind === "text" || !content.mediaKey) return null;
  return { key: content.mediaKey, type: content.kind };
}

/** WhatsApp fetches media from a link: a 24-hour presigned link to the private R2 file. */
async function mediaLink(media: { key?: string; type?: string; caption?: string } | null | undefined) {
  if (!media?.key) return null;
  const config = r2Config();
  if (!config) return null;
  return { url: await r2Presign(config, "GET", media.key, 24 * 60 * 60), type: media.type, caption: media.caption };
}

// ─────────────────────────────────────────────────────────────────────────────
// Choosing one message
// ─────────────────────────────────────────────────────────────────────────────

async function programmeDayItem(
  ctx: QueryCtx,
  profile: Doc<"wellbeingProfiles">,
  names: { name: string | null; city: string | null },
  now: number
): Promise<Item | null> {
  const enrolments = (await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", profile.userId)).collect())
    .filter((e) => e.status === "active");
  for (const enrolment of enrolments) {
    if (enrolment.lastSentAt && now - enrolment.lastSentAt < 20 * 60 * 60 * 1000) continue;
    const programme = await ctx.db.get(enrolment.programmeId);
    if (!programme || !contentLive(programme)) continue;
    const day = programme.days.find((d) => d.day === enrolment.day);
    if (!day) continue;
    const content = await ctx.db.get(day.contentId);
    if (!content || !contentLive(content)) continue;
    const total = programme.days.length;
    const text = fillText(`${programme.title} · Day ${enrolment.day} of ${total}\n\n${content.body}${day.note ? `\n\n${day.note}` : ""}`, names);
    return {
      kind: "programme_day",
      dedupeKey: `prog:${enrolment._id}:${enrolment.day}`,
      text,
      contentId: content._id,
      media: mediaOf(content),
      buttons: [
        { id: "wb:done:{send}", title: "Done ✅" },
        { id: "wb:some:{send}", title: "Some of it" },
        { id: "wb:skip:{send}", title: "Not today" },
      ],
      replies: {
        "wb:done:{send}": "Well done! 💚 See you tomorrow.",
        "wb:some:{send}": "Good effort, every bit counts. See you tomorrow.",
        "wb:skip:{send}": "No problem. If something hurt or worried you, tell me a little about it and I'll help.",
      },
      templateKind: "tip",
      templateParams: [names.name ?? "there", programme.title.slice(0, 60)],
      enrolmentId: enrolment._id,
      day: enrolment.day,
    };
  }
  return null;
}

async function campaignItem(
  ctx: QueryCtx,
  profile: Doc<"wellbeingProfiles">,
  names: { name: string | null; city: string | null },
  now: number
): Promise<Item | null> {
  const running = await ctx.db.query("wellbeingCampaigns").withIndex("by_status", (q) => q.eq("status", "running")).take(20);
  for (const campaign of running) {
    if (!campaign.approvedAt) continue;
    if (campaign.startAt && campaign.startAt > now) continue;
    if (campaign.endAt && campaign.endAt <= now) continue;
    const dedupeKey = `camp:${campaign._id}:${profile.userId}`;
    if (await ctx.db.query("wellbeingSends").withIndex("by_dedupe", (q) => q.eq("dedupeKey", dedupeKey)).first()) continue;
    const segment = campaign.segmentId ? await ctx.db.get(campaign.segmentId) : null;
    if (campaign.segmentId && !segment) continue;
    if (segment && !segmentMatches(segment.rules, profile)) continue;
    const content = campaign.contentId ? await ctx.db.get(campaign.contentId) : null;
    if (campaign.contentId && (!content || !contentLive(content))) continue;
    return {
      kind: "campaign",
      dedupeKey,
      text: fillText(campaign.text, names),
      campaignId: campaign._id,
      contentId: content?._id,
      media: content ? mediaOf(content) : null,
      ...(content ? contentButtons(content) : {}),
      templateKind: "tip",
      templateParams: [names.name ?? "there", campaign.name.slice(0, 60)],
    };
  }
  return null;
}

async function routineItem(
  ctx: QueryCtx,
  profile: Doc<"wellbeingProfiles">,
  names: { name: string | null; city: string | null },
  recent: Doc<"wellbeingSends">[],
  restrictTags: string[],
  now: number
): Promise<Item | null> {
  const approved = await ctx.db.query("wellbeingContent").withIndex("by_status", (q) => q.eq("status", "approved")).take(500);
  const recentWindow = recent.filter((s) => now - s.queuedAt < RECENT_CONTENT_DAYS * DAY);
  const recentIds = recentWindow.map((s) => s.contentId).filter(Boolean).map(String);
  const byId = new Map(approved.map((c) => [String(c._id), c]));
  const recentTopics = recentWindow.map((s) => (s.contentId ? byId.get(String(s.contentId))?.topic : undefined)).filter(Boolean) as string[];
  // A check-in at most once a week
  const lastCheckin = recent.find((s) => s.kind === "checkin");
  const excludeTopics = lastCheckin && now - lastCheckin.queuedAt < 7 * DAY ? ["checkin"] : [];
  // Weather and heat items are only sent by the weather rules (weatherItemFor)
  excludeTopics.push("weather", "heat");
  const picked = pickContent(
    approved.map((c) => ({ ...c, id: String(c._id) })),
    profile,
    { recentIds, recentTopics, restrictTags, seed: seedFrom(`${profile.userId}:${monthKey(now)}:${recent.length}`), excludeTopics }
  );
  if (!picked) return null;
  const content = byId.get(picked.id)!;
  return {
    kind: content.topic === "checkin" ? "checkin" : "tip",
    dedupeKey: `tip:${profile.userId}:${content._id}:${Math.floor(now / DAY)}`,
    text: fillText(content.body, names),
    contentId: content._id,
    media: mediaOf(content),
    ...contentButtons(content),
    templateKind: "tip",
    templateParams: [names.name ?? "there", content.title.slice(0, 60)],
  };
}

/** Restrictions from their latest unexpired screening (tags that rule content out). */
async function screeningRestrictions(ctx: QueryCtx, userId: Id<"users">, now: number): Promise<string[]> {
  const latest = (await ctx.db.query("wellbeingScreeningResults").withIndex("by_user", (q) => q.eq("userId", userId)).order("desc").take(5))
    .find((r) => r.expiresAt > now);
  return latest?.restrictTags ?? [];
}

// ─────────────────────────────────────────────────────────────────────────────
// tick: queue at most one message per person whose slot has come
// ─────────────────────────────────────────────────────────────────────────────

async function planOne(ctx: MutationCtx, profile: Doc<"wellbeingProfiles">, settings: WellbeingSettings, spend: Spend, now: number): Promise<string> {
  const quiet = { start: settings.quietStart, end: settings.quietEnd };
  const user = await ctx.db.get(profile.userId);
  if (!user || user.deletedAt) {
    await ctx.db.patch(profile._id, { nextDueAt: undefined, status: "opted_out", statusReason: "deleted" });
    return "deleted";
  }
  const enrolled = (await ctx.db.query("wellbeingEnrolments").withIndex("by_user", (q) => q.eq("userId", profile.userId)).collect())
    .some((e) => e.status === "active");
  // Programme days and the daily weather briefing come every day; other tips keep their own days
  const daily = enrolled || (profile.supportTypes ?? []).includes("weather");
  const next = nextSendAt(daily ? { ...profile, frequency: "daily" } : profile, quiet, now);
  const tipDay = sendDays(profile.frequency).includes(new Date(Date.parse(`${zonedDateKey(now, profile.timezone || "Africa/Lagos")}T12:00:00Z`)).getUTCDay());

  if (!modeAllows(settings, profile.phone)) {
    await ctx.db.patch(profile._id, { nextDueAt: next });
    return "mode";
  }
  const audience = await wellbeingAudience(ctx, user, profile.phone, now);
  if (!audience.eligible) {
    await ctx.db.patch(profile._id, { status: "paused_care", statusReason: audience.reason, audience: audience.audience, nextDueAt: undefined, updatedAt: now });
    await queueWellbeingEvent(ctx, profile.userId, "wellbeing.changed", { patient_id: profile.userId, status: "paused_care" });
    return "not_eligible";
  }

  // Weekly counters
  const week = weekKey(now, profile.timezone);
  const counters = profile.weekKey === week
    ? { sentThisWeek: profile.sentThisWeek ?? 0, paidThisWeek: profile.paidThisWeek ?? 0 }
    : { sentThisWeek: 0, paidThisWeek: 0 };
  const base = { weekKey: week, ...counters, audience: audience.audience, nextDueAt: next };
  if (counters.sentThisWeek >= settings.maxPerWeek) {
    await ctx.db.patch(profile._id, base);
    return "week_cap";
  }

  // Ignored in a row: the last message went out over a day ago and they never answered it
  const recent = await ctx.db.query("wellbeingSends").withIndex("by_user_and_queued", (q) => q.eq("userId", profile.userId)).order("desc").take(40);
  // One a day: a weather alert or anything else already went (or is going) today
  const zone = profile.timezone || "Africa/Lagos";
  const today = zonedDateKey(now, zone);
  if (recent.some((s) => zonedDateKey(s.queuedAt, zone) === today && !["skipped", "cancelled", "failed"].includes(s.status))) {
    await ctx.db.patch(profile._id, base);
    return "today";
  }
  const last = recent.find((s) => s.status === "sent" || s.status === "delivered" || s.status === "read");
  let ignored = profile.ignoredInARow ?? 0;
  if (last && !last.tappedAt && !last.repliedAt && (last.sentAt ?? last.queuedAt) < now - DAY && (profile.lastInboundAt ?? 0) < (last.sentAt ?? last.queuedAt)) {
    ignored = last._id === profile.lastCountedSendId ? ignored : ignored + 1;
  }
  const fatigue = { ignoredInARow: ignored, lastCountedSendId: last?._id };
  if (ignored >= 8) {
    // Stop and ask once whether they still want these
    await ctx.db.patch(profile._id, { ...base, ...fatigue, status: "paused", statusReason: "ignored", nextDueAt: undefined, updatedAt: now });
    await queueItem(ctx, profile, {
      kind: "reengage",
      dedupeKey: `reengage:${profile.userId}:${monthKey(now)}`,
      text: fillText("Hi {name}, I've paused your health tips for now. Would you like them to carry on?", { name: firstName(user), city: profile.city ?? null }),
      buttons: [
        { id: "wb:resume:{send}", title: "Yes, carry on" },
        { id: "wb:stop:{send}", title: "Stop them" },
      ],
      replies: { "wb:resume:{send}": "Great, your tips will carry on 💚 Reply SETTINGS any time to change them." },
      templateKind: "reengage",
      templateParams: [firstName(user) ?? "there"],
    }, settings, spend, counters, now);
    return "reengage";
  }
  if (ignored >= 3 && profile.lastSentAt && now - profile.lastSentAt < 3 * DAY) {
    // Slow down: every other slot
    await ctx.db.patch(profile._id, { ...base, ...fatigue });
    return "slow";
  }

  const names = { name: firstName(user), city: profile.city ?? null };
  const restrictTags = await screeningRestrictions(ctx, profile.userId, now);
  let item: Item | null = await weatherItemFor(ctx, profile, settings, names, now);
  if (!item && audience.canProgrammes) item = await programmeDayItem(ctx, profile, names, now);
  if (!item && tipDay) item = await campaignItem(ctx, profile, names, now);
  // The comparison group gets no routine tips (alerts, programmes and campaigns still go)
  if (!item && tipDay && !profile.holdout) item = await routineItem(ctx, profile, names, recent, restrictTags, now);

  await ctx.db.patch(profile._id, { ...base, ...fatigue });
  if (!item) return "nothing";
  await queueItem(ctx, profile, item, settings, spend, counters, now);
  return "queued";
}

export async function queueItem(
  ctx: MutationCtx,
  profile: Doc<"wellbeingProfiles">,
  item: Item,
  settings: WellbeingSettings,
  spend: Spend,
  counters: { paidThisWeek: number },
  now: number
) {
  if (await ctx.db.query("wellbeingSends").withIndex("by_dedupe", (q) => q.eq("dedupeKey", item.dedupeKey)).first()) return;
  const template = settings.templates[item.templateKind] ?? "";
  const allowPaid = Boolean(template) && counters.paidThisWeek < settings.maxPaidPerWeek && spend.usd < settings.monthlyBudgetUsd;
  await ctx.db.insert("wellbeingSends", {
    userId: profile.userId,
    profileId: profile._id,
    kind: item.kind,
    campaignId: item.campaignId,
    contentId: item.contentId,
    dedupeKey: item.dedupeKey,
    text: item.text.slice(0, 3500),
    payload: {
      buttons: item.buttons ?? [],
      replies: item.replies ?? {},
      media: item.media ?? null,
      allowPaid,
      templateKind: item.templateKind,
      templateParams: item.templateParams,
      enrolmentId: item.enrolmentId ?? null,
      day: item.day ?? null,
    },
    status: "queued",
    country: profile.country,
    queuedAt: now,
    attempts: 0,
  });
}

export const tick = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ looked: number; queued: number }> => {
    const now = Date.now();
    const settings = await loadWellbeingSettings(ctx);
    if (settings.mode === "off") return { looked: 0, queued: 0 };
    const spend = await loadSpend(ctx, now);

    // Pauses that have run out
    const resumed = await ctx.db
      .query("wellbeingProfiles")
      .withIndex("by_status_and_next", (q) => q.eq("status", "paused").gt("nextDueAt", 0).lte("nextDueAt", now))
      .take(TICK_PAGE);
    for (const p of resumed) {
      if (p.statusReason === "user" && p.pausedUntil && p.pausedUntil <= now) {
        await ctx.db.patch(p._id, { status: "active", statusReason: undefined, pausedUntil: undefined, updatedAt: now });
      } else {
        await ctx.db.patch(p._id, { nextDueAt: undefined });
      }
    }

    const due = await ctx.db
      .query("wellbeingProfiles")
      .withIndex("by_status_and_next", (q) => q.eq("status", "active").gt("nextDueAt", 0).lte("nextDueAt", now))
      .take(TICK_PAGE);
    let queued = 0;
    for (const profile of due) {
      const outcome = await planOne(ctx, profile, settings, spend, now);
      if (outcome === "queued" || outcome === "reengage") queued++;
    }
    // More waiting: carry on in a fresh mutation (each stays small)
    if (due.length === TICK_PAGE) await ctx.scheduler.runAfter(0, I.wellbeingEngine.tick, {});
    if (queued > 0) await ctx.scheduler.runAfter(0, I.wellbeingEngine.dispatch, {});
    return { looked: due.length, queued };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// dispatch: post queued messages to Joy
// ─────────────────────────────────────────────────────────────────────────────

export const nextBatch = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const settings = await loadWellbeingSettings(ctx);
    const rows = await ctx.db
      .query("wellbeingSends")
      .withIndex("by_status_and_queued", (q) => q.eq("status", "queued"))
      .take(Math.min(100, args.limit));
    const items = [];
    const expired: Id<"wellbeingSends">[] = [];
    for (const row of rows) {
      if (!row.userId || now - row.queuedAt > QUEUE_TTL_MS) {
        expired.push(row._id);
        continue;
      }
      const payload = (row.payload ?? {}) as Record<string, any>;
      const fill = (s: string) => s.replace("{send}", row._id);
      const kind = String(payload.templateKind ?? "tip") as keyof WellbeingSettings["templates"];
      const templateName = settings.templates[kind] ?? "";
      items.push({
        send_id: row._id,
        patient_id: row.userId,
        kind: row.kind,
        text: row.text ?? "",
        buttons: (payload.buttons ?? []).map((b: { id: string; title: string }) => ({ id: fill(b.id), title: b.title })),
        replies: Object.fromEntries(Object.entries(payload.replies ?? {}).map(([k, val]) => [fill(k), String(val)])),
        media: await mediaLink(payload.media),
        allow_paid: Boolean(payload.allowPaid) && Boolean(templateName),
        template: templateName ? { name: templateName, language: settings.templateLanguage, params: (payload.templateParams ?? []).map(String) } : null,
        expires_at: row.queuedAt + QUEUE_TTL_MS,
      });
    }
    return { items, expired };
  },
});

export const markHanded = internalMutation({
  args: { ids: v.array(v.id("wellbeingSends")), expired: v.array(v.id("wellbeingSends")) },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const id of args.ids) {
      const row = await ctx.db.get(id);
      if (row?.status === "queued") await ctx.db.patch(id, { status: "handed", handedAt: now });
    }
    for (const id of args.expired) {
      const row = await ctx.db.get(id);
      if (row?.status === "queued") await ctx.db.patch(id, { status: "skipped", skipReason: "expired" });
    }
  },
});

export const markAttempt = internalMutation({
  args: { ids: v.array(v.id("wellbeingSends")), error: v.string() },
  handler: async (ctx, args) => {
    for (const id of args.ids) {
      const row = await ctx.db.get(id);
      if (!row || row.status !== "queued") continue;
      const attempts = (row.attempts ?? 0) + 1;
      await ctx.db.patch(id, attempts >= 5 ? { attempts, status: "failed", errorCode: args.error.slice(0, 40) } : { attempts });
    }
  },
});

async function signBatch(timestamp: string, batchId: string, body: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode([timestamp, batchId, body].join("\n")));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Joy's batch address: next to its RH event receiver (…/api/integrations/rh/events). */
export function batchUrl(eventUrl: string): string {
  return eventUrl.replace(/\/events\/?$/, "/wellbeing/batch");
}

export const dispatch = internalAction({
  args: {},
  handler: async (ctx): Promise<{ handed: number }> => {
    const url = process.env.JOY_EVENT_URL;
    const secret = process.env.JOY_EVENT_HMAC_SECRET;
    if (!url || !secret) return { handed: 0 };
    let handed = 0;
    for (let round = 0; round < 10; round++) {
      const batch: { items: any[]; expired: Id<"wellbeingSends">[] } = await ctx.runQuery(I.wellbeingEngine.nextBatch, { limit: 100 });
      if (batch.items.length === 0) {
        if (batch.expired.length) await ctx.runMutation(I.wellbeingEngine.markHanded, { ids: [], expired: batch.expired });
        break;
      }
      const batchId = `wb-${Date.now()}-${round}`;
      const body = JSON.stringify({ batch_id: batchId, items: batch.items });
      const timestamp = Math.floor(Date.now() / 1000).toString();
      const ids = batch.items.map((i) => i.send_id as Id<"wellbeingSends">);
      try {
        const response = await fetch(batchUrl(url), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-RH-Event-Timestamp": timestamp,
            "X-RH-Event-Signature": await signBatch(timestamp, batchId, body, secret),
          },
          body,
          signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok) throw new Error(`joy_${response.status}`);
        // Joy's own switch (JOY_WELLBEING) is off: keep them queued (they expire after 6 hours)
        const reply = (await response.json().catch(() => ({}))) as { disabled?: boolean };
        if (reply.disabled) break;
        await ctx.runMutation(I.wellbeingEngine.markHanded, { ids, expired: batch.expired });
        handed += ids.length;
      } catch (error) {
        await ctx.runMutation(I.wellbeingEngine.markAttempt, { ids, error: error instanceof Error ? error.message : "delivery_failed" });
        break;
      }
    }
    return { handed };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// recordReports: what Joy says happened (gateway /joy-integration/wellbeing_report)
// ─────────────────────────────────────────────────────────────────────────────

const RANK: Record<string, number> = { queued: 0, handed: 1, skipped: 2, cancelled: 2, sent: 3, delivered: 4, read: 5, failed: 6 };

export const recordReports = internalMutation({
  args: { items: v.array(v.any()) },
  handler: async (ctx, args): Promise<{ recorded: number }> => {
    const now = Date.now();
    const settings = await loadWellbeingSettings(ctx);
    let recorded = 0;
    let spendDelta = 0;
    for (const raw of args.items.slice(0, 100)) {
      const item = raw as Record<string, unknown>;
      const id = ctx.db.normalizeId("wellbeingSends", String(item.send_id ?? ""));
      const send = id ? await ctx.db.get(id) : null;
      if (!send) continue;
      const status = String(item.status ?? "");
      const at = typeof item.at === "number" && item.at > 0 && item.at <= now + 60_000 ? item.at : now;
      const profile = send.profileId ? await ctx.db.get(send.profileId) : null;
      recorded++;

      if (status === "tapped" || status === "replied") {
        if (status === "tapped" && !send.tappedAt) await ctx.db.patch(send._id, { tappedAt: at });
        if (status === "replied" && !send.repliedAt) await ctx.db.patch(send._id, { repliedAt: at });
        if (profile) await ctx.db.patch(profile._id, { ignoredInARow: 0, lastInboundAt: Math.max(profile.lastInboundAt ?? 0, at) });
        const action = String(item.action ?? "");
        if (status === "tapped" && send.userId && ["done", "some", "skip"].includes(action)) await logActivity(ctx, send, action, at);
        if (status === "tapped" && profile && action === "resume" && profile.status === "paused" && profile.statusReason === "ignored") {
          await ctx.db.patch(profile._id, { status: "active", statusReason: undefined, ignoredInARow: 0, nextDueAt: nextSendAt(profile, { start: settings.quietStart, end: settings.quietEnd }, now), updatedAt: now });
        }
        continue;
      }

      if (status === "skipped") {
        if (RANK[send.status] < RANK.sent) await ctx.db.patch(send._id, { status: "skipped", skipReason: String(item.skip_reason ?? "joy").slice(0, 60) });
        continue;
      }

      const patch: Partial<Doc<"wellbeingSends">> = {};
      if (typeof item.wamid === "string" && !send.wamid) patch.wamid = item.wamid;
      if (typeof item.path === "string" && !send.path) patch.path = item.path;
      if (typeof item.template === "string" && !send.templateName) patch.templateName = item.template;
      if (RANK[status] !== undefined && RANK[status] > RANK[send.status]) patch.status = status as Doc<"wellbeingSends">["status"];
      if (status === "sent" && !send.sentAt) patch.sentAt = at;
      if (status === "delivered" && !send.deliveredAt) patch.deliveredAt = at;
      if (status === "read" && !send.readAt) patch.readAt = at;
      if (status === "failed") patch.errorCode = String(item.error_code ?? "").slice(0, 40) || undefined;

      // Cost: Meta's own category when it gives one, else an estimate from the path
      const path = (patch.path ?? send.path) as string | undefined;
      if (typeof item.billable === "boolean" && typeof item.pricing_category === "string") {
        const actual = item.billable ? messageCost(settings, send.country, item.pricing_category) : 0;
        spendDelta += actual - (send.costUsd ?? 0);
        patch.costUsd = actual;
        patch.billable = item.billable;
        patch.pricingCategory = item.pricing_category;
      } else if (status === "sent" && send.costUsd === undefined) {
        const estimate = path === "template" ? messageCost(settings, send.country, "marketing") : 0;
        spendDelta += estimate;
        patch.costUsd = estimate;
      }
      if (Object.keys(patch).length) await ctx.db.patch(send._id, patch);

      if (status === "sent" && !send.sentAt && profile) {
        const week = weekKey(at, profile.timezone);
        const same = profile.weekKey === week;
        await ctx.db.patch(profile._id, {
          lastSentAt: at,
          weekKey: week,
          sentThisWeek: (same ? profile.sentThisWeek ?? 0 : 0) + 1,
          paidThisWeek: (same ? profile.paidThisWeek ?? 0 : 0) + (path === "template" ? 1 : 0),
        });
        await advanceProgramme(ctx, send, at);
      }
      // 131050: the person stopped marketing messages from us in WhatsApp
      if (status === "failed" && String(item.error_code ?? "") === "131050" && profile && profile.status !== "opted_out") {
        await ctx.db.patch(profile._id, { status: "opted_out", statusReason: "whatsapp_stop", optedOutAt: now, nextDueAt: undefined, updatedAt: now });
      }
    }
    await addSpend(ctx, spendDelta, now);
    return { recorded };
  },
});

async function advanceProgramme(ctx: MutationCtx, send: Doc<"wellbeingSends">, at: number) {
  const payload = (send.payload ?? {}) as { enrolmentId?: string | null; day?: number | null };
  if (send.kind !== "programme_day" || !payload.enrolmentId) return;
  const enrolmentId = ctx.db.normalizeId("wellbeingEnrolments", payload.enrolmentId);
  const enrolment = enrolmentId ? await ctx.db.get(enrolmentId) : null;
  if (!enrolment || enrolment.status !== "active" || enrolment.day !== payload.day) return;
  const programme = await ctx.db.get(enrolment.programmeId);
  const last = programme ? Math.max(...programme.days.map((d) => d.day)) : enrolment.day;
  if (enrolment.day >= last) {
    await ctx.db.patch(enrolment._id, { status: "completed", completedAt: at, lastSentAt: at, day: enrolment.day + 1 });
  } else {
    await ctx.db.patch(enrolment._id, { day: enrolment.day + 1, lastSentAt: at });
  }
}

async function logActivity(ctx: MutationCtx, send: Doc<"wellbeingSends">, action: string, at: number) {
  if (!send.userId) return;
  const existing = (await ctx.db.query("wellbeingActivityLogs").withIndex("by_user", (q) => q.eq("userId", send.userId!)).order("desc").take(20))
    .find((l) => l.sendId === send._id);
  if (existing) return;
  const payload = (send.payload ?? {}) as { enrolmentId?: string | null; day?: number | null };
  const enrolmentId = payload.enrolmentId ? ctx.db.normalizeId("wellbeingEnrolments", payload.enrolmentId) ?? undefined : undefined;
  await ctx.db.insert("wellbeingActivityLogs", {
    userId: send.userId,
    enrolmentId,
    sendId: send._id,
    day: payload.day ?? undefined,
    result: action === "done" ? "done" : action === "some" ? "some" : "skipped",
    at,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Conversions: a paid Rehabify booking within 14 days of a wellbeing message (hourly)
// ─────────────────────────────────────────────────────────────────────────────

const ATTRIBUTION_MS = 14 * DAY;

export const attributeConversions = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ attributed: number }> => {
    const now = Date.now();
    const sends = (await ctx.db.query("wellbeingSends").withIndex("by_queued", (q) => q.gte("queuedAt", now - ATTRIBUTION_MS - DAY)).take(5000))
      .filter((s) => s.userId && s.sentAt && (s.status === "sent" || s.status === "delivered" || s.status === "read"));
    const byUser = new Map<string, Doc<"wellbeingSends">[]>();
    for (const s of sends) byUser.set(String(s.userId), [...(byUser.get(String(s.userId)) ?? []), s]);
    let attributed = 0;
    for (const [userId, list] of byUser) {
      const already = new Set(list.map((s) => s.conversionBookingId).filter(Boolean).map(String));
      const bookings = (await ctx.db.query("marketplaceBookings").withIndex("by_patient", (q) => q.eq("patientId", userId as Id<"users">)).order("desc").take(20))
        .filter((b) => b.paymentStatus === "completed" && !already.has(String(b._id)));
      for (const booking of bookings) {
        const paidAt = booking.paidAt ?? booking._creationTime;
        const touch = list
          .filter((s) => s.sentAt! <= paidAt && paidAt - s.sentAt! <= ATTRIBUTION_MS && !s.conversionBookingId)
          .sort((a, b) => b.sentAt! - a.sentAt!)[0];
        if (!touch) continue;
        await ctx.db.patch(touch._id, { conversionBookingId: booking._id });
        touch.conversionBookingId = booking._id;
        attributed++;
      }
    }
    return { attributed };
  },
});

// ═════════════════════════════════════════════════════════════════════════════
// Weather (Phase 3), kept in this module so the generated api stays small
// ═════════════════════════════════════════════════════════════════════════════
/*
 * Weather for Joy Wellbeing (Phase 3). Every 3 hours `refresh` fetches the forecast for each grid
 * cell (0.1°, about 11 km) where someone wants weather or heat support, then `alertSweep` queues a
 * heat, rain or air alert for anyone who hasn't had a wellbeing message today (inside their hours).
 * Daily briefings go at each person's own time (tick, above).
 *
 * Provider and key: lib/weather/provider.ts (WEATHER_PROVIDER, OPENWEATHER_API_KEY / OPENMETEO_API_KEY).
 */
const REFRESH_AFTER_MS = 150 * 60 * 1000; // 2.5 h
const MAX_CELLS_PER_RUN = 300;

/** Cells someone needs weather for, not fetched in the last 2.5 hours. */
export const cellsToRefresh = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const profiles = await ctx.db.query("wellbeingProfiles").withIndex("by_status", (q) => q.eq("status", "active")).take(10_000);
    const cells = new Map<string, { cell: string; lat: number; lng: number }>();
    for (const p of profiles) {
      if (!wantsWeather(p)) continue;
      const place = cellFor(p);
      if (place) cells.set(place.cell, place);
    }
    const due = [];
    for (const place of cells.values()) {
      const row = await ctx.db.query("weatherCache").withIndex("by_cell", (q) => q.eq("cell", place.cell)).first();
      if (!row || now - row.fetchedAt > REFRESH_AFTER_MS) due.push(place);
      if (due.length >= MAX_CELLS_PER_RUN) break;
    }
    return due;
  },
});

export const saveForecast = internalMutation({
  args: { cell: v.string(), lat: v.number(), lng: v.number(), provider: v.string(), forecast: v.any() },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("weatherCache").withIndex("by_cell", (q) => q.eq("cell", args.cell)).first();
    const fields = { lat: args.lat, lng: args.lng, provider: args.provider, forecast: args.forecast, fetchedAt: Date.now() };
    if (row) await ctx.db.patch(row._id, fields);
    else await ctx.db.insert("weatherCache", { cell: args.cell, ...fields });
  },
});

export const refresh = internalAction({
  args: {},
  handler: async (ctx): Promise<{ fetched: number; failed: number }> => {
    const settings: { mode: string } = await ctx.runQuery(I.wellbeingEngine.modeNow, {});
    if (settings.mode === "off") return { fetched: 0, failed: 0 };
    const cells: { cell: string; lat: number; lng: number }[] = await ctx.runQuery(I.wellbeingEngine.cellsToRefresh, {});
    let fetched = 0;
    let failed = 0;
    for (const place of cells) {
      try {
        const forecast = await fetchForecast(place.lat, place.lng, process.env as Record<string, string | undefined>);
        if (!forecast) break; // no provider key: nothing to do
        await ctx.runMutation(I.wellbeingEngine.saveForecast, { ...place, provider: forecast.provider, forecast });
        fetched++;
      } catch {
        failed++; // one place failing never stops the rest (no place or key in the log)
      }
    }
    if (fetched > 0) await ctx.runMutation(I.wellbeingEngine.alertSweep, {});
    if (failed > 0) console.warn("wellbeing_weather_fetch_failed", { failed, fetched });
    return { fetched, failed };
  },
});

export const modeNow = internalQuery({
  args: {},
  handler: async (ctx) => ({ mode: (await loadWellbeingSettings(ctx)).mode }),
});

/** Heat, rain and air alerts for people who've had nothing today (paged, 200 at a time). */
export const alertSweep = internalMutation({
  args: { cursor: v.optional(v.string()) },
  handler: async (ctx, args): Promise<void> => {
    const now = Date.now();
    const settings = await loadWellbeingSettings(ctx);
    if (settings.mode === "off") return;
    const spend = await loadSpend(ctx, now);
    const page = await ctx.db
      .query("wellbeingProfiles")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .paginate({ cursor: args.cursor ?? null, numItems: 200 });
    for (const profile of page.page) {
      if (!wantsWeather(profile) || !modeAllows(settings, profile.phone)) continue;
      if (!inQuietWindow(now, profile.timezone, { start: settings.quietStart, end: settings.quietEnd })) continue;
      const zone = profile.timezone || "Africa/Lagos";
      const today = zonedDateKey(now, zone);
      if (profile.lastSentAt && zonedDateKey(profile.lastSentAt, zone) === today) continue;
      const latest = await ctx.db.query("wellbeingSends").withIndex("by_user_and_queued", (q) => q.eq("userId", profile.userId)).order("desc").first();
      if (latest && zonedDateKey(latest.queuedAt, zone) === today && latest.status !== "skipped" && latest.status !== "cancelled") continue;
      const user = await ctx.db.get(profile.userId);
      if (!user) continue;
      const item = await weatherItemFor(ctx, profile, settings, { name: (user.firstName ?? "").trim().split(/\s+/)[0] || null, city: profile.city ?? null }, now);
      if (!item || item.kind !== "alert") continue;
      if (!(await wellbeingAudience(ctx, user, profile.phone, now)).eligible) continue;
      const counters = { paidThisWeek: profile.weekKey === weekKey(now, profile.timezone) ? profile.paidThisWeek ?? 0 : 0 };
      await queueItem(ctx, profile, item, settings, spend, counters, now);
    }
    if (!page.isDone) await ctx.scheduler.runAfter(0, I.wellbeingEngine.alertSweep, { cursor: page.continueCursor });
    else await ctx.scheduler.runAfter(0, I.wellbeingEngine.dispatch, {});
  },
});
