/**
 * The Rehabify Care part of the sales demo (owner, 18 Dec 2026: "a demo video from start to finish
 * on how the HMO features work"). Built and wiped by the demo reset in convex/demo.ts, so it is
 * fresh every morning, next to the demo clinic.
 *
 * - Crestline Health HMO (fictional): live, agreements accepted, six members on its roster, a
 *   provider list, a personal link per member and a cohort link. Its admin is the demo account
 *   "HMO admin". Kemi Lawal (the demo's independent physio) works its cases as a Care clinician.
 * - The organisation is marked isDemo: its members run the newest version of the pathway even
 *   while it's a draft (a real HMO only ever gets a published, signed-off version), their checks are
 *   demo sessions (no admin alerts, deleted after a day) and their patient records are demo rows.
 *   No clinical sign-off is recorded for the demo: Mary signs off the real pathway.
 * - The presenter's own WhatsApp number can be put on every member, so the real "Verify with
 *   WhatsApp" step works while recording (one take per member: self-guided, physio, urgent).
 * Everyone here is fictional; no name or number belongs to a real person or company.
 */
import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { hashCareToken } from "./helpers/careOrg";
import { MSK_LOW_BACK_PAIN_V0 } from "../lib/care/pathways/mskLowBackPainV0";
import { HMO_DPA_VERSION, HMO_TERMS_VERSION } from "../lib/care/legalVersions";
import { dayKey, emptyMetrics, type DayMetrics } from "./careAnalytics";

const DAY = 24 * 60 * 60 * 1000;

export const CARE_DEMO_ORG = {
  orgNumber: "RH-O-900001",
  name: "Crestline Health HMO",
  nhiaLicenceNo: "NHIA/HMO/900001",
  cacNo: "RC900001",
  state: "Lagos",
  address: "22 Adeola Odeku Street, Victoria Island, Lagos",
  emergencyNumber: "+2348000000999",
  memberWhatsapp: "+2348000000990",
};

/** The roster: every member gets the presenter's number when one is set. */
export const CARE_DEMO_MEMBERS = [
  { ref: "CRH-100231", name: "Adaeze Okonkwo", phone: "+2348000000101", plan: "Gold" },
  { ref: "CRH-100232", name: "Musa Ibrahim", phone: "+2348000000102", plan: "Silver" },
  { ref: "CRH-100233", name: "Folake Adebayo", phone: "+2348000000103", plan: "Gold" },
  { ref: "CRH-100234", name: "Emeka Nwankwo", phone: "+2348000000104", plan: "Bronze" },
  { ref: "CRH-100235", name: "Halima Bello", phone: "+2348000000105", plan: "Silver" },
  { ref: "CRH-100236", name: "Tolu Ajayi", phone: "+2348000000106", plan: "Gold" },
];

const PROVIDERS = [
  { name: "Crestline Partner Hospital, Ikeja", type: "Hospital", state: "Lagos", address: "Obafemi Awolowo Way, Ikeja", phoneE164: "+2348000000201", services: ["emergency", "orthopaedics"] },
  { name: "Lekki Family Clinic", type: "Clinic", state: "Lagos", address: "Admiralty Way, Lekki Phase 1", phoneE164: "+2348000000202", services: ["general practice"] },
  { name: "Wuse District Hospital (partner)", type: "Hospital", state: "FCT", address: "Wuse Zone 3, Abuja", phoneE164: "+2348000000203", services: ["emergency"] },
  { name: "Port Harcourt Specialist Centre", type: "Hospital", state: "Rivers", address: "Aba Road, Port Harcourt", phoneE164: "+2348000000204", services: ["emergency", "imaging"] },
];

export type CareDemoTokens = { members: string[]; cohort: string };
export type CareDemoSeeded = {
  orgId: Id<"organisations">;
  links: { name: string; ref: string; token: string }[];
  cohortToken: string;
};

/** Makes sure the draft low back pain pathway exists (the demo runs it). */
async function demoPathway(ctx: MutationCtx, now: number): Promise<Id<"pathways">> {
  const def = MSK_LOW_BACK_PAIN_V0;
  let pathway = await ctx.db.query("pathways").withIndex("by_slug", (q) => q.eq("slug", def.meta.slug)).first();
  if (!pathway) {
    const id = await ctx.db.insert("pathways", { slug: def.meta.slug, title: def.meta.title, description: def.meta.intendedUse, createdAt: now });
    pathway = (await ctx.db.get(id))!;
  }
  const versions = await ctx.db.query("pathwayVersions").withIndex("by_pathway", (q) => q.eq("pathwayId", pathway!._id)).collect();
  if (!versions.length) {
    await ctx.db.insert("pathwayVersions", { pathwayId: pathway._id, version: def.meta.version, definition: def, status: "draft", createdAt: now });
  }
  return pathway._id;
}

