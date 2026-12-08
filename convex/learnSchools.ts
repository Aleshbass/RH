/**
 * Rehabify Learn schools, cities, the case of the week and school dashboards (Dec 2026; owner:
 * "leaderboards for individuals, schools and cities", "every Friday evening we discuss the case of
 * the week together", "we can partner directly with schools").
 *
 *  - Learners pick their school from the list (or add it) and their city. Points they earn also
 *    count for both each month (helpers/learnPoints.ts → learnAreaMonthly).
 *  - The case of the week: a Learn admin picks a published case for a week; it gets a banner, a
 *    weekly board, bonus points, and a Friday evening Space to discuss it.
 *  - Schools: Learn admins confirm and merge schools and add school staff (lecturers), who see their
 *    students' progress and set exam packs (convex/learnExams.ts startPackAttempt).
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewer } from "./helpers/partnerAccess";
import { isLearnAdminUser, requireLearnAdmin } from "./helpers/learnAccess";
import { awardLearnPoints } from "./helpers/learnPoints";
import { insertNotification } from "./helpers/pushNotify";
import { learnMemberInfo } from "./learn";
import { examSettings } from "../lib/learn/exams";
import { lagosMonth } from "../lib/learn/points";
import { startPackAttempt } from "./learnExams";

type Ctx = QueryCtx | MutationCtx;
const LEARN_URL = (process.env.LEARN_PUBLIC_URL ?? "https://learn.physioaroundme.com").replace(/\/+$/, "");
const LAGOS_OFFSET_MS = 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

const clean = (value: string | undefined | null, max: number) => (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** "University of Lagos (UNILAG)" and "the university of lagos" match. */
export function schoolKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|of|and|at)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function cityKey(city: string, country: string): string {
  return `${city.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()}|${country.toLowerCase()}`;
}

async function viewerUser(ctx: Ctx) {
  const user = (await getViewer(ctx))?.user;
  return user && !user.deletedAt ? user : null;
}

async function profileOf(ctx: Ctx, userId: Id<"users">) {
  return await ctx.db
    .query("learnProfiles")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();
}

/** A merged school points at the one it was merged into. */
async function liveSchool(ctx: Ctx, id: Id<"learnSchools"> | undefined): Promise<Doc<"learnSchools"> | null> {
  let school = id ? await ctx.db.get(id) : null;
  for (let hops = 0; school?.mergedInto && hops < 5; hops++) school = await ctx.db.get(school.mergedInto);
  return school ?? null;
}

const schoolView = (s: Doc<"learnSchools">) => ({ id: s._id, name: s.name, shortName: s.shortName ?? null, city: s.city ?? null, verified: s.verified, members: s.members });

// ─────────────────────────────────────────────────────────────────────────────
// A learner's school and city
// ─────────────────────────────────────────────────────────────────────────────

export const searchSchools = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    const key = schoolKey(args.q);
    const all = await ctx.db.query("learnSchools").withIndex("by_members").order("desc").take(600);
    const live = all.filter((s) => !s.mergedInto);
    const words = key.split(" ").filter(Boolean);
    const hits = words.length
      ? live.filter((s) => {
          const hay = `${s.key} ${(s.shortName ?? "").toLowerCase()} ${(s.city ?? "").toLowerCase()}`;
          return words.every((w) => hay.includes(w));
        })
      : live;
    return hits
      .sort((a, b) => Number(b.verified) - Number(a.verified) || b.members - a.members)
      .slice(0, 12)
      .map(schoolView);
  },
});

export const myPlace = query({
  args: {},
  handler: async (ctx) => {
    const user = await viewerUser(ctx);
    if (!user) return null;
    const profile = await profileOf(ctx, user._id);
    const school = await liveSchool(ctx, profile?.schoolId);
    const staffOf = await ctx.db
      .query("learnSchoolAdmins")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(10);
    const staffSchools = [];
    for (const row of staffOf) {
      const s = await liveSchool(ctx, row.schoolId);
      if (s) staffSchools.push({ id: s._id, name: s.name });
    }
    return {
      school: school ? schoolView(school) : null,
      // Typed in before the schools list existed (not yet linked)
      schoolText: !school && profile?.school ? profile.school : null,
      city: profile?.city ?? null,
      country: profile?.country ?? "NG",
      isStudent: profile?.kind === "student",
      staffSchools,
    };
  },
});

async function adjustMembers(ctx: MutationCtx, id: Id<"learnSchools"> | undefined, delta: number) {
  if (!id) return;
  const school = await ctx.db.get(id);
  if (school) await ctx.db.patch(school._id, { members: Math.max(0, school.members + delta), updatedAt: Date.now() });
}

