/**
 * Admin › Partners › HMO partners (Rehabify Care, build prompt P3): review HMO applications and
 * approve them into organisations with an invite for their primary contact.
 *
 * Every function is for admins with the HMO partners page: the "partnerships manager" role is an
 * admin whose Admin access includes that page. Each check is a literal requireAdmin(ctx, "careAdmin:x")
 * so scripts/admin-access/gen-function-pages.mjs can map it to the page. Approving is idempotent: an application
 * becomes at most one organisation. Invite tokens are made in actions (real randomness) and only
 * their hashes are stored. Every action is written to careAuditLogs; opening a document too.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { hashCareToken, logCareAudit, newCareToken } from "./helpers/careOrg";
import { requireAdmin } from "./helpers/partnerAccess";
import { allocateRehabifyId } from "./helpers/rehabifyIds";
import { privateFileUrl } from "./helpers/fileLinks";
import { publicAppUrl } from "./helpers/appUrl";

const DAY = 24 * 60 * 60 * 1000;
export const INVITE_TTL_MS = 7 * DAY;
export const DOCUMENT_LINK_TTL_MS = 5 * 60 * 1000;

/** The verification checklist on each application (P3). */
export const REVIEW_CHECKLIST = [
  { key: "nhia_checked", label: "NHIA licence checked on the regulator's register" },
  { key: "cac_checked", label: "CAC registration checked" },
  { key: "contact_verified", label: "Contact verified by call or email" },
  { key: "terms_agreed", label: "Commercial terms agreed" },
  { key: "dpa_sent", label: "Data processing agreement sent" },
] as const;
type ChecklistKey = (typeof REVIEW_CHECKLIST)[number]["key"];


const nameOf = (u: Doc<"users"> | null) => (u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Admin" : null);

async function getApplicationOrThrow(ctx: QueryCtx | MutationCtx, id: Id<"orgApplications">) {
  const app = await ctx.db.get(id);
  if (!app) throw new ConvexError("Application not found.");
  return app;
}

/** First action on a submitted application moves it into review. */
function reviewing(app: Doc<"orgApplications">): Doc<"orgApplications">["status"] {
  return app.status === "submitted" ? "in_review" : app.status;
}

function emptyReview(app: Doc<"orgApplications">) {
  return app.review ?? { checklist: [], notes: [] };
}

// ── Queries ─────────────────────────────────────────────────────────────────────────────────────

const statusV = v.union(
  v.literal("submitted"),
  v.literal("in_review"),
  v.literal("info_requested"),
  v.literal("approved"),
  v.literal("rejected")
);

/** The applications list: newest first, with filters and a simple page. */
export const listApplications = query({
  args: {
    status: v.optional(statusV),
    state: v.optional(v.string()),
    enroleeBand: v.optional(v.string()),
    search: v.optional(v.string()),
    page: v.optional(v.number()),
    pageSize: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "careAdmin:listApplications");
    const rows = args.status
      ? await ctx.db
          .query("orgApplications")
          .withIndex("by_status_created", (q) => q.eq("status", args.status!))
          .order("desc")
          .take(1000)
      : await ctx.db.query("orgApplications").order("desc").take(1000);

    const term = (args.search ?? "").trim().toLowerCase();
    const termKey = term.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const filtered = rows.filter((a) => {
      if (args.state && a.organisation.state !== args.state) return false;
      if (args.enroleeBand && a.organisation.enroleeBand !== args.enroleeBand) return false;
      if (!term) return true;
      return (
        a.organisation.name.toLowerCase().includes(term) ||
        a.appRef.toLowerCase().includes(term) ||
        (termKey.length >= 3 && (a.cacKey.includes(termKey) || a.nhiaKey.includes(termKey)))
      );
    });

    const counts: Record<string, number> = { submitted: 0, in_review: 0, info_requested: 0, approved: 0, rejected: 0 };
    if (!args.status) for (const a of rows) counts[a.status] = (counts[a.status] ?? 0) + 1;

    const pageSize = Math.min(Math.max(args.pageSize ?? 25, 5), 100);
    const page = Math.max(args.page ?? 0, 0);
    const pageRows = filtered.slice(page * pageSize, page * pageSize + pageSize);
    return {
      total: filtered.length,
      page,
      pageSize,
      counts: args.status ? null : counts,
      rows: pageRows.map((a) => ({
        id: a._id,
        appRef: a.appRef,
        status: a.status,
        name: a.organisation.name,
        state: a.organisation.state,
        enroleeBand: a.organisation.enroleeBand,
        createdAt: a.createdAt,
        assigned: !!a.review?.assignedTo,
        spamSuspected: !!a.spamSuspected,
      })),
    };
  },
});

