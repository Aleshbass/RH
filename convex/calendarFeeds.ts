/**
 * A clinician's visits as a calendar feed (owner, 4 Dec 2026: Google sync is one-way and video
 * only, and there was no Outlook or Apple Calendar). The physio copies a secret link into Outlook,
 * Apple Calendar or Google Calendar ("subscribe from URL"); the app checks it every few hours.
 * Read-only: changes are still made in Rehabify. Served at /api/calendar/<token> (Next route).
 * Patient names show as initials unless the physio turns full names on.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { randomToken } from "./helpers/exerciseCrypto";
import { currentUser } from "./helpers/careAccess";
import { publicAppUrl } from "./helpers/appUrl";

const DAY = 24 * 60 * 60 * 1000;
const SHOWN = new Set(["scheduled", "confirmed", "completed"]);

const feedUrl = (token: string) => `${publicAppUrl().replace(/\/$/, "")}/api/calendar/${token}`;

async function requireClinician(ctx: Parameters<typeof currentUser>[0]) {
  const user = await currentUser(ctx);
  if (!user || user.role !== "physiotherapist") throw new ConvexError("Calendar feeds are for physiotherapists.");
  return user;
}

export const getMyFeed = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist") return null;
    const feed = await ctx.db.query("calendarFeeds").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    return feed ? { url: feedUrl(feed.token), showNames: feed.showNames, createdAt: feed.createdAt } : { url: null, showNames: false, createdAt: null };
  },
});

/** Turn the feed on, or make a new link (the old one stops working). */
export const resetMyFeed = mutation({
  args: { showNames: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = await requireClinician(ctx);
    const existing = await ctx.db.query("calendarFeeds").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    for (const row of existing) await ctx.db.delete(row._id);
    const token = randomToken(32);
    await ctx.db.insert("calendarFeeds", {
      userId: user._id,
      token,
      showNames: args.showNames ?? existing[0]?.showNames ?? false,
      createdAt: Date.now(),
    });
    return { url: feedUrl(token) };
  },
});

export const setFeedNames = mutation({
  args: { showNames: v.boolean() },
  handler: async (ctx, args) => {
    const user = await requireClinician(ctx);
    const feed = await ctx.db.query("calendarFeeds").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!feed) throw new ConvexError("Turn the calendar link on first.");
    await ctx.db.patch(feed._id, { showNames: args.showNames });
    return { success: true };
  },
});

export const turnOffMyFeed = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireClinician(ctx);
    const rows = await ctx.db.query("calendarFeeds").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    for (const row of rows) await ctx.db.delete(row._id);
    return { success: true };
  },
});

/** The feed's events (last 30 days to 4 months ahead), for /api/calendar/<token>. Null: no such link. */
export const feedEvents = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
    const feed = await ctx.db.query("calendarFeeds").withIndex("by_token", (q) => q.eq("token", token)).first();
    if (!feed) return null;
    const physio = await ctx.db.get(feed.userId);
    if (!physio || physio.role !== "physiotherapist" || (physio.status && physio.status !== "active")) return null;
    const now = Date.now();
    const visits = await ctx.db
      .query("appointments")
      .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", physio._id).gte("startTime", now - 30 * DAY).lt("startTime", now + 120 * DAY))
      .take(1500);
    const names = new Map<string, string>();
    const events = [];
    for (const a of visits) {
      if (!SHOWN.has(a.status) || a.isRecordOnly) continue;
      if (!names.has(a.patientId)) {
        const p = await ctx.db.get(a.patientId);
        const first = (p?.firstName ?? "").trim();
        const last = (p?.lastName ?? "").trim();
        names.set(
          a.patientId,
          feed.showNames ? `${first} ${last}`.trim() || "Patient" : [first[0], last[0]].filter(Boolean).map((c) => `${c!.toUpperCase()}.`).join(" ") || "Patient"
        );
      }
      const online = a.appointmentType === "telehealth";
      events.push({
        id: a._id,
        start: a.startTime,
        end: a.endTime,
        title: `${a.serviceType || "Visit"}: ${names.get(a.patientId)}`,
        location: online ? "Video call (join in Rehabify)" : a.location ?? "",
        status: a.status,
        updatedAt: a._creationTime,
      });
    }
    return { name: `${physio.firstName ?? ""} ${physio.lastName ?? ""}`.trim() || "Rehabify", events };
  },
});
