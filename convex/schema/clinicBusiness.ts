import { defineTable } from "convex/server";
import { v } from "convex/values";
import { generalRouteValidator, profileTypeValidator, rebateValidator } from "../helpers/referralRoutes";

/** One question on a clinic form (clinicForms.ts) */
export const formFieldValidator = v.object({
  id: v.string(),
  type: v.union(
    v.literal("short_text"),
    v.literal("long_text"),
    v.literal("yes_no"),
    v.literal("choice"),
    v.literal("multi_choice"),
    v.literal("date"),
    v.literal("number"),
    v.literal("scale"),
    v.literal("body_map")
  ),
  label: v.string(),
  help: v.optional(v.string()),
  required: v.boolean(),
  options: v.optional(v.array(v.string())),
  // What the answer is used for: their referral source, a red-flag check, or the 0-10
  // "would you recommend us" score (reports, and a review request when it's 9 or 10)
  purpose: v.optional(v.union(v.literal("referral_source"), v.literal("red_flags"), v.literal("recommend"))),
});

/** What a form looked like when it was sent: the patient's answers are kept against this copy */
export const formSnapshotValidator = v.object({
  title: v.string(),
  kind: v.union(v.literal("intake"), v.literal("consent"), v.literal("other")),
  intro: v.optional(v.string()),
  fields: v.array(formFieldValidator),
  consentText: v.optional(v.string()),
  requireSignature: v.boolean(),
});

export const formAnswerValidator = v.object({
  fieldId: v.string(),
  value: v.union(v.string(), v.array(v.string()), v.boolean(), v.number(), v.null()),
});

/**
 * What a clinic runs as a business beyond invoices (owner, 4 Dec 2026: "build all" from the
 * comparison with the leading clinic platforms). Money is kept in kobo, like invoices.
 */
