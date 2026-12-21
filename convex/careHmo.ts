/**
 * The HMO partner portal (/hmo/*, Rehabify Care build prompt P4): accepting an invite, the partner
 * terms and data processing agreement, onboarding, team, provider network, member roster, member
 * links and settings.
 *
 * Roles: hmo_viewer reads; hmo_staff also manages roster, providers and links; hmo_admin also
 * manages the team, agreements, profile, pathways and go-live. Every change to the organisation or
 * its members needs two-step sign-in (requireOrgWriter). HMO staff see member IDs and Rehabify IDs,
 * never phone numbers, names, answers or notes. Tokens are made in actions; only hashes are stored.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthenticatedUser } from "./auth";
import {
  getCareFlags,
  hashCareToken,
  logCareAudit,
  newCareToken,
  orgRoleAtLeast,
  requireOrgAccess,
  requireOrgWriter,
  type OrgRole,
} from "./helpers/careOrg";
import { hasTwoFactor } from "./helpers/adminTwoFactor";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { publicAppUrl } from "./helpers/appUrl";
import { HMO_DPA_VERSION, HMO_TERMS_VERSION } from "../lib/care/legalVersions";
import { normalizeNigerianPhone, NIGERIAN_STATES } from "../lib/care/hmoApplication";
import { checkRosterRow, ROSTER_BATCH_SIZE } from "../lib/care/roster";

const DAY = 24 * 60 * 60 * 1000;
const INVITE_TTL_MS = 7 * DAY;
export const ROSTER_ATTESTATION_VERSION = "roster-attestation-v1";
export const MAX_PROVIDERS = 2000;
const MEMBER_SCAN = 8000;

export const ONBOARDING_STEPS = [
  { step: "profile", label: "Confirm your profile and branding" },
  { step: "team", label: "Add your team" },
  { step: "providers", label: "Upload your provider network" },
  { step: "roster", label: "Import your member list (optional for pilots)" },
  { step: "pathways", label: "Choose your care pathways" },
  { step: "demo", label: "Try the member journey" },
  { step: "go_live", label: "Ask Rehabify to go live" },
] as const;
type Step = (typeof ONBOARDING_STEPS)[number]["step"];

const orgRoleV = v.union(v.literal("hmo_admin"), v.literal("hmo_staff"), v.literal("hmo_viewer"));

function markStep(org: Doc<"organisations">, step: Step, by: Id<"users">, now: number) {
  const list = (org.onboarding ?? []).filter((s) => s.step !== step);
  list.push({ step, status: "done", by, at: now });
  return list;
}

const stepDone = (org: Doc<"organisations">, step: Step) => (org.onboarding ?? []).some((s) => s.step === step && s.status === "done");

/** "a•••@alphahmo.ng" */
function maskEmail(email: string) {
  const [user, domain] = email.split("@");
  return `${user.slice(0, 1)}•••@${domain ?? ""}`;
}

const linkUrl = (token: string) => `${publicAppUrl()}/care/${token}`;

// ── Invites ─────────────────────────────────────────────────────────────────────────────────────

type InviteState = "ok" | "invalid" | "expired" | "revoked" | "accepted";

async function inviteByToken(ctx: QueryCtx | MutationCtx, token: string) {
  if (!/^[A-Za-z0-9]{20,128}$/.test(token)) return null;
  const tokenHash = await hashCareToken(token);
  return await ctx.db.query("orgInvites").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
}

function inviteState(invite: Doc<"orgInvites"> | null, now: number): InviteState {
  if (!invite) return "invalid";
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt <= now) return "expired";
  return "ok";
}

/** What the accept-invite page shows. Works signed out (the token is the proof). */
export const inviteStatus = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const invite = await inviteByToken(ctx, token);
    const state = inviteState(invite, Date.now());
    if (!invite || state === "invalid") return { state: "invalid" as const };
    const org = await ctx.db.get(invite.orgId);
    const identity = await ctx.auth.getUserIdentity();
    const email = typeof identity?.email === "string" ? identity.email.toLowerCase() : null;
    return {
      state,
      orgName: org?.name ?? "your organisation",
      role: invite.role,
      emailHint: maskEmail(invite.email),
      signedIn: !!identity,
      emailMatches: email === invite.email,
    };
  },
});

/**
 * Accepts an invite for the signed-in person. Single use. Their verified sign-in email must be the
 * address the invite went to, so a forwarded link can't be used by someone else.
 */