/** Builds the demo HMO (called by demo:seedWorld after the clinic world). */
export async function seedCareDemo(
  ctx: MutationCtx,
  opts: { hmoAdminId: Id<"users">; clinicianId: Id<"users">; adminForAudit?: Id<"users">; tokens: CareDemoTokens; presenterPhone?: string; now: number }
): Promise<CareDemoSeeded> {
  const { now } = opts;
  const pathwayId = await demoPathway(ctx, now);
  const orgId = await ctx.db.insert("organisations", {
    orgNumber: CARE_DEMO_ORG.orgNumber,
    type: "hmo",
    name: CARE_DEMO_ORG.name,
    nhiaLicenceNo: CARE_DEMO_ORG.nhiaLicenceNo,
    cacNo: CARE_DEMO_ORG.cacNo,
    enroleeBand: "50,000-100,000",
    yearsBand: "5-10 years",
    address: CARE_DEMO_ORG.address,
    state: CARE_DEMO_ORG.state,
    status: "active_pilot",
    careEnabled: true,
    goLiveRequestedAt: now - 2 * DAY,
    goLiveRequestedBy: opts.hmoAdminId,
    goLiveApprovedAt: now - DAY,
    enabledPathwayIds: [pathwayId],
    branding: { primaryColor: "#1d4ed8" },
    emergencyNumber: CARE_DEMO_ORG.emergencyNumber,
    memberContact: { whatsapp: CARE_DEMO_ORG.memberWhatsapp },
    escalationContact: { name: "Crestline Medical Desk", phone: CARE_DEMO_ORG.emergencyNumber },
    commercial: { pricingModel: "per_member_per_month", pilotMemberCap: 200, notes: "Demo organisation" },
    dpaVersion: HMO_DPA_VERSION,
    dpaAcceptedAt: now - 3 * DAY,
    dpaAcceptedBy: opts.hmoAdminId,
    onboarding: ["agreements", "profile", "team", "providers", "roster", "pathways", "demo"].map((step) => ({ step, status: "done" as const, by: opts.hmoAdminId, at: now - 3 * DAY })),
    rosterCount: CARE_DEMO_MEMBERS.length,
    linkSeats: CARE_DEMO_MEMBERS.length + 50,
    isDemo: true,
    createdAt: now - 7 * DAY,
    updatedAt: now,
  });
  await ctx.db.insert("orgMemberships", { orgId, userId: opts.hmoAdminId, role: "hmo_admin", status: "active", createdAt: now - 7 * DAY });
  for (const type of ["terms", "dpa"] as const) {
    await ctx.db.insert("careConsents", { type, version: type === "dpa" ? HMO_DPA_VERSION : HMO_TERMS_VERSION, orgId, grantedBy: opts.hmoAdminId, grantedAt: now - 3 * DAY });
  }
  for (const p of PROVIDERS) await ctx.db.insert("orgProviders", { orgId, ...p, importBatchId: "demo", createdAt: now - 3 * DAY });

  const links: CareDemoSeeded["links"] = [];
  for (const [i, m] of CARE_DEMO_MEMBERS.entries()) {
    const phone = opts.presenterPhone ?? m.phone;
    const enroleeId = await ctx.db.insert("enrolees", {
      orgId,
      enroleeRef: m.ref,
      phoneE164: phone,
      name: m.name,
      planName: m.plan,
      validUntil: `${new Date(now).getUTCFullYear() + 1}-12-31`,
      status: "active",
      shareOutcomesWithHmo: false,
      importBatchId: "demo",
      createdAt: now - 3 * DAY,
      updatedAt: now,
    });
    const token = opts.tokens.members[i];
    await ctx.db.insert("accessLinks", {
      orgId,
      kind: "member",
      tokenHash: await hashCareToken(token),
      enroleeId,
      maxUses: 1,
      usedCount: 0,
      openCount: 0,
      verifiedCount: 0,
      startedCount: 0,
      completedCount: 0,
      expiresAt: now + 30 * DAY,
      createdBy: opts.hmoAdminId,
      createdAt: now - 2 * DAY,
    });
    links.push({ name: m.name, ref: m.ref, token });
  }
  await ctx.db.insert("accessLinks", {
    orgId,
    kind: "cohort",
    label: "Ikeja office staff",
    tokenHash: await hashCareToken(opts.tokens.cohort),
    maxUses: 50,
    usedCount: 0,
    openCount: 0,
    verifiedCount: 0,
    startedCount: 0,
    completedCount: 0,
    expiresAt: now + 30 * DAY,
    createdBy: opts.hmoAdminId,
    createdAt: now - 2 * DAY,
  });

  await seedSyntheticMetrics(ctx, orgId, now);

  // Kemi works Rehabify Care cases in the demo
  const existing = await ctx.db.query("careClinicians").withIndex("by_user", (q) => q.eq("userId", opts.clinicianId)).first();
  if (existing) await ctx.db.patch(existing._id, { active: true, removedAt: undefined, removedBy: undefined });
  else await ctx.db.insert("careClinicians", { userId: opts.clinicianId, active: true, addedBy: opts.adminForAudit ?? opts.hmoAdminId, addedAt: now });

  return { orgId, links, cohortToken: opts.tokens.cohort };
}

