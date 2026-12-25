import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Care (owner's build prompts P0–P13, Dec 2026): HMO organisations, their members and
 * member links, and the video-guided, rules-based pathway members go through.
 * Overview: docs/rehabify-care/01-data-model.md. Invariants: CLAUDE.md › Rehabify Care.
 *
 * - An HMO organisation is its own table, separate from `partners` (type hmo) and from a
 *   practice's own `clinicHmos` (owner, 17 Dec).
 * - HMO staff roles live on orgMemberships rows, never on users.role.
 * - careEvents is append-only: nothing ever patches or deletes an event (except the demo/retention
 *   purges, which delete whole sessions).
 * - Tokens (invites, member links, member sessions, follow-ups) are stored only as SHA-256 hashes.
 */

export const orgRoleV = v.union(v.literal("hmo_admin"), v.literal("hmo_staff"), v.literal("hmo_viewer"));

export const orgStatusV = v.union(
  v.literal("prospect"),
  v.literal("active_pilot"),
  v.literal("active"),
  v.literal("suspended")
);

export const careLevelV = v.union(v.literal("URGENT_MEDICAL"), v.literal("CLINICIAN"), v.literal("AUTONOMOUS"));

export const careModeV = v.union(
  v.literal("video"),
  v.literal("in_person"),
  v.literal("home"),
  v.literal("urgent_medical")
);

export const careSessionStatusV = v.union(
  v.literal("started"),
  v.literal("consented"),
  v.literal("verified"),
  v.literal("screening"),
  v.literal("assessing"),
  v.literal("completed"),
  v.literal("escalated_human"),
  v.literal("escalated_urgent"),
  v.literal("abandoned")
);

export const careConsentTypeV = v.union(
  v.literal("health_data"),
  v.literal("share_with_clinician"),
  v.literal("share_outcome_with_hmo"),
  v.literal("whatsapp_followup"),
  v.literal("terms"),
  v.literal("dpa"),
  v.literal("roster_attestation")
);

const organisationDetailsV = v.object({
  name: v.string(),
  nhiaLicenceNo: v.string(),
  cacNo: v.string(),
  enroleeBand: v.string(),
  yearsBand: v.string(),
  address: v.string(),
  state: v.string(),
  website: v.optional(v.string()),
});

export const careTables = {
  // An HMO (later other organisation types) that partners with Rehabify. Created only when an
  // admin approves an orgApplications row (P3). orgNumber is RH-O-######.
  organisations: defineTable({
    orgNumber: v.string(),
    type: v.literal("hmo"),
    name: v.string(),
    nhiaLicenceNo: v.string(),
    cacNo: v.string(),
    enroleeBand: v.optional(v.string()),
    yearsBand: v.optional(v.string()),
    address: v.optional(v.string()),
    state: v.optional(v.string()),
    website: v.optional(v.string()),
    status: orgStatusV,
    // Kill switch for this organisation's member links: false shows members an "opening soon" page
    careEnabled: v.boolean(),
    // Forces every non-urgent outcome for this organisation's members to CLINICIAN
    careSafeMode: v.optional(v.boolean()),
    goLiveRequestedAt: v.optional(v.number()),
    goLiveRequestedBy: v.optional(v.id("users")),
    goLiveApprovedAt: v.optional(v.number()),
    goLiveApprovedBy: v.optional(v.id("users")),
    enabledPathwayIds: v.array(v.id("pathways")),
    branding: v.optional(
      v.object({
        logoStorageId: v.optional(v.id("_storage")),
        primaryColor: v.optional(v.string()),
      })
    ),
    // The HMO's own emergency line, shown beside Rehabify's (lib/rehabifyContact.ts), never instead of it
    emergencyNumber: v.optional(v.string()),
    memberContact: v.optional(v.object({ whatsapp: v.optional(v.string()), phone: v.optional(v.string()) })),
    // Told about urgent cases only for members who consented to share with their HMO (P4/P9)
    escalationContact: v.optional(
      v.object({ name: v.optional(v.string()), phone: v.optional(v.string()), email: v.optional(v.string()) })
    ),
    commercial: v.optional(
      v.object({
        pricingModel: v.string(),
        pilotMemberCap: v.optional(v.number()),
        startDate: v.optional(v.string()), // YYYY-MM-DD
        endDate: v.optional(v.string()),
        notes: v.optional(v.string()),
      })
    ),
    dpaVersion: v.optional(v.string()),
    dpaAcceptedAt: v.optional(v.number()),
    dpaAcceptedBy: v.optional(v.id("users")),
    // Onboarding checklist (P4): one entry per step, with who finished it
    onboarding: v.optional(
      v.array(
        v.object({
          step: v.string(),
          status: v.union(v.literal("todo"), v.literal("done")),
          by: v.optional(v.id("users")),
          at: v.optional(v.number()),
        })
      )
    ),
    createdFromApplicationId: v.optional(v.id("orgApplications")),
    // Counters kept by the portal's writes, so pages never count 20,000 rows
    rosterCount: v.optional(v.number()),
    // Member places handed out in links (1 per member link, maxUses per cohort link), checked
    // against commercial.pilotMemberCap
    linkSeats: v.optional(v.number()),
    // The sales demo HMO (convex/careDemo.ts): its members run the newest pathway version even as a
    // draft, their checks are demo sessions, and the nightly demo reset deletes and rebuilds it
    isDemo: v.optional(v.boolean()),
    // A test organisation (admin-set, audited): real sessions, cases and alerts, but its members run
    // the newest pathway version before clinical sign-off. Never for an HMO's real members.
    isTest: v.optional(v.boolean()),
    // Hours to first contact, per case priority (P9). Missing = Rehabify's defaults.
    slaHours: v.optional(v.object({ urgent: v.optional(v.number()), high: v.optional(v.number()), normal: v.optional(v.number()), low: v.optional(v.number()) })),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org_number", ["orgNumber"])
    .index("by_status", ["status"])
    .index("by_cac", ["cacNo"]),

  // The public HMO application (P2), reviewed in Admin › Partners (P3). appRef is RH-APP-######.
  // Named orgApplications because "partner applications" already means partners rows.
  orgApplications: defineTable({
    appRef: v.string(),
    status: v.union(
      v.literal("submitted"),
      v.literal("in_review"),
      v.literal("info_requested"),
      v.literal("approved"),
      v.literal("rejected")
    ),
    organisation: organisationDetailsV,
    // Upper-case, no spaces: duplicate checks (same CAC or NHIA number within 30 days)
    cacKey: v.string(),
    nhiaKey: v.string(),
    contact: v.object({
      firstName: v.string(),
      lastName: v.string(),
      role: v.string(),
      email: v.string(),
      phoneE164: v.string(),
      whatsappE164: v.optional(v.string()),
    }),
    documents: v.array(
      v.object({
        kind: v.union(
          v.literal("nhia_licence"),
          v.literal("cac_certificate"),
          v.literal("company_profile"),
          v.literal("provider_network")
        ),
        storageId: v.id("_storage"),
        filename: v.string(),
        mime: v.string(),
        size: v.number(),
      })
    ),
    consent: v.object({
      termsVersion: v.string(),
      privacyVersion: v.string(),
      acceptedAt: v.number(),
      ipHash: v.optional(v.string()),
    }),
    review: v.optional(
      v.object({
        assignedTo: v.optional(v.id("users")),
        checklist: v.array(
          v.object({ key: v.string(), done: v.boolean(), by: v.optional(v.id("users")), at: v.optional(v.number()) })
        ),
        notes: v.array(v.object({ by: v.id("users"), at: v.number(), text: v.string() })),
        decidedBy: v.optional(v.id("users")),
        decidedAt: v.optional(v.number()),
        rejectionReason: v.optional(v.string()),
      })
    ),
    // Rate limiting by hashed IP (never the raw address)
    submittedIpHash: v.optional(v.string()),
    // The form's hidden anti-bot field was filled: kept for the team to judge, no emails sent
    spamSuspected: v.optional(v.boolean()),
    // Review-deadline alerts already sent to admins (careAdmin.alertReviewDeadlinesInternal), so each goes once
    deadlineAlerts: v.optional(v.object({ dueSoonAt: v.optional(v.number()), overdueAt: v.optional(v.number()) })),
    organisationId: v.optional(v.id("organisations")),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_app_ref", ["appRef"])
    .index("by_status_created", ["status", "createdAt"])
    .index("by_cac_key", ["cacKey", "createdAt"])
    .index("by_nhia_key", ["nhiaKey", "createdAt"])
    .index("by_ip_hash", ["submittedIpHash", "createdAt"]),

  // Who works for an organisation, and as what. A person can belong to several organisations,
  // and is still a patient or physio on users.role.
  orgMemberships: defineTable({
    orgId: v.id("organisations"),
    userId: v.id("users"),
    role: orgRoleV,
    status: v.union(v.literal("active"), v.literal("removed")),
    invitedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_org", ["orgId"])
    .index("by_user", ["userId"])
    .index("by_org_user", ["orgId", "userId"]),

  // Single-use invite to join an organisation (/hmo/accept-invite?token=…). Expires in 7 days.
  orgInvites: defineTable({
    orgId: v.id("organisations"),
    email: v.string(), // lower-case
    role: orgRoleV,
    tokenHash: v.string(),
    expiresAt: v.number(),
    acceptedAt: v.optional(v.number()),
    acceptedBy: v.optional(v.id("users")),
    revokedAt: v.optional(v.number()),
    revokedBy: v.optional(v.id("users")),
    invitedBy: v.optional(v.id("users")),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_org", ["orgId", "createdAt"]),

  // An approved Rehabify physio an admin has allowed to work Care cases (the "care_clinician"
  // platform role, kept as a flag row instead of a users.role value)
  careClinicians: defineTable({
    userId: v.id("users"),
    active: v.boolean(),
    addedBy: v.id("users"),
    addedAt: v.number(),
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  }).index("by_user", ["userId"]),

  // An HMO's approved provider (P4 onboarding, CSV upload): where in-person and urgent care is
  // pointed, by state. Replaced as a whole on each upload.
  orgProviders: defineTable({
    orgId: v.id("organisations"),
    name: v.string(),
    type: v.string(),
    state: v.string(),
    address: v.optional(v.string()),
    phoneE164: v.optional(v.string()),
    services: v.array(v.string()),
    importBatchId: v.string(),
    createdAt: v.number(),
  })
    .index("by_org", ["orgId"])
    .index("by_org_state", ["orgId", "state"]),

  // An HMO's member, from its roster (P4). Name and date of birth are optional (data minimisation).
  enrolees: defineTable({
    orgId: v.id("organisations"),
    enroleeRef: v.string(), // the HMO's own member ID
    phoneE164: v.string(),
    name: v.optional(v.string()),
    dob: v.optional(v.string()), // YYYY-MM-DD
    planName: v.optional(v.string()),
    validUntil: v.optional(v.string()), // YYYY-MM-DD
    status: v.union(v.literal("active"), v.literal("inactive")),
    patientId: v.optional(v.id("users")), // set on first verified use
    shareOutcomesWithHmo: v.boolean(),
    importBatchId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_org_ref", ["orgId", "enroleeRef"])
    .index("by_org_phone", ["orgId", "phoneE164"])
    .index("by_patient", ["patientId"]),

  // A verified link a member opens (/care/<token>): one member, a capped cohort, or a sales demo
  accessLinks: defineTable({
    orgId: v.id("organisations"),
    kind: v.union(v.literal("member"), v.literal("cohort"), v.literal("demo")),
    tokenHash: v.string(),
    enroleeId: v.optional(v.id("enrolees")),
    label: v.optional(v.string()),
    maxUses: v.optional(v.number()),
    usedCount: v.number(),
    openCount: v.number(),
    verifiedCount: v.number(),
    startedCount: v.number(),
    completedCount: v.number(),
    expiresAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
    revokedBy: v.optional(v.id("users")),
    createdBy: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_org", ["orgId", "createdAt"])
    .index("by_org_kind", ["orgId", "kind"])
    .index("by_enrolee", ["enroleeId"]),

  // One member's run through a pathway. Pinned to the pathway version it started on.
  careSessions: defineTable({
    orgId: v.optional(v.id("organisations")), // missing only for the public /care/demo
    patientId: v.optional(v.id("users")),
    enroleeId: v.optional(v.id("enrolees")),
    accessLinkId: v.optional(v.id("accessLinks")),
    pathwayVersionId: v.id("pathwayVersions"),
    status: careSessionStatusV,
    currentNodeId: v.optional(v.string()),
    locale: v.string(),
    isDemo: v.boolean(),
    // The member's browser session (httpOnly cookie); only the hash is stored. Rotated on resume.
    sessionTokenHash: v.string(),
    sessionExpiresAt: v.number(),
    verifiedAt: v.optional(v.number()),
    verifiedMethod: v.optional(v.union(v.literal("whatsapp"), v.literal("sms"), v.literal("none"))),
    // Set when a member resumes on a new device or browser: they verify their phone again first
    reverifyRequired: v.optional(v.boolean()),
    // Year of birth they gave (age checks only; never shown to the HMO)
    birthYear: v.optional(v.number()),
    // Last careEvents.seq written for this session
    eventSeq: v.number(),
    outcome: v.optional(
      v.object({
        level: careLevelV,
        mode: v.optional(careModeV),
        reasonCodes: v.array(v.string()),
        ruleIds: v.array(v.string()),
        rulesetChecksum: v.string(),
        decidedAt: v.number(),
      })
    ),
    startedAt: v.number(),
    lastActiveAt: v.number(),
    completedAt: v.optional(v.number()),
  })
    .index("by_session_token_hash", ["sessionTokenHash"])
    .index("by_org_started", ["orgId", "startedAt"])
    .index("by_patient", ["patientId", "startedAt"])
    .index("by_access_link", ["accessLinkId"])
    .index("by_status_active", ["status", "lastActiveAt"])
    .index("by_demo_started", ["isDemo", "startedAt"]),

  // A member proving they own a phone number (P5): "Verify with WhatsApp" (they send the code to
  // Joy, who confirms it came from the expected number) or a 6-digit SMS code. Codes are hashed.
  careVerifications: defineTable({
    sessionId: v.id("careSessions"),
    method: v.union(v.literal("whatsapp"), v.literal("sms")),
    phoneE164: v.string(),
    // For cohort links: the member ID they typed (matched to the roster when there is one)
    enroleeRef: v.optional(v.string()),
    codeHash: v.string(),
    expiresAt: v.number(),
    attempts: v.number(),
    status: v.union(v.literal("pending"), v.literal("verified"), v.literal("failed"), v.literal("expired")),
    createdAt: v.number(),
    verifiedAt: v.optional(v.number()),
  })
    .index("by_session", ["sessionId", "createdAt"])
    .index("by_code_hash", ["codeHash"]),

  // Append-only log of everything that happens in a session. replay(events) rebuilds the state.
  // clientEventId makes retries from a phone with a bad connection safe: a repeat is ignored.
  careEvents: defineTable({
    sessionId: v.id("careSessions"),
    seq: v.number(),
    type: v.string(), // e.g. consent_given, verified, answer, decision, human_requested, urgent_shown
    nodeId: v.optional(v.string()),
    payload: v.optional(v.any()),
    clientEventId: v.optional(v.string()),
    actor: v.union(v.literal("member"), v.literal("system"), v.literal("clinician"), v.literal("admin")),
    isDemo: v.boolean(),
    at: v.number(),
  })
    .index("by_session_seq", ["sessionId", "seq"])
    .index("by_session_client_event", ["sessionId", "clientEventId"]),

  pathways: defineTable({
    slug: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    latestPublishedVersionId: v.optional(v.id("pathwayVersions")),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  }).index("by_slug", ["slug"]),

  // A pathway definition (P6 format). Frozen once published: definition and checksum never change,
  // and publishing needs a recorded clinical sign-off.
  pathwayVersions: defineTable({
    pathwayId: v.id("pathways"),
    version: v.string(), // semver
    definition: v.any(),
    status: v.union(v.literal("draft"), v.literal("in_review"), v.literal("published"), v.literal("retired")),
    checksum: v.optional(v.string()),
    signoff: v.optional(
      v.object({
        reviewerName: v.string(),
        licenceBody: v.string(),
        licenceNo: v.string(),
        signedAt: v.number(),
        notes: v.optional(v.string()),
        recordedBy: v.id("users"),
      })
    ),
    publishedAt: v.optional(v.number()),
    publishedBy: v.optional(v.id("users")),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  })
    .index("by_pathway", ["pathwayId", "createdAt"])
    .index("by_pathway_status", ["pathwayId", "status"]),

  // A generic, pre-rendered avatar clip for one node (P8): ElevenLabs audio → HeyGen lip-sync →
  // Cloudflare Stream. Never carries member data. scriptHash covers script, avatar, voice, locale,
  // aspect and engine, so an identical clip is reused instead of paid for again.
  clips: defineTable({
    pathwayVersionId: v.id("pathwayVersions"),
    nodeId: v.string(),
    locale: v.string(),
    scriptText: v.string(),
    scriptHash: v.string(),
    status: v.union(
      v.literal("needs_generation"),
      v.literal("generating"),
      v.literal("ready"),
      v.literal("failed"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("superseded")
    ),
    // While generating: voice (ElevenLabs) → render (HeyGen) → host (Cloudflare Stream)
    stage: v.optional(v.union(v.literal("voice"), v.literal("render"), v.literal("host"))),
    provider: v.string(), // heygen | did | mock
    providerJobId: v.optional(v.string()),
    avatarId: v.id("avatars"),
    voiceId: v.string(),
    aspect: v.string(), // "9:16"
    streamUid: v.optional(v.string()), // Cloudflare Stream video id
    // Where the finished video lives: "cloudinary" (free, owner 18 Dec 2026) or "stream"; hostId is
    // the host's own id (Cloudinary "v<version>/<public id>", or the Stream uid)
    host: v.optional(v.string()),
    hostId: v.optional(v.string()),
    playbackUrl: v.optional(v.string()), // HLS manifest
    thumbnailUrl: v.optional(v.string()),
    captionsReady: v.optional(v.boolean()),
    // Timed captions from the voice's word timings: start, end (seconds) and text
    cues: v.optional(v.array(v.object({ s: v.number(), e: v.number(), t: v.string() }))),
    // The automatic check that the audio says exactly the script (speech-to-text)
    speech: v.optional(v.object({ match: v.number(), missed: v.array(v.string()), extra: v.array(v.string()), ok: v.boolean(), heard: v.string() })),
    engine: v.optional(v.string()),
    // A stand-in clip (mock provider, development only)
    isPlaceholder: v.optional(v.boolean()),
    attempts: v.optional(v.number()),
    nextCheckAt: v.optional(v.number()),
    // Reused: an identical clip (same hash) already made for another version
    reusedFromClipId: v.optional(v.id("clips")),
    requestedBy: v.optional(v.id("users")),
    qaChecks: v.optional(v.array(v.string())),
    rejectReason: v.optional(v.string()),
    durationSec: v.optional(v.number()),
    costUsd: v.optional(v.number()),
    error: v.optional(v.string()),
    reviewerName: v.optional(v.string()),
    approvedBy: v.optional(v.id("users")),
    approvedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_version_node", ["pathwayVersionId", "nodeId", "locale"])
    .index("by_script_hash", ["scriptHash"])
    .index("by_status", ["status"])
    .index("by_status_next", ["status", "nextCheckAt"])
    .index("by_provider_job", ["provider", "providerJobId"])
    .index("by_stream_uid", ["streamUid"]),

  // The avatar a clip is made with. Generation is blocked until provenance is recorded.
  avatars: defineTable({
    provider: v.string(), // heygen
    providerAvatarId: v.string(),
    voiceProvider: v.string(), // elevenlabs
    voiceId: v.string(),
    personaName: v.string(), // "Joy"
    provenance: v.union(v.literal("ai_generated_fictional"), v.literal("real_person_with_consent")),
    consentDocStorageId: v.optional(v.id("_storage")),
    disclosureText: v.string(),
    sourceNotes: v.optional(v.string()), // tool, prompt, date, seed (docs/rehabify-care/04-avatar-voice-scripts.md A1)
    active: v.boolean(),
    createdAt: v.number(),
    createdBy: v.optional(v.id("users")),
  }).index("by_active", ["active"]),

  // Work for a Rehabify clinician: from the engine, a member asking for a person, a follow-up
  // rule or an urgent outcome. caseRef is RH-CASE-######.
  careCases: defineTable({
    caseRef: v.string(),
    sessionId: v.optional(v.id("careSessions")),
    orgId: v.optional(v.id("organisations")),
    patientId: v.optional(v.id("users")),
    trigger: v.union(
      v.literal("engine"),
      v.literal("member_request"),
      v.literal("followup_rule"),
      v.literal("urgent")
    ),
    mode: careModeV,
    priority: v.union(v.literal("urgent"), v.literal("high"), v.literal("normal"), v.literal("low")),
    status: v.union(
      v.literal("open"),
      v.literal("accepted"),
      v.literal("contacted"),
      v.literal("scheduled"),
      v.literal("resolved"),
      v.literal("cancelled")
    ),
    assignedClinicianId: v.optional(v.id("users")),
    // Structured handover (buildClinicianSummary in P6): S/O/A/P, reason codes, rule ids
    summary: v.optional(v.any()),
    contactPreference: v.optional(
      v.object({
        channel: v.union(v.literal("whatsapp_call"), v.literal("video"), v.literal("in_person"), v.literal("home")),
        bestTime: v.optional(v.string()),
      })
    ),
    // A different number the member asked to be called on ("Talk to a clinician", P7)
    contactPhoneE164: v.optional(v.string()),
    slaDueAt: v.optional(v.number()),
    resolvedAt: v.optional(v.number()),
    disposition: v.optional(
      v.union(
        v.literal("resolved"),
        v.literal("sent_to_autonomous_plan"),
        v.literal("referred"),
        v.literal("unable_to_contact")
      )
    ),
    // Console (P9): who did what when, and the clinician's closing note
    acceptedAt: v.optional(v.number()),
    contactedAt: v.optional(v.number()),
    scheduledFor: v.optional(v.number()),
    resolutionNote: v.optional(v.string()),
    // The care plan a follow-up case came from, or the one made by "release to a self-guided plan"
    planId: v.optional(v.id("carePlans")),
    // SLA breach alert sent to admins (once)
    breachAlertedAt: v.optional(v.number()),
    memberCancelledAt: v.optional(v.number()),
    // The clinician's SOAP note, started from the handover ("Start SOAP note" in the console)
    soapNote: v.optional(
      v.object({ subjective: v.string(), objective: v.string(), assessment: v.string(), plan: v.string(), by: v.id("users"), at: v.number() })
    ),
    isDemo: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_case_ref", ["caseRef"])
    .index("by_status_sla", ["status", "slaDueAt"])
    .index("by_org_created", ["orgId", "createdAt"])
    .index("by_clinician_status", ["assignedClinicianId", "status"])
    .index("by_session", ["sessionId"])
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_plan", ["planId"]),

  // Notes on a case: the clinician's working notes and the member's own ("add a note"), never shown to HMOs
  careCaseNotes: defineTable({
    caseId: v.id("careCases"),
    author: v.union(v.literal("clinician"), v.literal("member"), v.literal("admin"), v.literal("system")),
    authorId: v.optional(v.id("users")),
    text: v.string(),
    createdAt: v.number(),
  }).index("by_case", ["caseId", "createdAt"]),

  // An autonomous care plan from a pathway outcome (P9). The exercises live in an exercisePrograms row.
  carePlans: defineTable({
    sessionId: v.id("careSessions"),
    orgId: v.optional(v.id("organisations")),
    patientId: v.id("users"),
    pathwayVersionId: v.id("pathwayVersions"),
    templateId: v.string(),
    exerciseProgramId: v.optional(v.id("exercisePrograms")),
    weeks: v.number(),
    reviewDay: v.number(),
    status: v.union(v.literal("active"), v.literal("completed"), v.literal("stopped"), v.literal("escalated")),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    title: v.optional(v.string()),
    isDemo: v.optional(v.boolean()),
    // When Joy sent the plan link on WhatsApp (carePlanLinks)
    linkSentAt: v.optional(v.number()),
    // Joy's WhatsApp check-ins (P10): the member's consent at the check, and STOP
    whatsappOptIn: v.optional(v.boolean()),
    optedOutAt: v.optional(v.number()),
    missedCheckIns: v.optional(v.number()),
    // Outcome measures for analytics (P11): pain 0-10 at the start, latest and at discharge
    baselinePain: v.optional(v.number()),
    latestPain: v.optional(v.number()),
    endPain: v.optional(v.number()),
    // Daily pain from the plan page (one per Lagos day, newest wins), at most one entry a day
    painLog: v.optional(v.array(v.object({ day: v.string(), pain: v.number() }))),
    satisfaction: v.optional(v.number()), // 1-5 at discharge
    stoppedReason: v.optional(v.string()),
  })
    .index("by_patient", ["patientId", "startedAt"])
    .index("by_session", ["sessionId"])
    .index("by_status", ["status"])
    .index("by_org_started", ["orgId", "startedAt"]),

  // A member's link to their plan (/care/plan/<token>): sent by Joy, or made when they open it from
  // the result screen. Only the hash is stored; it ends with the plan (plus two weeks).
  carePlanLinks: defineTable({
    planId: v.id("carePlans"),
    tokenHash: v.string(),
    via: v.union(v.literal("whatsapp"), v.literal("session")),
    expiresAt: v.number(),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_plan", ["planId"]),

  // A scheduled check-in (P10): Joy sends the link on WhatsApp, the member answers at /care/followup/<token>
  careFollowUps: defineTable({
    planId: v.id("carePlans"),
    patientId: v.id("users"),
    day: v.number(),
    nodeId: v.optional(v.string()),
    dueAt: v.number(),
    status: v.union(
      v.literal("scheduled"),
      v.literal("sent"),
      v.literal("completed"),
      v.literal("missed"),
      v.literal("cancelled")
    ),
    tokenHash: v.optional(v.string()),
    tokenExpiresAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    // The check-in's answers (nodeId -> answer) and what the follow-up rules decided
    answers: v.optional(v.any()),
    pain: v.optional(v.number()),
    level: v.optional(v.union(v.literal("ok"), v.literal("CLINICIAN"), v.literal("URGENT_MEDICAL"))),
    reasonCodes: v.optional(v.array(v.string())),
    caseId: v.optional(v.id("careCases")),
    // The last day of the plan: also asks how satisfied they are, and closes the plan
    final: v.optional(v.boolean()),
    isDemo: v.optional(v.boolean()),
  })
    .index("by_plan", ["planId", "day"])
    .index("by_status_due", ["status", "dueAt"])
    .index("by_token_hash", ["tokenHash"]),

  // Consents given in Care: by members (health data, sharing, WhatsApp follow-up) and by HMO staff
  // (terms, data processing agreement, roster attestation). Withdrawal sets withdrawnAt.
  careConsents: defineTable({
    type: careConsentTypeV,
    version: v.string(),
    patientId: v.optional(v.id("users")),
    sessionId: v.optional(v.id("careSessions")),
    orgId: v.optional(v.id("organisations")),
    grantedBy: v.optional(v.id("users")), // HMO staff consents
    grantedAt: v.number(),
    withdrawnAt: v.optional(v.number()),
  })
    .index("by_session", ["sessionId"])
    .index("by_patient_type", ["patientId", "type"])
    .index("by_org_type", ["orgId", "type"]),

  // Who did what in Care, including staff reads of clinical data (logCareAudit in helpers/careOrg.ts).
  // Metadata is scrubbed of secrets; never health answers, tokens or phone numbers.
  careAuditLogs: defineTable({
    actorUserId: v.optional(v.id("users")),
    actorKind: v.union(
      v.literal("admin"),
      v.literal("hmo"),
      v.literal("clinician"),
      v.literal("member"),
      v.literal("system")
    ),
    orgId: v.optional(v.id("organisations")),
    action: v.string(),
    entity: v.string(),
    entityId: v.optional(v.string()),
    metadata: v.optional(v.any()),
    ipHash: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_org_at", ["orgId", "at"])
    .index("by_entity", ["entity", "entityId", "at"])
    .index("by_actor_at", ["actorUserId", "at"])
    .index("by_at", ["at"]),

  // Money spent on providers (HeyGen, ElevenLabs, Cloudflare Stream): an estimate before a job and
  // the actual cost after, checked against VIDEO_MONTHLY_BUDGET_USD (P8)
  // Daily totals per organisation for HMO analytics (P11), made by a cron from the raw rows. Pages
  // read these, never the raw events. Small groups are hidden when shown, not here.
  orgMetricsDaily: defineTable({
    orgId: v.id("organisations"),
    day: v.string(), // YYYY-MM-DD, Lagos time
    metrics: v.any(),
    isSynthetic: v.optional(v.boolean()), // the demo HMO's made-up history
    computedAt: v.number(),
  }).index("by_org_day", ["orgId", "day"]),

  // What an HMO is billed for (P11): one row per billable thing, with RH IDs only. Kept apart from
  // payouts and clinic fees.
  careBillableEvents: defineTable({
    orgId: v.id("organisations"),
    kind: v.union(v.literal("member_activated"), v.literal("assessment_completed"), v.literal("clinician_case_opened")),
    patientRhId: v.optional(v.string()),
    caseRef: v.optional(v.string()),
    sessionId: v.optional(v.id("careSessions")),
    isDemo: v.boolean(),
    at: v.number(),
  })
    .index("by_org_at", ["orgId", "at"])
    .index("by_session_kind", ["sessionId", "kind"]),

  careCostLedger: defineTable({
    provider: v.string(),
    kind: v.union(v.literal("estimate"), v.literal("actual")),
    amountUsd: v.number(),
    clipId: v.optional(v.id("clips")),
    ref: v.optional(v.string()),
    at: v.number(),
  })
    .index("by_at", ["at"])
    .index("by_provider_at", ["provider", "at"]),

  // Admin invoices to patients and families for Rehabify Care sessions (owner, 21 Dec 2026;
  // convex/patientInvoices.ts). Paid online (Paystack) or by a transfer an admin marks received;
  // once paid in full each line becomes prepaidCare sessions with the physio. Numbers RH-INV-######.
  patientInvoices: defineTable({
    invoiceNumber: v.string(),
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    lines: v.array(
      v.object({
        serviceId: v.string(),
        description: v.string(),
        sessions: v.number(),
        unitKobo: v.number(), // per session, after any package price
        listUnitKobo: v.number(), // the price list (with travel) when it was made, to show savings
        payoutKobo: v.number(), // what the physio is paid per session, for the margin warning
        travelZoneId: v.optional(v.id("travelZones")),
      })
    ),
    subtotalKobo: v.number(),
    discountKobo: v.number(),
    totalKobo: v.number(),
    paidKobo: v.number(),
    status: v.union(v.literal("draft"), v.literal("sent"), v.literal("part_paid"), v.literal("paid"), v.literal("void")),
    dueAt: v.number(),
    noteToPatient: v.optional(v.string()),
    internalNote: v.optional(v.string()),
    // Paystack checkouts started for it (PINV_<id>_<ms>), newest last, so a lost webhook is caught
    // by paymentReconciliation
    checkoutRefs: v.optional(v.array(v.string())),
    payments: v.array(
      v.object({
        amountKobo: v.number(),
        method: v.union(v.literal("paystack"), v.literal("bank_transfer"), v.literal("cash"), v.literal("pos")),
        reference: v.optional(v.string()),
        paidAt: v.number(),
        recordedBy: v.optional(v.id("users")),
        paystackMode: v.optional(v.union(v.literal("test"), v.literal("live"))),
      })
    ),
    creditIds: v.optional(v.array(v.id("prepaidCare"))), // the Paid sessions made when it was paid
    remindersSent: v.array(v.string()), // lib/invoices/invoiceMath.ts REMINDER_STAGES
    lastReminderAt: v.optional(v.number()),
    sentAt: v.optional(v.number()),
    paidAt: v.optional(v.number()),
    voidedAt: v.optional(v.number()),
    voidReason: v.optional(v.string()),
    voidedBy: v.optional(v.id("users")),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_patient", ["patientId", "createdAt"])
    .index("by_status_due", ["status", "dueAt"])
    .index("by_number", ["invoiceNumber"])
    .index("by_created", ["createdAt"]),

  // Public links to an invoice (/invoice/<token>): only the SHA-256 of each token is kept. Every
  // send or "Copy link" makes a new one, so links sent earlier keep working until it is voided.
  patientInvoiceLinks: defineTable({
    invoiceId: v.id("patientInvoices"),
    tokenHash: v.string(),
    createdAt: v.number(),
  })
    .index("by_token_hash", ["tokenHash"])
    .index("by_invoice", ["invoiceId"]),
};