export const acceptInvite = mutation({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    const user = await getAuthenticatedUser(ctx);
    const identity = await ctx.auth.getUserIdentity();
    const invite = await inviteByToken(ctx, token);
    const now = Date.now();
    const state = inviteState(invite, now);
    if (!invite || state === "invalid") throw new ConvexError("This invitation link isn't valid.");
    if (state === "accepted") throw new ConvexError("This invitation has already been used. Sign in to open your portal.");
    if (state === "revoked") throw new ConvexError("This invitation was cancelled. Ask Rehabify or your organisation's admin for a new one.");
    if (state === "expired") throw new ConvexError("This invitation has expired. Ask for a new one.");
    const email = identity?.emailVerified && typeof identity.email === "string" ? identity.email.toLowerCase() : null;
    if (email !== invite.email) {
      throw new ConvexError(`Sign in with the email address the invitation was sent to (${maskEmail(invite.email)}).`);
    }

    const existing = await ctx.db
      .query("orgMemberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", invite.orgId).eq("userId", user._id))
      .first();
    if (existing) {
      const role: OrgRole = existing.status === "active" && orgRoleAtLeast(existing.role, invite.role) ? existing.role : invite.role;
      await ctx.db.patch(existing._id, { role, status: "active", removedAt: undefined, removedBy: undefined });
    } else {
      await ctx.db.insert("orgMemberships", {
        orgId: invite.orgId,
        userId: user._id,
        role: invite.role,
        status: "active",
        invitedBy: invite.invitedBy,
        createdAt: now,
      });
    }
    await ctx.db.patch(invite._id, { acceptedAt: now, acceptedBy: user._id });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: invite.orgId, action: "invite_accepted", entity: "orgInvite", entityId: invite._id, metadata: { role: invite.role } }, now);
    return { orgId: invite.orgId };
  },
});

// ── Portal home ─────────────────────────────────────────────────────────────────────────────────

/** Everything the portal shell and Overview need for one organisation. */
export const portalHome = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const { user, org, membership } = await requireOrgAccess(ctx, orgId);
    const flags = await getCareFlags(ctx, org);
    const shared = await ctx.db.query("accessLinks").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(2000);
    const totals = { opened: 0, verified: 0, started: 0, completed: 0 };
    for (const l of shared) {
      totals.opened += l.openCount;
      totals.verified += l.verifiedCount;
      totals.started += l.startedCount;
      totals.completed += l.completedCount;
    }
    let logoUrl: string | null = null;
    if (org.branding?.logoStorageId) logoUrl = await ctx.storage.getUrl(org.branding.logoStorageId);
    return {
      orgId: org._id,
      orgNumber: org.orgNumber,
      name: org.name,
      status: org.status,
      myRole: membership.role,
      myTwoFactor: (user.isDemo === true && org.isDemo === true) || (await hasTwoFactor(ctx, user._id)),
      careEnabled: org.careEnabled,
      orgOpen: flags.orgOpen,
      careDisabled: flags.careDisabled,
      dpaAccepted: org.dpaVersion === HMO_DPA_VERSION,
      dpaVersion: org.dpaVersion ?? null,
      goLiveRequestedAt: org.goLiveRequestedAt ?? null,
      goLiveApprovedAt: org.goLiveApprovedAt ?? null,
      branding: { primaryColor: org.branding?.primaryColor ?? null, logoUrl },
      emergencyNumber: org.emergencyNumber ?? null,
      memberContact: org.memberContact ?? null,
      escalationContact: org.escalationContact ?? null,
      pilot: {
        cap: org.commercial?.pilotMemberCap ?? null,
        seatsAllocated: org.linkSeats ?? 0,
        startDate: org.commercial?.startDate ?? null,
        endDate: org.commercial?.endDate ?? null,
      },
      rosterCount: org.rosterCount ?? 0,
      linkTotals: totals,
      onboarding: ONBOARDING_STEPS.map((s) => ({ ...s, done: stepDone(org, s.step) })),
    };
  },
});

// ── Agreements ──────────────────────────────────────────────────────────────────────────────────

/** The partner terms and data processing agreement, accepted by an admin for the organisation. */
export const acceptAgreements = mutation({
  args: { orgId: v.id("organisations"), termsVersion: v.string(), dpaVersion: v.string() },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    if (args.termsVersion !== HMO_TERMS_VERSION || args.dpaVersion !== HMO_DPA_VERSION) {
      throw new ConvexError("These terms have just been updated. Refresh the page and read the new version.");
    }
    const now = Date.now();
    await ctx.db.insert("careConsents", { type: "terms", version: HMO_TERMS_VERSION, orgId: org._id, grantedBy: user._id, grantedAt: now });
    await ctx.db.insert("careConsents", { type: "dpa", version: HMO_DPA_VERSION, orgId: org._id, grantedBy: user._id, grantedAt: now });
    await ctx.db.patch(org._id, { dpaVersion: HMO_DPA_VERSION, dpaAcceptedAt: now, dpaAcceptedBy: user._id, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "agreements_accepted", entity: "organisation", entityId: org.orgNumber, metadata: { termsVersion: HMO_TERMS_VERSION, dpaVersion: HMO_DPA_VERSION } }, now);
    return null;
  },
});

// ── Profile and settings ────────────────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-fA-F]{6}$/;

