/**
 * Physio nudges (owner, 1 Dec 2026; wording rules and starter copy in lib/nudges/catalogue.ts).
 *
 * Once an hour (crons.ts "physio-nudges") each physio with phone notifications on is checked: in
 * their own time zone, at 10:00 (or 16:00 for notes), Monday to Saturday, at most one nudge a day
 * and three a week, never in their quiet hours or with "Tips and reminders" switched off. The first
 * nudge that applies is sent (notes to write, a setup step, a first patient, a first programme,
 * coming back after a quiet spell); one ignored again and again is paused.
 *
 * The wording runs itself safely, with no one approving each line: every AI version passes code
 * rules (length, placeholders, no clinical, money or pressure words) and a separate AI reviewer,
 * then goes on trial in about a quarter of sends. Versions opened as often as the rest are kept;
 * weak ones are retired automatically. Admins can retire anything at once, switch any nudge off,
 * or ask for new versions to wait for them (Admin › Nudges).
 *
 * Measured honestly: some eligible nudges are held out (logged, not sent), and for every nudge we
 * record whether it was opened (?nudge=<id> on the link, NudgeOpenTracker) and whether the physio
 * did the thing within two days, so the page shows what nudges actually change.
 */
import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getAuthenticatedUser } from "./auth";
import { requireAdmin } from "./helpers/partnerAccess";
import { queuePush, wantsPush } from "./helpers/pushNotify";
import { computePhysioSetup } from "./physioSetup";
import { firstSessionNoteAt } from "./helpers/payoutStage";
import { practiceZoneForPhysio } from "./helpers/practiceZone";
import { zonedDateKey, zonedTimeKey } from "./helpers/lagosTime";
import { callLlmJson, llmKeyPresent, OPENAI_DEFAULT_MODEL } from "./helpers/llm";
import type { AiTrack } from "./helpers/aiMeter";
import {
  NUDGE_DEFS,
  NUDGE_KEYS,
  NUDGE_PRIORITY,
  STARTER_COPY,
  checkNudgeCopy,
  fillNudgeCopy,
  stepText,
  visitsText,
  type NudgeCopy,
  type NudgeKey,
  type NudgePlaceholder,
} from "../lib/nudges/catalogue";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PHYSIO = "/dashboard/physiotherapist";
/** Hard limit whatever the admin sets */
const MAX_WEEKLY_CAP = 5;
/** Share of sends that try a version still on trial */
const TRIAL_SHARE = 0.25;

type Settings = Pick<Doc<"nudgeSettings">, "mode" | "testEmails" | "weeklyCap" | "holdoutPct" | "disabledKeys" | "autoWrite" | "requireApproval">;

/** Starts in Test mode with nobody listed: nothing goes out until an admin adds a test email or goes live. */
const DEFAULT_SETTINGS: Settings = {
  mode: "test",
  testEmails: [],
  weeklyCap: 3,
  holdoutPct: 10,
  disabledKeys: [],
  autoWrite: true,
  requireApproval: false,
};

async function readSettings(ctx: QueryCtx): Promise<Settings & { _id?: Id<"nudgeSettings"> }> {
  const row = await ctx.db.query("nudgeSettings").first();
  return row ? { ...DEFAULT_SETTINGS, ...row } : DEFAULT_SETTINGS;
}

const isKey = (key: string): key is NudgeKey => (NUDGE_KEYS as readonly string[]).includes(key);
const nameOf = (u: Doc<"users"> | null) => [u?.firstName, u?.lastName].filter(Boolean).join(" ") || u?.email || "Physio";
const firstNameOf = (u: Doc<"users">) => {
  const name = (u.firstName ?? "").trim();
  return name && name.toLowerCase() !== "physio" ? name : undefined;
};

// ─────────────────────────────────────────────────────────────────────────────
// Who could get a nudge, and which one
// ─────────────────────────────────────────────────────────────────────────────

/** Physios with phone notifications on (a push subscription), active accounts only. */
async function candidatePhysios(ctx: QueryCtx): Promise<Doc<"users">[]> {
  const subs = await ctx.db.query("pushSubscriptions").take(3000);
  const ids = [...new Set(subs.map((s) => s.userId))];
  const users = await Promise.all(ids.map((id) => ctx.db.get(id)));
  return users.filter(
    (u): u is Doc<"users"> => Boolean(u && u.role === "physiotherapist" && !u.deletedAt && (!u.status || u.status === "active"))
  );
}

type Decision =
  | {
      send: true;
      key: NudgeKey;
      values: Partial<Record<NudgePlaceholder, string>>;
      link: string;
      stepId?: string;
      appointmentIds?: Id<"appointments">[];
    }
  | { send: false; reason: string };

