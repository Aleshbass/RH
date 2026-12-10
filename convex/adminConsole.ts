/**
 * Small queries that power the admin console chrome (sidebar badges, command palette).
 * Everything here is admin-only and reads through indexes with hard caps, so the
 * sidebar stays cheap no matter how big the tables grow.
 */
import { openCareSignalCount } from "./careQueue";
import { v } from "convex/values";
import { query } from "./_generated/server";
import { ensureUserRole } from "./auth";
import { partnerApprovalStatus } from "./helpers/partnerShared";
import { findUserByRehabifyId } from "./helpers/rehabifyIds";
import { matchesRehabifyId, parseRehabifyId } from "./helpers/rehabifyIdFormat";
import type { Doc } from "./_generated/dataModel";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";

const BADGE_CAP = 100;

export const getNavBadges = query({
  args: {},
  handler: async (ctx) => {
    // The sidebar stays mounted for a moment while an admin signs out: no badges, not an error
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    await ensureUserRole(ctx, ["admin"], "adminConsole:getNavBadges");

    const [approvals, pendingReports, reviewingReports, pendingBookings, partners, newAccess, reviewingAccess, countersign, refunds, newInquiries] = await Promise.all([
      ctx.db
        .query("accountApprovalStatus")
        .withIndex("by_status", (q) => q.eq("status", "pending_review"))
        .take(BADGE_CAP),
      ctx.db
        .query("physiotherapistReports")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .take(BADGE_CAP),
      ctx.db
        .query("physiotherapistReports")
        .withIndex("by_status", (q) => q.eq("status", "under_review"))
        .take(BADGE_CAP),
      ctx.db
        .query("marketplaceBookings")
        .withIndex("by_payment_status", (q) => q.eq("paymentStatus", "pending"))
        .order("desc")
        .take(BADGE_CAP * 2),
      // Partners is a small, admin-curated table
      ctx.db.query("partners").take(500),
      // Rehabify Access applications waiting for a decision
      ctx.db
        .query("assistedCareApplications")
        .withIndex("by_status", (q) => q.eq("status", "submitted"))
        .take(BADGE_CAP),
      ctx.db
        .query("assistedCareApplications")
        .withIndex("by_status", (q) => q.eq("status", "under_review"))
        .take(BADGE_CAP),
      // Agreements signed by a physio or clinic, waiting for Rehabify's countersignature
      ctx.db
        .query("agreementSignatures")
        .withIndex("by_status", (q) => q.eq("status", "awaiting_countersign"))
        .take(BADGE_CAP),
      // Refunds waiting for an admin's decision
      ctx.db
        .query("refundRequests")
        .withIndex("by_status", (q) => q.eq("status", "pending"))
        .take(BADGE_CAP),
      // Demo requests and partnership inquiries nobody has contacted yet
      ctx.db
        .query("partnershipInquiries")
        .withIndex("by_status", (q) => q.eq("status", "new"))
        .take(BADGE_CAP),
    ]);

    const bankTransfers = pendingBookings.filter(
      (b) => b.physiotherapistId && b.bookingStatus !== "cancelled"
    ).length;

    return {
      approvals: approvals.length,
      openReports: pendingReports.length + reviewingReports.length,
      bankTransfers: Math.min(bankTransfers, BADGE_CAP),
      partnerApplications: partners.filter((p) => partnerApprovalStatus(p) === "pending").length,
      accessApplications: Math.min(newAccess.length + reviewingAccess.length, BADGE_CAP),
      agreements: countersign.length,
      refunds: refunds.length,
      inquiries: newInquiries.length,
      careQueue: await openCareSignalCount(ctx, BADGE_CAP),
      // Home-visit safety alerts nobody has closed (homeVisitSafety.ts)
      safety: (await ctx.db.query("safetyAlerts").withIndex("by_status", (q) => q.eq("status", "open")).take(BADGE_CAP)).length,
      cap: BADGE_CAP,
    };
  },
});

/** Quick people search for the command palette. Matches name, email or Rehabify ID. */
export const searchPeople = query({
  args: { term: v.string() },
  handler: async (ctx, args) => {
    await ensureUserRole(ctx, ["admin"], "adminConsole:searchPeople");
    const term = args.term.trim().toLowerCase();
    if (term.length < 2) return [];

    const results: { _id: string; name: string; email: string; role: string; imageUrl?: string; rehabifyId?: string }[] = [];
    const seen = new Set<string>();
    // A clinic's own patients show by their ID only, and only their ID finds them
    // (helpers/clinicPatientPrivacy.ts)
    const privacy = adminPatientPrivacy(ctx);
    const matches = (u: Doc<"users">) => {
      const name = `${u.firstName ?? ""} ${u.lastName ?? ""}`.toLowerCase();
      return (
        name.includes(term) ||
        (u.email ?? "").toLowerCase().includes(term) ||
        matchesRehabifyId(u.patientNumber, term) ||
        matchesRehabifyId(u.staffNumber, term)
      );
    };
    const push = async (raw: Doc<"users">, checked = true) => {
      if (seen.has(raw._id) || results.length >= 8) return;
      const u = await privacy.user(raw);
      if (checked && !matches(u)) return;
      seen.add(u._id);
      results.push({
        _id: u._id,
        name: [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || "Unnamed",
        email: u.email ?? "",
        role: u.role ?? "user",
        imageUrl: u.imageUrl,
        rehabifyId: u.patientNumber ?? u.staffNumber,
      });
    };

    const rehabifyId = parseRehabifyId(term);
    if (rehabifyId) {
      const user = await findUserByRehabifyId(ctx, rehabifyId);
      if (user) await push(user, false);
      return results;
    }

    if (term.includes("@")) {
      const exact = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", args.term.trim()))
        .take(1);
      for (const u of exact) await push(u);
    }

    // Bounded scan of the most recent accounts. Good enough for a jump-to search.
    const recent = await ctx.db.query("users").order("desc").take(2000);
    for (const u of recent) {
      // Matched first on the stored details (cheap), then on what the admin may see
      if (matches(u)) await push(u);
      if (results.length >= 8) break;
    }
    return results;
  },
});