/** One application, with its documents (no links), review trail, duplicates and invites. */
export const getApplication = query({
  args: { applicationId: v.id("orgApplications") },
  handler: async (ctx, { applicationId }) => {
    await requireAdmin(ctx, "careAdmin:getApplication");
    const app = await getApplicationOrThrow(ctx, applicationId);
    const review = emptyReview(app);

    const userIds = new Set<Id<"users">>();
    if (review.assignedTo) userIds.add(review.assignedTo);
    if (review.decidedBy) userIds.add(review.decidedBy);
    for (const n of review.notes) userIds.add(n.by);
    for (const c of review.checklist) if (c.by) userIds.add(c.by);
    const names = new Map<string, string | null>();
    for (const id of userIds) names.set(id, nameOf(await ctx.db.get(id)));

    // Other applications for the same organisation or contact
    const dupes = new Map<string, Doc<"orgApplications">>();
    for (const row of await ctx.db.query("orgApplications").withIndex("by_cac_key", (q) => q.eq("cacKey", app.cacKey)).collect()) dupes.set(row._id, row);
    for (const row of await ctx.db.query("orgApplications").withIndex("by_nhia_key", (q) => q.eq("nhiaKey", app.nhiaKey)).collect()) dupes.set(row._id, row);
    dupes.delete(app._id);

    const organisation = app.organisationId ? await ctx.db.get(app.organisationId) : null;
    const invites = organisation
      ? await ctx.db.query("orgInvites").withIndex("by_org", (q) => q.eq("orgId", organisation._id)).order("desc").collect()
      : [];

    return {
      id: app._id,
      appRef: app.appRef,
      status: app.status,
      spamSuspected: !!app.spamSuspected,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      organisation: app.organisation,
      contact: app.contact,
      documents: app.documents.map((d) => ({ kind: d.kind, storageId: d.storageId, filename: d.filename, mime: d.mime, size: d.size })),
      consent: { termsVersion: app.consent.termsVersion, privacyVersion: app.consent.privacyVersion, acceptedAt: app.consent.acceptedAt },
      checklist: REVIEW_CHECKLIST.map((item) => {
        const done = review.checklist.find((c) => c.key === item.key);
        return { key: item.key, label: item.label, done: !!done?.done, by: done?.by ? names.get(done.by) ?? null : null, at: done?.at ?? null };
      }),
      notes: review.notes.map((n) => ({ by: names.get(n.by) ?? "Admin", at: n.at, text: n.text })),
      assignedTo: review.assignedTo ?? null,
      assignedName: review.assignedTo ? names.get(review.assignedTo) ?? null : null,
      decidedBy: review.decidedBy ? names.get(review.decidedBy) ?? null : null,
      decidedAt: review.decidedAt ?? null,
      rejectionReason: review.rejectionReason ?? null,
      duplicates: [...dupes.values()].map((d) => ({ id: d._id, appRef: d.appRef, status: d.status, createdAt: d.createdAt, name: d.organisation.name })),
      org: organisation
        ? {
            id: organisation._id,
            orgNumber: organisation.orgNumber,
            status: organisation.status,
            commercial: organisation.commercial ?? null,
            careEnabled: organisation.careEnabled,
            dpaAccepted: !!organisation.dpaAcceptedAt,
            goLiveRequestedAt: organisation.goLiveRequestedAt ?? null,
            goLiveApprovedAt: organisation.goLiveApprovedAt ?? null,
            pathwaysEnabled: organisation.enabledPathwayIds.length,
            onboardingDone: (organisation.onboarding ?? []).filter((s) => s.status === "done").map((s) => s.step),
          }
        : null,
      invites: invites.map((i) => ({
        id: i._id,
        email: i.email,
        role: i.role,
        createdAt: i.createdAt,
        expiresAt: i.expiresAt,
        acceptedAt: i.acceptedAt ?? null,
        revokedAt: i.revokedAt ?? null,
      })),
    };
  },
});

