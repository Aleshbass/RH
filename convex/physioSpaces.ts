/**
 * The clinic / My practice switch for physios who work both ways (helpers/physioSpace.ts).
 * Built with the plain query and mutation on purpose: these are the calls that look at both spaces,
 * and they return only names, counts and times.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUser } from "./helpers/careAccess";
import { isClinicInviteApproval } from "./helpers/clinicApproval";
import { currentSpace, hasOwnPractice, type SpaceName } from "./helpers/physioSpace";
import { approvalOf, openPrivatePractice } from "./helpers/privatePractice";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const LIVE_VISIT = new Set<string>(["scheduled", "confirmed"]);
type Link = Doc<"patientPhysiotherapistRelationships">;

/** The signed-in physio on a clinic's team, or null. */
async function clinicPhysio(ctx: QueryCtx) {
  const user = await currentUser(ctx);
  return user && user.role === "physiotherapist" && user.clinicId ? (user as Doc<"users"> & { clinicId: Id<"clinics"> }) : null;
}

async function careLinks(ctx: QueryCtx, physioId: Id<"users">) {
  return await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", physioId))
    .collect();
}

/** The space this patient is seen in; the open one when they're seen in both. */
function spaceOfPatient(links: Link[], patientId: string, open: SpaceName): SpaceName | null {
  const all = links.filter((r) => r.patientId === patientId);
  const active = all.filter((r) => r.status === "active");
  const spaces = new Set<SpaceName>((active.length ? active : all).map((r) => (r.clinicId ? "clinic" : "own")));
  if (spaces.size === 0) return null;
  return spaces.has(open) ? open : [...spaces][0];
}

export const getMySpaces = query({
  args: {},
  handler: async (ctx) => {
    const user = await clinicPhysio(ctx);
    if (!user) return null;
    const clinic = await ctx.db.get(user.clinicId);
    if (!clinic) return null;
    const status = user.ownPractice?.status ?? null;
    const both = hasOwnPractice(user);
    const open = currentSpace(user);

    // Unread messages in the space that isn't open, so nothing is missed there
    let otherUnread = 0;
    if (both) {
      const chats = [
        ...(await ctx.db.query("conversations").withIndex("by_participant1", (q) => q.eq("participant1Id", user._id)).take(300)),
        ...(await ctx.db.query("conversations").withIndex("by_participant2", (q) => q.eq("participant2Id", user._id)).take(300)),
      ];
      const unread = chats
        .map((c) => (c.participant1Id === user._id ? { with: c.participant2Id, n: c.unreadCount1 ?? 0 } : { with: c.participant1Id, n: c.unreadCount2 ?? 0 }))
        .filter((c) => c.n > 0);
      if (unread.length > 0) {
        const links = await careLinks(ctx, user._id);
        for (const chat of unread) {
          const space = spaceOfPatient(links, chat.with, open);
          if (space && space !== open) otherUnread += chat.n;
        }
      }
    }

    // Asked on joining a clinic, and again on joining another one
    const settled = status === "on" || status === "review";
    const asked = status !== null && (settled || (user.ownPractice?.answeredAt ?? 0) >= (user.joinedAt ?? 0));
    const approval = await approvalOf(ctx, user._id);
    const licenceSent =
      status === "review" &&
      (await ctx.db.query("licenceRenewals").withIndex("by_user", (q) => q.eq("userId", user._id)).collect()).some((r) => r.status === "pending");
    return {
      open,
      both,
      status,
      needsAnswer: !asked,
      clinicName: clinic.name,
      clinicLogoUrl: clinic.logoUrl ?? null,
      otherUnread,
      /** Rehabify checks their licence first: the clinic's invitation only covers clinic work */
      needsLicenceCheck: !approval || approval.status !== "approved" || isClinicInviteApproval(approval),
      licenceSent,
      declinedNote: user.ownPractice?.declinedNote ?? null,
    };
  },
});