/** The visits in the last two days (finished at least an hour ago) that still have no note. */
async function visitsNeedingNotes(ctx: QueryCtx, physioId: Id<"users">, now: number) {
  const visits = await ctx.db
    .query("appointments")
    .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", physioId).gte("startTime", now - 2 * DAY).lte("startTime", now - 2 * HOUR))
    .take(40);
  const due: Doc<"appointments">[] = [];
  for (const visit of visits) {
    if (visit.isRecordOnly || visit.endTime > now - HOUR) continue;
    // Completed or confirmed by both sides: an unconfirmed booking may never have happened
    if (visit.status !== "completed" && visit.status !== "confirmed") continue;
    if ((await firstSessionNoteAt(ctx, visit)) === null) due.push(visit);
    if (due.length >= 10) break;
  }
  return due;
}

/** When they were last on Rehabify (presence.ts keeps one row per person per Lagos day), up to 31 days back. */
async function lastSeenAt(ctx: QueryCtx, userId: Id<"users">, now: number): Promise<number | null> {
  for (let i = 0; i <= 31; i++) {
    const day = zonedDateKey(now - i * DAY);
    const row = await ctx.db
      .query("presenceDays")
      .withIndex("by_day_key", (q) => q.eq("day", day).eq("key", `u:${userId}`))
      .first();
    if (row) return row.firstSeen;
  }
  return null;
}

async function hasPatients(ctx: QueryCtx, physioId: Id<"users">, activeOnly: boolean) {
  const rels = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", physioId))
    .take(50);
  return rels.some((r) => !activeOnly || r.status === "active");
}

async function hasSentProgramme(ctx: QueryCtx, physioId: Id<"users">) {
  return Boolean(await ctx.db.query("exercisePrograms").withIndex("by_creator", (q) => q.eq("createdBy", physioId)).first());
}

/** Whether nudge `key` applies to this physio right now, and what it says and opens. */
async function trigger(
  ctx: QueryCtx,
  key: NudgeKey,
  user: Doc<"users">,
  approval: Doc<"accountApprovalStatus"> | null,
  sends: Doc<"nudgeSends">[],
  now: number
): Promise<Decision | null> {
  const profile = user.physiotherapistProfileId ? await ctx.db.get(user.physiotherapistProfileId) : null;
  const clinicMember = Boolean(profile?.clinicId);
  const approved = approval?.status === "approved" || clinicMember;
  switch (key) {
    case "notes_due": {
      // The payout reminder already asked today: don't ask twice
      const payoutAsk = await ctx.db
        .query("notifications")
        .withIndex("by_user_and_type", (q) => q.eq("userId", user._id).eq("type", "payout_note_due"))
        .order("desc")
        .first();
      if (payoutAsk && payoutAsk._creationTime > now - DAY) return null;
      const due = await visitsNeedingNotes(ctx, user._id, now);
      if (due.length === 0) return null;
      const link =
        due.length === 1
          ? `${PHYSIO}/patients/${due[0].patientId}?tab=notes&note=new&appointment=${due[0]._id}`
          : `${PHYSIO}/appointments`;
      return { send: true, key, values: { visits: visitsText(due.length) }, link, appointmentIds: due.map((d) => d._id) };
    }
    case "setup_step": {
      if (!approval || approval.status === "declined") return null;
      const setup = await computePhysioSetup(ctx, user, profile);
      const next = setup.items.find((i) => !i.done && i.required) ?? setup.items.find((i) => !i.done);
      if (!next) return null;
      // At most 4 nudges about any one step
      if (sends.filter((s) => s.key === key && s.stepId === next.id).length >= NUDGE_DEFS.setup_step.maxTotal) return null;
      return { send: true, key, values: { step: stepText(next.title) }, link: next.href, stepId: next.id };
    }
    case "add_first_patient": {
      if (!approved || (await hasPatients(ctx, user._id, false))) return null;
      return { send: true, key, values: {}, link: `${PHYSIO}/patients` };
    }
    case "first_programme": {
      if (!approved || !(await hasPatients(ctx, user._id, true)) || (await hasSentProgramme(ctx, user._id))) return null;
      return { send: true, key, values: {}, link: `${PHYSIO}/exercise-library` };
    }
    case "come_back": {
      const seen = await lastSeenAt(ctx, user._id, now);
      if (seen === null) return null; // away over a month: nudges won't bring them back
      const away = now - seen;
      if (away < 7 * DAY || away > 30 * DAY) return null;
      // Two at most per quiet spell
      if (sends.filter((s) => s.key === key && s.sentAt > seen).length >= 2) return null;
      return { send: true, key, values: {}, link: PHYSIO };
    }
  }
}

