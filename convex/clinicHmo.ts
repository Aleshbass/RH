/**
 * HMO and insurance billing for clinics and independent physios (owner, 4 Dec 2026). Many patients
 * in Nigeria come through an HMO: the practice keeps each patient's cover (enrollee ID, plan), the
 * pre-authorisation (PA) codes the HMO gives, bills each visit to the HMO at the agreed price with
 * the patient's co-pay apart, then sends one claim per HMO (usually monthly) and records what the
 * HMO pays. A practice is a clinic or a solo physio (helpers/practiceScope.ts).
 *
 * Who: HMOs, claims and payments need the Billing page; a patient's cover and PA codes can also
 * be kept by anyone with Patients (the front desk takes them at check-in).
 */
import { ConvexError, v } from "convex/values";
import { mutation, query, type MutationCtx, type QueryCtx } from "./helpers/spaceServer";
import type { Doc, Id } from "./_generated/dataModel";
import { offlinePaidAt } from "./helpers/clinicOfflinePayment";
import {
  assertPatientInPractice,
  getPractice,
  getPracticeOrNull,
  inPractice,
  logPracticeActivity,
  practiceCan,
  practiceKey,
  type Practice,
} from "./helpers/practiceScope";
import { insertPracticeInvoice, settlePracticeInvoiceOffline } from "./helpers/practiceInvoices";
import { visitInPractice } from "./helpers/visitPolicy";

const DAY = 24 * 60 * 60 * 1000;
const MAX_TEXT = 200;

const toKobo = (naira: number) => Math.round(naira * 100);
const toNaira = (kobo: number) => Math.round(kobo) / 100;

function cleanText(value: string | undefined, label: string, max = MAX_TEXT): string | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (text.length > max) throw new ConvexError(`${label} is too long (${max} characters at most).`);
  return text;
}

function requiredText(value: string, label: string, max = MAX_TEXT): string {
  const text = cleanText(value, label, max);
  if (!text) throw new ConvexError(`Enter the ${label.toLowerCase()}.`);
  return text;
}

function checkPercent(value: number | undefined, label = "Co-pay"): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new ConvexError(`${label} must be between 0 and 100%.`);
  return Math.round(value * 100) / 100;
}

function checkNaira(value: number, label: string, allowZero = false): number {
  if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) {
    throw new ConvexError(`${label} must be ${allowZero ? "zero or more" : "more than zero"}.`);
  }
  if (value > 100_000_000) throw new ConvexError(`${label} looks too large. Please check it.`);
  return value;
}