/** "Do you also see your own private patients?" (on joining a clinic, and in Settings › How you work). */
export const choosePrivatePractice = mutation({
  args: { wanted: v.boolean() },
  handler: async (ctx, args): Promise<{ status: "on" | "off" | "review" | "clinic_only" }> => {
    const user = await clinicPhysio(ctx);
    if (!user) throw new ConvexError("This is for physiotherapists on a clinic's team.");
    const current = user.ownPractice;

    if (args.wanted) {
      if (current?.status === "on") return { status: "on" };
      const approval = await approvalOf(ctx, user._id);
      if (approval?.status === "approved" && !isClinicInviteApproval(approval)) {
        await openPrivatePractice(ctx, user);
        return { status: "on" };
      }
      await ctx.db.patch(user._id, { ownPractice: { status: "review", since: current?.since, answeredAt: Date.now() } });
      return { status: "review" };
    }

    if (current?.status === "on") {
      // Closing it would leave these patients with nobody looking after them
      const mine = (await careLinks(ctx, user._id)).filter((r) => r.status === "active" && !r.clinicId).length;
      if (mine > 0) {
        throw new ConvexError(`You still have ${mine} active private patient${mine === 1 ? "" : "s"}. Finish their care first, then close your practice.`);
      }
      const visits = await ctx.db
        .query("appointments")
        .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", user._id).gte("startTime", Date.now()))
        .collect();
      if (visits.some((a) => !a.clinicId && LIVE_VISIT.has(a.status))) {
        throw new ConvexError("You still have private visits booked. Cancel or finish them first, then close your practice.");
      }
    }
    // `since` stays: records already made privately are never shown to the clinic
    const status = current?.since ? ("off" as const) : ("clinic_only" as const);
    await ctx.db.patch(user._id, { ownPractice: { status, since: current?.since, answeredAt: Date.now() }, practiceSpace: undefined });
    return { status };
  },
});

export const switchSpace = mutation({
  args: { to: v.union(v.literal("clinic"), v.literal("own")) },
  handler: async (ctx, args) => {
    const user = await clinicPhysio(ctx);
    if (!user || !hasOwnPractice(user)) throw new ConvexError("Turn on your private practice first, in Settings › How you work.");
    if (currentSpace(user) === args.to) return { open: args.to };
    // Its transcript is being saved to a patient in this space
    const recent = await ctx.db
      .query("scribeSessions")
      .withIndex("by_physio_and_created", (q) => q.eq("physiotherapistId", user._id))
      .order("desc")
      .take(10);
    if (recent.some((s) => s.status === "recording" && s.updatedAt > Date.now() - 15 * MINUTE)) {
      throw new ConvexError("Scribe is still recording. Finish or stop it first, then switch.");
    }
    await ctx.db.patch(user._id, { practiceSpace: args.to });
    return { open: args.to };
  },
});

/**
 * Where a link leads when its patient is in the space that isn't open (a notification, a bookmark),
 * so the page can offer to switch. Null when there's nothing to switch to.
 */
export const locate = query({
  args: { patientId: v.optional(v.string()), appointmentId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<SpaceName | null> => {
    const user = await clinicPhysio(ctx);
    if (!user || !hasOwnPractice(user)) return null;
    const open = currentSpace(user);
    const visitId = args.appointmentId ? ctx.db.normalizeId("appointments", args.appointmentId) : null;
    const visit = visitId ? await ctx.db.get(visitId) : null;
    if (visit && visit.physiotherapistId === user._id) {
      const space: SpaceName = visit.clinicId ? "clinic" : "own";
      return space === open ? null : space;
    }
    const patientId = args.patientId ? ctx.db.normalizeId("users", args.patientId) : null;
    if (!patientId) return null;
    const space = spaceOfPatient(await careLinks(ctx, user._id), patientId, open);
    return space && space !== open ? space : null;
  },
});

/** Visits in the space that isn't open, for the calendar: times only. */
export const otherSpaceBusy = query({
  args: { from: v.number(), to: v.number() },
  handler: async (ctx, args) => {
    const user = await clinicPhysio(ctx);
    if (!user || !hasOwnPractice(user)) return [];
    const to = Math.min(args.to, args.from + 62 * DAY);
    const open = currentSpace(user);
    const rows = await ctx.db
      .query("appointments")
      .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", user._id).gte("startTime", args.from).lt("startTime", to))
      .take(500);
    return rows
      .filter((a) => !a.isRecordOnly && LIVE_VISIT.has(a.status) && (a.clinicId ? "clinic" : "own") !== open)
      .map((a) => ({ id: a._id as string, start: a.startTime, end: a.endTime }));
  },
});