/**
 * The nudge this physio should get now, or why none. `anyTime` (the admin's preview) skips the
 * clock: the hour, Sunday and the once-a-day gap.
 */
async function evaluate(ctx: QueryCtx, user: Doc<"users">, now: number, settings: Settings, anyTime = false): Promise<Decision> {
  if (now - user._creationTime < DAY) return { send: false, reason: "Joined less than a day ago" };
  const approval = await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", user._id)).first();
  if (approval?.status === "declined") return { send: false, reason: "Application declined" };

  const zone = await practiceZoneForPhysio(ctx, user._id);
  const hour = Number(zonedTimeKey(now, zone).slice(0, 2));
  const weekday = new Date(`${zonedDateKey(now, zone)}T12:00:00Z`).getUTCDay();
  if (!anyTime && weekday === 0) return { send: false, reason: "Sunday" };
  const slotKeys = NUDGE_PRIORITY.filter((k) => anyTime || NUDGE_DEFS[k].hour === hour);
  if (slotKeys.length === 0) return { send: false, reason: "Not a sending hour where they are" };

  const sends = await ctx.db
    .query("nudgeSends")
    .withIndex("by_user_sent", (q) => q.eq("userId", user._id))
    .order("desc")
    .take(40);
  const sent = sends.filter((s) => !s.heldOut);
  if (!anyTime && sends[0] && now - sends[0].sentAt < 20 * HOUR) return { send: false, reason: "Had a nudge in the last day" };
  // Ignored a lot: one a week at most, and nothing for 60 days after eight in a row
  const ignoredRun = sent.findIndex((s) => s.openedAt || s.actedAt);
  const ignoredInARow = ignoredRun === -1 ? sent.length : ignoredRun;
  if (ignoredInARow >= 8 && sent[0] && now - sent[0].sentAt < 60 * DAY) return { send: false, reason: "Ignored the last 8: paused for 60 days" };
  const cap = ignoredInARow >= 5 ? 1 : Math.min(Math.max(1, Math.round(settings.weeklyCap)), MAX_WEEKLY_CAP);
  if (sends.filter((s) => s.sentAt > now - 7 * DAY).length >= cap) return { send: false, reason: `Weekly limit reached (${cap})` };

  if (!(await wantsPush(ctx, user._id, "nudges", false))) return { send: false, reason: "Tips switched off, or quiet hours" };

  for (const key of slotKeys) {
    if (settings.disabledKeys.includes(key)) continue;
    const def = NUDGE_DEFS[key];
    const ofKey = sends.filter((s) => s.key === key);
    if (ofKey[0] && now - ofKey[0].sentAt < def.coolDownDays * DAY) continue;
    if (key !== "setup_step" && ofKey.length >= def.maxTotal) continue;
    // Ignored three times running: rest this one for 30 days
    const lastThree = ofKey.filter((s) => !s.heldOut).slice(0, 3);
    if (lastThree.length === 3 && lastThree.every((s) => !s.openedAt && !s.actedAt) && now - lastThree[0].sentAt < 30 * DAY) continue;
    const decision = await trigger(ctx, key, user, approval, sends, now);
    if (decision) return decision;
  }
  return { send: false, reason: "Nothing to nudge about" };
}

// ─────────────────────────────────────────────────────────────────────────────
// Wording
// ─────────────────────────────────────────────────────────────────────────────

async function variantsOf(ctx: QueryCtx, key: string, status: Doc<"nudgeVariants">["status"]) {
  return await ctx.db.query("nudgeVariants").withIndex("by_key_status", (q) => q.eq("key", key).eq("status", status)).collect();
}

/** A version for this physio: mostly approved ones, sometimes one on trial, avoiding the one they just saw. */
async function pickVariant(ctx: QueryCtx, key: NudgeKey, sends: Doc<"nudgeSends">[]): Promise<{ id?: Id<"nudgeVariants">; copy: NudgeCopy }> {
  const approved = await variantsOf(ctx, key, "approved");
  const trial = await variantsOf(ctx, key, "trial");
  if (approved.length === 0 && trial.length === 0) {
    const starters = STARTER_COPY[key];
    return { copy: starters[Math.floor(Math.random() * starters.length)] };
  }
  const pool = trial.length > 0 && (approved.length === 0 || Math.random() < TRIAL_SHARE) ? trial : approved;
  const recent = new Set(sends.filter((s) => s.key === key).slice(0, 2).map((s) => s.variantId));
  const fresh = pool.filter((v) => !recent.has(v._id));
  const choice = (fresh.length ? fresh : pool)[Math.floor(Math.random() * (fresh.length || pool.length))];
  return { id: choice._id, copy: { title: choice.title, body: choice.body } };
}