/** Finds a school by name, or adds it (unconfirmed until the Rehabify team checks it). */
async function schoolFor(ctx: MutationCtx, name: string, userId: Id<"users">, city?: string, country?: string) {
  const key = schoolKey(name);
  if (key.length < 3) throw new ConvexError("Type your school’s full name.");
  const existing = await ctx.db
    .query("learnSchools")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (existing) return (await liveSchool(ctx, existing._id)) ?? existing;
  const now = Date.now();
  const short = name.match(/\(([A-Za-z]{2,12})\)/)?.[1]?.toUpperCase();
  const id = await ctx.db.insert("learnSchools", {
    name: clean(name.replace(/\s*\([^)]*\)\s*$/, ""), 120) || clean(name, 120),
    key,
    shortName: short,
    city: city ? clean(city, 60) : undefined,
    country: country ?? "NG",
    verified: false,
    members: 0,
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

/** The learner's school (picked or new) and city, for the schools and cities boards. */
export const setMyPlace = mutation({
  args: {
    schoolId: v.optional(v.id("learnSchools")),
    newSchool: v.optional(v.string()),
    clearSchool: v.optional(v.boolean()),
    city: v.optional(v.string()),
    country: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const user = await viewerUser(ctx);
    if (!user) throw new ConvexError("Please sign in to continue.");
    let profile = await profileOf(ctx, user._id);
    const now = Date.now();
    if (!profile) {
      // Physios and clinic teams have no Learn profile until now
      const id = await ctx.db.insert("learnProfiles", {
        userId: user._id,
        kind: user.role === "physiotherapist" ? "physio" : "other",
        createdAt: now,
        updatedAt: now,
      });
      profile = (await ctx.db.get(id))!;
    }
    const country = (clean(args.country, 2) || profile.country || "NG").toUpperCase();
    if (!/^[A-Z]{2}$/.test(country)) throw new ConvexError("Pick your country.");
    const patch: Partial<Doc<"learnProfiles">> = { updatedAt: now, country };

    if (args.clearSchool) {
      patch.schoolId = undefined;
    } else if (args.schoolId || args.newSchool) {
      const school = args.schoolId ? await liveSchool(ctx, args.schoolId) : await schoolFor(ctx, args.newSchool!, user._id, args.city, country);
      if (!school) throw new ConvexError("That school isn’t on the list any more.");
      patch.schoolId = school._id;
      patch.school = school.name;
    }
    if (args.city !== undefined) {
      const city = clean(args.city, 60);
      if (city && city.length < 2) throw new ConvexError("Type your city.");
      patch.city = city || undefined;
      patch.cityKey = city ? cityKey(city, country) : undefined;
    }
    if (patch.schoolId !== undefined || args.clearSchool) {
      if (profile.schoolId !== patch.schoolId) {
        await adjustMembers(ctx, profile.schoolId, -1);
        await adjustMembers(ctx, patch.schoolId, 1);
      }
    }
    await ctx.db.patch(profile._id, patch);
    return null;
  },
});

/** One-off after deploy: links the school names learners typed before the list existed. */
export const linkTypedSchools = internalMutation({
  args: {},
  handler: async (ctx) => {
    const profiles = await ctx.db.query("learnProfiles").take(3000);
    let linked = 0;
    for (const p of profiles) {
      if (p.schoolId || !p.school || schoolKey(p.school).length < 3) continue;
      const school = await schoolFor(ctx, p.school, p.userId);
      await ctx.db.patch(p._id, { schoolId: school._id });
      await adjustMembers(ctx, school._id, 1);
      linked++;
    }
    return { linked };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Schools and cities boards
// ─────────────────────────────────────────────────────────────────────────────

export const areaStandings = query({
  args: { kind: v.union(v.literal("school"), v.literal("city")), period: v.union(v.literal("month"), v.literal("all")) },
  handler: async (ctx, args) => {
    const user = await viewerUser(ctx);
    const profile = user ? await profileOf(ctx, user._id) : null;
    const mySchool = profile?.schoolId ? await liveSchool(ctx, profile.schoolId) : null;
    const mine = args.kind === "school" ? (mySchool?._id as string | undefined) : profile?.cityKey;
    const month = lagosMonth(Date.now());
    let rows: { key: string; label: string; points: number; learners: number }[];
    if (args.period === "month") {
      const docs = await ctx.db
        .query("learnAreaMonthly")
        .withIndex("by_month_kind_points", (q) => q.eq("month", month).eq("kind", args.kind))
        .order("desc")
        .take(100);
      rows = docs.map((d) => ({ key: d.key, label: d.label, points: d.points, learners: d.learners.length }));
    } else {
      const docs = await ctx.db
        .query("learnAreaMonthly")
        .withIndex("by_kind_key", (q) => q.eq("kind", args.kind))
        .take(6000);
      const sum = new Map<string, { key: string; label: string; points: number; people: Set<string> }>();
      for (const d of docs) {
        const s = sum.get(d.key) ?? { key: d.key, label: d.label, points: 0, people: new Set<string>() };
        s.points += d.points;
        s.label = d.label;
        for (const id of d.learners) s.people.add(id);
        sum.set(d.key, s);
      }
      rows = [...sum.values()].map((s) => ({ key: s.key, label: s.label, points: s.points, learners: s.people.size })).sort((a, b) => b.points - a.points);
    }
    const verified = new Map<string, boolean>();
    if (args.kind === "school") {
      for (const r of rows.slice(0, 50)) {
        const id = ctx.db.normalizeId("learnSchools", r.key);
        const s = id ? await ctx.db.get(id) : null;
        verified.set(r.key, Boolean(s?.verified));
      }
    }
    const ranked = rows.filter((r) => r.points > 0).map((r, i) => ({ ...r, rank: i + 1, isMine: r.key === mine, verified: verified.get(r.key) ?? false }));
    return {
      rows: ranked.slice(0, 50),
      mine: mine ? (ranked.find((r) => r.key === mine) ?? null) : null,
      hasPlace: args.kind === "school" ? Boolean(mySchool) : Boolean(profile?.cityKey),
      signedIn: Boolean(user),
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Case of the week
// ─────────────────────────────────────────────────────────────────────────────

/** The Monday (Lagos) that starts the week `ms` falls in, "YYYY-MM-DD". */
export function weekKey(ms: number): string {
  const lagos = new Date(ms + LAGOS_OFFSET_MS);
  const day = (lagos.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth(), lagos.getUTCDate() - day)).toISOString().slice(0, 10);
}

/** When a week starts (UTC ms) from its key. */
const weekStart = (week: string) => Date.parse(`${week}T00:00:00Z`) - LAGOS_OFFSET_MS;

/** Friday of that week at 7 pm Lagos. */
const fridayEvening = (week: string) => weekStart(week) + 4 * DAY + 19 * 60 * 60 * 1000;

/** This week's case slug, if `slug` is it (for bonus points in learnSims.ts). */
export async function caseOfWeekFor(ctx: Ctx, slug: string, now = Date.now()): Promise<string | null> {
  const week = weekKey(now);
  const row = await ctx.db
    .query("learnCaseOfWeek")
    .withIndex("by_week", (q) => q.eq("week", week))
    .first();
  return row && row.caseSlug === slug ? week : null;
}

/** Bonus points for playing this week's case to the end (called from learnSims.recordFinish). */
export async function awardCaseOfWeek(ctx: MutationCtx, userId: Id<"users">, slug: string) {
  const week = await caseOfWeekFor(ctx, slug);
  if (week) await awardLearnPoints(ctx, { userId, reason: "case_week", key: `caseweek:${userId}:${week}`, label: "Played the case of the week" });
}

async function weeklyBoard(ctx: Ctx, row: Doc<"learnCaseOfWeek">, viewerId: Id<"users"> | null) {
  const from = weekStart(row.week);
  const attempts = await ctx.db
    .query("learnSimAttempts")
    .withIndex("by_case", (q) => q.eq("caseSlug", row.caseSlug).gte("startedAt", from).lt("startedAt", from + 7 * DAY))
    .take(2000);
  const best = new Map<string, { userId: Id<"users">; score: number; passed: boolean }>();
  for (const a of attempts) {
    if (a.preview || a.status !== "finished") continue;
    const b = best.get(a.userId);
    if (!b || (a.scorePct ?? 0) > b.score) best.set(a.userId, { userId: a.userId, score: a.scorePct ?? 0, passed: Boolean(a.passed) });
  }
  const sorted = [...best.values()].sort((a, b) => b.score - a.score)
  const top = [];
  for (const [i, b] of sorted.slice(0, 10).entries()) {
    const info = await learnMemberInfo(ctx, await ctx.db.get(b.userId));
    const account = await ctx.db
      .query("learnPointsAccounts")
      .withIndex("by_user", (q) => q.eq("userId", b.userId))
      .unique();
    if (!info || account?.hidden) continue;
    top.push({ rank: i + 1, name: info.name, imageUrl: info.imageUrl, score: b.score, passed: b.passed, isMe: b.userId === viewerId });
  }
  const meIndex = viewerId ? sorted.findIndex((b) => b.userId === viewerId) : -1;
  return { players: sorted.length, top, me: meIndex >= 0 ? { rank: meIndex + 1, score: sorted[meIndex].score } : null };
}

export const caseOfTheWeek = query({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const week = weekKey(now);
    const row = await ctx.db
      .query("learnCaseOfWeek")
      .withIndex("by_week", (q) => q.eq("week", week))
      .first();
    if (!row) return null;
    const doc = await ctx.db
      .query("learnSimCases")
      .withIndex("by_slug", (q) => q.eq("slug", row.caseSlug))
      .first();
    if (!doc?.published) return null;
    const def = (doc.definition ?? {}) as { summary?: string; patient?: { name?: string }; scenes?: Record<string, unknown> };
    const space = row.spaceId ? await ctx.db.get(row.spaceId) : null;
    const user = await viewerUser(ctx);
    return {
      week,
      slug: row.caseSlug,
      title: doc.title,
      summary: def.summary ?? "",
      patient: def.patient?.name ?? null,
      note: row.note ?? null,
      discussAt: row.discussAt,
      space: space && space.status !== "cancelled" ? { id: space._id, status: space.status } : null,
      endsAt: weekStart(week) + 7 * DAY,
      board: await weeklyBoard(ctx, row, user?._id ?? null),
    };
  },
});

export const adminCaseWeeks = query({
  args: {},
  handler: async (ctx) => {
    await requireLearnAdmin(ctx);
    const now = Date.now();
    const thisWeek = weekKey(now);
    const weeks = Array.from({ length: 10 }, (_, i) => weekKey(weekStart(thisWeek) + (i - 2) * 7 * DAY + DAY));
    const cases = (await ctx.db.query("learnSimCases").withIndex("by_order").take(100)).map((c) => ({ slug: c.slug, title: c.title, published: Boolean(c.published) }));
    const out = [];
    for (const week of weeks) {
      const row = await ctx.db
        .query("learnCaseOfWeek")
        .withIndex("by_week", (q) => q.eq("week", week))
        .first();
      out.push({
        week,
        current: week === thisWeek,
        past: week < thisWeek,
        caseSlug: row?.caseSlug ?? null,
        note: row?.note ?? null,
        discussAt: row?.discussAt ?? fridayEvening(week),
        spaceId: row?.spaceId ?? null,
        players: row ? (await weeklyBoard(ctx, row, null)).players : 0,
      });
    }
    return { weeks: out, cases };
  },
});

export const adminSetCaseOfWeek = mutation({
  args: {
    week: v.string(),
    caseSlug: v.string(),
    note: v.optional(v.string()),
    discussAt: v.optional(v.number()),
    withSpace: v.boolean(),
  },
  handler: async (ctx, args) => {
    const { user } = await requireLearnAdmin(ctx);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.week) || weekKey(weekStart(args.week) + DAY) !== args.week) throw new ConvexError("Pick a week (its Monday).");
    const doc = await ctx.db
      .query("learnSimCases")
      .withIndex("by_slug", (q) => q.eq("slug", args.caseSlug))
      .first();
    if (!doc?.published) throw new ConvexError("Only published cases can be the case of the week.");
    const now = Date.now();
    const discussAt = args.discussAt && args.discussAt > now ? args.discussAt : fridayEvening(args.week);
    const existing = await ctx.db
      .query("learnCaseOfWeek")
      .withIndex("by_week", (q) => q.eq("week", args.week))
      .first();
    let spaceId = existing?.spaceId;
    if (args.withSpace && !spaceId && discussAt > now) {
      const random = Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => b.toString(16).padStart(2, "0")).join("");
      spaceId = await ctx.db.insert("learnSpaces", {
        title: `Case of the week: ${doc.title}`.slice(0, 100),
        description: "We talk through this week’s case together: what to ask, the red flags, and what you’d do. Play it first.",
        hostId: user._id,
        status: "scheduled",
        scheduledFor: discussAt,
        callId: `learn-space-${random}`,
        reminderCount: 0,
        createdAt: now,
      });
    } else if (spaceId && existing && existing.discussAt !== discussAt) {
      const space = await ctx.db.get(spaceId);
      if (space?.status === "scheduled") await ctx.db.patch(space._id, { scheduledFor: discussAt });
    }
    const fields = { caseSlug: args.caseSlug, note: clean(args.note, 300) || undefined, discussAt, spaceId, updatedAt: now };
    if (existing) await ctx.db.patch(existing._id, fields);
    else await ctx.db.insert("learnCaseOfWeek", { week: args.week, ...fields, createdBy: user._id, createdAt: now });
    return null;
  },
});

export const adminClearCaseOfWeek = mutation({
  args: { week: v.string() },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    const row = await ctx.db
      .query("learnCaseOfWeek")
      .withIndex("by_week", (q) => q.eq("week", args.week))
      .first();
    if (!row) return null;
    if (row.spaceId) {
      const space = await ctx.db.get(row.spaceId);
      if (space?.status === "scheduled") await ctx.db.patch(space._id, { status: "cancelled" });
    }
    await ctx.db.delete(row._id);
    return null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Schools: admin (Learn admins)
// ─────────────────────────────────────────────────────────────────────────────

export const adminSchools = query({
  args: { q: v.optional(v.string()) },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    const all = (await ctx.db.query("learnSchools").withIndex("by_members").order("desc").take(800)).filter((s) => !s.mergedInto);
    const key = schoolKey(args.q ?? "");
    const rows = key ? all.filter((s) => `${s.key} ${(s.shortName ?? "").toLowerCase()}`.includes(key)) : all;
    const out = [];
    for (const s of rows.slice(0, 150)) {
      const staff = await ctx.db
        .query("learnSchoolAdmins")
        .withIndex("by_school", (q) => q.eq("schoolId", s._id))
        .take(20);
      const people = [];
      for (const row of staff) {
        const u = await ctx.db.get(row.userId);
        if (u) people.push({ userId: u._id, name: [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || "Staff", email: u.email ?? null });
      }
      out.push({ ...schoolView(s), country: s.country ?? null, staff: people });
    }
    return out;
  },
});

export const adminUpdateSchool = mutation({
  args: {
    schoolId: v.id("learnSchools"),
    name: v.optional(v.string()),
    shortName: v.optional(v.string()),
    city: v.optional(v.string()),
    verified: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    const school = await ctx.db.get(args.schoolId);
    if (!school) throw new ConvexError("School not found.");
    const patch: Partial<Doc<"learnSchools">> = { updatedAt: Date.now() };
    if (args.name !== undefined) {
      const name = clean(args.name, 120);
      if (name.length < 3) throw new ConvexError("Give the school a name.");
      patch.name = name;
      patch.key = schoolKey(name);
    }
    if (args.shortName !== undefined) patch.shortName = clean(args.shortName, 12).toUpperCase() || undefined;
    if (args.city !== undefined) patch.city = clean(args.city, 60) || undefined;
    if (args.verified !== undefined) patch.verified = args.verified;
    await ctx.db.patch(school._id, patch);
    return null;
  },
});

/** Two entries for the same school: learners move to the one kept; the other points at it. */
export const adminMergeSchool = mutation({
  args: { fromId: v.id("learnSchools"), intoId: v.id("learnSchools") },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    if (args.fromId === args.intoId) throw new ConvexError("Pick two different schools.");
    const from = await ctx.db.get(args.fromId);
    const into = await liveSchool(ctx, args.intoId);
    if (!from || !into) throw new ConvexError("School not found.");
    const profiles = await ctx.db
      .query("learnProfiles")
      .withIndex("by_school", (q) => q.eq("schoolId", from._id))
      .take(3000);
    for (const p of profiles) await ctx.db.patch(p._id, { schoolId: into._id, school: into.name });
    const staff = await ctx.db
      .query("learnSchoolAdmins")
      .withIndex("by_school", (q) => q.eq("schoolId", from._id))
      .take(50);
    for (const s of staff) await ctx.db.patch(s._id, { schoolId: into._id });
    await ctx.db.patch(into._id, { members: into.members + profiles.length, updatedAt: Date.now() });
    await ctx.db.patch(from._id, { mergedInto: into._id, members: 0, updatedAt: Date.now() });
    return { moved: profiles.length };
  },
});

export const adminAddSchoolStaff = mutation({
  args: { schoolId: v.id("learnSchools"), email: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireLearnAdmin(ctx);
    const school = await liveSchool(ctx, args.schoolId);
    if (!school) throw new ConvexError("School not found.");
    const email = args.email.trim().toLowerCase();
    const staff = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    if (!staff || staff.deletedAt) throw new ConvexError("No Rehabify account uses that email. Ask them to join Rehabify Learn first.");
    const existing = await ctx.db
      .query("learnSchoolAdmins")
      .withIndex("by_user", (q) => q.eq("userId", staff._id))
      .take(20);
    if (existing.some((r) => r.schoolId === school._id)) return null;
    await ctx.db.insert("learnSchoolAdmins", { schoolId: school._id, userId: staff._id, addedBy: user._id, createdAt: Date.now() });
    await insertNotification(ctx, {
      userId: staff._id,
      type: "learn_school_staff",
      priority: "medium",
      status: "pending",
      payload: { title: `You can see ${school.name} on Rehabify Learn`, body: "Your students’ progress, and exams you set them.", link: `${LEARN_URL}/schools/${school._id}` },
      createdAt: Date.now(),
    });
    return null;
  },
});

export const adminRemoveSchoolStaff = mutation({
  args: { schoolId: v.id("learnSchools"), userId: v.id("users") },
  handler: async (ctx, args) => {
    await requireLearnAdmin(ctx);
    const rows = await ctx.db
      .query("learnSchoolAdmins")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .take(20);
    for (const r of rows) if (r.schoolId === args.schoolId) await ctx.db.delete(r._id);
    return null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// School dashboard (school staff and Learn admins)
// ─────────────────────────────────────────────────────────────────────────────

async function schoolStaffAccess(ctx: Ctx, schoolId: Id<"learnSchools">) {
  const user = await viewerUser(ctx);
  if (!user) throw new ConvexError("Please sign in to continue.");
  const school = await liveSchool(ctx, schoolId);
  if (!school) throw new ConvexError("School not found.");
  if (await isLearnAdminUser(ctx, user)) return { user, school };
  const rows = await ctx.db
    .query("learnSchoolAdmins")
    .withIndex("by_user", (q) => q.eq("userId", user._id))
    .take(20);
  if (!rows.some((r) => r.schoolId === school._id)) throw new ConvexError("Only this school’s staff can see its dashboard.");
  return { user, school };
}

export const schoolDashboard = query({
  args: { schoolId: v.id("learnSchools") },
  handler: async (ctx, args) => {
    let access;
    try {
      access = await schoolStaffAccess(ctx, args.schoolId);
    } catch {
      return null;
    }
    const { school } = access;
    const month = lagosMonth(Date.now());
    const profiles = await ctx.db
      .query("learnProfiles")
      .withIndex("by_school", (q) => q.eq("schoolId", school._id))
      .take(600);
    const students = [];
    for (const p of profiles) {
      const u = await ctx.db.get(p.userId);
      if (!u || u.deletedAt) continue;
      const account = await ctx.db
        .query("learnPointsAccounts")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .unique();
      const monthly = await ctx.db
        .query("learnPointsMonthly")
        .withIndex("by_month_user", (q) => q.eq("month", month).eq("userId", u._id))
        .unique();
      const certs = await ctx.db
        .query("learnCourseCertificates")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(30);
      const finals = await ctx.db
        .query("learnQuizAttempts")
        .withIndex("by_user_kind", (q) => q.eq("userId", u._id).eq("kind", "final"))
        .take(60);
      const marked = finals.filter((a) => a.status === "marked" && !a.preview);
      const sims = await ctx.db
        .query("learnSimAttempts")
        .withIndex("by_user_case", (q) => q.eq("userId", u._id))
        .take(150);
      const passedCases = new Set(sims.filter((a) => !a.preview && a.passed).map((a) => a.caseSlug));
      const skills = await ctx.db
        .query("learnSkillStats")
        .withIndex("by_user", (q) => q.eq("userId", u._id))
        .take(20);
      const skillScores = skills
        .map((s) => (s.total > 0 ? s.correct / s.total : s.simCount > 0 ? s.simSum / s.simCount / 100 : null))
        .filter((x): x is number => x !== null);
      students.push({
        userId: u._id,
        name: [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || "Learner",
        imageUrl: u.imageUrl ?? null,
        level: p.studentLevel ?? null,
        graduationYear: p.graduationYear ?? null,
        points: account?.total ?? 0,
        monthPoints: monthly?.points ?? 0,
        streak: account?.streak ?? 0,
        lastActive: account?.updatedAt ?? null,
        certificates: certs.filter((c) => !c.revokedAt).length,
        examsPassed: marked.filter((a) => a.passed).length,
        examAverage: marked.length ? Math.round(marked.reduce((s, a) => s + (a.scorePct ?? 0), 0) / marked.length) : null,
        casesPassed: passedCases.size,
        skillAverage: skillScores.length ? Math.round((skillScores.reduce((s, x) => s + x, 0) / skillScores.length) * 100) : null,
      });
    }
    students.sort((a, b) => b.monthPoints - a.monthPoints || b.points - a.points);
    const packs = await ctx.db
      .query("learnExamPacks")
      .withIndex("by_school", (q) => q.eq("schoolId", school._id))
      .take(100);
    const courses = (
      await ctx.db
        .query("learnVideoCourses")
        .withIndex("by_status_order", (q) => q.eq("status", "published"))
        .take(100)
    ).map((c) => ({ id: c._id, title: c.title }));
    const area = await ctx.db
      .query("learnAreaMonthly")
      .withIndex("by_month_kind_key", (q) => q.eq("month", month).eq("kind", "school").eq("key", school._id))
      .unique();
    const active = students.filter((s) => s.lastActive && Date.now() - s.lastActive < 7 * DAY).length;
    return {
      school: schoolView(school),
      monthPoints: area?.points ?? 0,
      activeThisWeek: active,
      students,
      courses,
      packs: packs
        .filter((p) => p.status !== "archived")
        .sort((a, b) => b.opensAt - a.opensAt)
        .map((p) => ({
          id: p._id,
          title: p.title,
          description: p.description ?? null,
          courseIds: p.courseIds,
          skills: p.skills ?? [],
          size: p.size,
          writtenCount: p.writtenCount,
          passMark: p.passMark,
          timeLimitMin: p.timeLimitMin,
          opensAt: p.opensAt,
          closesAt: p.closesAt,
          status: p.status,
        })),
    };
  },
});

export const savePack = mutation({
  args: {
    packId: v.optional(v.id("learnExamPacks")),
    schoolId: v.id("learnSchools"),
    title: v.string(),
    description: v.optional(v.string()),
    courseIds: v.array(v.id("learnVideoCourses")),
    skills: v.optional(v.array(v.string())),
    size: v.number(),
    writtenCount: v.number(),
    passMark: v.number(),
    timeLimitMin: v.number(),
    opensAt: v.number(),
    closesAt: v.number(),
    status: v.union(v.literal("draft"), v.literal("open"), v.literal("archived")),
  },
  handler: async (ctx, args) => {
    const { user, school } = await schoolStaffAccess(ctx, args.schoolId);
    const title = clean(args.title, 120);
    if (title.length < 3) throw new ConvexError("Give the exam a title.");
    if (args.courseIds.length === 0 || args.courseIds.length > 20) throw new ConvexError("Pick the courses to draw questions from (up to 20).");
    for (const id of args.courseIds) {
      const course = await ctx.db.get(id);
      if (!course || course.status !== "published") throw new ConvexError("Pick published courses only.");
    }
    if (!(args.closesAt > args.opensAt)) throw new ConvexError("It has to close after it opens.");
    if (args.closesAt - args.opensAt > 120 * DAY) throw new ConvexError("Keep an exam open for at most 120 days.");
    const settings = examSettings({ finalSize: args.size, writtenCount: args.writtenCount, passMark: args.passMark, timeLimitMin: args.timeLimitMin });
    const now = Date.now();
    const fields = {
      title,
      description: clean(args.description, 600) || undefined,
      courseIds: args.courseIds,
      skills: (args.skills ?? []).slice(0, 9),
      size: settings.finalSize,
      writtenCount: settings.writtenCount,
      passMark: settings.passMark,
      timeLimitMin: settings.timeLimitMin,
      schoolId: school._id,
      opensAt: args.opensAt,
      closesAt: args.closesAt,
      status: args.status,
      updatedAt: now,
    };
    let packId = args.packId;
    if (packId) {
      const pack = await ctx.db.get(packId);
      if (!pack || pack.schoolId !== school._id) throw new ConvexError("Exam not found.");
      await ctx.db.patch(pack._id, fields);
    } else {
      packId = await ctx.db.insert("learnExamPacks", { ...fields, createdBy: user._id, createdAt: now });
    }
    // Opening it: the school's learners hear about it once
    const pack = (await ctx.db.get(packId))!;
    if (pack.status === "open" && !pack.notifiedAt && pack.opensAt <= now + DAY) {
      const profiles = await ctx.db
        .query("learnProfiles")
        .withIndex("by_school", (q) => q.eq("schoolId", school._id))
        .take(500);
      for (const p of profiles) {
        if (p.userId === user._id) continue;
        await insertNotification(ctx, {
          userId: p.userId,
          type: "learn_exam_pack",
          priority: "medium",
          status: "pending",
          payload: { title: `${school.shortName || school.name}: ${title}`, body: `An exam from your school. Open until ${new Date(pack.closesAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}.`, link: `${LEARN_URL}/progress` },
          createdAt: now,
        });
      }
      await ctx.db.patch(pack._id, { notifiedAt: now });
    }
    return packId;
  },
});

export const packResults = query({
  args: { packId: v.id("learnExamPacks") },
  handler: async (ctx, args) => {
    const pack = await ctx.db.get(args.packId);
    if (!pack?.schoolId) return null;
    try {
      await schoolStaffAccess(ctx, pack.schoolId);
    } catch {
      return null;
    }
    const attempts = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_pack", (q) => q.eq("packId", pack._id))
      .take(2000);
    const best = new Map<string, Doc<"learnQuizAttempts">>();
    for (const a of attempts) {
      const b = best.get(a.userId);
      if (!b || (a.scorePct ?? -1) > (b.scorePct ?? -1)) best.set(a.userId, a);
    }
    const rows = [];
    for (const a of best.values()) {
      const u = await ctx.db.get(a.userId);
      rows.push({
        name: u ? [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || "Learner" : "Former learner",
        status: a.status,
        scorePct: a.scorePct ?? null,
        passed: a.passed ?? null,
        attemptId: a._id,
        at: a.submittedAt ?? a.startedAt,
      });
    }
    const marked = rows.filter((r) => r.status === "marked");
    return {
      title: pack.title,
      passMark: pack.passMark,
      sat: marked.length,
      passRate: marked.length ? Math.round((marked.filter((r) => r.passed).length / marked.length) * 100) : null,
      average: marked.length ? Math.round(marked.reduce((s, r) => s + (r.scorePct ?? 0), 0) / marked.length) : null,
      rows: rows.sort((a, b) => (b.scorePct ?? -1) - (a.scorePct ?? -1)),
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Exam packs: learners
// ─────────────────────────────────────────────────────────────────────────────

export const myPacks = query({
  args: {},
  handler: async (ctx) => {
    const user = await viewerUser(ctx);
    if (!user) return [];
    const profile = await profileOf(ctx, user._id);
    const school = await liveSchool(ctx, profile?.schoolId);
    const now = Date.now();
    const packs: Doc<"learnExamPacks">[] = [];
    if (school) {
      packs.push(
        ...(await ctx.db
          .query("learnExamPacks")
          .withIndex("by_school", (q) => q.eq("schoolId", school._id).eq("status", "open"))
          .take(30))
      );
    }
    const groups = await ctx.db
      .query("learnGroupMembers")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(5);
    for (const g of groups) {
      packs.push(
        ...(await ctx.db
          .query("learnExamPacks")
          .withIndex("by_group", (q) => q.eq("groupId", g.groupId).eq("status", "open"))
          .take(10))
      );
    }
    const out = [];
    for (const p of packs) {
      if (p.opensAt > now || p.closesAt < now - 14 * DAY) continue;
      const mine = await ctx.db
        .query("learnQuizAttempts")
        .withIndex("by_pack", (q) => q.eq("packId", p._id))
        .take(2000);
      const own = mine.filter((a) => a.userId === user._id).sort((a, b) => b.startedAt - a.startedAt)[0];
      out.push({
        id: p._id,
        title: p.title,
        description: p.description ?? null,
        from: school && p.schoolId === school._id ? school.shortName || school.name : "Your group",
        questions: p.size + p.writtenCount,
        timeLimitMin: p.timeLimitMin,
        closesAt: p.closesAt,
        closed: p.closesAt < now,
        attempt: own ? { id: own._id, status: own.status, scorePct: own.scorePct ?? null, passed: own.passed ?? null } : null,
      });
    }
    return out.sort((a, b) => a.closesAt - b.closesAt);
  },
});

export const startPack = mutation({
  args: { packId: v.id("learnExamPacks") },
  handler: async (ctx, args) => {
    const user = await viewerUser(ctx);
    if (!user) throw new ConvexError("Please sign in to continue.");
    const pack = await ctx.db.get(args.packId);
    const now = Date.now();
    if (!pack || pack.status !== "open") throw new ConvexError("This exam isn’t open.");
    if (now < pack.opensAt) throw new ConvexError("This exam hasn’t opened yet.");
    if (now > pack.closesAt) throw new ConvexError("This exam has closed.");
    const profile = await profileOf(ctx, user._id);
    const school = await liveSchool(ctx, profile?.schoolId);
    let allowed = Boolean(school && pack.schoolId === school._id);
    if (!allowed && pack.groupId) {
      const row = await ctx.db
        .query("learnGroupMembers")
        .withIndex("by_group_user", (q) => q.eq("groupId", pack.groupId!).eq("userId", user._id))
        .first();
      allowed = Boolean(row);
    }
    if (!allowed) throw new ConvexError("This exam is for another school or group.");
    // One sitting each (carry on with an open one)
    const attempts = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_pack", (q) => q.eq("packId", pack._id))
      .take(2000);
    const own = attempts.find((a) => a.userId === user._id);
    if (own) {
      if (own.status === "open") return own._id;
      throw new ConvexError("You’ve already sat this exam.");
    }
    return await startPackAttempt(ctx, pack, user._id);
  },
});