export const updateProfile = mutation({
  args: {
    orgId: v.id("organisations"),
    primaryColor: v.optional(v.string()),
    logoStorageId: v.optional(v.id("_storage")),
    removeLogo: v.optional(v.boolean()),
    emergencyNumber: v.optional(v.string()),
    memberWhatsapp: v.optional(v.string()),
    memberPhone: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    if (args.primaryColor && !HEX.test(args.primaryColor)) throw new ConvexError("Choose a colour like #0B6E4F.");
    const phone = (raw: string | undefined, label: string) => {
      if (!raw?.trim()) return undefined;
      const e164 = normalizeNigerianPhone(raw);
      if (!e164) throw new ConvexError(`${label} must be a Nigerian number, e.g. 0803 123 4567.`);
      return e164;
    };
    let logoStorageId = args.removeLogo ? undefined : org.branding?.logoStorageId;
    if (args.logoStorageId) {
      const meta = await ctx.db.system.get(args.logoStorageId);
      const type = meta?.contentType ?? "";
      if (!meta || !type.startsWith("image/") || type === "image/svg+xml" || meta.size > 1024 * 1024) {
        throw new ConvexError("Use a PNG or JPG logo, 1 MB or smaller.");
      }
      logoStorageId = args.logoStorageId;
    }
    // The HMO's own emergency line is shown beside Rehabify's, never instead of it
    const emergencyNumber = args.emergencyNumber?.trim() ? args.emergencyNumber.trim().replace(/[^\d+ ]/g, "").slice(0, 20) : undefined;
    const now = Date.now();
    await ctx.db.patch(org._id, {
      branding: { logoStorageId, primaryColor: args.primaryColor || undefined },
      emergencyNumber,
      memberContact: { whatsapp: phone(args.memberWhatsapp, "WhatsApp number"), phone: phone(args.memberPhone, "Phone number") },
      onboarding: markStep(org, "profile", user._id, now),
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "profile_updated", entity: "organisation", entityId: org.orgNumber }, now);
    return null;
  },
});

export const updateEscalationContact = mutation({
  args: { orgId: v.id("organisations"), name: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    const phone = args.phone?.trim() ? normalizeNigerianPhone(args.phone) : undefined;
    if (args.phone?.trim() && !phone) throw new ConvexError("Use a Nigerian phone number.");
    const email = args.email?.trim().toLowerCase() || undefined;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError("Enter a valid email address.");
    const now = Date.now();
    await ctx.db.patch(org._id, { escalationContact: { name: args.name?.trim().slice(0, 120) || undefined, phone: phone ?? undefined, email }, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "escalation_contact_updated", entity: "organisation", entityId: org.orgNumber }, now);
    return null;
  },
});

/** A data export or deletion request: a task for Rehabify admins (they answer within NDPA timelines). */
export const requestDataAction = mutation({
  args: { orgId: v.id("organisations"), kind: v.union(v.literal("export"), v.literal("deletion")), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    const now = Date.now();
    await logCareAudit(ctx, {
      actorUserId: user._id,
      actorKind: "hmo",
      orgId: org._id,
      action: args.kind === "export" ? "data_export_requested" : "data_deletion_requested",
      entity: "organisation",
      entityId: org.orgNumber,
      metadata: { detail: args.note?.slice(0, 500) },
    }, now);
    await notifyAllAdmins(ctx, {
      title: args.kind === "export" ? "HMO data export request" : "HMO data deletion request",
      body: `${org.name} (${org.orgNumber}) asked for ${args.kind === "export" ? "an export" : "deletion"} of its Rehabify Care data.`,
      link: "/dashboard/admin/hmo-partners",
      priority: "high",
    });
    return null;
  },
});

// ── Team ────────────────────────────────────────────────────────────────────────────────────────

export const listTeam = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const memberships = await ctx.db.query("orgMemberships").withIndex("by_org", (q) => q.eq("orgId", orgId)).collect();
    const members = [];
    for (const m of memberships) {
      if (m.status !== "active") continue;
      const u = await ctx.db.get(m.userId);
      members.push({
        userId: m.userId,
        name: u ? `${u.firstName ?? ""} ${u.lastName ?? ""}`.trim() || u.email || "Team member" : "Team member",
        email: u?.email ?? null,
        role: m.role,
        twoFactor: await hasTwoFactor(ctx, m.userId),
      });
    }
    const now = Date.now();
    const invites = (await ctx.db.query("orgInvites").withIndex("by_org", (q) => q.eq("orgId", orgId)).order("desc").take(100))
      .filter((i) => !i.acceptedAt && !i.revokedAt && i.expiresAt > now)
      .map((i) => ({ id: i._id, email: i.email, role: i.role, expiresAt: i.expiresAt }));
    return { members, invites };
  },
});

const createTeamInviteRef = makeFunctionReference<
  "mutation",
  { orgId: Id<"organisations">; email: string; role: OrgRole; tokenHash: string },
  { orgName: string; inviterName: string; expiresAt: number }
>("careHmo:createTeamInviteInternal");
const sendTeamInviteRef = makeFunctionReference<
  "action",
  { to: string; orgName: string; inviterName: string; role: string; inviteUrl: string; expiresAt: number },
  null
>("actions/emails/sendCareEmails:sendHmoTeamInvite");