/** The starter wording, once, so admins can see and retire it like any other. */
async function ensureStarters(ctx: MutationCtx) {
  const now = Date.now();
  for (const key of NUDGE_KEYS) {
    const any = await ctx.db.query("nudgeVariants").withIndex("by_key_status", (q) => q.eq("key", key)).first();
    if (any) continue;
    for (const copy of STARTER_COPY[key]) {
      await ctx.db.insert("nudgeVariants", { key, ...copy, status: "approved", source: "starter", createdAt: now, updatedAt: now });
    }
  }
}

function withNudgeParam(link: string, sendId: Id<"nudgeSends">) {
  return `${link}${link.includes("?") ? "&" : "?"}nudge=${sendId}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// The hourly run
// ─────────────────────────────────────────────────────────────────────────────

/** Did the physio do the thing since the nudge (or the held-out moment)? */
async function didAct(ctx: QueryCtx, send: Doc<"nudgeSends">, now: number): Promise<boolean> {
  const user = await ctx.db.get(send.userId);
  if (!user) return false;
  switch (send.key) {
    case "notes_due": {
      for (const id of send.appointmentIds ?? []) {
        const visit = await ctx.db.get(id);
        if (visit && (await firstSessionNoteAt(ctx, visit)) !== null) return true;
      }
      return false;
    }
    case "setup_step": {
      const profile = user.physiotherapistProfileId ? await ctx.db.get(user.physiotherapistProfileId) : null;
      const setup = await computePhysioSetup(ctx, user, profile);
      return Boolean(setup.items.find((i) => i.id === send.stepId)?.done);
    }
    case "add_first_patient":
      return await hasPatients(ctx, user._id, false);
    case "first_programme":
      return await hasSentProgramme(ctx, user._id);
    case "come_back": {
      const seen = await lastSeenAt(ctx, user._id, now);
      return seen !== null && (seen > send.sentAt || zonedDateKey(seen) > zonedDateKey(send.sentAt));
    }
    default:
      return false;
  }
}

export const runHourly = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    // Results first: what did the last two days' nudges lead to?
    const recent = await ctx.db.query("nudgeSends").withIndex("by_sent", (q) => q.gt("sentAt", now - 2 * DAY)).take(400);
    for (const send of recent) {
      if (!send.actedAt && (await didAct(ctx, send, now))) await ctx.db.patch(send._id, { actedAt: now });
    }

    const settings = await readSettings(ctx);
    if (settings.mode === "off") return { sent: 0, heldOut: 0 };
    await ensureStarters(ctx);
    const emails = new Set(settings.testEmails.map((e) => e.trim().toLowerCase()));
    const physios = (await candidatePhysios(ctx)).filter((u) => settings.mode === "live" || emails.has((u.email ?? "").toLowerCase()));

    let sent = 0;
    let heldOut = 0;
    for (const user of physios) {
      const decision = await evaluate(ctx, user, now, settings);
      if (!decision.send) continue;
      const sends = await ctx.db.query("nudgeSends").withIndex("by_user_sent", (q) => q.eq("userId", user._id)).order("desc").take(10);
      const variant = await pickVariant(ctx, decision.key, sends);
      const hold = settings.mode === "live" && Math.random() * 100 < settings.holdoutPct;
      const sendId = await ctx.db.insert("nudgeSends", {
        userId: user._id,
        key: decision.key,
        variantId: variant.id,
        heldOut: hold,
        sentAt: now,
        stepId: decision.stepId,
        appointmentIds: decision.appointmentIds,
      });
      if (hold) {
        heldOut += 1;
        continue;
      }
      const copy = fillNudgeCopy(variant.copy, { firstName: firstNameOf(user), ...decision.values });
      await queuePush(ctx, user._id, { title: copy.title, body: copy.body, url: withNudgeParam(decision.link, sendId), tag: `nudge-${decision.key}` }, { category: "nudges" });
      sent += 1;
    }
    return { sent, heldOut };
  },
});

/** The physio opened Rehabify from a nudge (components/pwa/NudgeOpenTracker.tsx). */
export const recordOpen = mutation({
  args: { sendId: v.string() },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx);
    const id = ctx.db.normalizeId("nudgeSends", args.sendId);
    const send = id ? await ctx.db.get(id) : null;
    if (!send || send.userId !== user._id || send.openedAt) return { ok: false };
    await ctx.db.patch(send._id, { openedAt: Date.now() });
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Results, and keeping the wording healthy
// ─────────────────────────────────────────────────────────────────────────────

type VariantStats = { sent: number; opened: number; acted: number };

async function variantStats(ctx: QueryCtx, variantId: Id<"nudgeVariants">, since: number): Promise<VariantStats> {
  const rows = (await ctx.db.query("nudgeSends").withIndex("by_variant", (q) => q.eq("variantId", variantId)).collect()).filter(
    (s) => !s.heldOut && s.sentAt > since
  );
  return { sent: rows.length, opened: rows.filter((s) => s.openedAt).length, acted: rows.filter((s) => s.actedAt).length };
}

const rate = (s: VariantStats) => (s.sent ? (s.opened + s.acted) / (2 * s.sent) : 0);

/** Weekly: trial versions that do as well as the rest are kept, weak ones retired. */
export const tuneVariants = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const since = now - 90 * DAY;
    const changes: string[] = [];
    for (const key of NUDGE_KEYS) {
      const approved = await variantsOf(ctx, key, "approved");
      const trial = await variantsOf(ctx, key, "trial");
      const approvedStats = await Promise.all(approved.map(async (v) => ({ v, s: await variantStats(ctx, v._id, since) })));
      const proven = approvedStats.filter((x) => x.s.sent >= 10).map((x) => rate(x.s));
      const best = proven.length ? Math.max(...proven) : null;
      for (const v of trial) {
        const s = await variantStats(ctx, v._id, since);
        if (s.sent < 10) continue;
        if (best === null || rate(s) >= best * 0.8) {
          await ctx.db.patch(v._id, { status: "approved", note: `Kept after trial: ${Math.round(rate(s) * 100)}% response`, updatedAt: now });
          changes.push(`${key}: kept "${v.title}"`);
        } else if (s.sent >= 15 && rate(s) < best * 0.5) {
          await ctx.db.patch(v._id, { status: "retired", note: `Retired after trial: ${Math.round(rate(s) * 100)}% response`, updatedAt: now });
          changes.push(`${key}: retired "${v.title}"`);
        }
      }
      // Approved versions that fall far behind are retired too, keeping at least two
      if (best !== null && approved.length > 2) {
        let left = approved.length;
        for (const { v, s } of approvedStats.sort((a, b) => rate(a.s) - rate(b.s))) {
          if (left <= 2 || s.sent < 20 || rate(s) >= best * 0.5) continue;
          await ctx.db.patch(v._id, { status: "retired", note: `Retired: ${Math.round(rate(s) * 100)}% response`, updatedAt: now });
          changes.push(`${key}: retired "${v.title}"`);
          left -= 1;
        }
      }
    }
    return { changes };
  },
});

/** What the AI writer needs: the nudges that want new versions and how the current ones do. */
export const writerBrief = internalQuery({
  args: { key: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const settings = await readSettings(ctx);
    const since = Date.now() - 90 * DAY;
    const keys = args.key ? NUDGE_KEYS.filter((k) => k === args.key) : NUDGE_KEYS.filter((k) => !settings.disabledKeys.includes(k));
    const briefs = [];
    for (const key of keys) {
      const live = [...(await variantsOf(ctx, key, "approved")), ...(await variantsOf(ctx, key, "trial"))];
      const waiting = (await variantsOf(ctx, key, "trial")).length + (await variantsOf(ctx, key, "draft")).length;
      const existing = await Promise.all(live.map(async (v) => ({ title: v.title, body: v.body, ...(await variantStats(ctx, v._id, since)) })));
      briefs.push({ key, waiting, existing });
    }
    return { settings: { mode: settings.mode, autoWrite: settings.autoWrite, requireApproval: settings.requireApproval }, briefs };
  },
});

export const insertVariants = internalMutation({
  args: {
    key: v.string(),
    status: v.union(v.literal("trial"), v.literal("draft")),
    versions: v.array(v.object({ title: v.string(), body: v.string(), note: v.optional(v.string()) })),
    changedBy: v.optional(v.id("users")),
  },
  handler: async (ctx, args) => {
    if (!isKey(args.key)) throw new ConvexError("Unknown nudge.");
    const key = args.key;
    const now = Date.now();
    let added = 0;
    for (const copy of args.versions) {
      // Checked again here: nothing reaches a phone without passing the rules
      if (checkNudgeCopy(key, copy)) continue;
      await ctx.db.insert("nudgeVariants", {
        key,
        title: copy.title.trim(),
        body: copy.body.trim(),
        status: args.status,
        source: "ai",
        note: copy.note,
        createdAt: now,
        updatedAt: now,
        changedBy: args.changedBy,
      });
      added += 1;
    }
    return { added };
  },
});

const NUDGE_MODEL = () => ({ provider: "openai" as const, model: process.env.NUDGE_LLM_MODEL?.trim() || OPENAI_DEFAULT_MODEL });

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const start = text.indexOf("{");
    return start >= 0 ? (JSON.parse(text.slice(start, text.lastIndexOf("}") + 1)) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Writes `count` new versions of one nudge, then keeps only those that pass the code rules and a
 * separate AI reviewer. Returns them with the reviewer's note; nothing is saved here.
 */
async function writeAndReview(ctx: AiTrack["ctx"], key: NudgeKey, existing: { title: string; body: string; sent: number; opened: number; acted: number }[], count: number) {
  const def = NUDGE_DEFS[key];
  const allowed = def.placeholders.map((p) => `{${p}}`).join(", ");
  const performance = existing.length
    ? existing
        .map((e) => `- "${e.title}" / "${e.body}" (sent ${e.sent}, opened ${e.sent ? Math.round((e.opened / e.sent) * 100) : 0}%, did it ${e.sent ? Math.round((e.acted / e.sent) * 100) : 0}%)`)
        .join("\n")
    : "- none yet";
  const writer = await callLlmJson({
    config: NUDGE_MODEL(),
    reasoningEffort: "low",
    maxOutputTokens: 4000,
    system: [
      "You write short phone notifications for physiotherapists who use Rehabify, a physiotherapy practice app used mostly in Nigeria.",
      `This notification's job: ${def.purpose}`,
      "Style: warm, plain English, like a friendly fitness app that helps people build a good habit. Talk to the physio as a respected colleague. Make the next step feel small and easy.",
      `Rules: title at most 45 characters, message at most 120 characters. The only placeholders you may use are ${allowed} (optional). Never mention a patient's name or any health condition. Never give clinical advice. Never mention money, earnings or payments. No pressure, guilt, fear or false urgency. No emoji. At most one exclamation mark.`,
      `Write ${count} versions that are clearly different from each other and from the existing ones. Lean towards what the best-performing existing versions do.`,
      'Return JSON only: {"versions":[{"title":"...","body":"..."}]}',
    ].join("\n"),
    user: `Existing versions and how they did:\n${performance}`,
  }, { ctx, feature: "nudges" });
  const drafts = ((parseJson(writer.text)?.versions as unknown[]) ?? [])
    .map((d) => (d && typeof d === "object" ? { title: String((d as NudgeCopy).title ?? "").trim(), body: String((d as NudgeCopy).body ?? "").trim() } : null))
    .filter((d): d is NudgeCopy => Boolean(d && !checkNudgeCopy(key, d)))
    .filter((d) => !existing.some((e) => e.title.toLowerCase() === d.title.toLowerCase()))
    .slice(0, count);
  if (drafts.length === 0) return [];

  const reviewer = await callLlmJson({
    config: NUDGE_MODEL(),
    reasoningEffort: "low",
    maxOutputTokens: 3000,
    system: [
      "You check phone notifications for physiotherapists before they are sent. They appear on lock screens.",
      `Each one should: ${def.purpose}`,
      "Reject any notification that: names or hints at a patient or a health condition; gives or implies clinical advice; mentions money, earnings or payments; uses pressure, guilt, fear, shame or false urgency; promises something the app may not do; is unclear, awkward or not plain English; or doesn't fit the job above.",
      'Return JSON only: {"results":[{"index":0,"ok":true,"reason":"short reason"}]} with one result per notification, in order.',
    ].join("\n"),
    user: drafts.map((d, i) => `${i}. Title: ${d.title}\n   Message: ${d.body}`).join("\n"),
  }, { ctx, feature: "nudges" });
  const results = (parseJson(reviewer.text)?.results as { index?: number; ok?: boolean; reason?: string }[]) ?? [];
  return drafts
    .map((d, i) => ({ ...d, review: results.find((r) => r.index === i) }))
    .filter((d) => d.review?.ok === true)
    .map((d) => ({ title: d.title, body: d.body, note: `Reviewer: ${String(d.review?.reason ?? "ok").slice(0, 160)}` }));
}

