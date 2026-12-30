/**
 * Where a practice's patients come from (clinic feedback, 30 Dec 2026): a saved profile for each
 * pharmacy, doctor or health centre, plus general ones ("Walk-in", "Friend or family"). Shared by
 * the add-patient mutations and referralRoutes.ts; imports nothing from clinicTools.ts, which
 * uses it.
 */
import { ConvexError, v, type Infer } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

type Ctx = QueryCtx | MutationCtx;
/** Care links that mean Rehabify sent the patient (helpers/rehabifySources.ts) */
const REHABIFY_SOURCES = new Set(["marketplace", "joy_whatsapp", "booking_link", "rehabify_referral"]);
export type RouteOwner = { clinicId?: Id<"clinics">; physioId?: Id<"users"> };

/** The general ones need no profile: picked as they are */
export const GENERAL_ROUTES = {
  walk_in: "Walk-in",
  friend_family: "Friend or family",
  social_media: "Social media",
  online_search: "Online search",
} as const;
export type GeneralRoute = keyof typeof GENERAL_ROUTES;

export const generalRouteValidator = v.union(v.literal("walk_in"), v.literal("friend_family"), v.literal("social_media"), v.literal("online_search"));
export const profileTypeValidator = v.union(
  v.literal("pharmacy"),
  v.literal("hospital"),
  v.literal("doctor"),
  v.literal("lab"),
  v.literal("gym"),
  v.literal("company"),
  v.literal("community"),
  v.literal("other")
);
export const rebateValidator = v.object({ kind: v.union(v.literal("percent"), v.literal("fixed")), value: v.number() });

/** What a form sends: a saved profile, or a general one */
export const routeChoiceValidator = v.union(v.object({ routeId: v.id("referralRoutes") }), v.object({ general: generalRouteValidator }));
export type RouteChoice = Infer<typeof routeChoiceValidator>;

const isGeneral = (type: string): type is GeneralRoute => type in GENERAL_ROUTES;
export const routeIsGeneral = (route: Pick<Doc<"referralRoutes">, "type">) => isGeneral(route.type);

/** The fields that file a row under a practice: never both */
function ownerKey(owner: RouteOwner) {
  if (owner.clinicId) return { clinicId: owner.clinicId };
  if (owner.physioId) return { physioId: owner.physioId };
  throw new ConvexError("No practice.");
}
export const ownsRoute = (owner: RouteOwner, row: RouteOwner) =>
  owner.clinicId ? row.clinicId === owner.clinicId : !row.clinicId && Boolean(owner.physioId) && row.physioId === owner.physioId;

export async function routesOf(ctx: Ctx, owner: RouteOwner) {
  const { clinicId, physioId } = owner;
  if (clinicId) return await ctx.db.query("referralRoutes").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).collect();
  if (!physioId) return [];
  return (await ctx.db.query("referralRoutes").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).filter((r) => !r.clinicId);
}

/** The route a patient came through at this practice. */
export async function patientRouteLink(ctx: Ctx, owner: RouteOwner, patientId: Id<"users">) {
  const links = await ctx.db.query("referralRoutePatients").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
  return links.find((link) => ownsRoute(owner, link)) ?? null;
}

/** Rehabify sent them here, so no other route did (and none is owed a rebate on them). */
export async function sentByRehabify(ctx: Ctx, owner: RouteOwner, patientId: Id<"users">) {
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", patientId)).collect();
  return rels.some((r) => (owner.clinicId ? r.clinicId === owner.clinicId : !r.clinicId && r.physiotherapistId === owner.physioId) && REHABIFY_SOURCES.has(r.source ?? ""));
}

/** The chosen route's row; a general one is made the first time a practice uses it. */
export async function resolveRoute(ctx: MutationCtx, owner: RouteOwner, choice: RouteChoice, by: Id<"users">): Promise<Doc<"referralRoutes">> {
  if ("routeId" in choice) {
    const route = await ctx.db.get(choice.routeId);
    if (!route || !ownsRoute(owner, route)) throw new ConvexError("That referral route isn't on your list any more. Choose another one.");
    return route;
  }
  const existing = (await routesOf(ctx, owner)).find((r) => r.type === choice.general);
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("referralRoutes", {
    ...ownerKey(owner),
    name: GENERAL_ROUTES[choice.general],
    type: choice.general,
    active: true,
    createdBy: by,
    createdAt: now,
    updatedAt: now,
  });
  return (await ctx.db.get(id))!;
}

/**
 * Files a patient under a route, with the rebate agreed at that time, so a later change of terms
 * doesn't rewrite what's already owed. `keepExisting`: adding a patient again never moves them.
 */
export async function linkPatientRoute(
  ctx: MutationCtx,
  owner: RouteOwner,
  patientId: Id<"users">,
  route: Doc<"referralRoutes">,
  by: Id<"users">,
  options: { keepExisting?: boolean } = {}
) {
  if (await sentByRehabify(ctx, owner, patientId)) {
    if (options.keepExisting) return null;
    throw new ConvexError("Rehabify referred this patient to you, so they can't have another referral route.");
  }
  const existing = await patientRouteLink(ctx, owner, patientId);
  if (existing && (options.keepExisting || existing.routeId === route._id)) return existing._id;
  if (existing) await ctx.db.delete(existing._id);
  return await ctx.db.insert("referralRoutePatients", {
    ...ownerKey(owner),
    routeId: route._id,
    patientId,
    rebate: route.rebate,
    referredAt: Date.now(),
    by,
  });
}
