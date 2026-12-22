/**
 * Admin › patients: one record per patient with everything the care team needs to pair them
 * with a physio. The patient drawer opens from every list that names a patient (All patients,
 * Patients looking for care, bookings, referrals).
 *
 *   - directory: All patients, with where each came from (tags, not separate lists)
 *   - record: the full picture (profile, Joy's intake, referrals, physios, bookings, signals)
 *   - updateDetails: what the team learns on a call (age, state, area, complaint, format, notes)
 *   - suggestPhysios: network physios ranked for this patient, with their next free time
 *   - pairWithPhysio: link the patient to a physio, tell the physio, close the queue items
 */
import { makeFunctionReference, type WithoutSystemFields } from "convex/server";
import { ConvexError, v } from "convex/values";
import { action, internalQuery, mutation, query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { closeCareSignal } from "./helpers/careSignals";
import { insertNotification } from "./helpers/pushNotify";
import { appLink } from "./helpers/appUrl";
import { factsRow, patientFacts, personName, reachableEmail } from "./helpers/patientFacts";
import { recentPatientViews } from "./helpers/patientViews";
import { isJoyProviderEligible } from "./helpers/joyPricing";
import { zoneForArea } from "./helpers/rehabifyPricing";
import { controlledTags } from "./joyIntegration";
import { speaksLanguage } from "./joyMatching";
import { bookingLine } from "./careQueue";
import { isAccountSuspended } from "./helpers/accountSuspension";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";
import { noteCareLinkForWellbeing } from "./wellbeing";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { normalizePhone } from "./helpers/partnerShared";
import { patientsByPhone } from "./helpers/whatsappLink";
import { ensureUserNumbers, findUserByRehabifyId } from "./helpers/rehabifyIds";
import { matchesRehabifyId, parseRehabifyId } from "./helpers/rehabifyIdFormat";
import { issueReceipt } from "./helpers/receipts";
import { loadTariffs } from "./helpers/rehabifyPricing";
import { prepaidSessionsUsed } from "./helpers/prepaidCare";
import { packagesForAdmin } from "./sessionTags";
import { isIndependentPractice, isPhysioNetworkEligible, servesRehabifyNetwork } from "./physioSetup";
import { isRehabifyCare } from "./rehabifyFollowUps";
import { BOOKABLE_SERVICE_IDS, getService, isBookableServiceId } from "../lib/rehabify-services";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const DIRECTORY_CAP = 400;

const format = v.union(v.literal("online"), v.literal("home_visit"), v.literal("clinic"));

const sendEmail = makeFunctionReference<
  "action",
  { to: string; subject: string; greetingName?: string; heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string }
>("actions/emails/sendPatientCareEmail:sendPatientCareEmail");

/** A per-request cache so a physio's name is read once however many patients they have. */
function physioNameCache(ctx: { db: { get: (id: Id<"users">) => Promise<Doc<"users"> | null> } }) {
  const names = new Map<string, Promise<string>>();
  return (id: Id<"users">) => {
    let name = names.get(id);
    if (!name) {
      name = ctx.db.get(id).then((user) => personName(user, "Physiotherapist"));
      names.set(id, name);
    }
    return name;
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Lists and the record
// ─────────────────────────────────────────────────────────────────────────────

/** All patients (newest first), each with where they came from and what's still missing. */
export const directory = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "adminPatients:directory");
    const users = await ctx.db
      .query("users")
      .withIndex("by_role", (q) => q.eq("role", "patient"))
      .order("desc")
      .take(DIRECTORY_CAP + 1)
      // Demo patients (convex/demo.ts) are on Admin › Demo
      .then((found) => found.filter((u) => !u.isDemo));
    const open = await ctx.db
      .query("careSignals")
      .withIndex("by_status", (q) => q.eq("status", "open"))
      .take(300);
    const openKind = new Map<string, string>();
    for (const signal of open) if (signal.patientId && !openKind.has(signal.patientId)) openKind.set(signal.patientId, signal.kind);

    const physioName = physioNameCache(ctx);
    // A clinic's own patients show by their ID only (helpers/clinicPatientPrivacy.ts)
    const privacy = adminPatientPrivacy(ctx);
    const rows = [];
    for (const user of users.slice(0, DIRECTORY_CAP)) {
      if (user.deletedAt) continue;
      const facts = await patientFacts(ctx, user, physioName, privacy);
      rows.push({ ...factsRow(facts), lookingForCare: openKind.get(user._id) ?? null });
    }
    return { rows, capped: users.length > DIRECTORY_CAP };
  },
});