/** Admins who can be assigned an application. */
export const listReviewers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "careAdmin:listReviewers");
    const admins = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "admin")).take(50);
    return admins.filter((a) => !a.adminSuspendedAt).map((a) => ({ id: a._id, name: nameOf(a) ?? "Admin" }));
  },
});

// ── Review actions ──────────────────────────────────────────────────────────────────────────────

/**
 * A link to one of the application's documents that works for five minutes. A mutation, so every
 * open is written to the audit log.
 */
export const openApplicationDocument = mutation({
  args: { applicationId: v.id("orgApplications"), storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:openApplicationDocument")).user;
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    const doc = app.documents.find((d) => d.storageId === args.storageId);
    if (!doc) throw new ConvexError("That document isn't part of this application.");
    const url = await privateFileUrl(ctx, doc.storageId, { name: doc.filename, ttlMs: DOCUMENT_LINK_TTL_MS });
    if (!url) throw new ConvexError("This file is no longer available.");
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "admin",
      action: "document_opened",
      entity: "orgApplication",
      entityId: app.appRef,
      metadata: { kind: doc.kind },
    });
    return url;
  },
});

export const setChecklistItem = mutation({
  args: {
    applicationId: v.id("orgApplications"),
    key: v.union(v.literal("nhia_checked"), v.literal("cac_checked"), v.literal("contact_verified"), v.literal("terms_agreed"), v.literal("dpa_sent")),
    done: v.boolean(),
  },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:setChecklistItem")).user;
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    const review = emptyReview(app);
    const now = Date.now();
    const checklist = review.checklist.filter((c) => c.key !== args.key);
    checklist.push({ key: args.key satisfies ChecklistKey, done: args.done, by: user._id, at: now });
    await ctx.db.patch(app._id, { review: { ...review, checklist }, status: reviewing(app), updatedAt: now });
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "admin",
      action: args.done ? "checklist_ticked" : "checklist_unticked",
      entity: "orgApplication",
      entityId: app.appRef,
      metadata: { key: args.key },
    }, now);
    return null;
  },
});

export const addNote = mutation({
  args: { applicationId: v.id("orgApplications"), text: v.string() },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:addNote")).user;
    const text = args.text.trim().slice(0, 2000);
    if (!text) throw new ConvexError("Write a note first.");
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    const review = emptyReview(app);
    const now = Date.now();
    await ctx.db.patch(app._id, { review: { ...review, notes: [...review.notes, { by: user._id, at: now, text }] }, status: reviewing(app), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", action: "note_added", entity: "orgApplication", entityId: app.appRef }, now);
    return null;
  },
});

export const assignApplication = mutation({
  args: { applicationId: v.id("orgApplications"), assigneeId: v.optional(v.id("users")) },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:assignApplication")).user;
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    if (args.assigneeId) {
      const assignee = await ctx.db.get(args.assigneeId);
      if (!assignee || assignee.role !== "admin") throw new ConvexError("Applications can only be assigned to Rehabify admins.");
    }
    const review = emptyReview(app);
    const now = Date.now();
    await ctx.db.patch(app._id, { review: { ...review, assignedTo: args.assigneeId }, status: reviewing(app), updatedAt: now });
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "admin",
      action: "application_assigned",
      entity: "orgApplication",
      entityId: app.appRef,
      metadata: { assigneeId: args.assigneeId ?? null },
    }, now);
    return null;
  },
});

// Plain references: the generated api/internal types are at TypeScript's depth limit (TS2589)
const sendInfoRequestRef = makeFunctionReference<"action", { to: string; firstName: string; appRef: string; message: string }, null>(
  "actions/emails/sendCareEmails:sendApplicationInfoRequest"
);
const sendRejectionRef = makeFunctionReference<"action", { to: string; firstName: string; appRef: string; reason: string }, null>(
  "actions/emails/sendCareEmails:sendApplicationRejected"
);
const sendInviteRef = makeFunctionReference<
  "action",
  { to: string; firstName: string; orgName: string; inviteUrl: string; expiresAt: number },
  null
>("actions/emails/sendCareEmails:sendHmoInvite");

