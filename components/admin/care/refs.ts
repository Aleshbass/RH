/**
 * Typed references to convex/careAdmin.ts for Admin › Partners › HMO partners. Plain references,
 * because the generated `api` type is at TypeScript's depth limit (TS2589).
 */
import { makeFunctionReference } from "convex/server";
import type { Id } from "@/convex/_generated/dataModel";

export type AppStatus = "submitted" | "in_review" | "info_requested" | "approved" | "rejected";

export type ApplicationRow = {
  id: Id<"orgApplications">;
  appRef: string;
  status: AppStatus;
  name: string;
  state: string;
  enroleeBand: string;
  createdAt: number;
  assigned: boolean;
  spamSuspected: boolean;
};

export type ApplicationList = {
  total: number;
  page: number;
  pageSize: number;
  counts: Record<AppStatus, number> | null;
  rows: ApplicationRow[];
};

export type ApplicationDetail = {
  id: Id<"orgApplications">;
  appRef: string;
  status: AppStatus;
  spamSuspected: boolean;
  createdAt: number;
  updatedAt: number;
  organisation: {
    name: string;
    nhiaLicenceNo: string;
    cacNo: string;
    enroleeBand: string;
    yearsBand: string;
    address: string;
    state: string;
    website?: string;
  };
  contact: { firstName: string; lastName: string; role: string; email: string; phoneE164: string; whatsappE164?: string };
  documents: { kind: string; storageId: Id<"_storage">; filename: string; mime: string; size: number }[];
  consent: { termsVersion: string; privacyVersion: string; acceptedAt: number };
  checklist: { key: ChecklistKey; label: string; done: boolean; by: string | null; at: number | null }[];
  notes: { by: string; at: number; text: string }[];
  assignedTo: Id<"users"> | null;
  assignedName: string | null;
  decidedBy: string | null;
  decidedAt: number | null;
  rejectionReason: string | null;
  duplicates: { id: Id<"orgApplications">; appRef: string; status: AppStatus; createdAt: number; name: string }[];
  org: {
    id: Id<"organisations">;
    orgNumber: string;
    status: string;
    commercial: { pricingModel: string; pilotMemberCap?: number; startDate?: string; endDate?: string; notes?: string } | null;
    careEnabled: boolean;
    dpaAccepted: boolean;
    goLiveRequestedAt: number | null;
    goLiveApprovedAt: number | null;
    pathwaysEnabled: number;
    onboardingDone: string[];
  } | null;
  invites: { id: Id<"orgInvites">; email: string; role: string; createdAt: number; expiresAt: number; acceptedAt: number | null; revokedAt: number | null }[];
};

export type ChecklistKey = "nhia_checked" | "cac_checked" | "contact_verified" | "terms_agreed" | "dpa_sent";

export type Commercial = { pricingModel: string; pilotMemberCap?: number; startDate?: string; endDate?: string; notes?: string };

/** What must be true before member links open (lib/care/goLive.ts) */
export type GoLiveChecklist = {
  items: { key: string; label: string; done: boolean; required: boolean; detail: string }[];
  ready: boolean;
  missing: string[];
};

export const careAdminRefs = {
  listApplications: makeFunctionReference<
    "query",
    { status?: AppStatus; state?: string; enroleeBand?: string; search?: string; page?: number; pageSize?: number },
    ApplicationList
  >("careAdmin:listApplications"),
  getApplication: makeFunctionReference<"query", { applicationId: Id<"orgApplications"> }, ApplicationDetail>("careAdmin:getApplication"),
  listReviewers: makeFunctionReference<"query", Record<string, never>, { id: Id<"users">; name: string }[]>("careAdmin:listReviewers"),
  openApplicationDocument: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; storageId: Id<"_storage"> }, string>(
    "careAdmin:openApplicationDocument"
  ),
  setChecklistItem: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; key: ChecklistKey; done: boolean }, null>(
    "careAdmin:setChecklistItem"
  ),
  addNote: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; text: string }, null>("careAdmin:addNote"),
  assignApplication: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; assigneeId?: Id<"users"> }, null>(
    "careAdmin:assignApplication"
  ),
  requestInformation: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; message: string }, null>(
    "careAdmin:requestInformation"
  ),
  rejectApplication: makeFunctionReference<"mutation", { applicationId: Id<"orgApplications">; reason: string }, null>(
    "careAdmin:rejectApplication"
  ),
  approveApplication: makeFunctionReference<
    "action",
    { applicationId: Id<"orgApplications">; commercial: Commercial },
    { outcome: "approved" | "already_approved"; orgNumber: string }
  >("careAdmin:approveApplication"),
  resendInvite: makeFunctionReference<"action", { inviteId: Id<"orgInvites"> }, null>("careAdmin:resendInvite"),
  revokeInvite: makeFunctionReference<"mutation", { inviteId: Id<"orgInvites"> }, null>("careAdmin:revokeInvite"),
  goLiveChecklist: makeFunctionReference<"query", { orgId: Id<"organisations"> }, GoLiveChecklist>("careAdmin:goLiveChecklist"),
  approveGoLive: makeFunctionReference<"mutation", { orgId: Id<"organisations"> }, null>("careAdmin:approveGoLive"),
  setOrgCareEnabled: makeFunctionReference<"mutation", { orgId: Id<"organisations">; enabled: boolean; suspend?: boolean }, null>(
    "careAdmin:setOrgCareEnabled"
  ),
};