const personName = (user: Doc<"users"> | null) =>
  user ? `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || "Patient" : "Patient";

/** Covers and PA codes: the front desk (Patients) or whoever runs billing. */
function assertCoverAccess(practice: Practice) {
  if (!practiceCan(practice, "patients") && !practiceCan(practice, "billing")) {
    throw new ConvexError("Your role doesn't include Patients or Billing. Ask the clinic owner for access.");
  }
}

type Owner = Pick<Practice, "clinicId" | "physioId">;

async function hmoOfClinic(ctx: QueryCtx, owner: Owner, hmoId: Id<"clinicHmos">) {
  const hmo = await ctx.db.get(hmoId);
  if (!hmo || !inPractice(owner, hmo)) throw new ConvexError("HMO not found.");
  return hmo;
}

async function coverOfClinic(ctx: QueryCtx, owner: Owner, coverId: Id<"hmoCovers">) {
  const cover = await ctx.db.get(coverId);
  if (!cover || !inPractice(owner, cover)) throw new ConvexError("HMO cover not found.");
  return cover;
}

async function batchOfClinic(ctx: QueryCtx, owner: Owner, batchId: Id<"hmoClaimBatches">) {
  const batch = await ctx.db.get(batchId);
  if (!batch || !inPractice(owner, batch)) throw new ConvexError("Claim not found.");
  return batch;
}

// ─── The practice's rows (a clinic's, or a solo physio's own: never another clinic's) ───

async function hmosOf(ctx: QueryCtx, owner: Owner) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db.query("clinicHmos").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).collect();
  }
  const physioId = owner.physioId!;
  return (await ctx.db.query("clinicHmos").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).filter((r) => !r.clinicId);
}

async function coversOf(ctx: QueryCtx, owner: Owner, patientId?: Id<"users">) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db
      .query("hmoCovers")
      .withIndex("by_clinic_and_patient", (q) => (patientId ? q.eq("clinicId", clinicId).eq("patientId", patientId) : q.eq("clinicId", clinicId)))
      .collect();
  }
  const physioId = owner.physioId!;
  return (
    await ctx.db
      .query("hmoCovers")
      .withIndex("by_physio_and_patient", (q) => (patientId ? q.eq("physioId", physioId).eq("patientId", patientId) : q.eq("physioId", physioId)))
      .collect()
  ).filter((r) => !r.clinicId);
}

async function authorisationsOf(ctx: QueryCtx, owner: Owner, patientId: Id<"users">) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db.query("hmoAuthorisations").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId)).collect();
  }
  const physioId = owner.physioId!;
  return (
    await ctx.db.query("hmoAuthorisations").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", patientId)).collect()
  ).filter((r) => !r.clinicId);
}

async function patientLinesOf(ctx: QueryCtx, owner: Owner, patientId: Id<"users">) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db.query("hmoClaimLines").withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinicId).eq("patientId", patientId)).collect();
  }
  const physioId = owner.physioId!;
  return (
    await ctx.db.query("hmoClaimLines").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", patientId)).collect()
  ).filter((r) => !r.clinicId);
}

/** Lines in a claim, or (batchId undefined) billed but not in a claim yet. */
async function batchLinesOf(ctx: QueryCtx, owner: Owner, batchId: Id<"hmoClaimBatches"> | undefined) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    return await ctx.db.query("hmoClaimLines").withIndex("by_clinic_and_batch", (q) => q.eq("clinicId", clinicId).eq("batchId", batchId)).collect();
  }
  const physioId = owner.physioId!;
  return (
    await ctx.db.query("hmoClaimLines").withIndex("by_physio_and_batch", (q) => q.eq("physioId", physioId).eq("batchId", batchId)).collect()
  ).filter((r) => !r.clinicId);
}

async function batchesOf(ctx: QueryCtx, owner: Owner, take?: number) {
  if (owner.clinicId) {
    const clinicId = owner.clinicId;
    const q = ctx.db.query("hmoClaimBatches").withIndex("by_clinic", (q) => q.eq("clinicId", clinicId)).order("desc");
    return take ? await q.take(take) : await q.collect();
  }
  const physioId = owner.physioId!;
  const q = ctx.db.query("hmoClaimBatches").withIndex("by_physio", (q) => q.eq("physioId", physioId)).order("desc");
  return (take ? await q.take(take) : await q.collect()).filter((r) => !r.clinicId);
}

/**
 * The practice's own services and prices: a clinic's price list (Clinic settings), or a solo
 * physio's own rates (Settings › Profile), to start HMO prices and bills from.
 */
async function practicePriceList(ctx: QueryCtx, practice: Practice): Promise<{ name: string; priceNaira: number }[]> {
  if (practice.clinic) return (practice.clinic.priceList ?? []).map((p) => ({ name: p.name, priceNaira: p.priceNaira }));
  const profile = practice.user.physiotherapistProfileId ? await ctx.db.get(practice.user.physiotherapistProfileId) : null;
  if (!profile) return [];
  const rows: [string, number | undefined][] = [
    ["Initial assessment", profile.initialConsultRate],
    ["Follow-up", profile.hourlyRate],
    ["Home visit", profile.inPersonConsultationRate],
    ["Online session", profile.virtualConsultationRate],
  ];
  return rows.filter(([, kobo]) => typeof kobo === "number" && kobo > 0).map(([name, kobo]) => ({ name, priceNaira: Math.round(kobo!) / 100 }));
}

/** The co-pay percent that applies to a cover: the patient's own, else the HMO's, else none. */
function copayPercentOf(cover: Doc<"hmoCovers">, hmo: Doc<"clinicHmos">) {
  return cover.copayPercent ?? hmo.copayPercent ?? 0;
}

/** The HMO's agreed price for a service, else the practice's own price, else null. */
function priceFor(hmo: Doc<"clinicHmos">, priceList: { name: string; priceNaira: number }[], serviceName: string): number | null {
  const key = serviceName.trim().toLowerCase();
  const tariff = hmo.tariffs.find((t) => t.name.trim().toLowerCase() === key);
  if (tariff) return tariff.priceNaira;
  const own = priceList.find((p) => p.name.trim().toLowerCase() === key);
  return own ? own.priceNaira : null;
}

/** The clinic's activity log (Activity page). A patientId in details links it to their record. */
async function audit(ctx: MutationCtx, practice: Practice, action: string, entityType: string, entityId: string, details: Record<string, unknown>) {
  const { patientId, ...rest } = details as { patientId?: Id<"users"> } & Record<string, unknown>;
  await logPracticeActivity(ctx, practice, {
    action,
    entityType,
    entityId,
    patientId,
    details: rest,
  });
}

/** Visits used on each PA code, from the claim lines that name it. */
async function sessionsUsedByAuthorisation(ctx: QueryCtx, authorisationIds: Id<"hmoAuthorisations">[]) {
  const used = new Map<string, number>();
  for (const id of authorisationIds) {
    const lines = await ctx.db
      .query("hmoClaimLines")
      .withIndex("by_authorisation", (q) => q.eq("authorisationId", id))
      .collect();
    used.set(id, lines.length);
  }
  return used;
}

// ─────────────────────────────────────────────────────────────────────────────
// HMOs the clinic works with
// ─────────────────────────────────────────────────────────────────────────────

/** The clinic's own services and prices (Clinic settings), to start HMO prices and bills from. */
export const getClinicPriceList = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice) return [];
    return await practicePriceList(ctx, practice);
  },
});

const tariffValidator = v.array(v.object({ name: v.string(), priceNaira: v.number() }));

/** The clinic's HMOs, for Billing › HMO claims and the cover form (active ones first). */
export const listHmos = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice || (!practiceCan(practice, "patients") && !practiceCan(practice, "billing"))) return [];
    const hmos = await hmosOf(ctx, practice);
    return hmos
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
      .map((hmo) => ({
        _id: hmo._id,
        name: hmo.name,
        contactName: hmo.contactName ?? null,
        contactEmail: hmo.contactEmail ?? null,
        contactPhone: hmo.contactPhone ?? null,
        claimsPortal: hmo.claimsPortal ?? null,
        copayPercent: hmo.copayPercent ?? null,
        paymentTermsDays: hmo.paymentTermsDays ?? null,
        tariffs: hmo.tariffs,
        active: hmo.active,
      }));
  },
});

/** Add or change an HMO and its agreed prices. */
export const saveHmo = mutation({
  args: {
    hmoId: v.optional(v.id("clinicHmos")),
    name: v.string(),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    claimsPortal: v.optional(v.string()),
    copayPercent: v.optional(v.number()),
    paymentTermsDays: v.optional(v.number()),
    tariffs: tariffValidator,
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const name = requiredText(args.name, "HMO name", 80);
    if (args.tariffs.length > 60) throw new ConvexError("Keep the price list to 60 services or fewer.");
    const seen = new Set<string>();
    const tariffs = args.tariffs
      .map((t) => ({ name: requiredText(t.name, "Service name", 80), priceNaira: checkNaira(t.priceNaira, "Price") }))
      .filter((t) => {
        const key = t.name.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    const terms = args.paymentTermsDays;
    if (terms !== undefined && (!Number.isInteger(terms) || terms < 0 || terms > 365)) {
      throw new ConvexError("Payment terms must be a number of days between 0 and 365.");
    }
    const fields = {
      name,
      contactName: cleanText(args.contactName, "Contact name", 80),
      contactEmail: cleanText(args.contactEmail, "Contact email", 120),
      contactPhone: cleanText(args.contactPhone, "Contact phone", 40),
      claimsPortal: cleanText(args.claimsPortal, "Claims portal or email", 200),
      copayPercent: checkPercent(args.copayPercent),
      paymentTermsDays: terms,
      tariffs,
      updatedAt: Date.now(),
    };

    // One HMO of a name per practice
    const existing = await hmosOf(ctx, practice);
    if (existing.some((h) => h._id !== args.hmoId && h.name.toLowerCase() === name.toLowerCase())) {
      throw new ConvexError(`${name} is already on your list.`);
    }

    if (args.hmoId) {
      await hmoOfClinic(ctx, practice, args.hmoId);
      await ctx.db.patch(args.hmoId, { ...fields, active: args.active ?? true });
      return { hmoId: args.hmoId };
    }
    if (existing.length >= 100) throw new ConvexError("You can keep up to 100 HMOs.");
    const hmoId = await ctx.db.insert("clinicHmos", {
      ...practiceKey(practice),
      ...fields,
      active: true,
      createdAt: Date.now(),
    });
    await audit(ctx, practice, "clinic_hmo_added", "clinicHmo", hmoId, { name });
    return { hmoId };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// A patient's cover and PA codes
// ─────────────────────────────────────────────────────────────────────────────

/** A patient's HMO covers, PA codes (with visits used) and visits billed to HMOs. */
export const getPatientHmo = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, { patientId }) => {
    const practice = await getPracticeOrNull(ctx);
    if (!practice || (!practiceCan(practice, "patients") && !practiceCan(practice, "billing"))) return null;
    const [covers, authorisations, lines] = await Promise.all([
      coversOf(ctx, practice, patientId),
      authorisationsOf(ctx, practice, patientId),
      patientLinesOf(ctx, practice, patientId),
    ]);
    const hmoIds = [...new Set([...covers.map((c) => c.hmoId), ...lines.map((l) => l.hmoId)])];
    const hmos = new Map((await Promise.all(hmoIds.map((id) => ctx.db.get(id)))).filter(Boolean).map((h) => [h!._id, h!]));
    const used = await sessionsUsedByAuthorisation(ctx, authorisations.map((a) => a._id));
    const batchIds = [...new Set(lines.map((l) => l.batchId).filter((id): id is Id<"hmoClaimBatches"> => Boolean(id)))];
    const batches = new Map((await Promise.all(batchIds.map((id) => ctx.db.get(id)))).filter(Boolean).map((b) => [b!._id, b!]));
    const now = Date.now();

    return {
      canBill: practiceCan(practice, "billing"),
      covers: covers
        .sort((a, b) => Number(b.active) - Number(a.active) || b.createdAt - a.createdAt)
        .map((cover) => {
          const hmo = hmos.get(cover.hmoId);
          return {
            _id: cover._id,
            hmoId: cover.hmoId,
            hmoName: hmo?.name ?? "HMO",
            enrolleeId: cover.enrolleeId,
            plan: cover.plan ?? null,
            employer: cover.employer ?? null,
            principalName: cover.principalName ?? null,
            copayPercent: cover.copayPercent ?? null,
            effectiveCopayPercent: hmo ? copayPercentOf(cover, hmo) : cover.copayPercent ?? 0,
            validUntil: cover.validUntil ?? null,
            expired: cover.validUntil !== undefined && cover.validUntil < now,
            active: cover.active,
          };
        }),
      authorisations: authorisations
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((auth) => {
          const usedCount = used.get(auth._id) ?? 0;
          return {
            _id: auth._id,
            coverId: auth.coverId,
            hmoName: hmos.get(auth.hmoId)?.name ?? "HMO",
            code: auth.code,
            sessionsApproved: auth.sessionsApproved ?? null,
            sessionsUsed: usedCount,
            sessionsLeft: auth.sessionsApproved !== undefined ? Math.max(0, auth.sessionsApproved - usedCount) : null,
            validFrom: auth.validFrom ?? null,
            validUntil: auth.validUntil ?? null,
            expired: auth.validUntil !== undefined && auth.validUntil < now,
            diagnosis: auth.diagnosis ?? null,
            note: auth.note ?? null,
          };
        }),
      lines: lines
        .sort((a, b) => b.serviceDate - a.serviceDate)
        .slice(0, 100)
        .map((line) => ({
          _id: line._id,
          hmoName: hmos.get(line.hmoId)?.name ?? "HMO",
          serviceDate: line.serviceDate,
          serviceName: line.serviceName,
          amountNaira: toNaira(line.amountKobo),
          copayNaira: toNaira(line.copayKobo),
          claimNaira: toNaira(line.claimKobo),
          claimNumber: line.batchId ? batches.get(line.batchId)?.claimNumber ?? null : null,
          claimStatus: line.batchId ? batches.get(line.batchId)?.status ?? null : null,
          rejected: line.rejected ?? false,
        })),
    };
  },
});

/** Add or change a patient's cover with an HMO. */
export const savePatientCover = mutation({
  args: {
    coverId: v.optional(v.id("hmoCovers")),
    patientId: v.id("users"),
    hmoId: v.id("clinicHmos"),
    enrolleeId: v.string(),
    plan: v.optional(v.string()),
    employer: v.optional(v.string()),
    principalName: v.optional(v.string()),
    copayPercent: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, undefined, { write: true, allowBillingReadOnly: true });
    assertCoverAccess(practice);
    await assertPatientInPractice(ctx, practice, args.patientId);
    const hmo = await hmoOfClinic(ctx, practice, args.hmoId);
    if (!hmo.active && !args.coverId) throw new ConvexError(`${hmo.name} is switched off in your HMO list.`);
    if (args.validUntil !== undefined && !Number.isFinite(args.validUntil)) throw new ConvexError("Pick a valid expiry date.");
    const fields = {
      hmoId: args.hmoId,
      enrolleeId: requiredText(args.enrolleeId, "Enrollee ID", 60),
      plan: cleanText(args.plan, "Plan", 60),
      employer: cleanText(args.employer, "Employer", 100),
      principalName: cleanText(args.principalName, "Principal's name", 100),
      copayPercent: checkPercent(args.copayPercent),
      validUntil: args.validUntil,
      updatedAt: Date.now(),
    };
    if (args.coverId) {
      const cover = await coverOfClinic(ctx, practice, args.coverId);
      if (cover.patientId !== args.patientId) throw new ConvexError("That cover belongs to a different patient.");
      await ctx.db.patch(cover._id, { ...fields, active: args.active ?? cover.active });
      await audit(ctx, practice, "clinic_hmo_cover_changed", "hmoCover", cover._id, { patientId: args.patientId, hmo: hmo.name });
      return { coverId: cover._id };
    }
    const existing = await coversOf(ctx, practice, args.patientId);
    if (existing.some((c) => c.active && c.hmoId === args.hmoId)) {
      throw new ConvexError(`This patient already has active cover with ${hmo.name}. Edit that one instead.`);
    }
    if (existing.length >= 20) throw new ConvexError("This patient has too many covers. End an old one first.");
    const coverId = await ctx.db.insert("hmoCovers", {
      ...practiceKey(practice),
      patientId: args.patientId,
      ...fields,
      active: true,
      createdAt: Date.now(),
      createdBy: practice.user._id,
    });
    await audit(ctx, practice, "clinic_hmo_cover_added", "hmoCover", coverId, { patientId: args.patientId, hmo: hmo.name });
    return { coverId };
  },
});

/** A PA code the HMO gave for this patient's treatment. */
export const addAuthorisation = mutation({
  args: {
    coverId: v.id("hmoCovers"),
    code: v.string(),
    sessionsApproved: v.optional(v.number()),
    validFrom: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    diagnosis: v.optional(v.string()),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, undefined, { write: true, allowBillingReadOnly: true });
    assertCoverAccess(practice);
    const cover = await coverOfClinic(ctx, practice, args.coverId);
    const code = requiredText(args.code, "PA code", 60);
    if (args.sessionsApproved !== undefined && (!Number.isInteger(args.sessionsApproved) || args.sessionsApproved < 1 || args.sessionsApproved > 500)) {
      throw new ConvexError("Visits approved must be a whole number from 1 to 500.");
    }
    for (const [value, label] of [[args.validFrom, "start"], [args.validUntil, "end"]] as const) {
      if (value !== undefined && !Number.isFinite(value)) throw new ConvexError(`Pick a valid ${label} date.`);
    }
    if (args.validFrom !== undefined && args.validUntil !== undefined && args.validUntil < args.validFrom) {
      throw new ConvexError("The code can't end before it starts.");
    }
    const existing = await ctx.db
      .query("hmoAuthorisations")
      .withIndex("by_cover", (q) => q.eq("coverId", cover._id))
      .collect();
    if (existing.some((a) => a.code.toLowerCase() === code.toLowerCase())) throw new ConvexError("That PA code is already saved.");
    const authorisationId = await ctx.db.insert("hmoAuthorisations", {
      ...practiceKey(practice),
      patientId: cover.patientId,
      hmoId: cover.hmoId,
      coverId: cover._id,
      code,
      sessionsApproved: args.sessionsApproved,
      validFrom: args.validFrom,
      validUntil: args.validUntil,
      diagnosis: cleanText(args.diagnosis, "Diagnosis", 200),
      note: cleanText(args.note, "Note", 300),
      createdAt: Date.now(),
      createdBy: practice.user._id,
    });
    await audit(ctx, practice, "clinic_hmo_pa_added", "hmoAuthorisation", authorisationId, { patientId: cover.patientId, code });
    return { authorisationId };
  },
});

/** Remove a PA code saved by mistake (only while no visit is billed under it). */
export const removeAuthorisation = mutation({
  args: { authorisationId: v.id("hmoAuthorisations") },
  handler: async (ctx, { authorisationId }) => {
    const practice = await getPractice(ctx, undefined, { write: true, allowBillingReadOnly: true });
    assertCoverAccess(practice);
    const auth = await ctx.db.get(authorisationId);
    if (!auth || !inPractice(practice, auth)) throw new ConvexError("PA code not found.");
    const used = await ctx.db
      .query("hmoClaimLines")
      .withIndex("by_authorisation", (q) => q.eq("authorisationId", authorisationId))
      .first();
    if (used) throw new ConvexError("Visits are billed under this code, so it stays on the record.");
    await ctx.db.delete(authorisationId);
    await audit(ctx, practice, "clinic_hmo_pa_removed", "hmoAuthorisation", authorisationId, { patientId: auth.patientId, code: auth.code });
    return { success: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Billing visits to an HMO
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Bill one visit to the patient's HMO: the HMO's price, the co-pay apart. The co-pay can be
 * requested from the patient (they get a payment request) or recorded as already paid.
 */
export const billVisitToHmo = mutation({
  args: {
    coverId: v.id("hmoCovers"),
    appointmentId: v.optional(v.id("appointments")),
    authorisationId: v.optional(v.id("hmoAuthorisations")),
    serviceDate: v.number(),
    serviceName: v.string(),
    amountNaira: v.number(),
    copayNaira: v.optional(v.number()),
    diagnosis: v.optional(v.string()),
    copay: v.union(
      v.object({ mode: v.literal("none") }),
      v.object({ mode: v.literal("request") }),
      v.object({ mode: v.literal("record"), method: v.union(v.literal("cash"), v.literal("bank_transfer"), v.literal("pos")) })
    ),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const cover = await coverOfClinic(ctx, practice, args.coverId);
    const hmo = await hmoOfClinic(ctx, practice, cover.hmoId);
    const serviceName = requiredText(args.serviceName, "Service", 120);
    const amountNaira = checkNaira(args.amountNaira, "The HMO price");
    if (!Number.isFinite(args.serviceDate) || args.serviceDate > Date.now() + DAY || args.serviceDate < Date.now() - 400 * DAY) {
      throw new ConvexError("Pick the day of the visit (within the last year).");
    }

    // The visit: this practice's, this patient's, billed once
    if (args.appointmentId) {
      const visit = await ctx.db.get(args.appointmentId);
      if (!visit || !visitInPractice(practice, visit)) throw new ConvexError("Visit not found.");
      if (visit.patientId !== cover.patientId) throw new ConvexError("That visit belongs to a different patient.");
      const billed = await ctx.db
        .query("hmoClaimLines")
        .withIndex("by_appointment", (q) => q.eq("appointmentId", args.appointmentId))
        .first();
      if (billed) throw new ConvexError("This visit is already billed to an HMO.");
    }

    // The PA code: this cover's, still valid on the day, with visits left
    if (args.authorisationId) {
      const auth = await ctx.db.get(args.authorisationId);
      if (!auth || auth.coverId !== cover._id) throw new ConvexError("That PA code isn't for this cover.");
      if (auth.validUntil !== undefined && args.serviceDate > auth.validUntil + DAY) {
        throw new ConvexError(`PA code ${auth.code} had expired by the visit. Ask the HMO for a new code.`);
      }
      if (auth.sessionsApproved !== undefined) {
        const used = await ctx.db
          .query("hmoClaimLines")
          .withIndex("by_authorisation", (q) => q.eq("authorisationId", auth._id))
          .collect();
        if (used.length >= auth.sessionsApproved) {
          throw new ConvexError(`PA code ${auth.code} covered ${auth.sessionsApproved} visit${auth.sessionsApproved === 1 ? "" : "s"} and all are used. Ask the HMO for a new code.`);
        }
      }
    }

    const amountKobo = toKobo(amountNaira);
    const copayKobo =
      args.copayNaira !== undefined
        ? toKobo(checkNaira(args.copayNaira, "The co-pay", true))
        : Math.round((amountKobo * copayPercentOf(cover, hmo)) / 100);
    if (copayKobo > amountKobo) throw new ConvexError("The co-pay can't be more than the visit's price.");

    let copayInvoiceId: Id<"invoices"> | undefined;
    if (copayKobo > 0 && args.copay.mode !== "none") {
      const created = await insertPracticeInvoice(ctx, practice, {
        patientId: cover.patientId,
        items: [{ description: `Co-pay (${hmo.name}): ${serviceName}`, quantity: 1, unitPrice: copayKobo, totalPrice: copayKobo }],
        appointmentIds: args.appointmentId ? [args.appointmentId] : undefined,
        notifyPatient: args.copay.mode === "request",
        notes: `HMO co-pay. Enrollee ID ${cover.enrolleeId}.`,
      });
      copayInvoiceId = created.invoiceId;
      if (args.copay.mode === "record") {
        const invoice = await ctx.db.get(created.invoiceId);
        if (!invoice) throw new ConvexError("Could not save the co-pay, please try again.");
        await settlePracticeInvoiceOffline(ctx, practice, invoice, args.copay.method, offlinePaidAt(undefined));
      }
    }

    const lineId = await ctx.db.insert("hmoClaimLines", {
      ...practiceKey(practice),
      hmoId: hmo._id,
      patientId: cover.patientId,
      coverId: cover._id,
      authorisationId: args.authorisationId,
      appointmentId: args.appointmentId,
      serviceDate: args.serviceDate,
      serviceName,
      diagnosis: cleanText(args.diagnosis, "Diagnosis", 200),
      amountKobo,
      copayKobo,
      claimKobo: amountKobo - copayKobo,
      copayInvoiceId,
      createdAt: Date.now(),
      createdBy: practice.user._id,
    });
    await audit(ctx, practice, "clinic_hmo_visit_billed", "hmoClaimLine", lineId, {
      patientId: cover.patientId,
      hmo: hmo.name,
      amountKobo,
      copayKobo,
    });
    return { lineId, copayInvoiceId: copayInvoiceId ?? null };
  },
});

/** Take a visit off the HMO bill (only before its claim is sent). Its co-pay invoice stays. */
export const removeClaimLine = mutation({
  args: { lineId: v.id("hmoClaimLines") },
  handler: async (ctx, { lineId }) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const line = await ctx.db.get(lineId);
    if (!line || !inPractice(practice, line)) throw new ConvexError("Visit not found on the HMO bill.");
    if (line.batchId) {
      const batch = await ctx.db.get(line.batchId);
      if (batch && batch.status !== "draft") throw new ConvexError("This visit is in a claim that was sent, so it stays.");
      if (batch) await refreshBatchTotals(ctx, batch._id, lineId);
    }
    await ctx.db.delete(lineId);
    await audit(ctx, practice, "clinic_hmo_visit_unbilled", "hmoClaimLine", lineId, { patientId: line.patientId, amountKobo: line.amountKobo });
    return { success: true, copayInvoiceKept: Boolean(line.copayInvoiceId) };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Claims (one per HMO, usually monthly)
// ─────────────────────────────────────────────────────────────────────────────

/** Recount a claim's lines and total (leaving out one line that's about to go). */
async function refreshBatchTotals(ctx: MutationCtx, batchId: Id<"hmoClaimBatches">, withoutLineId?: Id<"hmoClaimLines">) {
  const batch = await ctx.db.get(batchId);
  if (!batch) return;
  const lines = (await batchLinesOf(ctx, batch, batchId)).filter((l) => l._id !== withoutLineId);
  await ctx.db.patch(batchId, {
    lineCount: lines.length,
    claimedKobo: lines.reduce((sum, l) => sum + l.claimKobo, 0),
    updatedAt: Date.now(),
  });
}

async function newClaimNumber(ctx: QueryCtx, owner: Owner) {
  const now = new Date();
  const prefix = `CLM-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  const existing = await batchesOf(ctx, owner);
  const taken = new Set(existing.map((b) => b.claimNumber));
  for (let n = existing.length + 1; n < existing.length + 500; n++) {
    const candidate = `${prefix}-${String(n).padStart(3, "0")}`;
    if (!taken.has(candidate)) return candidate;
  }
  throw new ConvexError("Could not number the claim, please try again.");
}