export const requestInformation = mutation({
  args: { applicationId: v.id("orgApplications"), message: v.string() },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:requestInformation")).user;
    const message = args.message.trim().slice(0, 2000);
    if (!message) throw new ConvexError("Say what you need from the applicant.");
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    if (app.status === "approved" || app.status === "rejected") throw new ConvexError("This application has already been decided.");
    const review = emptyReview(app);
    const now = Date.now();
    await ctx.db.patch(app._id, {
      status: "info_requested",
      review: { ...review, notes: [...review.notes, { by: user._id, at: now, text: `Asked the applicant: ${message}` }] },
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", action: "info_requested", entity: "orgApplication", entityId: app.appRef }, now);
    await ctx.scheduler.runAfter(0, sendInfoRequestRef, { to: app.contact.email, firstName: app.contact.firstName, appRef: app.appRef, message });
    return null;
  },
});

export const rejectApplication = mutation({
  args: { applicationId: v.id("orgApplications"), reason: v.string() },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:rejectApplication")).user;
    const reason = args.reason.trim().slice(0, 2000);
    if (!reason) throw new ConvexError("Give a reason for rejecting this application.");
    const app = await getApplicationOrThrow(ctx, args.applicationId);
    if (app.status === "approved") throw new ConvexError("This application is already approved.");
    if (app.status === "rejected") return null;
    const review = emptyReview(app);
    const now = Date.now();
    await ctx.db.patch(app._id, {
      status: "rejected",
      review: { ...review, decidedBy: user._id, decidedAt: now, rejectionReason: reason },
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", action: "application_rejected", entity: "orgApplication", entityId: app.appRef }, now);
    await ctx.scheduler.runAfter(0, sendRejectionRef, { to: app.contact.email, firstName: app.contact.firstName, appRef: app.appRef, reason });
    return null;
  },
});

// ── Approve and invite ──────────────────────────────────────────────────────────────────────────

const commercialV = v.object({
  pricingModel: v.string(),
  pilotMemberCap: v.optional(v.number()),
  startDate: v.optional(v.string()),
  endDate: v.optional(v.string()),
  notes: v.optional(v.string()),
});

type ApproveResult =
  | { outcome: "approved"; orgNumber: string; inviteSentTo: string; inviteExpiresAt: number; firstName: string; orgName: string }
  | { outcome: "already_approved"; orgNumber: string };

const approveInternalRef = makeFunctionReference<
  "mutation",
  { applicationId: Id<"orgApplications">; commercial: { pricingModel: string; pilotMemberCap?: number; startDate?: string; endDate?: string; notes?: string }; tokenHash: string },
  ApproveResult
>("careAdmin:approveApplicationInternal");

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Approves an application: creates the organisation (RH-O, status prospect) with the agreed
 * commercial terms, and invites the primary contact as hmo_admin (link valid 7 days). Safe to call
 * twice: the second call changes nothing.
 */
export const approveApplication = action({
  args: { applicationId: v.id("orgApplications"), commercial: commercialV },
  handler: async (ctx, args): Promise<{ outcome: ApproveResult["outcome"]; orgNumber: string }> => {
    const token = newCareToken();
    const result = await ctx.runMutation(approveInternalRef, {
      applicationId: args.applicationId,
      commercial: args.commercial,
      tokenHash: await hashCareToken(token),
    });
    if (result.outcome === "approved") {
      await ctx.runAction(sendInviteRef, {
        to: result.inviteSentTo,
        firstName: result.firstName,
        orgName: result.orgName,
        inviteUrl: `${publicAppUrl()}/hmo/accept-invite?token=${token}`,
        expiresAt: result.inviteExpiresAt,
      });
    }
    return { outcome: result.outcome, orgNumber: result.orgNumber };
  },
});

export const approveApplicationInternal = internalMutation({
  args: { applicationId: v.id("orgApplications"), commercial: commercialV, tokenHash: v.string() },
  handler: async (ctx, args): Promise<ApproveResult> => {
    // Runs with the caller's sign-in (actions pass it on), so the admin check is the action's
    const user = (await requireAdmin(ctx, "careAdmin:approveApplication")).user;
    const app = await getApplicationOrThrow(ctx, args.applicationId);

    if (app.status === "approved" && app.organisationId) {
      const org = await ctx.db.get(app.organisationId);
      return { outcome: "already_approved", orgNumber: org?.orgNumber ?? "" };
    }
    if (app.status === "rejected") throw new ConvexError("This application was rejected. Ask the HMO to apply again.");

    const c = args.commercial;
    const pricingModel = c.pricingModel.trim().slice(0, 200);
    if (!pricingModel) throw new ConvexError("Enter the pricing model agreed with the HMO.");
    if (c.pilotMemberCap !== undefined && (!Number.isInteger(c.pilotMemberCap) || c.pilotMemberCap < 1 || c.pilotMemberCap > 1_000_000)) {
      throw new ConvexError("The pilot member cap must be a whole number above zero.");
    }
    if ((c.startDate && !DATE.test(c.startDate)) || (c.endDate && !DATE.test(c.endDate))) throw new ConvexError("Use dates like 2027-01-31.");
    if (c.startDate && c.endDate && c.endDate < c.startDate) throw new ConvexError("The pilot can't end before it starts.");

    const existing = await ctx.db.query("organisations").withIndex("by_cac", (q) => q.eq("cacNo", app.organisation.cacNo)).first();
    if (existing) throw new ConvexError(`An organisation with this CAC number already exists (${existing.orgNumber}).`);

    const now = Date.now();
    const orgNumber = await allocateRehabifyId(ctx, "organisation");
    const orgId = await ctx.db.insert("organisations", {
      orgNumber,
      type: "hmo",
      name: app.organisation.name,
      nhiaLicenceNo: app.organisation.nhiaLicenceNo,
      cacNo: app.organisation.cacNo,
      enroleeBand: app.organisation.enroleeBand,
      yearsBand: app.organisation.yearsBand,
      address: app.organisation.address,
      state: app.organisation.state,
      website: app.organisation.website,
      status: "prospect",
      careEnabled: false,
      enabledPathwayIds: [],
      memberContact: app.contact.whatsappE164 ? { whatsapp: app.contact.whatsappE164 } : undefined,
      commercial: {
        pricingModel,
        pilotMemberCap: c.pilotMemberCap,
        startDate: c.startDate,
        endDate: c.endDate,
        notes: c.notes?.trim().slice(0, 1000) || undefined,
      },
      createdFromApplicationId: app._id,
      createdAt: now,
      updatedAt: now,
    });

    const email = app.contact.email.trim().toLowerCase();
    const expiresAt = now + INVITE_TTL_MS;
    const inviteId = await ctx.db.insert("orgInvites", {
      orgId,
      email,
      role: "hmo_admin",
      tokenHash: args.tokenHash,
      expiresAt,
      invitedBy: user._id,
      createdAt: now,
    });

    const review = emptyReview(app);
    await ctx.db.patch(app._id, {
      status: "approved",
      organisationId: orgId,
      review: { ...review, decidedBy: user._id, decidedAt: now },
      updatedAt: now,
    });

    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", orgId, action: "application_approved", entity: "orgApplication", entityId: app.appRef }, now);
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "admin",
      orgId,
      action: "organisation_created",
      entity: "organisation",
      entityId: orgNumber,
      metadata: { pricingModel, pilotMemberCap: c.pilotMemberCap ?? null },
    }, now);
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", orgId, action: "invite_created", entity: "orgInvite", entityId: inviteId, metadata: { role: "hmo_admin" } }, now);

    return { outcome: "approved", orgNumber, inviteSentTo: email, inviteExpiresAt: expiresAt, firstName: app.contact.firstName, orgName: app.organisation.name };
  },
});