/** Invites a colleague (staff or viewer; admins can invite admins too). The link works for 7 days. */
export const inviteTeamMember = action({
  args: { orgId: v.id("organisations"), email: v.string(), role: orgRoleV },
  handler: async (ctx, args): Promise<null> => {
    const email = args.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError("Enter a valid email address.");
    const token = newCareToken();
    const res = await ctx.runMutation(createTeamInviteRef, { orgId: args.orgId, email, role: args.role, tokenHash: await hashCareToken(token) });
    await ctx.runAction(sendTeamInviteRef, {
      to: email,
      orgName: res.orgName,
      inviterName: res.inviterName,
      role: args.role,
      inviteUrl: `${publicAppUrl()}/hmo/accept-invite?token=${token}`,
      expiresAt: res.expiresAt,
    });
    return null;
  },
});

export const createTeamInviteInternal = internalMutation({
  args: { orgId: v.id("organisations"), email: v.string(), role: orgRoleV, tokenHash: v.string() },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    const now = Date.now();
    await ctx.db.insert("orgInvites", { orgId: org._id, email: args.email, role: args.role, tokenHash: args.tokenHash, expiresAt: now + INVITE_TTL_MS, invitedBy: user._id, createdAt: now });
    await ctx.db.patch(org._id, { onboarding: markStep(org, "team", user._id, now), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "team_invited", entity: "orgInvite", metadata: { role: args.role } }, now);
    const inviterName = `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "A colleague";
    return { orgName: org.name, inviterName, expiresAt: now + INVITE_TTL_MS };
  },
});

export const revokeTeamInvite = mutation({
  args: { orgId: v.id("organisations"), inviteId: v.id("orgInvites") },
  handler: async (ctx, args) => {
    const { user } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    const invite = await ctx.db.get(args.inviteId);
    if (!invite || invite.orgId !== args.orgId) throw new ConvexError("Invite not found.");
    if (invite.acceptedAt || invite.revokedAt) return null;
    await ctx.db.patch(invite._id, { revokedAt: Date.now(), revokedBy: user._id });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: args.orgId, action: "team_invite_revoked", entity: "orgInvite", entityId: invite._id });
    return null;
  },
});

/** Changes a colleague's role or removes them. The last admin can't be removed or demoted. */
export const setMemberRole = mutation({
  args: { orgId: v.id("organisations"), userId: v.id("users"), role: v.union(orgRoleV, v.literal("remove")) },
  handler: async (ctx, args) => {
    const { user } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    const target = await ctx.db
      .query("orgMemberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", args.orgId).eq("userId", args.userId))
      .first();
    if (!target || target.status !== "active") throw new ConvexError("That person isn't on your team.");
    if (target.role === "hmo_admin" && args.role !== "hmo_admin") {
      const admins = (await ctx.db.query("orgMemberships").withIndex("by_org", (q) => q.eq("orgId", args.orgId)).collect()).filter(
        (m) => m.status === "active" && m.role === "hmo_admin"
      );
      if (admins.length <= 1) throw new ConvexError("Your organisation needs at least one admin.");
    }
    const now = Date.now();
    if (args.role === "remove") await ctx.db.patch(target._id, { status: "removed", removedAt: now, removedBy: user._id });
    else await ctx.db.patch(target._id, { role: args.role });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: args.orgId, action: args.role === "remove" ? "member_removed" : "member_role_changed", entity: "user", entityId: args.userId, metadata: { role: args.role } }, now);
    return null;
  },
});

// ── Provider network ────────────────────────────────────────────────────────────────────────────

const providerV = v.object({
  name: v.string(),
  type: v.string(),
  state: v.string(),
  address: v.optional(v.string()),
  phoneE164: v.optional(v.string()),
  services: v.array(v.string()),
});

/** Replaces the organisation's provider list with an uploaded one. */
export const importProviders = mutation({
  args: { orgId: v.id("organisations"), providers: v.array(providerV) },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    if (args.providers.length > MAX_PROVIDERS) throw new ConvexError(`Upload ${MAX_PROVIDERS.toLocaleString()} providers or fewer at a time.`);
    for (const p of args.providers) {
      if (!p.name.trim() || !(NIGERIAN_STATES as readonly string[]).includes(p.state)) throw new ConvexError(`Check the provider "${p.name.slice(0, 40)}": name and a Nigerian state are needed.`);
      if (p.phoneE164 && !/^\+234\d{10}$/.test(p.phoneE164)) throw new ConvexError(`Check the phone number for "${p.name.slice(0, 40)}".`);
    }
    const existing = await ctx.db.query("orgProviders").withIndex("by_org", (q) => q.eq("orgId", org._id)).collect();
    for (const row of existing) await ctx.db.delete(row._id);
    const now = Date.now();
    const batch = `prov-${now}`;
    for (const p of args.providers) {
      await ctx.db.insert("orgProviders", {
        orgId: org._id,
        name: p.name.slice(0, 160),
        type: p.type.slice(0, 60),
        state: p.state,
        address: p.address?.slice(0, 300),
        phoneE164: p.phoneE164,
        services: p.services.slice(0, 20).map((s) => s.slice(0, 60)),
        importBatchId: batch,
        createdAt: now,
      });
    }
    await ctx.db.patch(org._id, { onboarding: markStep(org, "providers", user._id, now), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "providers_imported", entity: "organisation", entityId: org.orgNumber, metadata: { count: args.providers.length } }, now);
    return { count: args.providers.length };
  },
});

export const listProviders = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const rows = await ctx.db.query("orgProviders").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(MAX_PROVIDERS);
    const byState: Record<string, number> = {};
    for (const r of rows) byState[r.state] = (byState[r.state] ?? 0) + 1;
    return { count: rows.length, byState, sample: rows.slice(0, 50).map((r) => ({ name: r.name, type: r.type, state: r.state, services: r.services })) };
  },
});

// ── Roster ──────────────────────────────────────────────────────────────────────────────────────

const rosterRowV = v.object({
  enroleeRef: v.string(),
  phoneE164: v.string(),
  name: v.optional(v.string()),
  dob: v.optional(v.string()),
  planName: v.optional(v.string()),
  validUntil: v.optional(v.string()),
});

/**
 * Saves one batch (up to 500 rows) of a roster upload: new members are added, known member IDs are
 * updated. The first batch must carry the attestation that the HMO may share this data.
 */
export const importRosterBatch = mutation({
  args: { orgId: v.id("organisations"), batchId: v.string(), rows: v.array(rosterRowV), attest: v.boolean(), firstBatch: v.boolean() },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    if (args.rows.length > ROSTER_BATCH_SIZE) throw new ConvexError(`Send at most ${ROSTER_BATCH_SIZE} rows at a time.`);
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(args.batchId)) throw new ConvexError("Invalid upload.");
    const now = Date.now();
    if (args.firstBatch) {
      if (!args.attest) throw new ConvexError("Confirm that your organisation is allowed to share this member data with Rehabify.");
      await ctx.db.insert("careConsents", { type: "roster_attestation", version: ROSTER_ATTESTATION_VERSION, orgId: org._id, grantedBy: user._id, grantedAt: now });
    }
    let inserted = 0;
    let updated = 0;
    let rejected = 0;
    for (const raw of args.rows) {
      // Re-check on the server: the browser's checks are only a preview
      const res = checkRosterRow({ enroleeRef: raw.enroleeRef, phone: raw.phoneE164, name: raw.name, dob: raw.dob, planName: raw.planName, validUntil: raw.validUntil });
      if ("problem" in res) {
        rejected++;
        continue;
      }
      const row = res.row;
      const existing = await ctx.db
        .query("enrolees")
        .withIndex("by_org_ref", (q) => q.eq("orgId", org._id).eq("enroleeRef", row.enroleeRef))
        .first();
      if (existing) {
        await ctx.db.patch(existing._id, { phoneE164: row.phoneE164, name: row.name, dob: row.dob, planName: row.planName, validUntil: row.validUntil, status: "active", importBatchId: args.batchId, updatedAt: now });
        updated++;
      } else {
        await ctx.db.insert("enrolees", { orgId: org._id, ...row, status: "active", shareOutcomesWithHmo: false, importBatchId: args.batchId, createdAt: now, updatedAt: now });
        inserted++;
      }
    }
    const fresh = (await ctx.db.get(org._id))!;
    await ctx.db.patch(org._id, { rosterCount: (fresh.rosterCount ?? 0) + inserted, onboarding: markStep(fresh, "roster", user._id, now), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "roster_batch_imported", entity: "organisation", entityId: org.orgNumber, metadata: { batchId: args.batchId, inserted, updated, rejected } }, now);
    return { inserted, updated, rejected };
  },
});

/** Roster page: member IDs and link status only (never phones or names), newest first. */
export const listEnrolees = query({
  args: { orgId: v.id("organisations"), search: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await requireOrgAccess(ctx, args.orgId);
    const limit = Math.min(Math.max(args.limit ?? 100, 10), 500);
    const term = args.search?.trim();
    const rows = term
      ? await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", args.orgId).eq("enroleeRef", term)).take(5)
      : await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", args.orgId)).take(limit);
    const out = [];
    for (const e of rows) {
      const link = await ctx.db.query("accessLinks").withIndex("by_enrolee", (q) => q.eq("enroleeId", e._id)).order("desc").first();
      const patient = e.patientId && e.shareOutcomesWithHmo ? await ctx.db.get(e.patientId) : null;
      out.push({
        id: e._id,
        enroleeRef: e.enroleeRef,
        status: e.status,
        planName: e.planName ?? null,
        validUntil: e.validUntil ?? null,
        // A Rehabify ID only for members who agreed to share outcomes with their HMO
        rehabifyId: patient?.patientNumber ?? null,
        link: link
          ? { id: link._id, revoked: !!link.revokedAt, expiresAt: link.expiresAt ?? null, opened: link.openCount > 0, started: link.startedCount > 0, completed: link.completedCount > 0 }
          : null,
      });
    }
    return { rows: out };
  },
});

// ── Member links ────────────────────────────────────────────────────────────────────────────────

async function assertSeats(ctx: MutationCtx, org: Doc<"organisations">, adding: number) {
  const cap = org.commercial?.pilotMemberCap;
  if (cap === undefined) return;
  const used = org.linkSeats ?? 0;
  if (used + adding > cap) {
    throw new ConvexError(`That's more than your pilot cap of ${cap.toLocaleString("en-NG")} members (${used.toLocaleString("en-NG")} already given out). Ask Rehabify to raise it.`);
  }
}