/** Monday mornings: tune the wording, then write new versions for nudges with fewer than two on trial. */
export const weeklyRefresh = internalAction({
  args: {},
  handler: async (ctx) => {
    await ctx.runMutation(internal.nudges.tuneVariants, {});
    const brief = await ctx.runQuery(internal.nudges.writerBrief, {});
    if (brief.settings.mode === "off" || !brief.settings.autoWrite || !llmKeyPresent("openai")) return { added: 0 };
    let added = 0;
    for (const item of brief.briefs) {
      if (item.waiting >= 2 || !isKey(item.key)) continue;
      try {
        const versions = await writeAndReview(ctx, item.key, item.existing, 3);
        const keep = versions.slice(0, 2 - item.waiting);
        if (keep.length) {
          const result = await ctx.runMutation(internal.nudges.insertVariants, {
            key: item.key,
            status: brief.settings.requireApproval ? "draft" : "trial",
            versions: keep,
          });
          added += result.added;
        }
      } catch (error) {
        console.error("nudges: writing new versions failed", { key: item.key, error: error instanceof Error ? error.message : "unknown" });
      }
    }
    return { added };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Nudges
// ─────────────────────────────────────────────────────────────────────────────

export const adminOverview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "nudges:adminOverview");
    const now = Date.now();
    const settings = await readSettings(ctx);
    const since = now - 30 * DAY;
    const physios = await candidatePhysios(ctx);
    const nudges = [];
    for (const key of NUDGE_KEYS) {
      const rows = await ctx.db.query("nudgeSends").withIndex("by_key_sent", (q) => q.eq("key", key).gt("sentAt", since)).collect();
      const sent = rows.filter((r) => !r.heldOut);
      const held = rows.filter((r) => r.heldOut);
      const variants = [];
      for (const status of ["approved", "trial", "draft", "retired"] as const) {
        for (const v of await variantsOf(ctx, key, status)) {
          variants.push({ id: v._id, title: v.title, body: v.body, status: v.status, source: v.source, note: v.note ?? null, ...(await variantStats(ctx, v._id, now - 90 * DAY)) });
        }
      }
      nudges.push({
        key,
        label: NUDGE_DEFS[key].label,
        purpose: NUDGE_DEFS[key].purpose,
        placeholders: NUDGE_DEFS[key].placeholders,
        enabled: !settings.disabledKeys.includes(key),
        sent: sent.length,
        opened: sent.filter((r) => r.openedAt).length,
        acted: sent.filter((r) => r.actedAt).length,
        heldOut: held.length,
        heldOutActed: held.filter((r) => r.actedAt).length,
        variants: variants.length ? variants : STARTER_COPY[key].map((c, i) => ({ id: `starter-${i}`, ...c, status: "approved" as const, source: "starter" as const, note: null, sent: 0, opened: 0, acted: 0 })),
      });
    }
    const latest = await ctx.db.query("nudgeSends").withIndex("by_sent").order("desc").take(25);
    const recent = await Promise.all(
      latest.map(async (s) => ({
        id: s._id,
        physio: nameOf(await ctx.db.get(s.userId)),
        key: s.key,
        sentAt: s.sentAt,
        heldOut: s.heldOut,
        opened: Boolean(s.openedAt),
        acted: Boolean(s.actedAt),
      }))
    );
    return {
      settings: {
        mode: settings.mode,
        testEmails: settings.testEmails,
        weeklyCap: settings.weeklyCap,
        holdoutPct: settings.holdoutPct,
        autoWrite: settings.autoWrite,
        requireApproval: settings.requireApproval,
      },
      reach: physios.length,
      aiReady: llmKeyPresent("openai"),
      nudges,
      recent,
    };
  },
});

