/**
 * Licences (owner, 4 Dec 2026): physios couldn't change their licence expiry after onboarding,
 * no admin re-checked a renewed licence, and nothing hid a physio whose licence had run out.
 * - The physio uploads the renewed licence and its new expiry (Settings › Documents); an admin
 *   checks it (Admin › Licences) and approving sets the new date on their profile.
 * - A licence past its expiry with no renewal approved is "lapsed". With the admin switch on,
 *   the daily check pauses their listing (marketplace and Joy); approving a renewal restores it.
 *   The switch starts off so the first run can be checked on Admin › Licences first.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { currentUser } from "./helpers/careAccess";
import { requireAdmin } from "./helpers/partnerAccess";
import { getOpsSetting, OPS_KEYS, setOpsSetting } from "./helpers/opsSettings";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { insertNotification } from "./helpers/pushNotify";
import { zonedDateKey } from "./helpers/lagosTime";

const DAY = 24 * 60 * 60 * 1000;
const LICENCE_DOCS = new Set(["mrtbLicense", "practicingLicense", "licenseDocument"]);

const todayKey = () => zonedDateKey(Date.now());

function daysLeft(expiry: string | undefined): number | null {
  const date = expiry?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayKey()}T00:00:00Z`)) / DAY);
}

async function pendingRenewal(ctx: QueryCtx, userId: Id<"users">) {
  const rows = await ctx.db.query("licenceRenewals").withIndex("by_user", (q) => q.eq("userId", userId)).collect();
  return rows.filter((r) => r.status === "pending").sort((a, b) => b.submittedAt - a.submittedAt)[0] ?? null;
}

/** Lapsed → paused (if the switch is on). Returns true when the listing was switched off. */
/** Marks the licence lapsed (and pauses the listing when forced or switched on). Says whether it's newly lapsed and whether it paused. */
async function pauseForLapse(ctx: MutationCtx, profile: Doc<"physiotherapistProfiles">, force: boolean) {
  const patch: Partial<Doc<"physiotherapistProfiles">> = {};
  const newlyLapsed = !profile.licenceLapsedAt;
  if (newlyLapsed) patch.licenceLapsedAt = Date.now();
  const pause = force || (await getOpsSetting(ctx, OPS_KEYS.licenceAutoPause, false));
  let paused = false;
  if (pause && profile.isAvailableOnMarketplace !== false) {
    patch.isAvailableOnMarketplace = false;
    patch.listingPausedForLicence = true;
    paused = true;
  }
  if (Object.keys(patch).length) await ctx.db.patch(profile._id, patch);
  return { paused, newlyLapsed };
}

/** A renewal was approved (or the date fixed): clear the lapse and restore a paused listing. */
async function liftLapse(ctx: MutationCtx, profile: Doc<"physiotherapistProfiles">) {
  if (!profile.licenceLapsedAt && !profile.listingPausedForLicence) return;
  await ctx.db.patch(profile._id, {
    licenceLapsedAt: undefined,
    listingPausedForLicence: undefined,
    ...(profile.listingPausedForLicence ? { isAvailableOnMarketplace: true } : {}),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Physio
// ─────────────────────────────────────────────────────────────────────────────

export const getMyLicence = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist" || !user.physiotherapistProfileId) return null;
    const profile = await ctx.db.get(user.physiotherapistProfileId);
    if (!profile) return null;
    const pending = await pendingRenewal(ctx, user._id);
    const last = (await ctx.db.query("licenceRenewals").withIndex("by_user", (q) => q.eq("userId", user._id)).collect())
      .filter((r) => r.status === "rejected")
      .sort((a, b) => (b.decidedAt ?? 0) - (a.decidedAt ?? 0))[0];
    return {
      licenseNumber: profile.licenseNumber ?? null,
      expiryDate: profile.licenseExpiryDate?.slice(0, 10) ?? null,
      daysLeft: daysLeft(profile.licenseExpiryDate),
      lapsed: Boolean(profile.licenceLapsedAt),
      listingPaused: Boolean(profile.listingPausedForLicence),
      pending: pending ? { expiryDate: pending.expiryDate, licenseNumber: pending.licenseNumber, submittedAt: pending.submittedAt } : null,
      lastRejected: last && (!pending || last.decidedAt! > pending.submittedAt) ? { note: last.note ?? null, at: last.decidedAt ?? null } : null,
    };
  },
});

