/**
 * Typed references to convex/careHmo.ts for the HMO partner portal (/hmo/*). Plain references,
 * because the generated `api` type is at TypeScript's depth limit (TS2589).
 */
import { makeFunctionReference } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";

export type OrgRole = "hmo_admin" | "hmo_staff" | "hmo_viewer";
type OrgArg = { orgId: Id<"organisations"> };

export type PortalHome = {
  orgId: Id<"organisations">;
  orgNumber: string;
  name: string;
  status: "prospect" | "active_pilot" | "active" | "suspended";
  myRole: OrgRole;
  myTwoFactor: boolean;
  careEnabled: boolean;
  orgOpen: boolean;
  careDisabled: boolean;
  dpaAccepted: boolean;
  dpaVersion: string | null;
  goLiveRequestedAt: number | null;
  goLiveApprovedAt: number | null;
  branding: { primaryColor: string | null; logoUrl: string | null };
  emergencyNumber: string | null;
  memberContact: { whatsapp?: string; phone?: string } | null;
  escalationContact: { name?: string; phone?: string; email?: string } | null;
  pilot: { cap: number | null; seatsAllocated: number; startDate: string | null; endDate: string | null };
  rosterCount: number;
  linkTotals: { opened: number; verified: number; started: number; completed: number };
  onboarding: { step: string; label: string; done: boolean }[];
};

export type RosterRowInput = { enroleeRef: string; phoneE164: string; name?: string; dob?: string; planName?: string; validUntil?: string };
export type ProviderInput = { name: string; type: string; state: string; address?: string; phoneE164?: string; services: string[] };

export type SharedLink = {
  id: Id<"accessLinks">;
  kind: "cohort" | "demo";
  label: string;
  maxUses: number | null;
  usedCount: number;
  opened: number;
  verified: number;
  started: number;
  completed: number;
  expiresAt: number | null;
  revoked: boolean;
  live: boolean;
  createdAt: number;
};

export const hmoRefs = {
  myPortalOrgs: makeFunctionReference<"query", Record<string, never>, { orgId: Id<"organisations">; name: string; orgNumber: string; role: OrgRole }[] | null>(
    "careHmo:myPortalOrgs"
  ),
  inviteStatus: makeFunctionReference<
    "query",
    { token: string },
    | { state: "invalid" }
    | { state: "ok" | "expired" | "revoked" | "accepted"; orgName: string; role: OrgRole; emailHint: string; signedIn: boolean; emailMatches: boolean }
  >("careHmo:inviteStatus"),
  acceptInvite: makeFunctionReference<"mutation", { token: string }, { orgId: Id<"organisations"> }>("careHmo:acceptInvite"),
  portalHome: makeFunctionReference<"query", OrgArg, PortalHome>("careHmo:portalHome"),
  acceptAgreements: makeFunctionReference<"mutation", OrgArg & { termsVersion: string; dpaVersion: string }, null>("careHmo:acceptAgreements"),
  updateProfile: makeFunctionReference<
    "mutation",
    OrgArg & { primaryColor?: string; logoStorageId?: Id<"_storage">; removeLogo?: boolean; emergencyNumber?: string; memberWhatsapp?: string; memberPhone?: string },
    null
  >("careHmo:updateProfile"),
  updateEscalationContact: makeFunctionReference<"mutation", OrgArg & { name?: string; phone?: string; email?: string }, null>("careHmo:updateEscalationContact"),
  requestDataAction: makeFunctionReference<"mutation", OrgArg & { kind: "export" | "deletion"; note?: string }, null>("careHmo:requestDataAction"),
  listTeam: makeFunctionReference<
    "query",
    OrgArg,
    {
      members: { userId: Id<"users">; name: string; email: string | null; role: OrgRole; twoFactor: boolean }[];
      invites: { id: Id<"orgInvites">; email: string; role: OrgRole; expiresAt: number }[];
    }
  >("careHmo:listTeam"),
  inviteTeamMember: makeFunctionReference<"action", OrgArg & { email: string; role: OrgRole }, null>("careHmo:inviteTeamMember"),
  revokeTeamInvite: makeFunctionReference<"mutation", OrgArg & { inviteId: Id<"orgInvites"> }, null>("careHmo:revokeTeamInvite"),
  setMemberRole: makeFunctionReference<"mutation", OrgArg & { userId: Id<"users">; role: OrgRole | "remove" }, null>("careHmo:setMemberRole"),
  importProviders: makeFunctionReference<"mutation", OrgArg & { providers: ProviderInput[] }, { count: number }>("careHmo:importProviders"),
  listProviders: makeFunctionReference<
    "query",
    OrgArg,
    { count: number; byState: Record<string, number>; sample: { name: string; type: string; state: string; services: string[] }[] }
  >("careHmo:listProviders"),
  importRosterBatch: makeFunctionReference<
    "mutation",
    OrgArg & { batchId: string; rows: RosterRowInput[]; attest: boolean; firstBatch: boolean },
    { inserted: number; updated: number; rejected: number }
  >("careHmo:importRosterBatch"),
  listEnrolees: makeFunctionReference<
    "query",
    OrgArg & { search?: string; limit?: number },
    {
      rows: {
        id: Id<"enrolees">;
        enroleeRef: string;
        status: "active" | "inactive";
        planName: string | null;
        validUntil: string | null;
        rehabifyId: string | null;
        link: { id: Id<"accessLinks">; revoked: boolean; expiresAt: number | null; opened: boolean; started: boolean; completed: boolean } | null;
      }[];
    }
  >("careHmo:listEnrolees"),
  createMemberLinks: makeFunctionReference<"action", OrgArg & { enroleeRefs?: string[]; expiresInDays?: number }, { links: { enroleeRef: string; url: string }[] }>(
    "careHmo:createMemberLinks"
  ),
  createSharedLink: makeFunctionReference<
    "action",
    OrgArg & { kind: "cohort" | "demo"; label: string; maxUses?: number; expiresInDays?: number },
    { url: string }
  >("careHmo:createSharedLink"),
  listLinks: makeFunctionReference<
    "query",
    OrgArg,
    { member: { total: number; live: number; opened: number; verified: number; started: number; completed: number; capped: boolean }; shared: SharedLink[] }
  >("careHmo:listLinks"),
  revokeLink: makeFunctionReference<"mutation", OrgArg & { linkId: Id<"accessLinks"> }, null>("careHmo:revokeLink"),
  listPathways: makeFunctionReference<"query", OrgArg, { id: Id<"pathways">; title: string; description: string | null; version: string; enabled: boolean }[]>(
    "careHmo:listPathways"
  ),
  setEnabledPathways: makeFunctionReference<"mutation", OrgArg & { pathwayIds: Id<"pathways">[] }, null>("careHmo:setEnabledPathways"),
  markDemoViewed: makeFunctionReference<"mutation", OrgArg, null>("careHmo:markDemoViewed"),
  requestGoLive: makeFunctionReference<"mutation", OrgArg, null>("careHmo:requestGoLive"),
  generateUploadUrl: makeFunctionReference<"mutation", { fileType: string; fileName: string }, string>("files:generateUploadUrl"),
};

export const ROLE_LABEL: Record<OrgRole, string> = { hmo_admin: "Admin", hmo_staff: "Staff", hmo_viewer: "Viewer" };

export function errorText(e: unknown): string {
  const data = (e as { data?: unknown })?.data;
  return typeof data === "string" ? data : "Something went wrong. Please try again.";
}