/** Who would get what if it were their sending hour now, and why the others wouldn't. */
export const adminPreview = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "nudges:adminPreview");
    const now = Date.now();
    const settings = await readSettings(ctx);
    const rows = [];
    for (const user of (await candidatePhysios(ctx)).slice(0, 150)) {
      const decision = await evaluate(ctx, user, now, settings, true);
      if (!decision.send) {
        rows.push({ physio: nameOf(user), email: user.email ?? null, key: null, title: null, body: null, reason: decision.reason });
        continue;
      }
      const sends = await ctx.db.query("nudgeSends").withIndex("by_user_sent", (q) => q.eq("userId", user._id)).order("desc").take(10);
      const copy = fillNudgeCopy((await pickVariant(ctx, decision.key, sends)).copy, { firstName: firstNameOf(user), ...decision.values });
      rows.push({ physio: nameOf(user), email: user.email ?? null, key: decision.key, title: copy.title, body: copy.body, reason: null });
    }
    return rows.sort((a, b) => Number(Boolean(b.key)) - Number(Boolean(a.key)));
  },
});

export const adminSaveSettings = mutation({
  args: {
    mode: v.union(v.literal("off"), v.literal("test"), v.literal("live")),
    testEmails: v.array(v.string()),
    weeklyCap: v.number(),
    holdoutPct: v.number(),
    disabledKeys: v.array(v.string()),
    autoWrite: v.boolean(),
    requireApproval: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "nudges:adminSaveSettings");
    const emails = [...new Set(args.testEmails.map((e) => e.trim().toLowerCase()).filter((e) => /^\S+@\S+\.\S+$/.test(e)))].slice(0, 20);
    const row = {
      mode: args.mode,
      testEmails: emails,
      weeklyCap: Math.min(Math.max(1, Math.round(args.weeklyCap)), MAX_WEEKLY_CAP),
      holdoutPct: Math.min(Math.max(0, Math.round(args.holdoutPct)), 50),
      disabledKeys: args.disabledKeys.filter(isKey),
      autoWrite: args.autoWrite,
      requireApproval: args.requireApproval,
      updatedAt: Date.now(),
      updatedBy: user._id,
    };
    const existing = await ctx.db.query("nudgeSettings").first();
    if (existing) await ctx.db.patch(existing._id, row);
    else await ctx.db.insert("nudgeSettings", row);
    await ensureStarters(ctx);
    return { ok: true };
  },
});