/**
 * Billing › HMO claims: what's owed by HMOs, visits of covered patients not billed yet, visits
 * billed but not in a claim, and the claims themselves.
 */
export const getHmoClaimsOverview = query({
  args: {},
  handler: async (ctx) => {
    const practice = await getPracticeOrNull(ctx, "billing");
    if (!practice) return null;
    const now = Date.now();

    const [hmos, covers, unbatched, batches, priceList] = await Promise.all([
      hmosOf(ctx, practice),
      coversOf(ctx, practice),
      batchLinesOf(ctx, practice, undefined),
      batchesOf(ctx, practice, 200),
      practicePriceList(ctx, practice),
    ]);
    const hmoName = new Map(hmos.map((h) => [h._id as string, h.name]));
    const coverById = new Map(covers.map((c) => [c._id as string, c]));

    // Attended visits in the last 90 days of patients with active cover, not billed to an HMO yet
    const activeCovers = covers.filter((c) => c.active);
    const coveredPatients = [...new Set(activeCovers.map((c) => c.patientId))].slice(0, 400);
    const since = now - 90 * DAY;
    const toBill: {
      appointmentId: Id<"appointments">;
      patientId: Id<"users">;
      patientName: string;
      startTime: number;
      serviceType: string;
      coverId: Id<"hmoCovers">;
      hmoId: Id<"clinicHmos">;
      hmoName: string;
      enrolleeId: string;
      suggestedPriceNaira: number | null;
    }[] = [];
    const patientCache = new Map<string, Doc<"users"> | null>();
    const patientOf = async (id: Id<"users">) => {
      if (!patientCache.has(id)) patientCache.set(id, await ctx.db.get(id));
      return patientCache.get(id) ?? null;
    };
    for (const patientId of coveredPatients) {
      const visits = await ctx.db
        .query("appointments")
        .withIndex("by_patient_id_and_time", (q) => q.eq("patientId", patientId).gte("startTime", since).lte("startTime", now))
        .collect();
      const attended = visits.filter((a) => visitInPractice(practice, a) && a.status === "completed" && !a.isRecordOnly);
      if (attended.length === 0) continue;
      const cover = activeCovers.filter((c) => c.patientId === patientId).sort((a, b) => b.createdAt - a.createdAt)[0];
      const hmo = hmos.find((h) => h._id === cover.hmoId);
      for (const visit of attended) {
        const billed = await ctx.db
          .query("hmoClaimLines")
          .withIndex("by_appointment", (q) => q.eq("appointmentId", visit._id))
          .first();
        if (billed) continue;
        toBill.push({
          appointmentId: visit._id,
          patientId,
          patientName: personName(await patientOf(patientId)),
          startTime: visit.startTime,
          serviceType: visit.serviceType,
          coverId: cover._id,
          hmoId: cover.hmoId,
          hmoName: hmo?.name ?? "HMO",
          enrolleeId: cover.enrolleeId,
          suggestedPriceNaira: hmo ? priceFor(hmo, priceList, visit.serviceType) : null,
        });
      }
    }
    toBill.sort((a, b) => b.startTime - a.startTime);

    const unbatchedRows = await Promise.all(
      unbatched
        .sort((a, b) => b.serviceDate - a.serviceDate)
        .map(async (line) => ({
          _id: line._id,
          hmoId: line.hmoId,
          hmoName: hmoName.get(line.hmoId) ?? "HMO",
          patientName: personName(await patientOf(line.patientId)),
          enrolleeId: coverById.get(line.coverId)?.enrolleeId ?? "",
          serviceDate: line.serviceDate,
          serviceName: line.serviceName,
          amountNaira: toNaira(line.amountKobo),
          copayNaira: toNaira(line.copayKobo),
          claimNaira: toNaira(line.claimKobo),
        }))
    );

    const open = batches.filter((b) => b.status === "submitted" || b.status === "queried" || b.status === "part_paid");
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const owedKobo =
      unbatched.reduce((s, l) => s + l.claimKobo, 0) +
      batches
        .filter((b) => b.status !== "paid" && b.status !== "rejected")
        .reduce((s, b) => s + Math.max(0, (b.approvedKobo ?? b.claimedKobo) - b.paidKobo), 0);

    return {
      hmoCount: hmos.filter((h) => h.active).length,
      coveredPatients: new Set(activeCovers.map((c) => c.patientId)).size,
      stats: {
        owedNaira: toNaira(owedKobo),
        awaitingNaira: toNaira(open.reduce((s, b) => s + Math.max(0, (b.approvedKobo ?? b.claimedKobo) - b.paidKobo), 0)),
        awaitingCount: open.length,
        paidThisMonthNaira: toNaira(await hmoPaidBetween(ctx, practice, startOfMonth, now + DAY)),
        notClaimedNaira: toNaira(unbatched.reduce((s, l) => s + l.claimKobo, 0)),
      },
      toBill: toBill.slice(0, 200),
      unbatched: unbatchedRows,
      claims: batches.map((b) => {
        const hmo = hmos.find((h) => h._id === b.hmoId);
        const dueAt = b.submittedAt && hmo?.paymentTermsDays !== undefined ? b.submittedAt + hmo.paymentTermsDays * DAY : null;
        return {
          _id: b._id,
          claimNumber: b.claimNumber,
          hmoName: hmoName.get(b.hmoId) ?? "HMO",
          periodLabel: b.periodLabel,
          status: b.status,
          lineCount: b.lineCount,
          claimedNaira: toNaira(b.claimedKobo),
          approvedNaira: b.approvedKobo !== undefined ? toNaira(b.approvedKobo) : null,
          paidNaira: toNaira(b.paidKobo),
          submittedAt: b.submittedAt ?? null,
          paidAt: b.paidAt ?? null,
          overdue: Boolean(dueAt && dueAt < now && b.status !== "paid" && b.status !== "rejected"),
          createdAt: b.createdAt,
        };
      }),
    };
  },
});