const rotateInviteRef = makeFunctionReference<
  "mutation",
  { inviteId: Id<"orgInvites">; tokenHash: string },
  { email: string; orgName: string; firstName: string; expiresAt: number }
>("careAdmin:resendInviteInternal");

/** A fresh link for an invite (the old one stops working), sent again. */
export const resendInvite = action({
  args: { inviteId: v.id("orgInvites") },
  handler: async (ctx, args): Promise<null> => {
    const token = newCareToken();
    const res = await ctx.runMutation(rotateInviteRef, { inviteId: args.inviteId, tokenHash: await hashCareToken(token) });
    await ctx.runAction(sendInviteRef, {
      to: res.email,
      firstName: res.firstName,
      orgName: res.orgName,
      inviteUrl: `${publicAppUrl()}/hmo/accept-invite?token=${token}`,
      expiresAt: res.expiresAt,
    });
    return null;
  },
});

export const resendInviteInternal = internalMutation({
  args: { inviteId: v.id("orgInvites"), tokenHash: v.string() },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:resendInvite")).user;
    const invite = await ctx.db.get(args.inviteId);
    if (!invite) throw new ConvexError("Invite not found.");
    if (invite.acceptedAt) throw new ConvexError("This invite has already been accepted.");
    const org = await ctx.db.get(invite.orgId);
    if (!org) throw new ConvexError("Organisation not found.");
    const app = org.createdFromApplicationId ? await ctx.db.get(org.createdFromApplicationId) : null;
    const now = Date.now();
    const expiresAt = now + INVITE_TTL_MS;
    await ctx.db.patch(invite._id, { tokenHash: args.tokenHash, expiresAt, revokedAt: undefined, revokedBy: undefined });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", orgId: org._id, action: "invite_resent", entity: "orgInvite", entityId: invite._id }, now);
    return { email: invite.email, orgName: org.name, firstName: app?.contact.firstName ?? "there", expiresAt };
  },
});

