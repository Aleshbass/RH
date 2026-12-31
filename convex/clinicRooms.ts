/**
 * Treatment rooms (owner, 4 Dec 2026): the clinic lists its rooms (the `resources` table, type
 * "room") and puts each visit in one (appointments.selectedResources), so two visits never share
 * a room at the same time. Booking shows which rooms are free.
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./helpers/spaceServer";
import type { Id } from "./_generated/dataModel";
import { getClinicMemberOrNull, requireClinicWrite } from "./clinicTools";

const ACTIVE = new Set(["scheduled", "confirmed", "completed"]);
const HOUR = 60 * 60 * 1000;

async function roomsOf(ctx: QueryCtx, clinicId: Id<"clinics">) {
  return (await ctx.db.query("resources").withIndex("by_clinic_type", (q) => q.eq("clinicId", clinicId).eq("type", "room")).collect()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
}

/** Visits in a room that overlap a time (leaving one visit out). */
async function roomClash(ctx: QueryCtx, clinicId: Id<"clinics">, roomId: Id<"resources">, start: number, end: number, except?: Id<"appointments">) {
  const around = await ctx.db
    .query("appointments")
    .withIndex("by_clinic_id_and_time", (q) => q.eq("clinicId", clinicId).gte("startTime", start - 6 * HOUR).lt("startTime", end))
    .collect();
  return (
    around.find(
      (a) => a._id !== except && ACTIVE.has(a.status) && (a.selectedResources ?? []).includes(roomId) && a.startTime < end && start < a.endTime
    ) ?? null
  );
}

export const listRooms = query({
  args: {},
  handler: async (ctx) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member) return [];
    return (await roomsOf(ctx, member.clinic._id)).map((r) => ({ _id: r._id, name: r.name, description: r.description ?? null, active: r.isActive }));
  },
});

export const saveRoom = mutation({
  args: { roomId: v.optional(v.id("resources")), name: v.string(), description: v.optional(v.string()), active: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "settings");
    const name = args.name.trim();
    if (!name || name.length > 60) throw new ConvexError("Give the room a name, e.g. Room 1 or Gym.");
    const rooms = await roomsOf(ctx, member.clinic._id);
    if (rooms.some((r) => r._id !== args.roomId && r.name.toLowerCase() === name.toLowerCase())) throw new ConvexError(`You already have a room called ${name}.`);
    if (args.roomId) {
      const room = await ctx.db.get(args.roomId);
      if (!room || room.clinicId !== member.clinic._id || room.type !== "room") throw new ConvexError("Room not found.");
      await ctx.db.patch(room._id, { name, description: args.description?.trim() || undefined, isActive: args.active ?? room.isActive, updatedAt: Date.now() });
      return { roomId: room._id };
    }
    if (rooms.length >= 50) throw new ConvexError("You can keep up to 50 rooms.");
    const roomId = await ctx.db.insert("resources", {
      clinicId: member.clinic._id,
      name,
      type: "room",
      description: args.description?.trim() || undefined,
      isActive: true,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      createdBy: member.user._id,
    });
    return { roomId };
  },
});

/** The clinic's rooms with whether each is free for a time (for the booking form). */
export const roomsFreeAt = query({
  args: { start: v.number(), end: v.number(), exceptAppointmentId: v.optional(v.id("appointments")) },
  handler: async (ctx, args) => {
    const member = await getClinicMemberOrNull(ctx);
    if (!member || !(args.end > args.start)) return [];
    const rooms = (await roomsOf(ctx, member.clinic._id)).filter((r) => r.isActive);
    const out = [];
    for (const room of rooms) {
      const clash = await roomClash(ctx, member.clinic._id, room._id, args.start, args.end, args.exceptAppointmentId);
      out.push({ _id: room._id, name: room.name, free: !clash, busyUntil: clash?.endTime ?? null });
    }
    return out;
  },
});

/** Put a visit in a room, or take it out (roomId left out). Refused when the room is taken then. */
export const setVisitRoom = mutation({
  args: { appointmentId: v.id("appointments"), roomId: v.optional(v.id("resources")) },
  handler: async (ctx, args) => {
    const member = await requireClinicWrite(ctx, "appointments");
    const visit = await ctx.db.get(args.appointmentId);
    if (!visit || visit.clinicId !== member.clinic._id) throw new ConvexError("Visit not found.");
    const rooms = await roomsOf(ctx, member.clinic._id);
    const roomIds = new Set(rooms.map((r) => r._id as string));
    // Other resources on the visit (not rooms) stay as they are
    const others = (visit.selectedResources ?? []).filter((id) => !roomIds.has(id));
    if (args.roomId) {
      const room = rooms.find((r) => r._id === args.roomId);
      if (!room || !room.isActive) throw new ConvexError("Room not found.");
      const clash = await roomClash(ctx, member.clinic._id, room._id, visit.startTime, visit.endTime, visit._id);
      if (clash) throw new ConvexError(`${room.name} is taken then, until ${new Date(clash.endTime).toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" })}.`);
      await ctx.db.patch(visit._id, { selectedResources: [...others, room._id] });
    } else {
      await ctx.db.patch(visit._id, { selectedResources: others.length ? others : undefined });
    }
    return { success: true };
  },
});