/** One claim with every visit in it: for checking, printing and the spreadsheet the HMO asks for. */
export const getClaim = query({
  args: { batchId: v.id("hmoClaimBatches") },
  handler: async (ctx, { batchId }) => {
    const practice = await getPracticeOrNull(ctx, "billing");
    if (!practice) return null;
    const batch = await ctx.db.get(batchId);
    if (!batch || !inPractice(practice, batch)) return null;
    const hmo = await ctx.db.get(batch.hmoId);
    const lines = await batchLinesOf(ctx, practice, batchId);
    // A solo physio's claim heading: their name, licence and contacts
    const physioProfile = practice.kind === "solo" && practice.user.physiotherapistProfileId ? await ctx.db.get(practice.user.physiotherapistProfileId) : null;
    const rows = await Promise.all(
      lines
        .sort((a, b) => a.serviceDate - b.serviceDate)
        .map(async (line) => {
          const [patient, cover, auth] = await Promise.all([
            ctx.db.get(line.patientId),
            ctx.db.get(line.coverId),
            line.authorisationId ? ctx.db.get(line.authorisationId) : null,
          ]);
          return {
            _id: line._id,
            serviceDate: line.serviceDate,
            patientName: personName(patient),
            patientNumber: patient?.patientNumber ?? null,
            enrolleeId: cover?.enrolleeId ?? "",
            plan: cover?.plan ?? null,
            employer: cover?.employer ?? null,
            principalName: cover?.principalName ?? null,
            paCode: auth?.code ?? null,
            diagnosis: line.diagnosis ?? auth?.diagnosis ?? null,
            serviceName: line.serviceName,
            amountNaira: toNaira(line.amountKobo),
            copayNaira: toNaira(line.copayKobo),
            claimNaira: toNaira(line.claimKobo),
            approvedNaira: line.approvedKobo !== undefined ? toNaira(line.approvedKobo) : null,
            rejected: line.rejected ?? false,
            rejectionReason: line.rejectionReason ?? null,
          };
        })
    );
    return {
      _id: batch._id,
      claimNumber: batch.claimNumber,
      periodLabel: batch.periodLabel,
      status: batch.status,
      claimedNaira: toNaira(batch.claimedKobo),
      approvedNaira: batch.approvedKobo !== undefined ? toNaira(batch.approvedKobo) : null,
      paidNaira: toNaira(batch.paidKobo),
      submittedAt: batch.submittedAt ?? null,
      paidAt: batch.paidAt ?? null,
      paymentReference: batch.paymentReference ?? null,
      note: batch.note ?? null,
      createdAt: batch.createdAt,
      hmo: {
        name: hmo?.name ?? "HMO",
        contactName: hmo?.contactName ?? null,
        contactEmail: hmo?.contactEmail ?? null,
        claimsPortal: hmo?.claimsPortal ?? null,
      },
      clinic: practice.clinic
        ? {
            name: practice.clinic.name,
            address: practice.clinic.address ?? practice.clinic.location ?? null,
            phone: practice.clinic.contactPhone ?? null,
            email: practice.clinic.contactEmail ?? null,
            registrationNumber: practice.clinic.registrationNumber ?? null,
            clinicNumber: practice.clinic.clinicNumber ?? null,
          }
        : {
            name: `${practice.name}, Physiotherapist`,
            address: practice.address,
            phone: practice.phone,
            email: practice.email,
            registrationNumber: physioProfile?.licenseNumber ? `Licence no. ${physioProfile.licenseNumber}` : null,
            clinicNumber: null,
          },
      lines: rows,
    };
  },
});