const expiresAtFrom = (days: number | undefined, now: number) => {
  if (days === undefined) return undefined;
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new ConvexError("Links can last between 1 and 365 days.");
  return now + days * DAY;
};

const enroleesNeedingLinksRef = makeFunctionReference<
  "query",
  { orgId: Id<"organisations">; enroleeRefs?: string[]; cursor?: string; limit: number },
  { items: { enroleeId: Id<"enrolees">; enroleeRef: string }[]; nextCursor: string | null }
>("careHmo:enroleesNeedingLinksInternal");
const storeMemberLinksRef = makeFunctionReference<
  "mutation",
  { orgId: Id<"organisations">; items: { enroleeId: Id<"enrolees">; tokenHash: string }[]; expiresInDays?: number },
  { created: number }
>("careHmo:storeMemberLinksInternal");

/**
 * One personal link per member (all roster members without a live link, or the given member IDs).
 * Returns the links once, for the HMO to download and send through its own channels.
 */
export const createMemberLinks = action({
  args: { orgId: v.id("organisations"), enroleeRefs: v.optional(v.array(v.string())), expiresInDays: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ links: { enroleeRef: string; url: string }[] }> => {
    const out: { enroleeRef: string; url: string }[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 100; guard++) {
      const page: { items: { enroleeId: Id<"enrolees">; enroleeRef: string }[]; nextCursor: string | null } = await ctx.runQuery(enroleesNeedingLinksRef, {
        orgId: args.orgId,
        enroleeRefs: args.enroleeRefs,
        cursor,
        limit: 400,
      });
      if (page.items.length) {
        const tokens = page.items.map(() => newCareToken());
        const items = await Promise.all(page.items.map(async (it, i) => ({ enroleeId: it.enroleeId, tokenHash: await hashCareToken(tokens[i]) })));
        await ctx.runMutation(storeMemberLinksRef, { orgId: args.orgId, items, expiresInDays: args.expiresInDays });
        page.items.forEach((it, i) => out.push({ enroleeRef: it.enroleeRef, url: linkUrl(tokens[i]) }));
      }
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
    }
    return { links: out };
  },
});

