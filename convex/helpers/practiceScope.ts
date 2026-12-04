/**
 * A "practice" is a clinic, or an independent physiotherapist working on their own (owner,
 * 4 Dec 2026: the clinic tools — forms, letters, packages, missed-visit fees, waitlist, HMO —
 * for independents too). Records keep `clinicId` for a clinic and `physioId` for a solo physio,
 * never both. Clinic members (owner, clinicians, front desk) always act for their clinic.
 *
 * Solo = a physiotherapist with no clinic (users.clinicId unset), approved to see patients.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import {
  assertPatientInClinic,
  canUseArea,
  getClinicMember,
  isClinicAdmin,
  requireClinicWrite,
  resolveClinicMember,
  type ClinicArea,
  type ClinicMember,
} from "../clinicTools";
import { currentUser, isApproved } from "./careAccess";
import { logClinicActivity } from "./clinicActivity";

type Ctx = QueryCtx | MutationCtx;

export type Practice = {
  kind: "clinic" | "solo";
  clinicId?: Id<"clinics">;
  physioId?: Id<"users">;
  /** The person acting */
  user: Doc<"users">;
  /** The clinic member (clinics only) */
  member: ClinicMember | null;
  clinic: Doc<"clinics"> | null;
  /** Clinic admin, or the solo physio (who runs their own practice) */
  isAdmin: boolean;
  /** Who hears about practice events (forms done, web requests): the clinic owner or the physio */
  ownerId: Id<"users">;
  /** For letterheads, forms and messages */
  name: string;
  logoUrl: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
};

/** The fields that file a record under this practice. */
export function practiceKey(p: Pick<Practice, "clinicId" | "physioId">): { clinicId: Id<"clinics"> } | { physioId: Id<"users"> } {
  if (p.clinicId) return { clinicId: p.clinicId };
  if (p.physioId) return { physioId: p.physioId };
  throw new ConvexError("No practice.");
}

/** A record belongs to this practice. */
export function inPractice(p: Pick<Practice, "clinicId" | "physioId">, doc: { clinicId?: Id<"clinics">; physioId?: Id<"users"> } | null | undefined): boolean {
  if (!doc) return false;
  if (p.clinicId) return doc.clinicId === p.clinicId;
  return !doc.clinicId && !!p.physioId && doc.physioId === p.physioId;
}