/** Put billed visits into a new claim for their HMO. */
export const createClaim = mutation({
  args: {
    hmoId: v.id("clinicHmos"),
    lineIds: v.array(v.id("hmoClaimLines")),
    periodLabel: v.string(),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const hmo = await hmoOfClinic(ctx, practice, args.hmoId);
    const ids = [...new Set(args.lineIds)];
    if (ids.length === 0) throw new ConvexError("Choose the visits to claim.");
    if (ids.length > 500) throw new ConvexError("A claim can hold up to 500 visits. Split it in two.");
    const lines = await Promise.all(ids.map((id) => ctx.db.get(id)));
    for (const line of lines) {
      if (!line || !inPractice(practice, line)) throw new ConvexError("A visit in this claim wasn't found. Refresh and try again.");
      if (line.hmoId !== hmo._id) throw new ConvexError(`Every visit in a claim must be billed to ${hmo.name}.`);
      if (line.batchId) throw new ConvexError("A visit is already in another claim. Refresh and try again.");
    }
    const now = Date.now();
    const batchId = await ctx.db.insert("hmoClaimBatches", {
      ...practiceKey(practice),
      hmoId: hmo._id,
      claimNumber: await newClaimNumber(ctx, practice),
      periodLabel: requiredText(args.periodLabel, "Period", 60),
      status: "draft",
      lineCount: lines.length,
      claimedKobo: lines.reduce((s, l) => s + (l?.claimKobo ?? 0), 0),
      paidKobo: 0,
      createdAt: now,
      createdBy: practice.user._id,
      updatedAt: now,
    });
    for (const line of lines) await ctx.db.patch(line!._id, { batchId });
    await audit(ctx, practice, "clinic_hmo_claim_created", "hmoClaimBatch", batchId, { hmo: hmo.name, lines: lines.length });
    return { batchId };
  },
});