export const adminSetVariantStatus = mutation({
  args: { variantId: v.id("nudgeVariants"), status: v.union(v.literal("approved"), v.literal("trial"), v.literal("retired")) },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "nudges:adminSetVariantStatus");
    const variant = await ctx.db.get(args.variantId);
    if (!variant) throw new ConvexError("That version is gone.");
    if (args.status !== "retired" && isKey(variant.key)) {
      const problem = checkNudgeCopy(variant.key, variant);
      if (problem) throw new ConvexError(problem);
    }
    await ctx.db.patch(variant._id, { status: args.status, note: args.status === "retired" ? "Retired by an admin" : variant.note, updatedAt: Date.now(), changedBy: user._id });
    return { ok: true };
  },
});

/** An admin's own wording: checked by the same rules, then in use straight away. */
export const adminAddVariant = mutation({
  args: { key: v.string(), title: v.string(), body: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "nudges:adminAddVariant");
    if (!isKey(args.key)) throw new ConvexError("Unknown nudge.");
    const copy = { title: args.title.trim(), body: args.body.trim() };
    const problem = checkNudgeCopy(args.key, copy);
    if (problem) throw new ConvexError(problem);
    await ensureStarters(ctx);
    const now = Date.now();
    await ctx.db.insert("nudgeVariants", { key: args.key, ...copy, status: "approved", source: "admin", createdAt: now, updatedAt: now, changedBy: user._id });
    return { ok: true };
  },
});

