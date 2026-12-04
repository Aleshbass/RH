/**
 * Data requests under the NDPA (owner, 4 Dec 2026: no place to log them or track the deadline,
 * no admin export of one person's data, and admins couldn't delete a patient).
 * - Log a request (access, correction, deletion, objection), due 30 days after it arrived; the
 *   support desk shows open ones.
 * - Access: download the patient's data as they would (patients.patientDataExport).
 * - Deletion: erase the patient's personal data as self-service deletion does
 *   (users.erasePersonalData), with the same checks; their sign-in is removed by an action.
 * Full admins only, and every step is logged.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, mutation, query } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireFullAdmin } from "./helpers/adminAccess";
import { patientDataExport } from "./patients";
import { erasePersonalData } from "./users";

const DAY = 24 * 60 * 60 * 1000;
const kindValidator = v.union(v.literal("access"), v.literal("correction"), v.literal("deletion"), v.literal("objection"), v.literal("other"));

async function log(ctx: Parameters<typeof erasePersonalData>[0], adminId: Id<"users">, action: string, targetId: string, details: Record<string, unknown>) {
  await ctx.db.insert("systemLogs", {
    type: "admin_action",
    userId: adminId,
    actorUserId: adminId,
    action,
    targetEntityType: "dataRequest",
    targetEntityId: targetId,
    details,
    timestamp: Date.now(),
  });
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    await requireFullAdmin(ctx);
    const open = await ctx.db.query("dataRequests").withIndex("by_status", (q) => q.eq("status", "open")).take(200);
    const closed = [
      ...(await ctx.db.query("dataRequests").withIndex("by_status", (q) => q.eq("status", "done")).order("desc").take(30)),
      ...(await ctx.db.query("dataRequests").withIndex("by_status", (q) => q.eq("status", "refused")).order("desc").take(10)),
    ];
    const now = Date.now();
    const rows = [];
    for (const r of [...open, ...closed]) {
      const person = r.personUserId ? await ctx.db.get(r.personUserId) : null;
      rows.push({
        ...r,
        personRole: person?.role ?? null,
        personDeleted: Boolean(person?.deletedAt),
        overdue: r.status === "open" && r.dueAt < now,
        daysLeft: Math.ceil((r.dueAt - now) / DAY),
      });
    }
    return rows;
  },
});

/** Find the person a request is about, by email, phone or Rehabify ID. */
export const findPerson = query({
  args: { term: v.string() },
  handler: async (ctx, { term }) => {
    await requireFullAdmin(ctx);
    const t = term.trim();
    if (t.length < 4) return [];
    const found = [];
    const byEmail = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", t.toLowerCase())).take(3);
    found.push(...byEmail);
    const digits = t.replace(/\D/g, "");
    if (digits.length >= 10) {
      const variants = [t, `+234${digits.slice(-10)}`, `0${digits.slice(-10)}`];
      for (const phone of variants) found.push(...(await ctx.db.query("users").withIndex("by_phone_number", (q) => q.eq("phoneNumber", phone)).take(3)));
    }
    if (/^RH-/i.test(t)) {
      const byNumber = await ctx.db.query("users").withIndex("by_patient_number", (q) => q.eq("patientNumber", t.toUpperCase())).take(1);
      found.push(...byNumber);
    }
    const unique = new Map(found.map((u) => [u._id as string, u]));
    return [...unique.values()].slice(0, 6).map((u) => ({
      _id: u._id,
      name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Someone",
      role: u.role ?? null,
      email: u.email ?? null,
      number: u.patientNumber ?? null,
    }));
  },
});

export const logRequest = mutation({
  args: {
    kind: kindValidator,
    personUserId: v.optional(v.id("users")),
    name: v.string(),
    contact: v.string(),
    channel: v.optional(v.string()),
    details: v.string(),
    receivedAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    const name = args.name.trim().slice(0, 120);
    const contact = args.contact.trim().slice(0, 160);
    if (!name || !contact) throw new ConvexError("Enter who asked and how to reach them.");
    const receivedAt = args.receivedAt && Number.isFinite(args.receivedAt) && args.receivedAt <= Date.now() ? args.receivedAt : Date.now();
    const id = await ctx.db.insert("dataRequests", {
      kind: args.kind,
      personUserId: args.personUserId,
      name,
      contact,
      channel: args.channel?.trim().slice(0, 40) || undefined,
      details: args.details.trim().slice(0, 2000),
      receivedAt,
      dueAt: receivedAt + 30 * DAY,
      status: "open",
      loggedBy: admin._id,
    });
    await log(ctx, admin._id, "data_request_logged", id, { kind: args.kind });
    return { id };
  },
});

