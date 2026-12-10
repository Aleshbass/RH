/**
 * Clinic patients are the clinic's, not Rehabify's (owner, 10 Dec 2026): Rehabify's admin team sees
 * a clinic's own patients by their Rehabify ID only (RH-P-…), with no name, email, phone, photo,
 * address, date of birth or emergency contact. A clinic can choose to share more (Clinic settings ›
 * Privacy: names, or names and contact details), or share one patient for a support case.
 *
 * Who is hidden: a patient linked to a clinic (added by it, or with a clinic relationship) whom
 * Rehabify has no link of its own with. Rehabify's own link: a Rehabify Care relationship
 * (Find a Physio, Joy, a booking link, or a patient Rehabify referred to the clinic), a booking or
 * payment through Rehabify, a Joy intake, a referral through Rehabify's referral engine, or a
 * partner/Joy attribution. Those patients gave their details to Rehabify, so the team sees them.
 *
 * With more than one clinic, the most private choice wins. Everything here is for admin views only:
 * clinics, physios and the patients themselves are unaffected. Anything a patient sends Rehabify
 * themselves (support tickets, data requests, MediLoan) keeps their details.
 */
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

/** What a clinic lets Rehabify's team see. Not set = "ids". */
export type ClinicPatientSharing = "ids" | "names" | "full";
/** What an admin sees of one patient: everything, the name only, or the ID only. */
export type AdminPatientView = "open" | "names" | "ids";

export type PatientPrivacy = {
  view: AdminPatientView;
  /** The clinics keeping the patient private (empty when open) */
  clinicNames: string[];
};

export const OPEN: PatientPrivacy = { view: "open", clinicNames: [] };

/** A relationship from any of these means Rehabify has its own link with the patient. */
const REHABIFY_OWN_SOURCES = new Set(["marketplace", "joy_whatsapp", "booking_link", "rehabify_referral"]);
const RANK: Record<ClinicPatientSharing, number> = { ids: 0, names: 1, full: 2 };

export function sharingOf(clinic: Pick<Doc<"clinics">, "patientSharing"> | null | undefined): ClinicPatientSharing {
  return clinic?.patientSharing ?? "ids";
}

/** A share from the clinic for this one patient that is still on. */
export function isShareActive(share: Pick<Doc<"clinicPatientShares">, "revokedAt" | "until">, now = Date.now()) {
  return !share.revokedAt && (share.until === undefined || share.until > now);
}

type Loaded = {
  relationships?: Doc<"patientPhysiotherapistRelationships">[];
  hasBooking?: boolean;
  hasJoyIntake?: boolean;
  hasReferral?: boolean;
};

/**
 * Whether Rehabify has its own link with the patient (they came through Rehabify), and the
 * clinics they're linked to. A patient with no clinic costs one read.
 */
export async function rehabifyLink(
  ctx: QueryCtx,
  user: Doc<"users">,
  loaded: Loaded = {}
): Promise<{ own: boolean; clinicIds: Id<"clinics">[] }> {
  // Came to Rehabify through Joy or a partner's link
  if (String(user.clerkId ?? "").startsWith("joy-whatsapp:") || user.referralAttributionSource) return { own: true, clinicIds: [] };

  const relationships =
    loaded.relationships ??
    (await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient", (q) => q.eq("patientId", user._id))
      .take(50));
  const clinicIds = new Set<Id<"clinics">>();
  if (user.clinicId) clinicIds.add(user.clinicId);
  for (const r of relationships) if (r.clinicId) clinicIds.add(r.clinicId);
  const ids = [...clinicIds];
  if (relationships.some((r) => REHABIFY_OWN_SOURCES.has(r.source ?? ""))) return { own: true, clinicIds: ids };
  // Only a clinic's patient needs the rest
  if (ids.length === 0) return { own: false, clinicIds: ids };

  // Anything that went through Rehabify itself: a booking, Joy's intake, a referral (read in turn,
  // stopping at the first)
  const viaRehabify =
    (loaded.hasBooking ??
      Boolean(await ctx.db.query("marketplaceBookings").withIndex("by_patient", (q) => q.eq("patientId", user._id)).first())) ||
    (loaded.hasJoyIntake ?? Boolean(await ctx.db.query("joyIntakes").withIndex("by_patient", (q) => q.eq("patientId", user._id)).first())) ||
    (loaded.hasReferral ?? Boolean(await ctx.db.query("inboundReferrals").withIndex("by_patient", (q) => q.eq("patientId", user._id)).first()));
  return { own: viaRehabify, clinicIds: ids };
}