const SAMPLE_VALUES: Record<NudgePlaceholder, string> = { firstName: "", visits: visitsText(2), step: stepText("Set your working hours") };

/** "Send a test to me": the nudge as a physio would see it, on the admin's own phone. */
export const adminSendTest = mutation({
  args: { key: v.string(), variantId: v.optional(v.id("nudgeVariants")) },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "nudges:adminSendTest");
    if (!isKey(args.key)) throw new ConvexError("Unknown nudge.");
    const device = await ctx.db.query("pushSubscriptions").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!device) throw new ConvexError("Turn on notifications on your phone first (open Rehabify on it and allow notifications).");
    const chosen = args.variantId ? await ctx.db.get(args.variantId) : null;
    const copy = chosen ? { title: chosen.title, body: chosen.body } : (await pickVariant(ctx, args.key, [])).copy;
    const filled = fillNudgeCopy(copy, { ...SAMPLE_VALUES, firstName: firstNameOf(user) });
    await queuePush(ctx, user._id, { title: filled.title, body: filled.body, url: "/dashboard/admin/nudges", tag: `nudge-test-${args.key}` });
    return { title: filled.title, body: filled.body };
  },
});

/** "Write new versions with AI" for one nudge: same rules and reviewer as the weekly run. */
export const adminWriteVersions = action({
  args: { key: v.string() },
  handler: async (ctx, args): Promise<{ added: number; status: "trial" | "draft" }> => {
    const admin = await ctx.runQuery(internal.nudges.adminCheck, {});
    if (!isKey(args.key)) throw new ConvexError("Unknown nudge.");
    if (!llmKeyPresent("openai")) throw new ConvexError("The AI isn't set up on this deployment (OPENAI_API_KEY).");
    const brief = await ctx.runQuery(internal.nudges.writerBrief, { key: args.key });
    const item = brief.briefs[0];
    const versions = await writeAndReview(ctx, args.key, item?.existing ?? [], 3);
    const status = brief.settings.requireApproval ? "draft" : "trial";
    if (versions.length === 0) return { added: 0, status };
    const result = await ctx.runMutation(internal.nudges.insertVariants, { key: args.key, status, versions, changedBy: admin.userId });
    return { added: result.added, status };
  },
});

export const adminCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const { user } = await requireAdmin(ctx, "nudges:adminWriteVersions");
    return { userId: user._id };
  },
});
