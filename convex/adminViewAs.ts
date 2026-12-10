/**
 * Admin "View as" (owner, 18 Nov 2026): when something isn't working for a physio, patient,
 * partner or clinic, a full admin can see Rehabify exactly as that person does.
 *
 * It makes a one-time Clerk sign-in link (10 minutes) for that person, to open in a private
 * window (app/support/view-as). Everything done there is done as them, so: full admins only
 * (FULL_ONLY in scripts/admin-access/gen-function-pages.mjs), never another team member, a bar
 * stays on screen the whole time (components/auth/ViewAsBanner.tsx), and every link made is in
 * the Activity & audit log (admin_view_as).
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { logSecurityEvent } from "./helpers/securityLog";
import { personName } from "./helpers/patientFacts";
import { publicAppUrl } from "./helpers/appUrl";
import { adminPatientPrivacy, sharingOf } from "./helpers/clinicPatientPrivacy";

const TEAM_ROLES = new Set(["admin", "blog_editor", "learn_instructor"]);
const LINK_SECONDS = 600;

type Authorized = { clerkId: string; name: string; adminName: string };
const authorizeRef = makeFunctionReference<"mutation", { userId: Id<"users">; reason: string }, Authorized>("adminViewAs:authorizeViewAs");

/** Why the admin needs to see the account as this person (kept in the audit trail). */
function cleanReason(reason: string) {
  const text = reason.trim().replace(/\s+/g, " ");
  if (text.length < 5) throw new ConvexError("Say why you need to view as them (e.g. the support request).");
  return text.slice(0, 300);
}

/** Checks the admin may view as this person, and logs it. Runs with the admin's own login. */
export const authorizeViewAs = internalMutation({
  args: { userId: v.id("users"), reason: v.string() },
  handler: async (ctx, args): Promise<Authorized> => {
    const { user: admin } = await requireAdmin(ctx, "adminViewAs:createViewAsLink");
    const reason = cleanReason(args.reason);
    const target = await ctx.db.get(args.userId);
    if (!target || target.deletedAt) throw new ConvexError("That account no longer exists.");
    if (target._id === admin._id) throw new ConvexError("That's your own account.");
    if (TEAM_ROLES.has(target.role ?? "")) throw new ConvexError("You can't view as another member of the Rehabify team.");
    // Clinics keep their patients private from Rehabify unless they share everything (Clinic
    // settings › Privacy): viewing as a clinic's team, or as one of its private patients, would
    // show what the clinic hasn't shared
    if (target.role === "patient" && (await adminPatientPrivacy(ctx).isPrivate(target._id))) {
      throw new ConvexError("This is a clinic's private patient. The clinic can share them with Rehabify (Clinic settings › Privacy), or the patient can show you on a call.");
    }
    if (target.role !== "patient") {
      const owned = await ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", target._id)).take(5);
      const profile = await ctx.db.query("physiotherapistProfiles").withIndex("by_user_id", (q) => q.eq("userId", target._id)).first();
      const clinicIds = new Set([...owned.map((c) => c._id), target.clinicId, profile?.clinicId].filter((id): id is Id<"clinics"> => Boolean(id)));
      for (const clinicId of clinicIds) {
        const clinic = await ctx.db.get(clinicId);
        if (clinic && sharingOf(clinic) !== "full") {
          throw new ConvexError(
            `${clinic.name} keeps its patients private from Rehabify, and viewing as its team would show them. Ask the clinic to choose "Names and contact details" in Clinic settings › Privacy first, or use a screen share.`
          );
        }
      }
    }
    if (!String(target.clerkId ?? "").startsWith("user_")) {
      throw new ConvexError("This person has no sign-in yet (they joined through WhatsApp or were added by their physio), so there's no account view to open.");
    }
    const name = personName(target, target.email ?? "this person");
    const adminName = personName(admin, "An admin");
    await logSecurityEvent(ctx, "admin_view_as", {
      userId: target._id,
      status: "link_created",
      details: { adminId: admin._id, adminName, role: target.role ?? null, reason },
    });
    // Admin › Activity › Admin actions: who viewed as whom, and why
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: "view_as_started",
      targetEntityType: "user",
      targetEntityId: target._id,
      details: { name, role: target.role ?? null, reason, minutes: LINK_SECONDS / 60 },
      timestamp: Date.now(),
    });
    return { clerkId: target.clerkId, name, adminName };
  },
});

/** A one-time, 10-minute link that opens Rehabify as this person (open it in a private window). */
export const createViewAsLink = action({
  args: { userId: v.id("users"), reason: v.string() },
  handler: async (ctx, args): Promise<{ url: string; name: string; minutes: number }> => {
    const target = await ctx.runMutation(authorizeRef, args);
    const key = process.env.CLERK_SECRET_KEY;
    if (!key) throw new ConvexError("Sign-in links aren't set up yet.");
    const res = await fetch("https://api.clerk.com/v1/sign_in_tokens", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: target.clerkId, expires_in_seconds: LINK_SECONDS }),
    });
    if (!res.ok) throw new ConvexError("The sign-in link couldn't be made. Try again in a moment.");
    const { token } = (await res.json()) as { token?: string };
    if (!token) throw new ConvexError("The sign-in link couldn't be made. Try again in a moment.");
    // In the #fragment, so the one-time token never reaches a server log
    const hash = new URLSearchParams({ t: token, n: target.name, a: target.adminName }).toString();
    return { url: `${publicAppUrl()}/support/view-as#${hash}`, name: target.name, minutes: LINK_SECONDS / 60 };
  },
});