/** Everything about one patient, for the drawer. */
export const record = query({
  args: { patientId: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "adminPatients:record");
    const patientId = ctx.db.normalizeId("users", args.patientId);
    const user = patientId ? await ctx.db.get(patientId) : null;
    if (!user || user.role !== "patient") return null;

    const physioName = physioNameCache(ctx);
    const facts = await patientFacts(ctx, user, physioName, adminPatientPrivacy(ctx));
    // profile comes back without address, date of birth and emergency contact for a private patient
    const { profile, intake, referral: _latestReferral, ...summary } = facts;
    const now = Date.now();

    const [referrals, bookings, upcoming, past, journey, signals, relationships] = await Promise.all([
      ctx.db.query("inboundReferrals").withIndex("by_patient", (q) => q.eq("patientId", user._id)).order("desc").take(5),
      ctx.db.query("marketplaceBookings").withIndex("by_patient", (q) => q.eq("patientId", user._id)).order("desc").take(8),
      ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", user._id).gte("startTime", now)).take(4),
      ctx.db.query("appointments").withIndex("by_patient_id_and_time", (q) => q.eq("patientId", user._id).lt("startTime", now)).order("desc").take(4),
      ctx.db.query("joyJourneyEvents").withIndex("by_patient", (q) => q.eq("patientId", user._id)).order("desc").take(12),
      ctx.db.query("careSignals").withIndex("by_patient_kind", (q) => q.eq("patientId", user._id)).take(30),
      ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", user._id)).take(20),
    ]);

    const clinicIds = [...new Set([profile?.clinicId, ...relationships.map((r) => r.clinicId)].filter(Boolean))] as Id<"clinics">[];
    const clinics = await Promise.all(clinicIds.map((id) => ctx.db.get(id)));
    const clinicName = new Map(clinicIds.map((id, i) => [id as string, clinics[i]?.name ?? "Clinic"]));

    const referralRows = await Promise.all(
      referrals.map(async (r) => {
        const doctor = r.referringDoctorId ? await ctx.db.get(r.referringDoctorId) : null;
        return {
          id: r._id,
          from: doctor ? `Dr ${personName(doctor, "Doctor")}` : r.partnerId ? `Partner: ${r.partnerId}` : "Referral",
          condition: r.condition ?? null,
          reason: r.reason?.replace(/_/g, " ") ?? null,
          priority: r.priority ?? null,
          careSetting: r.careSetting ?? r.preferredCareMode ?? null,
          recommendedSessions: r.recommendedSessions ?? null,
          clinicalNotes: r.clinicalNotes ?? null,
          status: r.status,
          createdAt: r._creationTime,
        };
      })
    );

    const bookingRows = await Promise.all(
      bookings.map(async (b) => ({
        id: b._id,
        line: bookingLine(b),
        status: b.bookingStatus,
        paid: b.paymentStatus === "completed",
        test: b.paystackMode === "test",
        physioId: b.physiotherapistId ?? null,
        physioName: b.physiotherapistId ? await physioName(b.physiotherapistId) : null,
        awaitingPhysio: b.bookingStatus === "awaiting_physio" && b.providerResponse === "pending",
        dueAt: b.providerResponseDueAt ?? null,
        createdAt: b.createdAt,
      }))
    );

    const sessionRow = async (a: Doc<"appointments">) => ({
      id: a._id,
      startTime: a.startTime,
      status: a.status,
      online: Boolean(a.isOnline || a.appointmentType === "telehealth"),
      physioName: a.physiotherapistId ? await physioName(a.physiotherapistId) : null,
    });

    const updatedBy = profile?.careDetailsUpdatedBy ? await ctx.db.get(profile.careDetailsUpdatedBy) : null;
    // Joy's intake is clinical: the physio sees it only with the patient's consent, admins always
    const consentGiven = intake?.consent ? intake.consent.shareWithClinician : null;

    return {
      ...summary,
      address: profile?.address ?? null,
      dateOfBirth: profile?.dateOfBirth ?? null,
      ageYears: profile?.ageYears ?? null,
      medicalHistory: profile?.medicalHistorySummary ?? null,
      mainComplaint: profile?.mainComplaint ?? null,
      preferredFormat: profile?.preferredFormat ?? null,
      careTeamNotes: profile?.careTeamNotes ?? null,
      careDetailsUpdatedAt: profile?.careDetailsUpdatedAt ?? null,
      careDetailsUpdatedBy: updatedBy ? personName(updatedBy, "Admin") : null,
      emergencyContact: profile?.emergencyContact ?? null,
      clinicName: profile?.clinicId ? clinicName.get(profile.clinicId) ?? null : null,
      physios: summary.physios.map((p) => ({ ...p, clinicName: p.clinicId ? clinicName.get(p.clinicId) ?? null : null })),
      pastPhysios: await Promise.all(
        relationships
          .filter((r) => r.status !== "active")
          .slice(0, 4)
          .map(async (r) => ({ physioId: r.physiotherapistId, name: await physioName(r.physiotherapistId), source: r.source ?? null, endedAt: r.endDate ?? null }))
      ),
      intake: intake
        ? {
            receivedAt: intake.receivedAt,
            triageLevel: intake.triageLevel ?? null,
            chiefComplaint: intake.chiefComplaint ?? null,
            bodyAreas: intake.bodyAreas ?? [],
            painScore: intake.painScore ?? null,
            onset: intake.onset ?? null,
            duration: intake.duration ?? null,
            redFlags: intake.redFlags ?? [],
            goals: intake.goals ?? null,
            medicalHistory: intake.medicalHistory ?? null,
            medications: intake.medications ?? null,
            answers: intake.answers ?? [],
            clinicianSummary: intake.clinicianSummary ?? null,
            preferredTimes: intake.preferredTimes ?? null,
            language: intake.language ?? null,
            consentGiven,
          }
        : null,
      referrals: referralRows,
      bookings: bookingRows,
      upcoming: await Promise.all(upcoming.map(sessionRow)),
      past: await Promise.all(past.map(sessionRow)),
      journey: journey.map((e) => ({ stage: e.stage, occurredAt: e.occurredAt, note: e.note ?? null, source: e.source })),
      // Physio profiles they opened on Find a Physio, newest first
      viewedPhysios: await recentPatientViews(ctx, user._id, 8),
      // Their latest "Help me choose a physio" answers
      helpRequest: (() => {
        const asked = signals.filter((s) => s.kind === "help_choosing" && s.request).sort((a, b) => b.createdAt - a.createdAt)[0];
        return asked?.request ? { ...asked.request, askedAt: asked.createdAt, open: asked.status === "open" } : null;
      })(),
      signals: signals
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 6)
        .map((s) => ({
          id: s._id,
          kind: s.kind,
          status: s.status,
          detail: s.detail,
          createdAt: s.createdAt,
          handledNote: s.handledNote ?? null,
          // The care team's follow-up notes on this case, newest first (careQueue.adminAddNote)
          followUps: (s.followUps ?? []).slice(-5).reverse().map((f) => ({ at: f.at, outcome: f.outcome ?? null, text: f.text })),
        })),
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// What the team learns on a call
// ─────────────────────────────────────────────────────────────────────────────

const clean = (value: string | undefined, max: number) => {
  const text = value?.trim().slice(0, max);
  return text ? text : undefined;
};

export const updateDetails = mutation({
  args: {
    patientId: v.id("users"),
    // Send only what changed; an empty string clears a field
    dateOfBirth: v.optional(v.string()),
    ageYears: v.optional(v.union(v.number(), v.null())),
    gender: v.optional(v.union(v.literal("male"), v.literal("female"), v.literal("other"), v.literal("prefer_not_to_say"), v.null())),
    preferredLanguage: v.optional(v.string()),
    state: v.optional(v.string()),
    city: v.optional(v.string()),
    area: v.optional(v.string()),
    address: v.optional(v.string()),
    mainComplaint: v.optional(v.string()),
    preferredFormat: v.optional(v.union(format, v.null())),
    careTeamNotes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:updateDetails");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient") throw new ConvexError("Patient not found.");

    const patch: Partial<WithoutSystemFields<Doc<"patientProfiles">>> = {};
    const text = (key: "preferredLanguage" | "state" | "city" | "area" | "address" | "mainComplaint" | "careTeamNotes", max: number) => {
      const value = args[key];
      if (value !== undefined) (patch as Record<string, unknown>)[key] = clean(value, max);
    };
    text("preferredLanguage", 40);
    text("state", 40);
    text("city", 60);
    text("area", 80);
    text("address", 300);
    text("mainComplaint", 300);
    text("careTeamNotes", 2000);

    if (args.dateOfBirth !== undefined) {
      const dob = args.dateOfBirth.trim();
      if (dob && !/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new ConvexError("Use a date like 1980-04-23.");
      if (dob && (Date.parse(dob) > Date.now() || Date.parse(dob) < Date.parse("1900-01-01"))) throw new ConvexError("That date of birth doesn't look right.");
      patch.dateOfBirth = dob || undefined;
    }
    if (args.ageYears !== undefined) {
      if (args.ageYears !== null && (!Number.isInteger(args.ageYears) || args.ageYears < 0 || args.ageYears > 120)) {
        throw new ConvexError("Age must be a whole number from 0 to 120.");
      }
      patch.ageYears = args.ageYears ?? undefined;
      patch.ageRecordedAt = args.ageYears === null ? undefined : Date.now();
    }
    if (args.gender !== undefined) patch.gender = args.gender ?? undefined;
    if (args.preferredFormat !== undefined) patch.preferredFormat = args.preferredFormat ?? undefined;
    patch.careDetailsUpdatedAt = Date.now();
    patch.careDetailsUpdatedBy = admin._id;

    const profile =
      (patient.patientProfileId ? await ctx.db.get(patient.patientProfileId) : null) ??
      (await ctx.db.query("patientProfiles").withIndex("by_user_id", (q) => q.eq("userId", patient._id)).first());
    if (profile) {
      await ctx.db.patch(profile._id, patch);
    } else {
      const profileId = await ctx.db.insert("patientProfiles", { userId: patient._id, country: "Nigeria", ...patch });
      await ctx.db.patch(patient._id, { patientProfileId: profileId });
    }
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Suggested physios
// ─────────────────────────────────────────────────────────────────────────────

type Candidate = {
  userId: Id<"users">;
  name: string;
  imageUrl: string | null;
  rehabifyId: string | null;
  location: string | null;
  specializations: string[];
  languages: string[];
  formats: string[];
  offersFormat: boolean;
  coversArea: boolean;
  sameState: boolean;
  speaksLanguage: boolean;
  specialtyMatch: boolean;
  booked7d: number;
  recentReferrals: number;
  acceptRate: number | null;
  rating: number | null;
  phone: string | null;
};

const norm = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
// "Orthopaedic" matches "Orthopedic" and the MSK_ORTHOPAEDIC tag; "Women's" matches "Womens"
const spelling = (value: string | null | undefined) =>
  norm(value).replace(/ae/g, "e").replace(/['’]/g, "").replace(/[\s_]+/g, " ");

/** Every network physio who could see patients, with how well they fit this one. */
export const candidatePool = internalQuery({
  args: { patientId: v.id("users"), format, specialty: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ patient: { state: string | null; city: string | null; area: string | null; language: string | null; zone: string | null }; candidates: Candidate[] }> => {
    const user = await ctx.db.get(args.patientId);
    if (!user || user.role !== "patient") throw new ConvexError("Patient not found.");
    const facts = await patientFacts(ctx, user);
    const zones = await ctx.db.query("travelZones").collect();
    // Travel zones are per city ("Lagos"); a patient may have given the city or only the state
    const activeZones = zones.filter((z) => z.active);
    const zone = facts.area
      ? zoneForArea(activeZones, facts.city ?? facts.state ?? "", facts.area) ?? (facts.state ? zoneForArea(activeZones, facts.state, facts.area) : null)
      : null;
    const now = Date.now();
    const want = spelling(args.specialty);
    const place = [facts.state, facts.city].map(norm).filter(Boolean);

    const profiles = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_marketplace_availability", (q) => q.eq("isAvailableOnMarketplace", true))
      .collect();
    const candidates: Candidate[] = [];
    for (const profile of profiles) {
      const physio = await ctx.db.get(profile.userId);
      if (!physio || physio.deletedAt || physio.role !== "physiotherapist" || isAccountSuspended(physio)) continue;
      if (!(await isJoyProviderEligible(ctx, profile))) continue;

      const formats =
        profile.joyServiceModes && profile.joyServiceModes.length
          ? [...profile.joyServiceModes]
          : [...(profile.offersOnlineSessions !== false ? ["online"] : []), ...(profile.offersInPersonSessions ? ["home_visit"] : [])];
      const location = profile.location ?? null;
      const servedPlaces = [location, ...(profile.joyServiceAreas ?? [])].map(norm).filter(Boolean);
      const specializations = (profile.specializations ?? []).slice(0, 6);
      const tags = controlledTags(profile).map((t) => t.toLowerCase());

      const upcoming = await ctx.db
        .query("appointments")
        .withIndex("by_physiotherapist_id_and_time", (q) => q.eq("physiotherapistId", profile.userId).gte("startTime", now).lt("startTime", now + 7 * DAY))
        .take(60);
      const bookings = await ctx.db
        .query("marketplaceBookings")
        .withIndex("by_physiotherapist", (q) => q.eq("physiotherapistId", profile.userId))
        .order("desc")
        .take(100);
      const paid = bookings.filter((b) => b.paymentStatus === "completed" && b.paystackMode !== "test");
      const answered = paid.filter((b) => (b.paidAt ?? b.createdAt) >= now - 90 * DAY && (b.providerResponse === "accepted" || b.providerResponse === "rejected"));

      candidates.push({
        userId: profile.userId,
        name: personName(physio, "Physiotherapist"),
        imageUrl: physio.imageUrl ?? null,
        rehabifyId: physio.staffNumber ?? null,
        location,
        specializations,
        languages: profile.languagesSpoken ?? [],
        formats,
        offersFormat: formats.includes(args.format),
        coversArea: Boolean(zone && (profile.coveredZoneIds ?? []).includes(zone._id)),
        sameState: place.length > 0 && servedPlaces.some((p) => place.some((w) => p.includes(w) || w.includes(p))),
        speaksLanguage: speaksLanguage(profile.languagesSpoken, facts.language ?? undefined),
        specialtyMatch: Boolean(want) && [...specializations, ...tags].some((s) => spelling(s).includes(want)),
        booked7d: upcoming.filter((a) => a.status !== "cancelled_by_patient" && a.status !== "cancelled_by_therapist").length,
        recentReferrals: paid.filter((b) => (b.paidAt ?? b.createdAt) >= now - 30 * DAY).length,
        acceptRate: answered.length ? answered.filter((b) => b.providerResponse === "accepted").length / answered.length : null,
        rating: (profile.reviewCount ?? 0) >= 3 ? profile.averageRating ?? null : null,
        phone: physio.phoneNumber ?? null,
      });
    }
    return {
      patient: { state: facts.state, city: facts.city, area: facts.area, language: facts.language, zone: zone?.name ?? null },
      candidates,
    };
  },
});

const poolRef = makeFunctionReference<
  "query",
  { patientId: Id<"users">; format: "online" | "home_visit" | "clinic"; specialty?: string },
  { patient: { state: string | null; city: string | null; area: string | null; language: string | null; zone: string | null }; candidates: Candidate[] }
>("adminPatients:candidatePool");
const slotsRef = makeFunctionReference<
  "query",
  { physiotherapistId: Id<"users">; startDate: number; endDate: number; sessionDuration?: number },
  Array<{ start: number; end: number }>
>("calendar/availability:getAvailableSlotsInternal");
const requireAdminRef = makeFunctionReference<"query", Record<string, never>, { ok: boolean }>("adminPatients:assertAdmin");

export const assertAdmin = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "adminPatients:assertAdmin");
    return { ok: true };
  },
});

/**
 * Network physios for this patient, best first: offers the format, then local (travel zone for a
 * home visit, same state otherwise), specialty, the earliest free time in the next 7 days, spare
 * capacity, and fewer recent referrals on a tie (the owner's matching rules). Physios who don't
 * fit everything are still listed with what's missing, so the team can decide.
 */
export const suggestPhysios = action({
  args: { patientId: v.id("users"), format, specialty: v.optional(v.string()), withinDays: v.optional(v.number()) },
  handler: async (ctx, args) => {
    await ctx.runQuery(requireAdminRef, {});
    const { patient, candidates } = await ctx.runQuery(poolRef, { patientId: args.patientId, format: args.format, specialty: args.specialty });
    const local = (c: Candidate) => (args.format === "home_visit" ? c.coversArea : c.coversArea || c.sameState);
    const shortlist = [...candidates]
      .sort(
        (a, b) =>
          Number(b.offersFormat) - Number(a.offersFormat) ||
          Number(local(b)) - Number(local(a)) ||
          Number(b.specialtyMatch) - Number(a.specialtyMatch) ||
          Number(b.speaksLanguage) - Number(a.speaksLanguage) ||
          a.recentReferrals - b.recentReferrals
      )
      .slice(0, 16);

    const now = Date.now();
    const start = now + 2 * HOUR + 5 * 60_000;
    const end = now + Math.min(Math.max(args.withinDays ?? 7, 1), 14) * DAY;
    const withSlots = [];
    for (const c of shortlist) {
      let slots: Array<{ start: number; end: number }> = [];
      try {
        slots = await ctx.runQuery(slotsRef, { physiotherapistId: c.userId, startDate: start, endDate: end });
      } catch {
        slots = [];
      }
      const free = slots.filter((s) => s.start >= start && s.start < end).sort((a, b) => a.start - b.start);
      withSlots.push({ ...c, nextSlot: free[0]?.start ?? null, freeSlots: free.length });
    }

    const ranked = withSlots.sort(
      (a, b) =>
        Number(b.offersFormat) - Number(a.offersFormat) ||
        Number(local(b)) - Number(local(a)) ||
        Number(b.specialtyMatch) - Number(a.specialtyMatch) ||
        Number(b.nextSlot !== null) - Number(a.nextSlot !== null) ||
        Math.floor((a.nextSlot ?? Infinity) / (2 * HOUR)) - Math.floor((b.nextSlot ?? Infinity) / (2 * HOUR)) ||
        a.booked7d - b.booked7d ||
        a.recentReferrals - b.recentReferrals
    );

    const formatWord = args.format === "home_visit" ? "home visits" : args.format === "clinic" ? "clinic visits" : "video sessions";
    return {
      patient,
      considered: candidates.length,
      physios: ranked.slice(0, 8).map((c) => {
        const fits: string[] = [];
        const gaps: string[] = [];
        (c.offersFormat ? fits : gaps).push(c.offersFormat ? `Offers ${formatWord}` : `Doesn't list ${formatWord}`);
        if (args.format === "home_visit") {
          if (c.coversArea) fits.push(`Covers ${patient.zone ?? patient.area}`);
          else gaps.push(patient.area ? `Doesn't cover ${patient.area}` : "Patient's area unknown");
        } else if (c.coversArea || c.sameState) fits.push("Near the patient");
        if (args.specialty) (c.specialtyMatch ? fits : gaps).push(c.specialtyMatch ? `${args.specialty} specialty` : `No ${args.specialty} specialty listed`);
        if (!c.speaksLanguage) gaps.push(`Doesn't list ${patient.language}`);
        if (c.nextSlot === null) gaps.push(`No free time in the next ${Math.round((end - now) / DAY)} days`);
        return {
          userId: c.userId,
          name: c.name,
          imageUrl: c.imageUrl,
          rehabifyId: c.rehabifyId,
          location: c.location,
          specializations: c.specializations,
          languages: c.languages,
          formats: c.formats,
          nextSlot: c.nextSlot,
          freeSlots: c.freeSlots,
          booked7d: c.booked7d,
          recentReferrals: c.recentReferrals,
          acceptRate: c.acceptRate,
          rating: c.rating,
          phone: c.phone,
          fits,
          gaps,
        };
      }),
    };
  },
});

const PHYSIO_SEARCH_SCAN = 2000;
const PHYSIO_SEARCH_LIMIT = 12;

/**
 * Find any physio by name, phone, email or RH-C ID, so the team can pair someone the suggestions
 * don't show (they list only the best 8 live network physios). Each result says what doesn't fit,
 * so the team decides with eyes open; the server still refuses suspended accounts.
 */
export const searchPhysios = query({
  args: { query: v.string(), format: v.optional(format) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "adminPatients:searchPhysios");
    const term = args.query.trim();
    if (term.length < 2) return { physios: [], more: false, scanned: 0, capped: false };

    let found: Doc<"users">[] = [];
    let scanned = 0;
    let capped = false;
    const rehabifyId = parseRehabifyId(term);
    // An account or profile ID copied from their admin record
    const userId = ctx.db.normalizeId("users", term);
    const profileId = ctx.db.normalizeId("physiotherapistProfiles", term);
    if (rehabifyId) {
      const user = await findUserByRehabifyId(ctx, rehabifyId);
      found = user ? [user] : [];
    } else if (userId || profileId) {
      const ownerId = userId ?? (profileId ? (await ctx.db.get(profileId))?.userId : undefined);
      const user = ownerId ? await ctx.db.get(ownerId) : null;
      found = user ? [user] : [];
    } else if (term.includes("@")) {
      const variants = Array.from(new Set([term, term.toLowerCase()]));
      for (const email of variants) {
        found.push(...(await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).take(5)));
      }
    } else {
      const all = await ctx.db
        .query("users")
        .withIndex("by_role", (q) => q.eq("role", "physiotherapist"))
        .order("desc")
        .take(PHYSIO_SEARCH_SCAN + 1);
      capped = all.length > PHYSIO_SEARCH_SCAN;
      scanned = Math.min(all.length, PHYSIO_SEARCH_SCAN);
      const words = norm(term).split(/\s+/).filter(Boolean);
      const digits = term.replace(/\D/g, "");
      // Phone: match on the last 10 digits so 0803…, 234803… and +234 803… all find the same person
      const phoneTail = digits.length >= 6 && digits.length === term.replace(/[\s()+.-]/g, "").length ? digits.slice(-10) : null;
      found = all.slice(0, PHYSIO_SEARCH_SCAN).filter((u) => {
        // Digits only: their phone, or the number part of their RH-C ID ("100016")
        if (phoneTail) return (u.phoneNumber ?? "").replace(/\D/g, "").includes(phoneTail) || matchesRehabifyId(u.staffNumber, term);
        const hay = norm([u.firstName, u.lastName, u.email].filter(Boolean).join(" "));
        return words.every((w) => hay.includes(w)) || matchesRehabifyId(u.staffNumber, term);
      });
    }

    const seen = new Set<string>();
    const physios = found.filter((u) => {
      if (seen.has(u._id) || u.role !== "physiotherapist" || u.deletedAt || u.isDemo) return false;
      seen.add(u._id);
      return true;
    });

    const formatWord = args.format === "home_visit" ? "home visits" : args.format === "clinic" ? "clinic visits" : "video sessions";
    const results = [];
    for (const physio of physios.slice(0, PHYSIO_SEARCH_LIMIT)) {
      const profile = await ctx.db
        .query("physiotherapistProfiles")
        .withIndex("by_user_id", (q) => q.eq("userId", physio._id))
        .first();
      const approval = await ctx.db
        .query("accountApprovalStatus")
        .withIndex("by_user_id", (q) => q.eq("userId", physio._id))
        .first();
      const clinic = profile?.clinicId ? await ctx.db.get(profile.clinicId) : null;
      const suspended = isAccountSuspended(physio);
      const formats = profile
        ? profile.joyServiceModes && profile.joyServiceModes.length
          ? [...profile.joyServiceModes]
          : [...(profile.offersOnlineSessions !== false ? ["online"] : []), ...(profile.offersInPersonSessions ? ["home_visit"] : [])]
        : [];

      const fits: string[] = [];
      const gaps: string[] = [];
      if (suspended) gaps.push("Account suspended");
      if (!profile) gaps.push("Hasn't finished their profile");
      if (approval?.status !== "approved") gaps.push(approval?.status === "declined" ? "Declined" : "Not approved yet");
      if (clinic || profile?.clinicId) gaps.push(`Works for ${clinic?.name ?? "a clinic"}`);
      else if (isIndependentPractice(profile ?? null)) gaps.push("Own practice only (not Rehabify network)");
      if (profile && !profile.isAvailableOnMarketplace) gaps.push("Hidden from Find a Physio");
      if (args.format && profile) (formats.includes(args.format) ? fits : gaps).push(formats.includes(args.format) ? `Offers ${formatWord}` : `Doesn't list ${formatWord}`);
      if (!gaps.length) fits.unshift("Rehabify network");

      results.push({
        userId: physio._id,
        name: personName(physio, "Physiotherapist"),
        imageUrl: physio.imageUrl ?? null,
        rehabifyId: physio.staffNumber ?? null,
        location: profile?.location ?? null,
        specializations: (profile?.specializations ?? []).slice(0, 3),
        formats,
        canPair: !suspended,
        fits,
        gaps,
      });
    }
    return { physios: results, more: physios.length > PHYSIO_SEARCH_LIMIT, scanned, capped };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Pairing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Pair a patient with a physio: an active link (Rehabify Care, so later sessions bill through
 * Rehabify), the physio told by app, phone and email with what we know, the patient told in the
 * app, and the patient's open "looking for care" items closed. A paid booking still waiting on a
 * physio is moved with Bookings › reassign instead, so its money goes with it.
 */
export const pairWithPhysio = mutation({
  args: { patientId: v.id("users"), physiotherapistId: v.id("users"), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:pairWithPhysio");
    const patient = await ctx.db.get(args.patientId);
    const physio = await ctx.db.get(args.physiotherapistId);
    if (!patient || patient.role !== "patient" || patient.deletedAt) throw new ConvexError("Patient not found.");
    if (!physio || physio.role !== "physiotherapist" || physio.deletedAt) throw new ConvexError("Physiotherapist not found.");
    if (isAccountSuspended(physio)) throw new ConvexError("This physiotherapist's account is suspended.");
    // A clinic's private patient isn't Rehabify's to pair: pairing would make them a Rehabify Care
    // patient (and show their details) without the clinic or the patient asking
    const privacy = await adminPatientPrivacy(ctx).of(patient);
    if (privacy.view !== "open") {
      throw new ConvexError(
        `This patient belongs to ${privacy.clinicNames.join(" and ") || "a clinic"}, which keeps its patients private. The clinic can refer them to Rehabify, or the patient can book through Find a Physio or Joy.`
      );
    }

    const facts = await patientFacts(ctx, patient);
    const note = args.note?.trim().slice(0, 300);
    const now = Date.now();
    const relationships = await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .take(50);
    const existing = relationships.filter((r) => r.physiotherapistId === physio._id).sort((a, b) => b.startDate - a.startDate)[0];
    if (existing?.status === "active") {
      const own = !existing.clinicId && !(await isRehabifyCare(ctx, patient._id, physio._id));
      throw new ConvexError(
        own
          ? `${facts.name} is already with ${personName(physio, "this physio")} as their own patient. If Rehabify sent them, use "Make Rehabify Care" next to the physio in Their physio.`
          : `${facts.name} is already with ${personName(physio, "this physio")}.`
      );
    }
    const otherActive = relationships.some((r) => r.status === "active" && r.physiotherapistId !== physio._id);
    const pairedNote = `Paired by the Rehabify care team (${personName(admin, "Admin")})${note ? `: ${note}` : ""}`;
    const source = facts.fromJoy ? ("joy_whatsapp" as const) : ("marketplace" as const);

    if (existing) {
      await ctx.db.patch(existing._id, { status: "active", endDate: undefined, startDate: now, notes: pairedNote, ...(existing.clinicId ? {} : { source }) });
    } else {
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId: patient._id,
        physiotherapistId: physio._id,
        status: "active",
        isPrimaryPhysiotherapist: !otherActive,
        startDate: now,
        notes: pairedNote,
        source,
      });
      // Joy Wellbeing stops (quietly) once a clinic or independent physio looks after them
      await noteCareLinkForWellbeing(ctx, patient._id);
    }

    // Tell the physio what we know, so they can call and book
    const facts1 = [
      facts.complaint ? `Complaint: ${facts.complaint}` : null,
      facts.age !== null ? `Age ${facts.age}` : null,
      [facts.area, facts.city, facts.state].filter(Boolean).join(", ") || null,
      facts.format ? (facts.format === "home_visit" ? "Wants a home visit" : facts.format === "online" ? "Wants a video session" : "Wants a clinic visit") : null,
      facts.phone ? `Phone ${facts.phone}` : null,
    ].filter(Boolean) as string[];
    const link = `/dashboard/physiotherapist/patients/${patient._id}`;
    const body = `${facts.name}${facts1.length ? ` · ${facts1.join(" · ")}` : ""}. Please contact them today and book their first session.`;
    await insertNotification(ctx, {
      userId: physio._id,
      type: "referral_assigned",
      priority: "high",
      status: "pending",
      payload: { title: "Rehabify paired you with a new patient", body, link, data: { entityType: "patient", entityId: patient._id, actionUrl: link } },
      createdAt: now,
    });
    const physioEmail = reachableEmail(physio.email);
    if (physioEmail) {
      await ctx.scheduler.runAfter(0, sendEmail, {
        to: physioEmail,
        subject: "Rehabify paired you with a new patient",
        greetingName: physio.firstName,
        heading: "You have a new patient",
        paragraphs: [
          `The Rehabify care team has paired you with ${facts.name}.`,
          ...facts1,
          ...(note ? [`From the care team: ${note}`] : []),
          "Please contact them today and book their first session.",
        ],
        buttonLabel: "Open their record",
        buttonUrl: appLink(link),
      });
    }
    await insertNotification(ctx, {
      userId: patient._id,
      type: "referral_assigned",
      priority: "medium",
      status: "pending",
      payload: {
        title: "We've found your physiotherapist",
        body: `${personName(physio, "Your physiotherapist")} will contact you to book your first session.`,
        link: "/dashboard/patient",
      },
      createdAt: now,
    });

    // The patient isn't waiting any more
    const signals = await ctx.db.query("careSignals").withIndex("by_patient_kind", (q) => q.eq("patientId", patient._id)).take(30);
    for (const signal of signals) {
      if (signal.status === "open" && signal.kind !== "awaiting_physio" && signal.kind !== "unpaid_checkout") {
        await closeCareSignal(ctx, signal, `Paired with ${personName(physio, "a physio")}`, admin._id);
      }
    }
    return { ok: true, physioName: personName(physio, "the physio") };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Adding a patient by hand, and what they paid (owner, 17 Dec 2026)
// ─────────────────────────────────────────────────────────────────────────────

const NAME_MAX = 60;
const randomPart = () => Math.random().toString(36).slice(2, 7);

/**
 * Add a patient the care team heard from directly (a call, a walk-in, a WhatsApp to the team).
 * Their record opens next, where the team pairs them with a physio (Their physio) and records what
 * they paid (Paid sessions). Nothing is sent to the patient; their physio sends their link.
 * A patient already on Rehabify with this phone number or email is returned instead, unless the
 * number is shared (a family phone) and the admin says so.
 */
export const createPatient = mutation({
  args: {
    firstName: v.string(),
    lastName: v.string(),
    phoneNumber: v.string(),
    email: v.optional(v.string()),
    gender: v.optional(v.union(v.literal("male"), v.literal("female"), v.literal("other"), v.literal("prefer_not_to_say"))),
    ageYears: v.optional(v.number()),
    state: v.optional(v.string()),
    city: v.optional(v.string()),
    area: v.optional(v.string()),
    address: v.optional(v.string()),
    mainComplaint: v.optional(v.string()),
    preferredFormat: v.optional(format),
    careTeamNotes: v.optional(v.string()),
    // Another patient uses this number (a family phone): add them anyway
    sharedPhone: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:createPatient");
    const firstName = clean(args.firstName, NAME_MAX);
    const lastName = clean(args.lastName, NAME_MAX);
    if (!firstName || !lastName) throw new ConvexError("Enter their first and last name.");
    const phoneNumber = normalizePhone(args.phoneNumber);
    if (!phoneNumber) throw new ConvexError("That phone number doesn't look right. Check it, e.g. 0803 123 4567.");
    const email = args.email?.trim().toLowerCase() || undefined;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ConvexError("That email address doesn't look right. Check it, or leave it empty.");
    if (args.ageYears !== undefined && (!Number.isInteger(args.ageYears) || args.ageYears < 0 || args.ageYears > 120)) {
      throw new ConvexError("Age must be a whole number from 0 to 120.");
    }

    // Already on Rehabify? Open them instead of making a second record (shown as the admin may see them)
    const privacy = adminPatientPrivacy(ctx);
    const existingOf = async (patient: Doc<"users">, why: "email" | "phone") => ({
      existing: { patientId: patient._id, name: await privacy.name(patient), patientNumber: patient.patientNumber ?? null, why },
    });
    if (email) {
      const byEmail = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).first();
      if (byEmail && byEmail.role !== "patient") throw new ConvexError("This email belongs to a staff or physio account. Use the patient's own email, or leave it empty.");
      if (byEmail && !byEmail.deletedAt) return await existingOf(byEmail, "email");
    }
    const samePhone = (await patientsByPhone(ctx, phoneNumber)).filter((p) => !p.deletedAt);
    if (samePhone.length > 0 && !args.sharedPhone) return await existingOf(samePhone[0], "phone");

    const now = Date.now();
    // A record made before the patient has a login (isPlaceholderUser); their physio's link sets one up
    const patientId = await ctx.db.insert("users", {
      clerkId: `rehabify_ref_admin_${now}_${randomPart()}`,
      email,
      firstName,
      lastName,
      phoneNumber,
      role: "patient",
      onboarded: true,
      status: "active",
      joinedAt: now,
    });
    const profileId = await ctx.db.insert("patientProfiles", {
      userId: patientId,
      country: "Nigeria",
      gender: args.gender ?? "prefer_not_to_say",
      ageYears: args.ageYears,
      ageRecordedAt: args.ageYears !== undefined ? now : undefined,
      state: clean(args.state, 40),
      city: clean(args.city, 60),
      area: clean(args.area, 80),
      address: clean(args.address, 300),
      mainComplaint: clean(args.mainComplaint, 300),
      preferredFormat: args.preferredFormat,
      careTeamNotes: clean(
        [`Added by the Rehabify care team (${personName(admin, "Admin")})`, args.careTeamNotes?.trim()].filter(Boolean).join(": "),
        2000
      ),
      careDetailsUpdatedAt: now,
      careDetailsUpdatedBy: admin._id,
    });
    await ctx.db.patch(patientId, { patientProfileId: profileId });
    const { patientNumber } = await ensureUserNumbers(ctx, patientId);
    return { created: { patientId, patientNumber: patientNumber ?? null } };
  },
});

const PAY_METHOD = v.union(v.literal("bank_transfer"), v.literal("cash"), v.literal("pos"));
const PAY_METHOD_LABEL: Record<Doc<"prepaidCare">["method"], string> = { bank_transfer: "Bank transfer", cash: "Cash", pos: "Card at POS", paystack: "Paid online" };
const MAX_PREPAID_SESSIONS = 30;
const MAX_PREPAID_KOBO = 10_000_000 * 100; // ₦10m

/** The patient's physios who see them as Rehabify Care (sessions billed through Rehabify). */
/**
 * The patient's active physios who added them as their own patient (not Rehabify Care, not a
 * clinic's): Rehabify doesn't bill those, so invoices and Paid sessions explain why and point to
 * "Make Rehabify Care".
 */
export async function ownPatientPhysiosOf(ctx: QueryCtx, patientId: Id<"users">) {
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", patientId)).take(50);
  const ids = [...new Set(rels.filter((r) => r.status === "active" && !r.clinicId).map((r) => r.physiotherapistId))];
  const out: { physioId: Id<"users">; name: string }[] = [];
  for (const id of ids) {
    if (await isRehabifyCare(ctx, patientId, id)) continue;
    out.push({ physioId: id, name: personName(await ctx.db.get(id), "Physiotherapist") });
  }
  return out;
}

/**
 * Rehabify sent this patient, but their physio added them as their own: make the link Rehabify
 * Care, so their sessions are booked and paid through Rehabify (invoices, Paid sessions, Rehabify
 * prices) and the physio earns their usual payout. The physio is told. Visits already booked
 * between them stay as they were. A clinic's patient is never changed here.
 */
export const makeRehabifyCare = mutation({
  args: { patientId: v.id("users"), physiotherapistId: v.id("users"), reason: v.string() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:makeRehabifyCare");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient" || patient.deletedAt) throw new ConvexError("Patient not found.");
    if ((await adminPatientPrivacy(ctx).of(patient)).view !== "open") {
      throw new ConvexError("This patient belongs to a clinic that keeps its patients private. The clinic can refer them to Rehabify.");
    }
    const physio = await ctx.db.get(args.physiotherapistId);
    if (!physio || physio.role !== "physiotherapist" || physio.deletedAt) throw new ConvexError("Physiotherapist not found.");
    const reason = clean(args.reason, 300);
    if (!reason || reason.length < 3) throw new ConvexError("Say how Rehabify sent them (e.g. \"Paired by Miracle on WhatsApp, paid by transfer\").");

    const rows = await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient_and_physiotherapist", (q) => q.eq("patientId", patient._id).eq("physiotherapistId", physio._id))
      .take(10);
    const link = rows.filter((r) => r.status === "active").sort((a, b) => b.startDate - a.startDate)[0];
    if (!link) throw new ConvexError(`${personName(patient, "They")} aren't with ${personName(physio, "this physio")}. Pair them instead.`);
    if (link.clinicId) throw new ConvexError("This is a clinic's patient. The clinic bills them itself.");
    if (await isRehabifyCare(ctx, patient._id, physio._id)) return { ok: true, already: true };

    const now = Date.now();
    const note = `Made Rehabify Care by ${personName(admin, "the Rehabify team")} on ${new Date(now).toISOString().slice(0, 10)} (was ${link.source ?? "linked"}): ${reason}`;
    await ctx.db.patch(link._id, { source: "marketplace", notes: [link.notes, note].filter(Boolean).join("\n").slice(-1000) });

    const patientName = personName(patient, "Your patient");
    const recordLink = `/dashboard/physiotherapist/patients/${patient._id}`;
    const body = `Rehabify arranged your care for ${patientName}, so they're now a Rehabify Care patient: their sessions are booked and paid through Rehabify, and you're paid your usual payout for each one. Visits already booked stay as they are.`;
    await insertNotification(ctx, {
      userId: physio._id,
      type: "referral_assigned",
      priority: "high",
      status: "pending",
      payload: { title: `${patientName} is now a Rehabify Care patient`, body, link: recordLink, data: { entityType: "patient", entityId: patient._id, actionUrl: recordLink } },
      createdAt: now,
    });
    const physioEmail = reachableEmail(physio.email);
    if (physioEmail) {
      await ctx.scheduler.runAfter(0, sendEmail, {
        to: physioEmail,
        subject: `${patientName} is now a Rehabify Care patient`,
        greetingName: physio.firstName,
        heading: "A Rehabify Care patient",
        paragraphs: [
          `Rehabify arranged your care for ${patientName}, so we've marked them as a Rehabify Care patient.`,
          "Their sessions are now booked and paid through Rehabify at Rehabify's prices, and you're paid your usual payout once each session is done. Visits already booked between you stay as they are.",
          "If you think this is a mistake, reply to this email or call the care team on 0806 152 5811.",
        ],
        buttonLabel: "Open their record",
        buttonUrl: appLink(recordLink),
      });
    }
    return { ok: true, already: false };
  },
});

export async function rehabifyPhysiosOf(ctx: QueryCtx, patientId: Id<"users">) {
  const rels = await ctx.db.query("patientPhysiotherapistRelationships").withIndex("by_patient", (q) => q.eq("patientId", patientId)).take(50);
  const ids = [...new Set(rels.filter((r) => r.status === "active" && !r.clinicId).map((r) => r.physiotherapistId))];
  const out: { physioId: Id<"users">; name: string }[] = [];
  for (const id of ids) {
    if (!(await isRehabifyCare(ctx, patientId, id))) continue;
    out.push({ physioId: id, name: personName(await ctx.db.get(id), "Physiotherapist") });
  }
  return out;
}

/** Paid sessions on a patient's record: what was paid, used and left, plus what the form needs. */
export const prepaidSessions = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "adminPatients:prepaidSessions");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient") return null;
    // A clinic's private patient isn't Rehabify's to bill
    if ((await adminPatientPrivacy(ctx).of(patient)).view !== "open") return { allowed: false as const };
    const { tariffs } = await loadTariffs(ctx);
    const services = BOOKABLE_SERVICE_IDS.filter((id) => tariffs[id].active).map((id) => ({
      id,
      name: getService(id)?.name ?? id,
      mode: getService(id)?.mode ?? "virtual",
      priceKobo: tariffs[id].priceKobo,
      payoutKobo: tariffs[id].payoutKobo,
      travelApplies: tariffs[id].travelApplies,
    }));
    const credits = await ctx.db.query("prepaidCare").withIndex("by_patient", (q) => q.eq("patientId", patient._id)).order("desc").take(50);
    const rows = await Promise.all(
      credits.map(async (credit) => {
        const used = await prepaidSessionsUsed(ctx, credit);
        return {
          id: credit._id,
          physioName: personName(await ctx.db.get(credit.physiotherapistId), "Physiotherapist"),
          serviceName: getService(credit.serviceId)?.name ?? credit.serviceId,
          sessionsPaid: credit.sessionsPaid,
          used,
          left: credit.status === "active" ? Math.max(0, credit.sessionsPaid - used) : 0,
          amountPaidKobo: credit.amountPaidKobo,
          method: PAY_METHOD_LABEL[credit.method],
          paidAt: credit.paidAt,
          reference: credit.reference ?? null,
          note: credit.note ?? null,
          status: credit.status,
          recordedBy: personName(await ctx.db.get(credit.recordedBy), "Admin"),
        };
      })
    );
    return {
      allowed: true as const,
      physios: await rehabifyPhysiosOf(ctx, patient._id),
      ownLinks: await ownPatientPhysiosOf(ctx, patient._id),
      services,
      credits: rows,
      // Session packages bought from their clinic or physio (sessionTags.ts: the calendars' "3/10")
      packages: await packagesForAdmin(ctx, patient._id),
    };
  },
});