export const closeRequest = mutation({
  args: { id: v.id("dataRequests"), status: v.union(v.literal("done"), v.literal("refused")), outcome: v.string() },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    const r = await ctx.db.get(args.id);
    if (!r || r.status !== "open") throw new ConvexError("This request is already closed.");
    const outcome = args.outcome.trim().slice(0, 1000);
    if (outcome.length < 3) throw new ConvexError("Write what was done (and, if refused, the reason you gave them).");
    await ctx.db.patch(r._id, { status: args.status, outcome, closedAt: Date.now(), closedBy: admin._id });
    await log(ctx, admin._id, `data_request_${args.status}`, r._id, { kind: r.kind });
    return { success: true };
  },
});

/** A patient's data, as they'd download it themselves, for an access request. Logged. */
export const exportPersonData = mutation({
  args: { requestId: v.id("dataRequests") },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    const r = await ctx.db.get(args.requestId);
    if (!r?.personUserId) throw new ConvexError("Link the request to the person first.");
    const person = await ctx.db.get(r.personUserId);
    if (!person || person.role !== "patient") throw new ConvexError("Downloads here are for patients' data. Other accounts: ask the team.");
    await log(ctx, admin._id, "data_request_export", r._id, { personUserId: person._id });
    return await patientDataExport(ctx, person);
  },
});

// Internal (scheduled only); referenced by name like the rest of the codebase
const clerkDeleteRef = makeFunctionReference<"action", { clerkId: string }, { deleted: boolean }>("dataRequests:deleteSignIn");

/** Erase a patient's personal data for a deletion request (same checks as deleting it themselves). */
export const erasePatient = mutation({
  args: { requestId: v.id("dataRequests"), confirm: v.literal("DELETE") },
  handler: async (ctx, args) => {
    const admin = await requireFullAdmin(ctx);
    const r = await ctx.db.get(args.requestId);
    if (!r || r.kind !== "deletion" || r.status !== "open") throw new ConvexError("Only an open deletion request can erase data.");
    if (!r.personUserId) throw new ConvexError("Link the request to the person first.");
    const person = await ctx.db.get(r.personUserId);
    if (!person || person.role !== "patient") throw new ConvexError("Only patients' accounts can be erased here.");
    if (person.deletedAt) throw new ConvexError("Their data was already erased.");
    const now = Date.now();
    const upcoming = await ctx.db
      .query("appointments")
      .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", person._id).gt("startTime", now))
      .take(50);
    if (upcoming.some((a) => a.status === "scheduled" || a.status === "confirmed")) {
      throw new ConvexError("They have upcoming visits. Cancel them first (or tell their physio), then erase.");
    }
    const loans = await ctx.db.query("loanApplications").withIndex("by_patient", (q) => q.eq("patientId", person._id)).take(50);
    // Same open statuses as self-service deletion (users.deleteMyAccount)
    if (loans.some((l) => ["initiated", "pending", "approved", "offer_accepted"].includes(String(l.status)))) {
      throw new ConvexError("They have a MediLoan in progress, which must stay on record until it's closed.");
    }
    const clerkId = person.clerkId;
    await erasePersonalData(ctx, person, "admin_request");
    await ctx.db.patch(r._id, { status: "done", outcome: "Personal data erased (records kept only where the law requires).", closedAt: now, closedBy: admin._id });
    await log(ctx, admin._id, "data_request_erased", r._id, { personUserId: person._id });
    if (clerkId.startsWith("user_")) await ctx.scheduler.runAfter(0, clerkDeleteRef, { clerkId });
    return { success: true };
  },
});

/** Removes the erased person's sign-in from Clerk (scheduled by erasePatient only). */
export const deleteSignIn = internalAction({
  args: { clerkId: v.string() },
  handler: async (_ctx, args) => {
    const key = process.env.CLERK_SECRET_KEY;
    if (!key || !args.clerkId.startsWith("user_")) return { deleted: false };
    const res = await fetch(`https://api.clerk.com/v1/users/${encodeURIComponent(args.clerkId)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${key}` },
    });
    return { deleted: res.ok || res.status === 404 };
  },
});