/** Take a visit out of a claim that hasn't been sent (it goes back to "not claimed"). */
export const removeLineFromClaim = mutation({
  args: { lineId: v.id("hmoClaimLines") },
  handler: async (ctx, { lineId }) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const line = await ctx.db.get(lineId);
    if (!line || !inPractice(practice, line) || !line.batchId) throw new ConvexError("Visit not found in a claim.");
    const batch = await batchOfClinic(ctx, practice, line.batchId);
    if (batch.status !== "draft") throw new ConvexError("This claim was sent, so its visits stay in it.");
    await ctx.db.patch(lineId, { batchId: undefined });
    await refreshBatchTotals(ctx, batch._id);
    return { success: true };
  },
});

/** Delete a claim that hasn't been sent: its visits go back to "not claimed". */
export const deleteDraftClaim = mutation({
  args: { batchId: v.id("hmoClaimBatches") },
  handler: async (ctx, { batchId }) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const batch = await batchOfClinic(ctx, practice, batchId);
    if (batch.status !== "draft") throw new ConvexError("Only a claim that hasn't been sent can be deleted.");
    const lines = await batchLinesOf(ctx, practice, batchId);
    for (const line of lines) await ctx.db.patch(line._id, { batchId: undefined });
    await ctx.db.delete(batchId);
    await audit(ctx, practice, "clinic_hmo_claim_deleted", "hmoClaimBatch", batchId, { claimNumber: batch.claimNumber });
    return { success: true };
  },
});