/** A small seeded random generator, so the demo's history is the same every reset. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 60 days of made-up analytics for the demo HMO (orgMetricsDaily, isSynthetic), so the portal's
 * Analytics page has a realistic history to show. Today's figures come from the demo's real runs.
 */
async function seedSyntheticMetrics(ctx: MutationCtx, orgId: Id<"organisations">, now: number) {
  const rand = seeded(20261218);
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  for (let back = 60; back >= 1; back--) {
    const day = dayKey(now - back * DAY);
    const weekday = new Date(now - back * DAY).getUTCDay();
    const m: DayMetrics = emptyMetrics();
    const ramp = Math.min(1, (61 - back) / 20); // the pilot grows over the first three weeks
    m.linksCreated = back === 60 ? 1 + 6 : back % 14 === 0 ? between(20, 40) : 0;
    m.opened = Math.round((weekday === 0 || weekday === 6 ? between(3, 8) : between(9, 18)) * ramp) + 1;
    m.verified = Math.max(0, m.opened - between(0, 2));
    m.started = Math.max(0, m.verified - between(0, 1));
    m.completed = Math.max(0, m.started - between(0, 2));
    for (let i = 0; i < m.completed; i++) m.minutesToComplete.push(between(6, 14));
    const urgent = rand() < 0.35 ? 1 : 0;
    const clinician = Math.round(m.completed * (0.32 + rand() * 0.1));
    m.outcomes = { URGENT_MEDICAL: Math.min(urgent, m.completed), CLINICIAN: Math.max(0, Math.min(clinician, m.completed - urgent)), AUTONOMOUS: 0 };
    m.outcomes.AUTONOMOUS = Math.max(0, m.completed - m.outcomes.CLINICIAN - m.outcomes.URGENT_MEDICAL);
    m.humanRequests = rand() < 0.5 ? 1 : 0;
    m.casesOpened = m.outcomes.CLINICIAN + m.outcomes.URGENT_MEDICAL + m.humanRequests;
    for (let i = 0; i < m.casesOpened; i++) m.hoursToContact.push(Math.round((0.5 + rand() * 7) * 10) / 10);
    m.plansStarted = m.outcomes.AUTONOMOUS;
    m.planDays = Math.round(between(20, 45) * ramp);
    m.adherenceDays = Math.round(m.planDays * (0.62 + rand() * 0.18));
    if (back <= 58) {
      m.checkInsDone = Math.round(between(4, 10) * ramp);
      m.checkInsMissed = between(0, 2);
    }
    if (back <= 46) for (let i = 0; i < between(1, 4); i++) m.painChange14.push(-between(1, 4));
    if (back <= 32) for (let i = 0; i < between(0, 3); i++) m.painChange28.push(-between(2, 5));
    if (back <= 46) for (let i = 0; i < between(1, 3); i++) m.satisfaction.push(rand() < 0.7 ? 5 : 4);
    m.plansCompleted = back <= 46 ? between(0, 3) : 0;
    const dropped = m.opened - m.completed;
    if (dropped > 0) m.dropOff = { red_flags: Math.ceil(dropped / 2), pain_region: Math.floor(dropped / 3), movement_bend: Math.max(0, dropped - Math.ceil(dropped / 2) - Math.floor(dropped / 3)) };
    await ctx.db.insert("orgMetricsDaily", { orgId, day, metrics: m, isSynthetic: true, computedAt: now });
  }
}