/**
 * How an admin may see this patient. `loaded` takes what the caller already read (patientFacts
 * does), so a long list doesn't read the same rows twice. A non-clinic patient costs one read.
 */
export async function patientPrivacy(
  ctx: QueryCtx,
  user: Doc<"users"> | null | undefined,
  loaded: Loaded = {},
  clinicCache?: Map<string, Promise<Doc<"clinics"> | null>>
): Promise<PatientPrivacy> {
  if (!user || user.role !== "patient" || user.isDemo) return OPEN;
  const link = await rehabifyLink(ctx, user, loaded);
  if (link.own || link.clinicIds.length === 0) return OPEN;
  const clinicIds = link.clinicIds;

  const now = Date.now();
  const shares = await ctx.db
    .query("clinicPatientShares")
    .withIndex("by_patient", (q) => q.eq("patientId", user._id))
    .take(20);
  const sharedBy = new Set(shares.filter((s) => isShareActive(s, now)).map((s) => s.clinicId as string));

  let level: ClinicPatientSharing = "full";
  const clinicNames: string[] = [];
  for (const clinicId of clinicIds) {
    let clinic: Promise<Doc<"clinics"> | null> | undefined = clinicCache?.get(clinicId);
    if (!clinic) {
      clinic = ctx.db.get(clinicId);
      clinicCache?.set(clinicId, clinic);
    }
    const doc = await clinic;
    // A clinic that no longer exists has no say
    if (!doc) continue;
    const own: ClinicPatientSharing = sharedBy.has(clinicId) ? "full" : sharingOf(doc);
    if (own !== "full") clinicNames.push(doc.name);
    if (RANK[own] < RANK[level]) level = own;
  }
  if (level === "full") return OPEN;
  return { view: level, clinicNames };
}

/** What an admin sees in place of the name. */
export function hiddenName(user: Pick<Doc<"users">, "patientNumber"> | null | undefined) {
  return user?.patientNumber ?? "Clinic patient";
}

export type PrivacyMark = { privateToClinic?: { view: "names" | "ids"; clinics: string[] } };

/**
 * The user document as an admin may see it. Hidden fields are left out (not blanked), so lists
 * that join a name show the ID and nothing else.
 */
export function maskUser<T extends Partial<Doc<"users">>>(user: T, privacy: PatientPrivacy): T & PrivacyMark {
  if (privacy.view === "open") return user;
  const copy: Record<string, unknown> = { ...user };
  for (const key of ["email", "phoneNumber", "imageUrl", "whatsappLinkedPhone", "birthdayMonthDay", "birthYear"]) delete copy[key];
  if (privacy.view === "ids") {
    copy.firstName = hiddenName(user);
    delete copy.lastName;
  }
  copy.privateToClinic = { view: privacy.view, clinics: privacy.clinicNames };
  return copy as T & PrivacyMark;
}

/** Profile fields that identify or reach the patient: hidden unless the clinic shares everything. */
const PROFILE_HIDDEN = ["dateOfBirth", "birthdayMonthDay", "address", "emergencyContact"] as const;

export function maskProfile<T extends Partial<Doc<"patientProfiles">> | null | undefined>(profile: T, privacy: PatientPrivacy): T {
  if (!profile || privacy.view === "open") return profile;
  const copy: Record<string, unknown> = { ...profile };
  for (const key of PROFILE_HIDDEN) delete copy[key];
  return copy as T;
}

/** A patient row (patientFacts and the like) as an admin may see it. */
export function maskPatientRow<
  T extends { name: string; rehabifyId?: string | null; phone?: string | null; email?: string | null; imageUrl?: string | null },