/**
 * Record what a patient paid Rehabify outside the app, as prepaid sessions with their physio. The
 * physio books them with no payment step and gets their usual payout after each; the patient gets
 * a receipt for the whole amount. The amount can differ from the price list (a package price).
 */
export const recordPrepaidSessions = mutation({
  args: {
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    serviceId: v.string(),
    sessions: v.number(),
    amountNaira: v.number(),
    method: PAY_METHOD,
    paidOn: v.string(), // YYYY-MM-DD, Lagos
    reference: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:recordPrepaidSessions");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient" || patient.deletedAt) throw new ConvexError("Patient not found.");
    if ((await adminPatientPrivacy(ctx).of(patient)).view !== "open") {
      throw new ConvexError("This patient belongs to a clinic that keeps its patients private. The clinic records its own payments.");
    }
    const physio = await ctx.db.get(args.physiotherapistId);
    if (!physio || physio.role !== "physiotherapist" || physio.deletedAt) throw new ConvexError("Physiotherapist not found.");
    if (!(await rehabifyPhysiosOf(ctx, patient._id)).some((p) => p.physioId === physio._id)) {
      throw new ConvexError(
        `${personName(physio, "This physio")} isn't their Rehabify Care physio. Pair them, or if the physio added them as their own patient, use "Make Rehabify Care" in Their physio.`
      );
    }
    if (!isBookableServiceId(args.serviceId)) throw new ConvexError("Choose a Rehabify service.");
    const { tariffs } = await loadTariffs(ctx);
    if (!tariffs[args.serviceId].active) throw new ConvexError("That service is switched off in Pricing.");
    const service = getService(args.serviceId)!;
    if (!Number.isInteger(args.sessions) || args.sessions < 1 || args.sessions > MAX_PREPAID_SESSIONS) {
      throw new ConvexError(`Sessions must be a whole number from 1 to ${MAX_PREPAID_SESSIONS}.`);
    }
    const amountPaidKobo = Math.round(args.amountNaira * 100);
    if (!Number.isFinite(amountPaidKobo) || amountPaidKobo < args.sessions * 100) throw new ConvexError("Enter the amount they paid.");
    if (amountPaidKobo > MAX_PREPAID_KOBO) throw new ConvexError("That amount looks too large. Check it.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(args.paidOn)) throw new ConvexError("Choose the date they paid.");
    const paidAt = Date.parse(`${args.paidOn}T12:00:00+01:00`);
    const now = Date.now();
    if (!Number.isFinite(paidAt) || paidAt > now + DAY || paidAt < now - 366 * DAY) throw new ConvexError("The payment date must be within the last year.");

    // The money is already in, so it is always recorded. What would stop the physio booking these
    // is fixed when it safely can be (the patient's area added to their home-visit areas), or named.
    const { addedArea, warning } = await readyToBook(ctx, physio, patient, args.serviceId);

    const creditId = await ctx.db.insert("prepaidCare", {
      patientId: patient._id,
      physiotherapistId: physio._id,
      serviceId: args.serviceId,
      sessionsPaid: args.sessions,
      amountPaidKobo,
      method: args.method,
      paidAt,
      reference: clean(args.reference, 120),
      note: clean(args.note, 500),
      status: "active",
      recordedBy: admin._id,
      createdAt: now,
      updatedAt: now,
    });

    const sessionsText = `${args.sessions} ${service.shortName ?? service.name} session${args.sessions === 1 ? "" : "s"}`;
    const naira = `₦${(amountPaidKobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
    const patientName = personName(patient, "Patient");
    await issueReceipt(ctx, {
      kind: "payment",
      payerUserId: patient._id,
      email: reachableEmail(patient.email) ?? undefined,
      name: patientName,
      relatedType: "prepaid_care",
      relatedId: creditId,
      relationship: "rehabify_care",
      description: `${sessionsText} with ${personName(physio, "your physiotherapist")}`,
      lines: [{ label: `${service.name} × ${args.sessions}`, amountKobo: amountPaidKobo }],
      reference: clean(args.reference, 120),
      dedupeKey: `prepaid:${creditId}`,
      paidAt,
      paidOutside: { by: personName(admin, "Rehabify"), method: args.method },
      alertAdmins: false,
    });

    // The physio books them: no payment step, their usual payout after each
    const link = `/dashboard/physiotherapist/patients/${patient._id}`;
    const body = `${patientName} has paid for ${sessionsText}. Book them from their record: they're confirmed straight away, with no payment step.`;
    await insertNotification(ctx, {
      userId: physio._id,
      type: "referral_assigned",
      priority: "high",
      status: "pending",
      payload: { title: "Prepaid sessions to book", body, link, data: { entityType: "patient", entityId: patient._id, actionUrl: link } },
      createdAt: now,
    });
    const physioEmail = reachableEmail(physio.email);
    if (physioEmail) {
      await ctx.scheduler.runAfter(0, sendEmail, {
        to: physioEmail,
        subject: `Prepaid sessions to book: ${patientName}`,
        greetingName: physio.firstName,
        heading: "Prepaid sessions to book",
        paragraphs: [
          `${patientName} has paid Rehabify for ${sessionsText} with you.`,
          "Book each one from their record. They're confirmed straight away, with no payment step, and you're paid your usual payout once each session is done.",
        ],
        buttonLabel: "Open their record",
        buttonUrl: appLink(link),
      });
    }
    return { ok: true, creditId, amountLabel: naira, addedArea, warning };
  },
});