export const enroleesNeedingLinksInternal = internalQuery({
  args: { orgId: v.id("organisations"), enroleeRefs: v.optional(v.array(v.string())), cursor: v.optional(v.string()), limit: v.number() },
  handler: async (ctx, args) => {
    await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    const now = Date.now();
    const hasLiveLink = async (enroleeId: Id<"enrolees">) => {
      const links = await ctx.db.query("accessLinks").withIndex("by_enrolee", (q) => q.eq("enroleeId", enroleeId)).take(20);
      return links.some((l) => !l.revokedAt && (l.expiresAt === undefined || l.expiresAt > now));
    };
    const items: { enroleeId: Id<"enrolees">; enroleeRef: string }[] = [];
    if (args.enroleeRefs) {
      if (args.enroleeRefs.length > 500) throw new ConvexError("Choose at most 500 members at a time.");
      for (const ref of args.enroleeRefs) {
        const e = await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", args.orgId).eq("enroleeRef", ref.trim())).first();
        if (e && e.status === "active" && !(await hasLiveLink(e._id))) items.push({ enroleeId: e._id, enroleeRef: e.enroleeRef });
      }
      return { items, nextCursor: null };
    }
    const page = await ctx.db
      .query("enrolees")
      .withIndex("by_org_ref", (q) => q.eq("orgId", args.orgId))
      .paginate({ cursor: args.cursor ?? null, numItems: Math.min(args.limit, 500) });
    for (const e of page.page) if (e.status === "active" && !(await hasLiveLink(e._id))) items.push({ enroleeId: e._id, enroleeRef: e.enroleeRef });
    return { items, nextCursor: page.isDone ? null : page.continueCursor };
  },
});

export const storeMemberLinksInternal = internalMutation({
  args: { orgId: v.id("organisations"), items: v.array(v.object({ enroleeId: v.id("enrolees"), tokenHash: v.string() })), expiresInDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    await assertSeats(ctx, org, args.items.length);
    const now = Date.now();
    const expiresAt = expiresAtFrom(args.expiresInDays, now);
    for (const it of args.items) {
      const e = await ctx.db.get(it.enroleeId);
      if (!e || e.orgId !== org._id) throw new ConvexError("Member not found.");
      await ctx.db.insert("accessLinks", {
        orgId: org._id,
        kind: "member",
        tokenHash: it.tokenHash,
        enroleeId: it.enroleeId,
        maxUses: 1,
        usedCount: 0,
        openCount: 0,
        verifiedCount: 0,
        startedCount: 0,
        completedCount: 0,
        expiresAt,
        createdBy: user._id,
        createdAt: now,
      });
    }
    await ctx.db.patch(org._id, { linkSeats: (org.linkSeats ?? 0) + args.items.length, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "member_links_created", entity: "organisation", entityId: org.orgNumber, metadata: { count: args.items.length } }, now);
    return { created: args.items.length };
  },
});