/** Where the claim stands: sent, queried by the HMO, or rejected. */
export const setClaimStatus = mutation({
  args: {
    batchId: v.id("hmoClaimBatches"),
    status: v.union(v.literal("submitted"), v.literal("queried"), v.literal("rejected"), v.literal("draft")),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const batch = await batchOfClinic(ctx, practice, args.batchId);
    if (batch.status === "paid") throw new ConvexError("This claim is paid in full.");
    if (args.status === "draft" && batch.paidKobo > 0) throw new ConvexError("Part of this claim is paid, so it can't go back to draft.");
    if (batch.lineCount === 0 && args.status === "submitted") throw new ConvexError("This claim has no visits.");
    const now = Date.now();
    await ctx.db.patch(batch._id, {
      status: args.status,
      submittedAt: args.status === "submitted" ? batch.submittedAt ?? now : args.status === "draft" ? undefined : batch.submittedAt,
      note: cleanText(args.note, "Note", 500) ?? batch.note,
      updatedAt: now,
    });
    await audit(ctx, practice, `clinic_hmo_claim_${args.status}`, "hmoClaimBatch", batch._id, { claimNumber: batch.claimNumber });
    return { success: true };
  },
});

/**
 * What the HMO paid on a claim. Lines it refused or cut can be marked so the clinic knows what
 * to chase or write off. Paying the approved total (or more) closes the claim as paid.
 */