/**
 * Deletes the demo HMO and everything its members did, a batch at a time (call until done). Also
 * removes the demo members' patient records and the demo physios' Care clinician rows.
 */
export async function wipeCareDemoStep(ctx: MutationCtx, demoPhysioIds: Id<"users">[]): Promise<{ done: boolean }> {
  const org = await ctx.db.query("organisations").withIndex("by_org_number", (q) => q.eq("orgNumber", CARE_DEMO_ORG.orgNumber)).first();
  if (org && org.isDemo !== true) return { done: true }; // never touch a real organisation
  if (org) {
    const orgId = org._id;
    const session = await ctx.db.query("careSessions").withIndex("by_org_started", (q) => q.eq("orgId", orgId)).first();
    if (session) {
      await wipeSession(ctx, session);
      return { done: false };
    }
    const batch = async <T extends { _id: Id<"careSessions"> | Id<"accessLinks"> | Id<"orgProviders"> | Id<"orgMemberships"> | Id<"orgInvites"> | Id<"careConsents"> | Id<"careCases"> | Id<"careAuditLogs"> | Id<"orgMetricsDaily"> | Id<"careBillableEvents"> }>(rows: T[]) => {
      for (const r of rows) await ctx.db.delete(r._id);
      return rows.length;
    };
    let n = 0;
    for (const e of await ctx.db.query("enrolees").withIndex("by_org_ref", (q) => q.eq("orgId", orgId)).take(50)) {
      if (e.patientId) {
        const patient = await ctx.db.get(e.patientId);
        if (patient?.isDemo) await ctx.db.delete(patient._id);
      }
      await ctx.db.delete(e._id);
      n++;
    }
    n += await batch(await ctx.db.query("accessLinks").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("orgProviders").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("orgMemberships").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("orgInvites").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("careConsents").withIndex("by_org_type", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("careCases").withIndex("by_org_created", (q) => q.eq("orgId", orgId)).take(100));
    n += await batch(await ctx.db.query("careAuditLogs").withIndex("by_org_at", (q) => q.eq("orgId", orgId)).take(200));
    n += await batch(await ctx.db.query("orgMetricsDaily").withIndex("by_org_day", (q) => q.eq("orgId", orgId)).take(200));
    n += await batch(await ctx.db.query("careBillableEvents").withIndex("by_org_at", (q) => q.eq("orgId", orgId)).take(200));
    if (n) return { done: false };
    await ctx.db.delete(orgId);
  }
  for (const physioId of demoPhysioIds) {
    for (const row of await ctx.db.query("careClinicians").withIndex("by_user", (q) => q.eq("userId", physioId)).collect()) await ctx.db.delete(row._id);
  }
  return { done: true };
}

export async function wipeSession(ctx: MutationCtx, s: Doc<"careSessions">) {
  for (const e of await ctx.db.query("careEvents").withIndex("by_session_seq", (q) => q.eq("sessionId", s._id)).take(500)) await ctx.db.delete(e._id);
  for (const v of await ctx.db.query("careVerifications").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect()) await ctx.db.delete(v._id);
  for (const c of await ctx.db.query("careConsents").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect()) await ctx.db.delete(c._id);
  for (const c of await ctx.db.query("careCases").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect()) {
    for (const note of await ctx.db.query("careCaseNotes").withIndex("by_case", (q) => q.eq("caseId", c._id)).collect()) await ctx.db.delete(note._id);
    await ctx.db.delete(c._id);
  }
  for (const p of await ctx.db.query("carePlans").withIndex("by_session", (q) => q.eq("sessionId", s._id)).collect()) {
    for (const f of await ctx.db.query("careFollowUps").withIndex("by_plan", (q) => q.eq("planId", p._id)).collect()) await ctx.db.delete(f._id);
    for (const l of await ctx.db.query("carePlanLinks").withIndex("by_plan", (q) => q.eq("planId", p._id)).collect()) await ctx.db.delete(l._id);
    if (p.exerciseProgramId) {
      const programId = p.exerciseProgramId;
      for (const log of await ctx.db.query("exerciseProgramLogs").withIndex("by_program", (q) => q.eq("programId", programId)).collect()) await ctx.db.delete(log._id);
      await ctx.db.delete(programId);
    }
    await ctx.db.delete(p._id);
  }
  const remaining = await ctx.db.query("careEvents").withIndex("by_session_seq", (q) => q.eq("sessionId", s._id)).first();
  if (!remaining) await ctx.db.delete(s._id);
}