export const revokeInvite = mutation({
  args: { inviteId: v.id("orgInvites") },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:revokeInvite")).user;
    const invite = await ctx.db.get(args.inviteId);
    if (!invite) throw new ConvexError("Invite not found.");
    if (invite.acceptedAt) throw new ConvexError("This invite has already been accepted.");
    if (invite.revokedAt) return null;
    const now = Date.now();
    await ctx.db.patch(invite._id, { revokedAt: now, revokedBy: user._id });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", orgId: invite.orgId, action: "invite_revoked", entity: "orgInvite", entityId: invite._id }, now);
    return null;
  },
});

// ── Go-live and kill switch (P4) ────────────────────────────────────────────────────────────────

/**
 * Switches an organisation's member links on: only Rehabify admins can, after the HMO asked
 * (careHmo.requestGoLive). Sets status active_pilot and careEnabled.
 */
export const approveGoLive = mutation({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const user = (await requireAdmin(ctx, "careAdmin:approveGoLive")).user;
    const org = await ctx.db.get(orgId);
    if (!org) throw new ConvexError("Organisation not found.");
    if (!org.goLiveRequestedAt) throw new ConvexError("The HMO hasn't asked to go live yet.");
    if (!org.dpaAcceptedAt) throw new ConvexError("The HMO hasn't accepted the data processing agreement.");
    if (org.enabledPathwayIds.length === 0) throw new ConvexError("The HMO has no published pathway switched on.");
    if (org.goLiveApprovedAt && org.careEnabled) return null;
    const now = Date.now();
    await ctx.db.patch(org._id, {
      goLiveApprovedAt: org.goLiveApprovedAt ?? now,
      goLiveApprovedBy: org.goLiveApprovedBy ?? user._id,
      careEnabled: true,
      status: org.status === "prospect" ? "active_pilot" : org.status,
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "admin", orgId: org._id, action: "go_live_approved", entity: "organisation", entityId: org.orgNumber }, now);
    return null;
  },
});

/** The organisation's own kill switch: off shows its members an "opening soon" page. */
export const setOrgCareEnabled = mutation({
  args: { orgId: v.id("organisations"), enabled: v.boolean(), suspend: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const user = (await requireAdmin(ctx, "careAdmin:setOrgCareEnabled")).user;
    const org = await ctx.db.get(args.orgId);
    if (!org) throw new ConvexError("Organisation not found.");
    if (args.enabled && !org.goLiveApprovedAt) throw new ConvexError("Approve go-live first.");
    const now = Date.now();
    await ctx.db.patch(org._id, {
      careEnabled: args.enabled,
      status: args.suspend ? "suspended" : args.enabled && org.status === "suspended" ? "active_pilot" : org.status,
      updatedAt: now,
    });
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "admin",
      orgId: org._id,
      action: args.enabled ? "org_care_enabled" : args.suspend ? "org_suspended" : "org_care_disabled",
      entity: "organisation",
      entityId: org.orgNumber,
    }, now);
    return null;
  },
});
