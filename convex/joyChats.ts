/**
 * A patient's WhatsApp conversation with Joy, for Rehabify admins (owner, 8 Dec 2026: "Joy chat
 * history in the admin"). Joy keeps the messages in its own database; this asks Joy's internal API
 * (joy/backend/app/api/internal/admin_panel.py) for them. Admins say why they're reading it; every
 * read is logged here and in Joy's audit log.
 *
 * Needs on Convex prod: JOY_INTERNAL_API_SECRET (the same value as Joy's INTERNAL_API_SECRET) and
 * JOY_INTERNAL_API_URL (Joy's API address, e.g. https://joy-api.up.railway.app). Without the URL it
 * uses the address of JOY_EVENT_URL.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";

type Message = { role: string; text: string; created_at: string | null };
const authorizeRef = makeFunctionReference<"mutation", { patientId: Id<"users">; reason: string }, { adminName: string }>("joyChats:authorizeRead");

export const authorizeRead = internalMutation({
  args: { patientId: v.id("users"), reason: v.string() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "joyChats:readConversation");
    const reason = args.reason.trim().replace(/\s+/g, " ");
    if (reason.length < 5) throw new ConvexError("Say why you need to read the conversation (e.g. the support request).");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient") throw new ConvexError("Patient not found.");
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "joy_conversation_read",
      targetEntityType: "user",
      targetEntityId: patient._id,
      details: { reason: reason.slice(0, 300) },
      timestamp: Date.now(),
    });
    return { adminName: `${admin.firstName ?? ""} ${admin.lastName ?? ""}`.trim() || "An admin" };
  },
});

function joyBase(): string | null {
  const direct = process.env.JOY_INTERNAL_API_URL?.trim();
  if (direct) return direct.replace(/\/+$/, "");
  const events = process.env.JOY_EVENT_URL?.trim();
  if (!events) return null;
  try {
    return new URL(events).origin;
  } catch {
    return null;
  }
}

export const readConversation = action({
  args: { patientId: v.id("users"), reason: v.string() },
  handler: async (ctx, args): Promise<{ found: boolean; stage: string | null; messages: Message[] }> => {
    const { adminName } = await ctx.runMutation(authorizeRef, args);
    const base = joyBase();
    const secret = process.env.JOY_INTERNAL_API_SECRET?.trim();
    if (!base || !secret) throw new ConvexError("Reading Joy conversations isn't set up yet (JOY_INTERNAL_API_SECRET on Convex).");
    const url = `${base}/api/internal/conversations/by-rh-user/${encodeURIComponent(args.patientId)}?limit=300&admin=${encodeURIComponent(adminName)}`;
    let res: Response;
    try {
      res = await fetch(url, { headers: { "X-Internal-Key": secret } });
    } catch {
      throw new ConvexError("Joy didn't answer. Try again in a moment.");
    }
    if (res.status === 401) throw new ConvexError("Joy refused the request: check JOY_INTERNAL_API_SECRET matches Joy's INTERNAL_API_SECRET.");
    if (!res.ok) throw new ConvexError("Joy couldn't load the conversation. Try again in a moment.");
    const data = (await res.json()) as { found?: boolean; stage?: string | null; messages?: Message[] };
    return { found: Boolean(data.found), stage: data.stage ?? null, messages: (data.messages ?? []).slice(-300) };
  },
});