const storeSharedLinkRef = makeFunctionReference<
  "mutation",
  { orgId: Id<"organisations">; kind: "cohort" | "demo"; label: string; maxUses?: number; expiresInDays?: number; tokenHash: string },
  null
>("careHmo:storeSharedLinkInternal");

/**
 * A cohort link (one link for a group, capped at maxUses, members verify with their member ID and
 * phone) or a demo link for sales (synthetic data only). Returned once.
 */
export const createSharedLink = action({
  args: {
    orgId: v.id("organisations"),
    kind: v.union(v.literal("cohort"), v.literal("demo")),
    label: v.string(),
    maxUses: v.optional(v.number()),
    expiresInDays: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<{ url: string }> => {
    const token = newCareToken();
    await ctx.runMutation(storeSharedLinkRef, { ...args, tokenHash: await hashCareToken(token) });
    return { url: linkUrl(token) };
  },
});

export const storeSharedLinkInternal = internalMutation({
  args: {
    orgId: v.id("organisations"),
    kind: v.union(v.literal("cohort"), v.literal("demo")),
    label: v.string(),
    maxUses: v.optional(v.number()),
    expiresInDays: v.optional(v.number()),
    tokenHash: v.string(),
  },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    const label = args.label.trim().slice(0, 80);
    if (!label) throw new ConvexError("Give the link a name, e.g. \"Lagos staff pilot\".");
    if (args.maxUses !== undefined && (!Number.isInteger(args.maxUses) || args.maxUses < 1 || args.maxUses > 100_000)) {
      throw new ConvexError("The number of members must be a whole number above zero.");
    }
    if (args.kind === "cohort" && org.commercial?.pilotMemberCap !== undefined && args.maxUses === undefined) {
      throw new ConvexError("Set how many members can use this link (your pilot has a member cap).");
    }
    const seats = args.kind === "cohort" ? args.maxUses ?? 0 : 0;
    await assertSeats(ctx, org, seats);
    const now = Date.now();
    await ctx.db.insert("accessLinks", {
      orgId: org._id,
      kind: args.kind,
      tokenHash: args.tokenHash,
      label,
      maxUses: args.maxUses,
      usedCount: 0,
      openCount: 0,
      verifiedCount: 0,
      startedCount: 0,
      completedCount: 0,
      expiresAt: expiresAtFrom(args.expiresInDays, now),
      createdBy: user._id,
      createdAt: now,
    });
    if (seats) await ctx.db.patch(org._id, { linkSeats: (org.linkSeats ?? 0) + seats, updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: `${args.kind}_link_created`, entity: "organisation", entityId: org.orgNumber, metadata: { maxUses: args.maxUses ?? null } }, now);
    return null;
  },
});

/** Cohort and demo links with their numbers, plus totals for personal member links. */
export const listLinks = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    await requireOrgAccess(ctx, orgId);
    const now = Date.now();
    // Shared links in full; personal member links counted up to MEMBER_SCAN (pilot sizes are well under it)
    const sharedRows = [
      ...(await ctx.db.query("accessLinks").withIndex("by_org_kind", (q) => q.eq("orgId", orgId).eq("kind", "cohort")).take(500)),
      ...(await ctx.db.query("accessLinks").withIndex("by_org_kind", (q) => q.eq("orgId", orgId).eq("kind", "demo")).take(200)),
    ].sort((a, b) => b.createdAt - a.createdAt);
    const memberRows = await ctx.db.query("accessLinks").withIndex("by_org_kind", (q) => q.eq("orgId", orgId).eq("kind", "member")).take(MEMBER_SCAN);
    const rows = [...memberRows, ...sharedRows];
    const member = { total: 0, live: 0, opened: 0, verified: 0, started: 0, completed: 0 };
    const shared = [];
    for (const l of rows) {
      const live = !l.revokedAt && (l.expiresAt === undefined || l.expiresAt > now) && (l.maxUses === undefined || l.usedCount < l.maxUses);
      if (l.kind === "member") {
        member.total++;
        if (live) member.live++;
        if (l.openCount) member.opened++;
        if (l.verifiedCount) member.verified++;
        if (l.startedCount) member.started++;
        if (l.completedCount) member.completed++;
        continue;
      }
      shared.push({
        id: l._id,
        kind: l.kind,
        label: l.label ?? "",
        maxUses: l.maxUses ?? null,
        usedCount: l.usedCount,
        opened: l.openCount,
        verified: l.verifiedCount,
        started: l.startedCount,
        completed: l.completedCount,
        expiresAt: l.expiresAt ?? null,
        revoked: !!l.revokedAt,
        live,
        createdAt: l.createdAt,
      });
    }
    return { member: { ...member, capped: memberRows.length >= MEMBER_SCAN }, shared };
  },
});