>(row: T, privacy: PatientPrivacy): T & PrivacyMark {
  if (privacy.view === "open") return row;
  return {
    ...row,
    name: privacy.view === "ids" ? row.rehabifyId ?? "Clinic patient" : row.name,
    phone: null,
    email: null,
    imageUrl: null,
    privateToClinic: { view: privacy.view, clinics: privacy.clinicNames },
  };
}

/**
 * One instance per admin request: caches each patient's privacy and each clinic, so a list that
 * names the same patient many times reads them once.
 */
export function adminPatientPrivacy(ctx: QueryCtx) {
  const byUser = new Map<string, Promise<PatientPrivacy>>();
  const clinics = new Map<string, Promise<Doc<"clinics"> | null>>();
  const users = new Map<string, Promise<Doc<"users"> | null>>();

  const loadUser = (id: Id<"users">) => {
    let found = users.get(id);
    if (!found) {
      found = ctx.db.get(id);
      users.set(id, found);
    }
    return found;
  };

  const of = (user: Doc<"users"> | null | undefined, loaded?: Loaded): Promise<PatientPrivacy> => {
    if (!user) return Promise.resolve(OPEN);
    let found = byUser.get(user._id);
    if (!found) {
      found = patientPrivacy(ctx, user, loaded, clinics);
      byUser.set(user._id, found);
    }
    return found;
  };

  const ofId = async (id: Id<"users"> | null | undefined) => (id ? of(await loadUser(id)) : OPEN);

  /** "First Last" as the admin may see it */
  const name = async (user: Doc<"users"> | null | undefined, fallback = "Patient") => {
    if (!user) return fallback;
    const privacy = await of(user);
    if (privacy.view === "ids") return hiddenName(user);
    const real = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
    // The caller's fallback may be their email: never for a private patient
    return real || (privacy.view === "open" ? fallback : hiddenName(user));
  };

  return {
    of,
    /** The privacy of a user by id (null user = open) */
    ofId,
    /** The user as the admin may see them */
    async user<T extends Doc<"users"> | null | undefined>(user: T): Promise<T extends Doc<"users"> ? T & PrivacyMark : T> {
      if (!user) return user as never;
      return maskUser(user, await of(user)) as never;
    },
    /** ctx.db.get for a user, masked */
    async get(id: Id<"users"> | null | undefined): Promise<(Doc<"users"> & PrivacyMark) | null> {
      if (!id) return null;
      const user = await loadUser(id);
      return user ? maskUser(user, await of(user)) : null;
    },
    name,
    async nameOf(id: Id<"users"> | null | undefined, fallback = "Patient") {
      return id ? name(await loadUser(id), fallback) : fallback;
    },
    /** Contact details the admin may see (null when hidden) */
    async contact(user: Doc<"users"> | null | undefined) {
      if (!user) return { email: null, phone: null };
      const privacy = await of(user);
      if (privacy.view !== "open") return { email: null, phone: null };
      return { email: user.email ?? null, phone: user.phoneNumber ?? null };
    },
    async isPrivate(id: Id<"users"> | null | undefined) {
      return (await ofId(id)).view !== "open";
    },
  };
}

export type AdminPatientPrivacy = ReturnType<typeof adminPatientPrivacy>;

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;

/** Plain text that may hold a private patient's name or contact details, as an admin may see it. */
export function scrubText(
  text: string,
  user: Pick<Doc<"users">, "firstName" | "lastName" | "email" | "phoneNumber" | "patientNumber">,
  privacy: PatientPrivacy
) {
  if (privacy.view === "open" || !text) return text;
  let out = text;
  // Whole words only, any case ("Ada" never touches "Adams")
  const replace = (value: string | undefined | null, by: string) => {
    const v = value?.trim();
    if (!v || v.length < 2) return;
    const escaped = v.replace(REGEX_SPECIAL, (c) => `\\${c}`);
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), () => by);
  };
  replace(user.email, "[email hidden]");
  replace(user.phoneNumber, "[phone hidden]");
  if (privacy.view === "ids") {
    const id = hiddenName(user);
    replace([user.firstName, user.lastName].filter(Boolean).join(" ").trim(), id);
    replace(user.firstName, id);
    replace(user.lastName, id);
  }
  return out;
}