/**
 * Before prepaid sessions are recorded: can this physio book them? Home visits are booked by travel
 * area, and many physios have home visits on with no areas ticked (sign-up turns them on without
 * asking). When the physio offers home visits, the patient's area is added to theirs and they're
 * told, so they can book straight away. Anything else that would stop them is named for the admin.
 * Working hours are not checked here: the physio picks a time when they book.
 */
export async function readyToBook(
  ctx: MutationCtx,
  physio: Doc<"users">,
  patient: Doc<"users">,
  serviceId: string
): Promise<{ addedArea: string | null; warning: string | null }> {
  const service = getService(serviceId);
  const name = personName(physio, "This physio");
  const patientName = personName(patient, "the patient");
  const saved = "The payment is saved; they can book once that's fixed.";
  if (!service) return { addedArea: null, warning: null };
  const profile = await ctx.db.query("physiotherapistProfiles").withIndex("by_user_id", (q) => q.eq("userId", physio._id)).first();
  if (!profile) return { addedArea: null, warning: `${name} hasn't finished their profile. ${saved}` };
  if (!servesRehabifyNetwork(profile)) {
    const why = profile.clinicId ? "works under a clinic" : "is set to see only their own patients";
    return { addedArea: null, warning: `${name} ${why}, so they can't take Rehabify bookings. ${saved}` };
  }
  if (!(await isPhysioNetworkEligible(ctx, physio._id))) {
    const approval = await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", physio._id)).first();
    const why =
      isAccountSuspended(physio)
        ? "their account is suspended"
        : approval?.status !== "approved"
          ? "they aren't approved yet"
          : profile.isAvailableOnMarketplace === false
            ? "they're hidden from Find a Physio"
            : "their profile setup isn't complete";
    return { addedArea: null, warning: `${name} can't take Rehabify bookings right now: ${why}. ${saved}` };
  }
  if (service.mode === "virtual") {
    return profile.offersOnlineSessions === false
      ? { addedArea: null, warning: `${name} has video sessions switched off in their Marketplace settings. ${saved}` }
      : { addedArea: null, warning: null };
  }
  if (!profile.offersInPersonSessions) {
    return { addedArea: null, warning: `${name} has home visits switched off in their Marketplace settings. ${saved}` };
  }

  const facts = await patientFacts(ctx, patient);
  const zones = (await ctx.db.query("travelZones").collect()).filter((z) => z.active);
  const zone = facts.area
    ? zoneForArea(zones, facts.city ?? facts.state ?? "", facts.area) ?? (facts.state ? zoneForArea(zones, facts.state, facts.area) : null)
    : null;
  const covered = profile.coveredZoneIds ?? [];
  if (!zone) {
    return {
      addedArea: null,
      warning: covered.length
        ? null
        : `${name} hasn't chosen any home-visit areas and ${patientName}'s area isn't on their record, so we couldn't add it. Add their area (Edit details), or ask ${physio.firstName || name} to tick it in Settings › Marketplace. ${saved}`,
    };
  }
  if (covered.includes(zone._id)) return { addedArea: null, warning: null };

  await ctx.db.patch(profile._id, { coveredZoneIds: [...covered, zone._id] });
  const settings = "/dashboard/physiotherapist/settings/marketplace";
  await insertNotification(ctx, {
    userId: physio._id,
    type: "marketplace_zones_review",
    priority: "medium",
    status: "pending",
    payload: {
      title: `${zone.name} added to your home-visit areas`,
      body: `So you can book ${patientName}'s home visits, we added ${zone.name} to the areas you travel to. Change your areas any time in Settings › Marketplace.`,
      link: settings,
      data: { actionUrl: settings },
    },
    createdAt: Date.now(),
  });
  return { addedArea: zone.name, warning: null };
}

/** Undo a payment recorded by mistake. Only while none of its sessions has been booked. */
export const cancelPrepaidSessions = mutation({
  args: { creditId: v.id("prepaidCare"), reason: v.string() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "adminPatients:cancelPrepaidSessions");
    const credit = await ctx.db.get(args.creditId);
    if (!credit || credit.status !== "active") throw new ConvexError("These sessions aren't active.");
    const reason = clean(args.reason, 300);
    if (!reason) throw new ConvexError("Say why you're cancelling it.");
    const booked = await ctx.db.query("marketplaceBookings").withIndex("by_prepaid_care", (q) => q.eq("prepaidCareId", credit._id)).first();
    if (booked) throw new ConvexError("Sessions from this payment have been booked already, so it can't be cancelled. Cancel those visits first, or record a refund in Finance.");
    const now = Date.now();
    await ctx.db.patch(credit._id, {
      status: "cancelled",
      cancelledBy: admin._id,
      cancelledAt: now,
      note: clean([credit.note, `Cancelled by ${personName(admin, "an admin")}: ${reason}`].filter(Boolean).join(" · "), 800),
      updatedAt: now,
    });
    return { ok: true };
  },
});