/** Send the renewed licence's number and new expiry for an admin to check (upload the file first). */
export const submitLicenceRenewal = mutation({
  args: { licenseNumber: v.string(), expiryDate: v.string() },
  handler: async (ctx, args) => {
    const user = await currentUser(ctx);
    if (!user || user.role !== "physiotherapist" || !user.physiotherapistProfileId) throw new ConvexError("Only physiotherapists can renew a licence.");
    const profile = await ctx.db.get(user.physiotherapistProfileId);
    if (!profile) throw new ConvexError("Your profile wasn't found.");
    const licenseNumber = args.licenseNumber.trim().slice(0, 40);
    if (licenseNumber.length < 3) throw new ConvexError("Enter your licence number.");
    const expiryDate = args.expiryDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) throw new ConvexError("Pick the new expiry date.");
    const left = daysLeft(expiryDate)!;
    if (left <= 0) throw new ConvexError("That date has passed. Enter the expiry date on your renewed licence.");
    if (left > 6 * 366) throw new ConvexError("Check the expiry date: it's more than 6 years away.");
    // The renewed licence's file, uploaded in the last 60 days
    const docs = await ctx.db
      .query("physiotherapistDocuments")
      .withIndex("by_physiotherapist_id", (q) => q.eq("physiotherapistId", profile._id))
      .collect();
    const file = docs.filter((d) => LICENCE_DOCS.has(d.documentType) && d.uploadedAt > Date.now() - 60 * DAY).sort((a, b) => b.uploadedAt - a.uploadedAt)[0];
    if (!file) throw new ConvexError("Upload your renewed licence first (MRTB licence or practising licence, below).");
    const pending = await pendingRenewal(ctx, user._id);
    if (pending) await ctx.db.patch(pending._id, { status: "rejected", decidedAt: Date.now(), note: "Replaced by a newer submission" });
    await ctx.db.insert("licenceRenewals", {
      userId: user._id,
      profileId: profile._id,
      licenseNumber,
      expiryDate,
      documentId: file._id,
      status: "pending",
      submittedAt: Date.now(),
    });
    const name = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "A physiotherapist";
    await notifyAllAdmins(ctx, { title: "Licence renewal to check", body: `${name} uploaded a renewed licence (to ${expiryDate}).`, link: "/dashboard/admin/licences" });
    return { success: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin › Licences
// ─────────────────────────────────────────────────────────────────────────────

export const listLicences = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "licences:listLicences");
    const pendingRows = await ctx.db.query("licenceRenewals").withIndex("by_status", (q) => q.eq("status", "pending")).take(200);
    const profiles = await ctx.db.query("physiotherapistProfiles").take(5000);
    const nameOf = async (userId: Id<"users">) => {
      const u = await ctx.db.get(userId);
      return u ? { name: `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Physio", email: u.email ?? null, status: u.status ?? "active" } : null;
    };
    const pending = [];
    for (const r of pendingRows) {
      const [person, profile, doc] = await Promise.all([nameOf(r.userId), ctx.db.get(r.profileId), r.documentId ? ctx.db.get(r.documentId) : null]);
      pending.push({
        _id: r._id,
        userId: r.userId,
        name: person?.name ?? "Physio",
        licenseNumber: r.licenseNumber,
        expiryDate: r.expiryDate,
        previousExpiry: profile?.licenseExpiryDate?.slice(0, 10) ?? null,
        previousNumber: profile?.licenseNumber ?? null,
        fileUrl: doc ? await ctx.storage.getUrl(doc.storageId) : null,
        submittedAt: r.submittedAt,
      });
    }
    const pendingUsers = new Set(pendingRows.map((r) => r.userId as string));
    const expiring = [];
    for (const p of profiles) {
      const left = daysLeft(p.licenseExpiryDate);
      if (left === null || left > 60) continue;
      const person = await nameOf(p.userId);
      if (!person || person.status === "terminated") continue;
      expiring.push({
        userId: p.userId,
        name: person.name,
        licenseNumber: p.licenseNumber ?? null,
        expiryDate: p.licenseExpiryDate!.slice(0, 10),
        daysLeft: left,
        listed: p.isAvailableOnMarketplace !== false,
        pausedForLicence: Boolean(p.listingPausedForLicence),
        renewalWaiting: pendingUsers.has(p.userId),
      });
    }
    return {
      autoPause: await getOpsSetting(ctx, OPS_KEYS.licenceAutoPause, false),
      pending: pending.sort((a, b) => a.submittedAt - b.submittedAt),
      expiring: expiring.sort((a, b) => a.daysLeft - b.daysLeft),
      // Who the daily check would pause now (lapsed, listed, nothing waiting)
      wouldPause: expiring.filter((e) => e.daysLeft < 0 && e.listed && !e.renewalWaiting).length,
    };
  },
});

export const decideRenewal = mutation({
  args: { renewalId: v.id("licenceRenewals"), approve: v.boolean(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "licences:decideRenewal");
    const renewal = await ctx.db.get(args.renewalId);
    if (!renewal || renewal.status !== "pending") throw new ConvexError("This renewal was already decided.");
    const note = args.note?.trim().slice(0, 300) || undefined;
    if (!args.approve && !note) throw new ConvexError("Say why, so the physio can fix it.");
    await ctx.db.patch(renewal._id, { status: args.approve ? "approved" : "rejected", decidedAt: Date.now(), decidedBy: admin._id, note });
    const profile = await ctx.db.get(renewal.profileId);
    if (args.approve && profile) {
      await ctx.db.patch(profile._id, { licenseExpiryDate: renewal.expiryDate, licenseNumber: renewal.licenseNumber });
      await liftLapse(ctx, profile);
    }
    await insertNotification(ctx, {
      userId: renewal.userId,
      type: "licence_expiring",
      priority: "high",
      status: "pending",
      createdAt: Date.now(),
      payload: {
        title: args.approve ? "Your renewed licence is approved" : "Please check your licence renewal",
        body: args.approve ? `Your licence now shows valid to ${renewal.expiryDate}.` : note!,
        link: "/dashboard/physiotherapist/settings/documents",
        data: { entityId: String(renewal._id), entityType: "licence" },
      },
    });
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.approve ? "licence_renewal_approved" : "licence_renewal_rejected",
      targetEntityType: "user",
      targetEntityId: renewal.userId,
      details: { expiryDate: renewal.expiryDate, note },
      timestamp: Date.now(),
    });
    return { success: true };
  },
});

/** Pause or restore one physio's listing for their licence, by hand. */
export const setListingPausedForLicence = mutation({
  args: { userId: v.id("users"), paused: v.boolean() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "licences:setListingPausedForLicence");
    const profile = await ctx.db.query("physiotherapistProfiles").withIndex("by_user_id", (q) => q.eq("userId", args.userId)).first();
    if (!profile) throw new ConvexError("Profile not found.");
    if (args.paused) await pauseForLapse(ctx, profile, true);
    else await liftLapse(ctx, profile);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.paused ? "listing_paused_for_licence" : "listing_restored_after_licence",
      targetEntityType: "user",
      targetEntityId: args.userId,
      timestamp: Date.now(),
    });
    return { success: true };
  },
});

export const setLicenceAutoPause = mutation({
  args: { on: v.boolean() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "licences:setLicenceAutoPause");
    await setOpsSetting(ctx, OPS_KEYS.licenceAutoPause, args.on, admin._id);
    await ctx.db.insert("systemLogs", {
      type: "admin_action",
      userId: admin._id,
      actorUserId: admin._id,
      action: args.on ? "licence_auto_pause_on" : "licence_auto_pause_off",
      targetEntityType: "opsSettings",
      targetEntityId: OPS_KEYS.licenceAutoPause,
      timestamp: Date.now(),
    });
    return { success: true };
  },
});

/**
 * Daily (after the physio's own expiry reminders): mark lapsed licences, pause listings if switched
 * on, and tell admins who has newly lapsed (owner, 8 Dec: admins must know whose licence expired,
 * paused or not). Each physio is in the alert once, on the day it lapses.
 */
export const sweepLapsedLicences = internalMutation({
  args: {},
  handler: async (ctx) => {
    const profiles = await ctx.db.query("physiotherapistProfiles").take(5000);
    let lapsed = 0;
    let paused = 0;
    const newNames: string[] = [];
    const soonNames: string[] = [];
    for (const profile of profiles) {
      const left = daysLeft(profile.licenseExpiryDate);
      if (left === null || left >= 0) {
        // A date fixed or renewed since: clear an old lapse
        if (left !== null && (profile.licenceLapsedAt || profile.listingPausedForLicence)) await liftLapse(ctx, profile);
        // Expiring within 30 days: warn admins once per expiry date, unless a renewal is waiting
        const date = profile.licenseExpiryDate?.slice(0, 10);
        if (left !== null && left <= 30 && date && profile.licenceSoonAlertedFor !== date && !(await pendingRenewal(ctx, profile.userId))) {
          const u = await ctx.db.get(profile.userId);
          if (u && u.role === "physiotherapist") {
            soonNames.push(`${`${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || "A physio"} (${date})`);
            await ctx.db.patch(profile._id, { licenceSoonAlertedFor: date });
          }
        }
        continue;
      }
      if (await pendingRenewal(ctx, profile.userId)) continue;
      if ((await ctx.db.get(profile.userId))?.isDemo) continue;
      lapsed++;
      const result = await pauseForLapse(ctx, profile, false);
      if (result.paused) paused++;
      const u = result.newlyLapsed ? await ctx.db.get(profile.userId) : null;
      if (u && u.role === "physiotherapist") {
        const name = `${u?.firstName ?? ""} ${u?.lastName ?? ""}`.trim() || "A physio";
        newNames.push(`${name} (expired ${profile.licenseExpiryDate?.slice(0, 10) ?? "?"}${result.paused ? ", listing paused" : ", still listed"})`);
      }
    }
    if (newNames.length > 0) {
      const n = newNames.length;
      await notifyAllAdmins(ctx, {
        title: `${n} physio licence${n === 1 ? "" : "s"} expired`,
        body: newNames.slice(0, 8).join("; ") + (n > 8 ? `; and ${n - 8} more` : "") + ". See Admin › Licences.",
        link: "/dashboard/admin/licences",
        priority: "high",
      });
    }
    if (soonNames.length > 0) {
      const n = soonNames.length;
      await notifyAllAdmins(ctx, {
        title: `${n} physio licence${n === 1 ? "" : "s"} expiring within 30 days`,
        body: soonNames.slice(0, 8).join("; ") + (n > 8 ? `; and ${n - 8} more` : "") + ". They've been reminded. See Admin › Licences.",
        link: "/dashboard/admin/licences",
        priority: "medium",
      });
    }
    return { lapsed, paused, newlyLapsed: newNames.length, expiringSoon: soonNames.length };
  },
});