export const clinicBusinessTables = {
  // ─── HMO and insurance billing (convex/clinicHmo.ts) ───

  // An HMO or insurer the clinic bills, with the prices agreed with it
  clinicHmos: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    name: v.string(),
    contactName: v.optional(v.string()),
    contactEmail: v.optional(v.string()),
    contactPhone: v.optional(v.string()),
    // Where claims are sent: the HMO's portal or claims email
    claimsPortal: v.optional(v.string()),
    // The patient's share of each visit (0-100) unless their cover says otherwise
    copayPercent: v.optional(v.number()),
    // How many days after a claim is sent the HMO usually pays
    paymentTermsDays: v.optional(v.number()),
    // Agreed prices. A service not listed here is billed at the clinic's own price.
    tariffs: v.array(v.object({ name: v.string(), priceNaira: v.number() })),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // A patient's cover with one HMO: their enrollee ID and plan
  hmoCovers: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientId: v.id("users"),
    hmoId: v.id("clinicHmos"),
    enrolleeId: v.string(),
    plan: v.optional(v.string()),
    // The company that pays for the cover, when it's an employer plan
    employer: v.optional(v.string()),
    // A dependant's principal (the employee), as HMOs ask for it on claims
    principalName: v.optional(v.string()),
    // Overrides the HMO's usual co-pay for this patient
    copayPercent: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    active: v.boolean(),
    createdAt: v.number(),
    createdBy: v.id("users"),
    updatedAt: v.number(),
  })
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_hmo", ["hmoId"])
    .index("by_physio_and_patient", ["physioId", "patientId"]),

  // A pre-authorisation (PA) code the HMO gave for a course of treatment
  hmoAuthorisations: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientId: v.id("users"),
    hmoId: v.id("clinicHmos"),
    coverId: v.id("hmoCovers"),
    code: v.string(),
    // Visits the code covers; not set = no limit given
    sessionsApproved: v.optional(v.number()),
    validFrom: v.optional(v.number()),
    validUntil: v.optional(v.number()),
    diagnosis: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id("users"),
  })
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_cover", ["coverId"])
    .index("by_physio_and_patient", ["physioId", "patientId"]),

  // One visit billed to an HMO. Not in a batch yet = still to be claimed.
  hmoClaimLines: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    hmoId: v.id("clinicHmos"),
    patientId: v.id("users"),
    coverId: v.id("hmoCovers"),
    authorisationId: v.optional(v.id("hmoAuthorisations")),
    appointmentId: v.optional(v.id("appointments")),
    serviceDate: v.number(),
    serviceName: v.string(),
    diagnosis: v.optional(v.string()),
    // The HMO's price for the visit, the patient's co-pay, and what the HMO owes (amount - co-pay)
    amountKobo: v.number(),
    copayKobo: v.number(),
    claimKobo: v.number(),
    // The co-pay's invoice, when the clinic asked for it or recorded it
    copayInvoiceId: v.optional(v.id("invoices")),
    batchId: v.optional(v.id("hmoClaimBatches")),
    // After the HMO vets the claim: what it accepted for this line, or why it refused it
    approvedKobo: v.optional(v.number()),
    rejected: v.optional(v.boolean()),
    rejectionReason: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id("users"),
  })
    .index("by_clinic_and_batch", ["clinicId", "batchId"])
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_appointment", ["appointmentId"])
    .index("by_authorisation", ["authorisationId"])
    .index("by_physio_and_batch", ["physioId", "batchId"])
    .index("by_physio_and_patient", ["physioId", "patientId"]),

  // A claim sent to one HMO: the visits in it, where it stands, and what was paid
  hmoClaimBatches: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    hmoId: v.id("clinicHmos"),
    claimNumber: v.string(),
    // The period it covers, e.g. "November 2026"
    periodLabel: v.string(),
    status: v.union(
      v.literal("draft"),
      v.literal("submitted"),
      v.literal("queried"),
      v.literal("part_paid"),
      v.literal("paid"),
      v.literal("rejected")
    ),
    lineCount: v.number(),
    claimedKobo: v.number(),
    approvedKobo: v.optional(v.number()),
    paidKobo: v.number(),
    // Each payment the HMO made on it (they often pay in parts)
    payments: v.optional(v.array(v.object({ amountKobo: v.number(), paidAt: v.number(), reference: v.optional(v.string()) }))),
    submittedAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    paymentReference: v.optional(v.string()),
    note: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id("users"),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_clinic_and_hmo", ["clinicId", "hmoId"])
    .index("by_physio", ["physioId"]),

  // ─── Packages and vouchers (convex/clinicPackages.ts) ───

  // A package the clinic sells, e.g. "10 sessions" for ₦150,000
  clinicPackages: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    name: v.string(),
    sessions: v.number(),
    priceNaira: v.number(),
    // Days it can be used from the day it's sold; not set = no expiry
    validDays: v.optional(v.number()),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // A package a patient bought, and how many visits it has left
  patientPackages: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientId: v.id("users"),
    packageId: v.optional(v.id("clinicPackages")),
    name: v.string(),
    sessionsTotal: v.number(),
    // Every session used: visits counted here (packageUses) plus usedBefore
    sessionsUsed: v.number(),
    // Sessions used before the package was put on Rehabify, or with no visit here to count
    usedBefore: v.optional(v.number()),
    priceKobo: v.number(),
    // The invoice it was sold on (requested or recorded)
    invoiceId: v.optional(v.id("invoices")),
    soldAt: v.number(),
    soldBy: v.id("users"),
    expiresAt: v.optional(v.number()),
    status: v.union(v.literal("active"), v.literal("used_up"), v.literal("expired"), v.literal("cancelled")),
    note: v.optional(v.string()),
  })
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_clinic_and_status", ["clinicId", "status"])
    .index("by_status", ["status"])
    .index("by_physio_and_patient", ["physioId", "patientId"])
    .index("by_physio_and_status", ["physioId", "status"])
    // Admin: a patient's packages with every clinic and physio (sessionTags.packagesForAdmin)
    .index("by_patient", ["patientId"]),

  // A visit counted against a package (one per visit)
  packageUses: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientPackageId: v.id("patientPackages"),
    appointmentId: v.id("appointments"),
    usedAt: v.number(),
    // "auto": counted when the visit was marked attended; "manual": by the clinic
    how: v.union(v.literal("auto"), v.literal("manual")),
    by: v.optional(v.id("users")),
    // The clinic took this visit off the package on purpose: it isn't counted, and isn't counted again
    skipped: v.optional(v.boolean()),
  })
    .index("by_package", ["patientPackageId"])
    .index("by_appointment", ["appointmentId"])
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // ─── The clinic's public page and online booking (convex/clinicPublic.ts) ───

  // The clinic's page at /c/<slug>: on or off, what it shows, and whether visitors can ask to book
  clinicPublicPages: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    slug: v.string(),
    enabled: v.boolean(),
    // A line under the clinic's name, e.g. "Sports and spine physiotherapy in Lekki"
    headline: v.optional(v.string()),
    showPrices: v.boolean(),
    showTeam: v.boolean(),
    bookingOn: v.boolean(),
    // Hours' notice before the first time a visitor can pick
    minNoticeHours: v.optional(v.number()),
    // The clinic's Google review link, offered to happy patients (clinicGrowth.ts)
    reviewLink: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_clinic", ["clinicId"])
    .index("by_enabled", ["enabled"])
    .index("by_physio", ["physioId"]),

  // A visitor's request to book, from the clinic's public page (no account needed)
  clinicWebRequests: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    service: v.optional(v.string()),
    // The time they picked, when they picked one
    requestedStart: v.optional(v.number()),
    durationMinutes: v.optional(v.number()),
    message: v.optional(v.string()),
    status: v.union(v.literal("open"), v.literal("booked"), v.literal("declined")),
    createdAt: v.number(),
    handledAt: v.optional(v.number()),
    handledBy: v.optional(v.id("users")),
    patientId: v.optional(v.id("users")),
  })
    .index("by_clinic_and_status", ["clinicId", "status"])
    .index("by_phone", ["phone"])
    .index("by_physio_and_status", ["physioId", "status"]),

  // ─── Patient forms: intake and consent with e-signature (convex/clinicForms.ts) ───

  // A form the clinic (or an independent physio: physioId, helpers/practiceScope.ts) sends patients
  clinicForms: defineTable({
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    title: v.string(),
    kind: v.union(v.literal("intake"), v.literal("consent"), v.literal("other")),
    intro: v.optional(v.string()),
    fields: v.array(formFieldValidator),
    consentText: v.optional(v.string()),
    requireSignature: v.boolean(),
    // Sent by itself when a patient's first visit is booked
    autoSend: v.boolean(),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // One form sent to one patient, opened at /f/<token> without signing in, and their answers
  clinicFormRequests: defineTable({
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    formId: v.id("clinicForms"),
    patientId: v.id("users"),
    token: v.string(),
    status: v.union(v.literal("sent"), v.literal("completed"), v.literal("cancelled")),
    snapshot: formSnapshotValidator,
    appointmentId: v.optional(v.id("appointments")),
    sentAt: v.number(),
    // Missing: sent automatically when a first visit was booked
    sentBy: v.optional(v.id("users")),
    answers: v.optional(v.array(formAnswerValidator)),
    completedAt: v.optional(v.number()),
    signatureName: v.optional(v.string()),
    signatureDrawing: v.optional(v.string()),
    userAgent: v.optional(v.string()),
    // SHA-256 of the form as sent, the answers and the signature: proof the copy wasn't changed
    documentHash: v.optional(v.string()),
    // Red-flag answers ticked: the clinician was alerted
    redFlags: v.optional(v.array(v.string())),
  })
    .index("by_token", ["token"])
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_clinic_and_status", ["clinicId", "status"])
    .index("by_physio_and_patient", ["physioId", "patientId"])
    .index("by_physio_and_status", ["physioId", "status"]),

  // ─── Staff pay, expenses and profit (convex/clinicMoney.ts) ───

  // How a clinician is paid: per attended visit, a share of what their visits bring in, or a salary
  clinicPayRules: defineTable({
    clinicId: v.id("clinics"),
    clinicianId: v.id("users"),
    kind: v.union(v.literal("per_visit"), v.literal("percent"), v.literal("salary")),
    // Naira per visit, percent (0-100), or naira a month
    amount: v.number(),
    // A salary can come with a per-visit or percent top-up
    bonusKind: v.optional(v.union(v.literal("per_visit"), v.literal("percent"))),
    bonusAmount: v.optional(v.number()),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_clinic_and_clinician", ["clinicId", "clinicianId"]),

  // A clinician's pay for a month, marked paid by the clinic
  clinicPayRuns: defineTable({
    clinicId: v.id("clinics"),
    clinicianId: v.id("users"),
    // "2026-11"
    month: v.string(),
    amountKobo: v.number(),
    visits: v.number(),
    paidAt: v.number(),
    method: v.optional(v.string()),
    note: v.optional(v.string()),
    createdBy: v.id("users"),
  })
    .index("by_clinic_and_month", ["clinicId", "month"])
    .index("by_clinic_and_clinician", ["clinicId", "clinicianId"]),

  // Money the clinic spends: rent, power and diesel, equipment, marketing…
  clinicExpenses: defineTable({
    clinicId: v.id("clinics"),
    spentAt: v.number(),
    category: v.string(),
    amountKobo: v.number(),
    paidTo: v.optional(v.string()),
    note: v.optional(v.string()),
    // Copied into each new month by itself (rent, internet…)
    monthly: v.optional(v.boolean()),
    // The monthly expense this one was copied from
    repeatOf: v.optional(v.id("clinicExpenses")),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_clinic_and_date", ["clinicId", "spentAt"])
    .index("by_monthly", ["monthly"]),

  // ─── Missed visits and the waitlist (convex/clinicPolicies.ts) ───

  // The clinic's rules for late cancellations, no-shows and deposits
  clinicPolicies: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    // A cancellation this many hours or less before the visit is late
    lateCancelHours: v.number(),
    lateCancelFeeNaira: v.optional(v.number()),
    noShowFeeNaira: v.optional(v.number()),
    // Fees are asked for by themselves when a visit is marked; off: the clinic charges them by hand
    autoCharge: v.boolean(),
    // A missed visit uses a session of the patient's package instead of a fee
    missedUsesPackage: v.boolean(),
    // Offered when booking: a deposit to hold the visit
    depositNaira: v.optional(v.number()),
    // A text (SMS) the day before each visit, to patients Joy can't reach on WhatsApp
    smsReminders: v.optional(v.boolean()),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_sms_reminders", ["smsReminders"])
    .index("by_physio", ["physioId"]),

  // Texts sent for clinic visits (one reminder per visit)
  clinicSmsLog: defineTable({
    clinicId: v.id("clinics"),
    appointmentId: v.id("appointments"),
    patientId: v.id("users"),
    to: v.string(),
    status: v.union(v.literal("queued"), v.literal("sent"), v.literal("failed"), v.literal("not_set_up")),
    createdAt: v.number(),
    sentAt: v.optional(v.number()),
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_clinic", ["clinicId"]),

  // A fee asked for a missed visit (one per visit)
  clinicVisitFees: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    appointmentId: v.id("appointments"),
    kind: v.union(v.literal("no_show"), v.literal("late_cancel")),
    invoiceId: v.optional(v.id("invoices")),
    // A package session was used instead of a fee
    packageUsed: v.optional(v.boolean()),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_appointment", ["appointmentId"])
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // Patients who want an earlier or a particular time when one opens up
  clinicWaitlist: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientId: v.id("users"),
    // Not set: any clinician
    clinicianId: v.optional(v.id("users")),
    // "monday"…; empty: any day
    days: v.array(v.string()),
    timeOfDay: v.union(v.literal("any"), v.literal("morning"), v.literal("afternoon"), v.literal("evening")),
    note: v.optional(v.string()),
    status: v.union(v.literal("waiting"), v.literal("booked"), v.literal("removed")),
    createdAt: v.number(),
    createdBy: v.id("users"),
    handledAt: v.optional(v.number()),
  })
    .index("by_clinic_and_status", ["clinicId", "status"])
    .index("by_physio_and_status", ["physioId", "status"]),

  // ─── Recall and reviews (convex/clinicGrowth.ts) ───

  // The clinic contacted a patient: to come back (recall) or to leave a review
  clinicOutreachLog: defineTable({
    clinicId: v.id("clinics"),
    patientId: v.id("users"),
    kind: v.union(v.literal("recall"), v.literal("review")),
    channel: v.union(v.literal("whatsapp"), v.literal("form"), v.literal("call"), v.literal("other")),
    at: v.number(),
    by: v.id("users"),
  })
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_clinic_and_at", ["clinicId", "at"]),

  // ─── Letters and sick notes (convex/clinicLetters.ts) ───

  // A letter the clinic writes again and again, with {{placeholders}} filled from the record
  clinicLetterTemplates: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    title: v.string(),
    body: v.string(),
    active: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // A letter written for a patient: kept as it was printed
  clinicLetters: defineTable({
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    patientId: v.id("users"),
    templateId: v.optional(v.id("clinicLetterTemplates")),
    title: v.string(),
    recipient: v.optional(v.string()),
    body: v.string(),
    // Who signs it (a clinician on the team, or the owner)
    signedById: v.optional(v.id("users")),
    signedByName: v.optional(v.string()),
    createdAt: v.number(),
    createdBy: v.id("users"),
    voidedAt: v.optional(v.number()),
  })
    .index("by_clinic_and_patient", ["clinicId", "patientId"])
    .index("by_physio_and_patient", ["physioId", "patientId"]),

  // One clinic patient's details shared with Rehabify's admin team, e.g. for a support case
  // (helpers/clinicPatientPrivacy.ts). Ends at `until`, or when the clinic stops it (revokedAt).
  clinicPatientShares: defineTable({
    clinicId: v.id("clinics"),
    patientId: v.id("users"),
    sharedById: v.id("users"),
    sharedAt: v.number(),
    until: v.optional(v.number()),
    reason: v.optional(v.string()),
    revokedAt: v.optional(v.number()),
  })
    .index("by_patient", ["patientId"])
    .index("by_clinic", ["clinicId"]),

  // Where patients come from: a pharmacy, doctor or health centre with its rebate, or a general
  // one like "Walk-in" (referralRoutes.ts)
  referralRoutes: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    name: v.string(),
    type: v.union(profileTypeValidator, generalRouteValidator),
    area: v.optional(v.string()),
    contactName: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    notes: v.optional(v.string()),
    // A share of what their patients pay (percent), or naira for each patient who pays (fixed)
    rebate: v.optional(rebateValidator),
    active: v.boolean(),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"]),

  // A patient a route sent, with the rebate agreed at the time. One per patient and practice.
  referralRoutePatients: defineTable({
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    routeId: v.id("referralRoutes"),
    patientId: v.id("users"),
    rebate: v.optional(rebateValidator),
    referredAt: v.number(),
    by: v.id("users"),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"])
    .index("by_route", ["routeId"])
    .index("by_patient", ["patientId"]),

  // A rebate the practice paid a route, recorded by hand (paid outside Rehabify)
  referralRoutePayments: defineTable({
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    routeId: v.id("referralRoutes"),
    amountKobo: v.number(),
    method: v.union(v.literal("bank_transfer"), v.literal("cash"), v.literal("other")),
    paidAt: v.number(),
    note: v.optional(v.string()),
    by: v.id("users"),
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_physio", ["physioId"])
    .index("by_route", ["routeId"]),

  // A discount code the clinic gives out
  clinicVouchers: defineTable({
    // A clinic's, or an independent physio's own (physioId; helpers/practiceScope.ts)
    clinicId: v.optional(v.id("clinics")),
    physioId: v.optional(v.id("users")),
    code: v.string(),
    // Percent off (1-100) or naira off
    kind: v.union(v.literal("percent"), v.literal("amount")),
    value: v.number(),
    maxUses: v.optional(v.number()),
    uses: v.number(),
    expiresAt: v.optional(v.number()),
    active: v.boolean(),
    note: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index("by_clinic", ["clinicId"])
    .index("by_clinic_and_code", ["clinicId", "code"])
    .index("by_physio", ["physioId"])
    .index("by_physio_and_code", ["physioId", "code"]),
};