export const revokeLink = mutation({
  args: { orgId: v.id("organisations"), linkId: v.id("accessLinks") },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_staff");
    const link = await ctx.db.get(args.linkId);
    if (!link || link.orgId !== org._id) throw new ConvexError("Link not found.");
    if (link.revokedAt) return null;
    const now = Date.now();
    await ctx.db.patch(link._id, { revokedAt: now, revokedBy: user._id });
    // Unused places go back to the pilot cap
    const freed = link.kind === "member" ? (link.usedCount ? 0 : 1) : link.kind === "cohort" ? Math.max((link.maxUses ?? 0) - link.usedCount, 0) : 0;
    if (freed) await ctx.db.patch(org._id, { linkSeats: Math.max((org.linkSeats ?? 0) - freed, 0), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "link_revoked", entity: "accessLink", entityId: link._id, metadata: { kind: link.kind } }, now);
    return null;
  },
});

// ── Pathways, demo, go-live ─────────────────────────────────────────────────────────────────────

/** Published pathways the organisation can switch on (only clinically signed-off versions). */
export const listPathways = query({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const { org } = await requireOrgAccess(ctx, orgId);
    const pathways = await ctx.db.query("pathways").take(100);
    const out = [];
    for (const p of pathways) {
      if (!p.latestPublishedVersionId) continue;
      const version = await ctx.db.get(p.latestPublishedVersionId);
      if (!version || version.status !== "published") continue;
      out.push({ id: p._id, title: p.title, description: p.description ?? null, version: version.version, enabled: org.enabledPathwayIds.includes(p._id) });
    }
    return out;
  },
});

export const setEnabledPathways = mutation({
  args: { orgId: v.id("organisations"), pathwayIds: v.array(v.id("pathways")) },
  handler: async (ctx, args) => {
    const { user, org } = await requireOrgWriter(ctx, args.orgId, "hmo_admin");
    for (const id of args.pathwayIds) {
      const p = await ctx.db.get(id);
      const version = p?.latestPublishedVersionId ? await ctx.db.get(p.latestPublishedVersionId) : null;
      if (!version || version.status !== "published") throw new ConvexError("Only published, clinically signed-off pathways can be switched on.");
    }
    const now = Date.now();
    const unique = [...new Set(args.pathwayIds)];
    await ctx.db.patch(org._id, {
      enabledPathwayIds: unique,
      onboarding: unique.length ? markStep(org, "pathways", user._id, now) : (org.onboarding ?? []).filter((s) => s.step !== "pathways"),
      updatedAt: now,
    });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "pathways_set", entity: "organisation", entityId: org.orgNumber, metadata: { count: unique.length } }, now);
    return null;
  },
});

export const markDemoViewed = mutation({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const { user, org } = await requireOrgAccess(ctx, orgId);
    if (stepDone(org, "demo")) return null;
    const now = Date.now();
    await ctx.db.patch(org._id, { onboarding: markStep(org, "demo", user._id, now), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "demo_viewed", entity: "organisation", entityId: org.orgNumber }, now);
    return null;
  },
});

/** Asks Rehabify to go live. Only a Rehabify admin can switch member links on (careAdmin.approveGoLive). */
export const requestGoLive = mutation({
  args: { orgId: v.id("organisations") },
  handler: async (ctx, { orgId }) => {
    const { user, org } = await requireOrgWriter(ctx, orgId, "hmo_admin");
    if (org.dpaVersion !== HMO_DPA_VERSION) throw new ConvexError("Accept the data processing agreement first.");
    const missing = (["profile", "pathways", "demo"] as Step[]).filter((s) => !stepDone(org, s));
    if (missing.length) {
      const labels = missing.map((s) => ONBOARDING_STEPS.find((x) => x.step === s)!.label.toLowerCase());
      throw new ConvexError(`Before going live: ${labels.join("; ")}.`);
    }
    if (org.goLiveApprovedAt) return null;
    const now = Date.now();
    await ctx.db.patch(org._id, { goLiveRequestedAt: now, goLiveRequestedBy: user._id, onboarding: markStep(org, "go_live", user._id, now), updatedAt: now });
    await logCareAudit(ctx, { actorUserId: user._id, actorKind: "hmo", orgId: org._id, action: "go_live_requested", entity: "organisation", entityId: org.orgNumber }, now);
    await notifyAllAdmins(ctx, {
      title: "HMO asked to go live",
      body: `${org.name} (${org.orgNumber}) finished onboarding and asked to go live on Rehabify Care.`,
      link: "/dashboard/admin/hmo-partners",
      priority: "high",
    });
    return null;
  },
});

/** For /hmo: the person's organisations, or null when signed out (the page then asks them to sign in). */
export const myPortalOrgs = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!user) return [];
    const memberships = await ctx.db.query("orgMemberships").withIndex("by_user", (q) => q.eq("userId", user._id)).collect();
    const out = [];
    for (const m of memberships) {
      if (m.status !== "active") continue;
      const org = await ctx.db.get(m.orgId);
      if (org) out.push({ orgId: org._id, name: org.name, orgNumber: org.orgNumber, role: m.role });
    }
    return out;
  },
});