export const recordClaimPayment = mutation({
  args: {
    batchId: v.id("hmoClaimBatches"),
    paidNaira: v.number(),
    paidAt: v.optional(v.number()),
    reference: v.optional(v.string()),
    lineAdjustments: v.optional(
      v.array(
        v.object({
          lineId: v.id("hmoClaimLines"),
          approvedNaira: v.optional(v.number()),
          rejected: v.optional(v.boolean()),
          reason: v.optional(v.string()),
        })
      )
    ),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const batch = await batchOfClinic(ctx, practice, args.batchId);
    if (batch.status === "draft") throw new ConvexError("Mark the claim as sent before recording a payment.");
    const paidKobo = toKobo(checkNaira(args.paidNaira, "The amount paid"));
    const paidAt = offlinePaidAt(args.paidAt);

    // Lines the HMO cut or refused: the approved total follows them
    const lines = await batchLinesOf(ctx, practice, batch._id);
    const byId = new Map(lines.map((l) => [l._id as string, l]));
    for (const adj of args.lineAdjustments ?? []) {
      const line = byId.get(adj.lineId);
      if (!line) throw new ConvexError("A visit you adjusted isn't in this claim.");
      const approvedKobo = adj.rejected ? 0 : adj.approvedNaira !== undefined ? toKobo(checkNaira(adj.approvedNaira, "Approved amount", true)) : undefined;
      if (approvedKobo !== undefined && approvedKobo > line.claimKobo) throw new ConvexError("An approved amount can't be more than was claimed.");
      const patch = {
        approvedKobo,
        rejected: adj.rejected || undefined,
        rejectionReason: adj.rejected ? cleanText(adj.reason, "Reason", 200) : undefined,
      };
      await ctx.db.patch(line._id, patch);
      byId.set(line._id, { ...line, ...patch });
    }
    const adjusted = [...byId.values()].some((l) => l.approvedKobo !== undefined || l.rejected);
    const approvedKobo = adjusted
      ? [...byId.values()].reduce((s, l) => s + (l.rejected ? 0 : l.approvedKobo ?? l.claimKobo), 0)
      : batch.approvedKobo;

    const totalPaid = batch.paidKobo + paidKobo;
    const target = approvedKobo ?? batch.claimedKobo;
    const reference = cleanText(args.reference, "Reference", 120);
    await ctx.db.patch(batch._id, {
      paidKobo: totalPaid,
      payments: [...(batch.payments ?? []), { amountKobo: paidKobo, paidAt, reference }],
      approvedKobo,
      status: totalPaid >= target ? "paid" : "part_paid",
      paidAt,
      paymentReference: reference ?? batch.paymentReference,
      submittedAt: batch.submittedAt ?? paidAt,
      updatedAt: Date.now(),
    });
    await audit(ctx, practice, "clinic_hmo_claim_paid", "hmoClaimBatch", batch._id, {
      claimNumber: batch.claimNumber,
      paidKobo,
      totalPaidKobo: totalPaid,
    });
    return { success: true, status: totalPaid >= target ? "paid" : "part_paid" };
  },
});

/** Undo the last payment recorded on a claim by mistake: back to sent, nothing paid. */
export const clearClaimPayments = mutation({
  args: { batchId: v.id("hmoClaimBatches") },
  handler: async (ctx, { batchId }) => {
    const practice = await getPractice(ctx, "billing", { write: true, allowBillingReadOnly: true });
    const batch = await batchOfClinic(ctx, practice, batchId);
    if (batch.paidKobo === 0) throw new ConvexError("No payment is recorded on this claim.");
    await ctx.db.patch(batch._id, {
      paidKobo: 0,
      payments: undefined,
      paidAt: undefined,
      paymentReference: undefined,
      status: "submitted",
      updatedAt: Date.now(),
    });
    await audit(ctx, practice, "clinic_hmo_claim_payment_cleared", "hmoClaimBatch", batch._id, { claimNumber: batch.claimNumber, was: batch.paidKobo });
    return { success: true };
  },
});

/** Money HMOs paid the practice in a period, in kobo, for its profit and reports. */
export async function hmoPaidBetween(ctx: QueryCtx, owner: Id<"clinics"> | Owner, from: number, to: number) {
  const batches = await batchesOf(ctx, typeof owner === "string" ? { clinicId: owner } : owner);
  let total = 0;
  for (const batch of batches) {
    // Claims paid before payments were listed one by one count on their last payment day
    const payments = batch.payments ?? (batch.paidAt !== undefined ? [{ amountKobo: batch.paidKobo, paidAt: batch.paidAt }] : []);
    for (const payment of payments) if (payment.paidAt >= from && payment.paidAt < to) total += payment.amountKobo;
  }
  return total;
}