export function fullName(user: Pick<Doc<"users">, "firstName" | "lastName"> | null | undefined, fallback = "") {
  if (!user) return fallback;
  return `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || fallback;
}

export function clinicPractice(clinic: Doc<"clinics">, user: Doc<"users">, member: ClinicMember | null): Practice {
  return {
    kind: "clinic",
    clinicId: clinic._id,
    user,
    member,
    clinic,
    isAdmin: member ? isClinicAdmin(member) : false,
    ownerId: clinic.ownerId,
    name: clinic.name,
    logoUrl: clinic.logoUrl ?? null,
    phone: clinic.contactPhone ?? null,
    email: clinic.contactEmail ?? null,
    address: [clinic.address, clinic.city].filter(Boolean).join(", ") || null,
  };
}

/** A solo physio's practice, as patients see it: their name, photo and contacts. */
export async function soloPractice(ctx: Ctx, physio: Doc<"users">): Promise<Practice> {
  const profile = physio.physiotherapistProfileId ? await ctx.db.get(physio.physiotherapistProfileId) : null;
  return {
    kind: "solo",
    physioId: physio._id,
    user: physio,
    member: null,
    clinic: null,
    isAdmin: true,
    ownerId: physio._id,
    name: fullName(physio, "Your physiotherapist"),
    logoUrl: physio.imageUrl ?? null,
    phone: physio.phoneNumber ?? null,
    email: physio.email ?? null,
    address: profile?.location ?? null,
  };
}

/** The practice a stored record belongs to (for links opened without signing in, crons, emails). */
export async function practiceOfRecord(ctx: Ctx, doc: { clinicId?: Id<"clinics">; physioId?: Id<"users"> }): Promise<Practice | null> {
  if (doc.clinicId) {
    const clinic = await ctx.db.get(doc.clinicId);
    if (!clinic) return null;
    const owner = await ctx.db.get(clinic.ownerId);
    return owner ? clinicPractice(clinic, owner, null) : null;
  }
  if (doc.physioId) {
    const physio = await ctx.db.get(doc.physioId);
    return physio ? await soloPractice(ctx, physio) : null;
  }
  return null;
}

const isSoloPhysio = (user: Doc<"users">) => user.role === "physiotherapist" && !user.clinicId;

/**
 * The signed-in person's practice. Clinic members need `area` in their role; a solo physio must
 * be approved. Writes (`write: true`) also need the clinic approved and not suspended/read-only.
 */
export async function getPractice(
  ctx: Ctx,
  area?: ClinicArea,
  options: { write?: boolean; allowBillingReadOnly?: boolean } = {}
): Promise<Practice> {
  const user = await currentUser(ctx);
  if (!user) throw new ConvexError("Please sign in again.");
  if (isSoloPhysio(user)) {
    if (!(await isApproved(ctx, user._id))) {
      throw new ConvexError("Your account needs to be approved before you can work with patients.");
    }
    if (user.status && user.status !== "active") throw new ConvexError("Your account is suspended.");
    return await soloPractice(ctx, user);
  }
  const member = options.write
    ? await requireClinicWrite(ctx, area, { allowBillingReadOnly: options.allowBillingReadOnly })
    : await getClinicMember(ctx, area);
  return clinicPractice(member.clinic, member.user, member);
}

/** Like getPractice, but null for people without a practice (queries return nothing instead). */
export async function getPracticeOrNull(ctx: Ctx, area?: ClinicArea): Promise<Practice | null> {
  const user = await currentUser(ctx);
  if (!user) return null;
  if (isSoloPhysio(user)) {
    if (!(await isApproved(ctx, user._id))) return null;
    return await soloPractice(ctx, user);
  }
  const member = await resolveClinicMember(ctx, user);
  if (!member) return null;
  // A real member whose role lacks the page gets the real error
  return clinicPractice((await getClinicMember(ctx, area)).clinic, user, member);
}

/** The practice's role check for a page (a solo physio has every page). */
export function practiceCan(p: Practice, area: ClinicArea) {
  return p.kind === "solo" || (p.member ? canUseArea(p.member, area) : false);
}

/**
 * The patient is this practice's: enrolled at the clinic, or (solo) has had a care relationship
 * with the physio outside any clinic.
 */
export async function assertPatientInPractice(ctx: Ctx, p: Practice, patientId: Id<"users">) {
  if (p.kind === "clinic") {
    await assertPatientInClinic(ctx, p.clinic!, patientId);
    return;
  }
  const rels = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_patient_and_physiotherapist", (q) => q.eq("patientId", patientId).eq("physiotherapistId", p.physioId!))
    .collect();
  if (!rels.some((r) => !r.clinicId)) throw new ConvexError("This patient isn't one of your patients.");
}

/** The physio's own patients (solo practice): active care relationships outside any clinic. */
export async function soloPatientIds(ctx: Ctx, physioId: Id<"users">, includeEnded = false): Promise<Id<"users">[]> {
  const rels = await ctx.db
    .query("patientPhysiotherapistRelationships")
    .withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", physioId))
    .collect();
  return [...new Set(rels.filter((r) => !r.clinicId && (includeEnded || r.status === "active")).map((r) => r.patientId))];
}

/** Clinic activity log for clinics; solo physios get the same row type keyed by their user. */
export async function logPracticeActivity(
  ctx: MutationCtx,
  p: Practice,
  input: { action: string; entityType: string; entityId: string; patientId?: Id<"users">; details?: Record<string, unknown> }
) {
  if (p.clinicId) {
    await logClinicActivity(ctx, { clinicId: p.clinicId, actorUserId: p.user._id, ...input });
    return;
  }
  await ctx.db.insert("systemLogs", {
    type: "practice_activity",
    userId: p.physioId!,
    actorUserId: p.user._id,
    action: input.action,
    targetEntityType: input.entityType,
    targetEntityId: input.entityId,
    details: { ...(input.details ?? {}), ...(input.patientId ? { patientId: input.patientId } : {}) },
    timestamp: Date.now(),
  });
}
