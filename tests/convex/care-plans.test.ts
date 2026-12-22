/**
 * Rehabify Care after the check (P9, P10, P11): self-guided plans and their links, Joy's check-ins
 * and the follow-up rules, the clinician console, response deadlines, and HMO analytics.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { hashCareToken } from "../../convex/helpers/careOrg";
import { computeDay, dayKey, summarise, emptyMetrics, type DayMetrics } from "../../convex/careAnalytics";
import { stopCareMessages } from "../../convex/careFollowUps";
import { careMemberMessage } from "../../convex/careJoyChat";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";
import { newTest, seedMembership, seedOrg, seedUser, type TestConvex } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";

const check = anyApi.careSession;
const plans = anyApi.carePlans;
const followUps = anyApi.careFollowUps;
const clinician = anyApi.careClinician;
const analytics = anyApi.careAnalytics;
const SECRET = "test-server-secret-that-is-long-enough-123456";
const TOKEN = "planSessionTokenAbcdefghijklmnopqrstuvwxyz0001";
const PHONE = "+2348031234567";
// 11:00 Lagos time, so Joy may message straight away
const DAYTIME = Date.UTC(2026, 11, 17, 10, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

let seq = 0;
const eid = () => `evt_${Date.now().toString(36)}_${(seq++).toString(36).padStart(4, "0")}`;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(DAYTIME);
  vi.stubEnv("CONVEX_SERVER_SECRET", SECRET);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const SELF_MANAGEABLE: [string, unknown][] = [
  ["intro", true],
  ["red_flags", ["none"]],
  ["pain_region", "back_only"],
  ["duration", "lt6w"],
  ["severity", 5],
  ["function", "fn_ok"],
  ["leg_symptoms", ["none"]],
  ["movement_bend", "mv_easy"],
];
const NEEDS_PHYSIO: [string, unknown][] = [
  ["intro", true],
  ["red_flags", ["none"]],
  ["pain_region", "below_knee"],
  ["duration", "lt6w"],
  ["severity", 5],
  ["function", "fn_ok"],
  ["leg_symptoms", ["none"]],
  ["movement_bend", "mv_easy"],
];

async function world(opts: { whatsapp?: boolean; demo?: boolean; phone?: string } = {}) {
  const t = newTest();
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const admin = await seedUser(t, "clerk_admin", { role: "admin" });
  const ids = await t.run(async (ctx) => {
    const pathwayId = await ctx.db.insert("pathways", { slug: "msk-low-back-pain", title: "Low back", createdAt: DAYTIME });
    const versionId = await ctx.db.insert("pathwayVersions", { pathwayId, version: "0.1.0", definition: MSK_LOW_BACK_PAIN_V0, status: "draft", createdAt: DAYTIME });
    const patientId = await ctx.db.insert("users", { clerkId: "care_member_x", role: "patient", onboarded: false, patientNumber: "RH-P-100100", ...(opts.demo ? { isDemo: true } : {}) });
    const enroleeId = await ctx.db.insert("enrolees", { orgId, enroleeRef: "A1", phoneE164: opts.phone ?? PHONE, status: "active", patientId, shareOutcomesWithHmo: true, createdAt: DAYTIME, updatedAt: DAYTIME });
    const sessionId = await ctx.db.insert("careSessions", {
      orgId,
      enroleeId,
      patientId,
      pathwayVersionId: versionId,
      status: "verified",
      locale: "en",
      isDemo: !!opts.demo,
      sessionTokenHash: await hashCareToken(TOKEN),
      sessionExpiresAt: DAYTIME + 72 * 3_600_000,
      verifiedAt: DAYTIME,
      verifiedMethod: "whatsapp",
      birthYear: 1985,
      eventSeq: 0,
      startedAt: DAYTIME,
      lastActiveAt: DAYTIME,
    });
    const types: ("health_data" | "share_with_clinician" | "share_outcome_with_hmo" | "whatsapp_followup")[] = ["health_data", "share_with_clinician", "share_outcome_with_hmo"];
    if (opts.whatsapp !== false) types.push("whatsapp_followup");
    for (const type of types) {
      await ctx.db.insert("careConsents", { type, version: "v1", sessionId, orgId, patientId, grantedAt: DAYTIME });
    }
    return { versionId, patientId, sessionId };
  });
  return { t, orgId, admin, ...ids };
}

async function runCheck(t: TestConvex, answers: [string, unknown][]) {
  await t.mutation(check.start, { serverSecret: SECRET, sessionToken: TOKEN });
  let view;
  for (const [nodeId, value] of answers) view = await t.mutation(check.answer, { serverSecret: SECRET, sessionToken: TOKEN, nodeId, answer: value, clientEventId: eid() });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  return view;
}

const outbox = (t: TestConvex) => t.run((ctx) => ctx.db.query("joyEventOutbox").collect());
const allCases = (t: TestConvex) => t.run((ctx) => ctx.db.query("careCases").collect());

async function planToken(t: TestConvex) {
  const token = "planLinkTokenAbcdefghijklmnopqrstuvwxyz000001";
  await t.mutation(plans.linkForSession, { serverSecret: SECRET, sessionToken: TOKEN, tokenHash: await hashCareToken(token) });
  return token;
}

/** Sends every due check-in up to `at` and returns the link token Joy would send for `day`. */
async function sendCheckIn(t: TestConvex, at: number, day: number) {
  vi.setSystemTime(at);
  await t.mutation(anyApi.careFollowUps.tick, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  const msgs = await outbox(t);
  const sent = msgs.find((m) => (m.payload as { data: { kind: string; text: string } }).data.kind === "checkin_due" && (m.payload as { data: { text: string } }).data.text.includes(`day ${day} `));
  const match = sent ? /\/care\/followup\/([A-Za-z0-9_-]+)/.exec((sent.payload as { data: { text: string } }).data.text) : null;
  return match?.[1] ?? null;
}

describe("self-guided plans", () => {
  it("a self-guided outcome makes the plan, its check-ins and Joy's link, and records billing", async () => {
    const { t } = await world();
    const view = await runCheck(t, SELF_MANAGEABLE);
    expect(view.decision).toMatchObject({ level: "AUTONOMOUS", planReady: true });
    const rows = await t.run(async (ctx) => ({
      plan: await ctx.db.query("carePlans").first(),
      followUps: await ctx.db.query("careFollowUps").collect(),
      program: await ctx.db.query("exercisePrograms").first(),
      billing: await ctx.db.query("careBillableEvents").collect(),
    }));
    expect(rows.plan).toMatchObject({ status: "active", weeks: 2, baselinePain: 5, whatsappOptIn: true, templateId: "lbp_calm_move_v0" });
    expect(rows.followUps.map((f) => f.day).sort((a, b) => a - b)).toEqual([2, 7, 14]);
    expect(rows.followUps.find((f) => f.day === 14)?.final).toBe(true);
    expect(rows.program?.items.filter((i) => i.kind === "exercise")).toHaveLength(5);
    expect(rows.billing.map((b) => b.kind)).toEqual(["assessment_completed"]);
    const msgs = await outbox(t);
    expect(msgs).toHaveLength(1);
    const data = (msgs[0].payload as { data: { phone: string; text: string; kind: string } }).data;
    expect(data).toMatchObject({ phone: PHONE, kind: "plan_ready" });
    expect(data.text).toMatch(/\/care\/plan\/[A-Za-z0-9_-]{40}/);
  });

  it("no WhatsApp consent: the plan is made, but Joy sends nothing", async () => {
    const { t } = await world({ whatsapp: false });
    await runCheck(t, SELF_MANAGEABLE);
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ whatsappOptIn: false });
    expect(await outbox(t)).toHaveLength(0);
  });

  it("the plan page opens with a link, logs exercises and pain, and refuses a wrong token", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const token = await planToken(t);
    const view = await t.query(plans.planView, { serverSecret: SECRET, token });
    expect(view).toMatchObject({ title: "Low back pain", weeks: 2, day: 1, baselinePain: 5, whatsapp: true });
    expect(view.exercises).toHaveLength(5);
    await t.mutation(plans.logFromPlan, { serverSecret: SECRET, token, itemIndex: view.exercises[0].index });
    await t.mutation(plans.logFromPlan, { serverSecret: SECRET, token, itemIndex: -1, painScore: 3 });
    const after = await t.query(plans.planView, { serverSecret: SECRET, token });
    expect(after.exercises[0].doneToday).toBe(1);
    expect(after.painToday).toBe(3);
    expect(after.activeDays).toBe(1);
    expect(await t.query(plans.planView, { serverSecret: SECRET, token: "wrongTokenAbcdefghijklmnopqrstuvwxyz00000000" })).toBeNull();
    await expect(t.mutation(plans.logFromPlan, { serverSecret: SECRET, token, itemIndex: -1, painScore: 11 })).rejects.toThrow(/0 to 10/);
  });

  it("talk to a clinician from the plan opens one high-priority case", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const token = await planToken(t);
    const first = await t.mutation(followUps.requestClinicianFromPlan, { serverSecret: SECRET, token, channel: "whatsapp_call", note: "Pain at night" });
    const second = await t.mutation(followUps.requestClinicianFromPlan, { serverSecret: SECRET, token, channel: "video" });
    expect(second.caseRef).toBe(first.caseRef);
    const cases = await allCases(t);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ trigger: "member_request", priority: "high", status: "open" });
  });
});

describe("Joy's check-ins", () => {
  it("sends the day-2 check-in at 10:00 Lagos time, and worse pain goes to a clinician", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    // Not yet on day 1
    expect(await sendCheckIn(t, DAYTIME + DAY, 2)).toBeNull();
    const token = await sendCheckIn(t, DAYTIME + 2 * DAY + 60 * 60 * 1000, 2);
    expect(token).toBeTruthy();
    const view = await t.query(followUps.checkInView, { serverSecret: SECRET, token: token! });
    expect(view.nodes.map((n: { node: { id: string } }) => n.node.id)).toEqual(["followup_pain", "followup_flags"]);
    const res = await t.mutation(followUps.submitCheckIn, { serverSecret: SECRET, token: token!, answers: { followup_pain: 8, followup_flags: ["none"] }, adherence: "most_days" });
    expect(res).toMatchObject({ level: "CLINICIAN" });
    const cases = await allCases(t);
    expect(cases[0]).toMatchObject({ trigger: "followup_rule", priority: "high" });
    expect((cases[0].summary as { reasonCodes: string[] }).reasonCodes).toContain("PAIN_WORSE");
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ status: "escalated", latestPain: 8 });
  });

  it("a new red flag at a check-in is urgent and stops the self-guided plan", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const token = await sendCheckIn(t, DAYTIME + 2 * DAY + 60 * 60 * 1000, 2);
    const res = await t.mutation(followUps.submitCheckIn, { serverSecret: SECRET, token: token!, answers: { followup_pain: 4, followup_flags: ["fu_cauda"] }, adherence: "some_days" });
    expect(res.level).toBe("URGENT_MEDICAL");
    expect((await allCases(t))[0]).toMatchObject({ priority: "urgent", mode: "urgent_medical" });
    const rows = await t.run(async (ctx) => ({ plan: await ctx.db.query("carePlans").first(), followUps: await ctx.db.query("careFollowUps").collect() }));
    expect(rows.plan).toMatchObject({ status: "stopped", stoppedReason: "urgent" });
    expect(rows.followUps.filter((f) => f.status === "cancelled").map((f) => f.day).sort()).toEqual([14, 7]);
  });

  it("better pain on every check-in finishes the plan with a discharge summary", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    for (const [day, pain] of [[2, 4], [7, 3], [14, 2]] as const) {
      const token = await sendCheckIn(t, DAYTIME + day * DAY + 60 * 60 * 1000, day);
      expect(token).toBeTruthy();
      const res = await t.mutation(followUps.submitCheckIn, {
        serverSecret: SECRET,
        token: token!,
        answers: { followup_pain: pain, followup_flags: ["none"] },
        adherence: "most_days",
        ...(day === 14 ? { satisfaction: 5 } : {}),
      });
      expect(res.level).toBe("ok");
    }
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ status: "completed", endPain: 2, satisfaction: 5 });
    expect(await allCases(t)).toHaveLength(0);
    const done = (await outbox(t)).find((m) => (m.payload as { data: { kind: string } }).data.kind === "programme_complete");
    expect((done!.payload as { data: { text: string } }).data.text).toContain("from 5 to 2");
  });

  it("two missed check-ins in a row go to a clinician", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    await sendCheckIn(t, DAYTIME + 2 * DAY + 60 * 60 * 1000, 2);
    await sendCheckIn(t, DAYTIME + 7 * DAY + 60 * 60 * 1000, 7);
    vi.setSystemTime(DAYTIME + 10 * DAY);
    await t.mutation(anyApi.careFollowUps.tick, {});
    const cases = await allCases(t);
    expect(cases).toHaveLength(1);
    expect((cases[0].summary as { reasonCodes: string[] }).reasonCodes).toEqual(["MISSED_CHECK_INS"]);
  });

  it("STOP stops Joy's messages; the plan carries on", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const before = (await outbox(t)).length;
    expect(await t.run((ctx) => stopCareMessages(ctx, PHONE))).toEqual({ stopped: true, plans: 1 });
    expect(await t.run((ctx) => stopCareMessages(ctx, PHONE))).toEqual({ stopped: false, plans: 0 });
    await sendCheckIn(t, DAYTIME + 2 * DAY + 60 * 60 * 1000, 2);
    expect((await outbox(t)).length).toBe(before);
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ status: "active" });
  });

  it("never messages at night: a check-in due at 22:00 waits for 08:00", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const night = Date.UTC(2026, 11, 19, 21, 0, 0); // 22:00 Lagos, day 2
    vi.setSystemTime(night);
    await t.mutation(anyApi.careFollowUps.tick, {});
    const f = (await t.run((ctx) => ctx.db.query("careFollowUps").collect())).find((r) => r.day === 2)!;
    expect(f.status).toBe("scheduled");
    expect(new Date(f.dueAt).toISOString()).toBe("2026-12-20T07:00:00.000Z");
  });
});

describe("the clinician console", () => {
  async function withClinician(t: TestConvex, clerkId: string, demo = false) {
    const id = await seedUser(t, clerkId, { role: "physiotherapist" });
    await t.run(async (ctx) => {
      if (demo) await ctx.db.patch(id, { isDemo: true });
      await ctx.db.insert("accountApprovalStatus", { userId: id, status: "approved", submittedAt: DAYTIME, reviewedAt: DAYTIME });
      await ctx.db.insert("careClinicians", { userId: id, active: true, addedBy: id, addedAt: DAYTIME });
    });
    return t.withIdentity({ subject: clerkId });
  }

  it("shows the case with the answers already collected, and takes it to resolved", async () => {
    const { t } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    const kemi = await withClinician(t, "clerk_kemi");
    const queue = await kemi.query(clinician.queue, { view: "open" });
    expect(queue).toHaveLength(1);
    const ref = queue[0].caseRef;
    const detail = await kemi.mutation(clinician.openCase, { caseRef: ref });
    expect(detail.answers.find((a: { nodeId: string }) => a.nodeId === "pain_region")?.answer).toBe("Down the leg, below the knee");
    expect(detail.handover.subjective.length).toBeGreaterThan(3);
    expect(detail.member).toMatchObject({ phone: PHONE, rhId: "RH-P-100100" });
    await kemi.mutation(clinician.accept, { caseRef: ref });
    await kemi.mutation(clinician.markContacted, { caseRef: ref, note: "Called, booked a video visit" });
    await expect(kemi.mutation(clinician.resolve, { caseRef: ref, disposition: "resolved" })).rejects.toThrow(/closing note/);
    await kemi.mutation(clinician.resolve, { caseRef: ref, disposition: "referred", note: "Referred for imaging" });
    expect((await allCases(t))[0]).toMatchObject({ status: "resolved", disposition: "referred" });
    const audits = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audits.some((a) => a.action === "case_viewed" && a.actorKind === "clinician")).toBe(true);
  });

  it("refuses physios who aren't Care clinicians, and keeps demo and real cases apart", async () => {
    const { t } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    await seedUser(t, "clerk_plain", { role: "physiotherapist" });
    await expect(t.withIdentity({ subject: "clerk_plain" }).query(clinician.queue, { view: "open" })).rejects.toThrow(/Care clinicians/);
    const demoKemi = await withClinician(t, "clerk_demo_kemi", true);
    expect(await demoKemi.query(clinician.queue, { view: "open" })).toHaveLength(0);
  });

  it("releases a case to a self-guided plan", async () => {
    const { t } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    const kemi = await withClinician(t, "clerk_kemi");
    const [row] = await kemi.query(clinician.queue, { view: "open" });
    await kemi.mutation(clinician.releaseToPlan, { caseRef: row.caseRef, note: "Mild, no nerve signs on the call" });
    expect((await allCases(t))[0]).toMatchObject({ status: "resolved", disposition: "sent_to_autonomous_plan" });
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ status: "active" });
  });

  it("saves a SOAP note started from the handover, and takes the case", async () => {
    const { t } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    const kemi = await withClinician(t, "clerk_kemi");
    const [row] = await kemi.query(clinician.queue, { view: "open" });
    const detail = await kemi.mutation(clinician.openCase, { caseRef: row.caseRef });
    expect(detail.soapNote).toBeNull();
    expect(detail.canRefer).toBe(true);
    await expect(kemi.mutation(clinician.saveSoapNote, { caseRef: row.caseRef, subjective: " ", objective: "", assessment: "", plan: "" })).rejects.toThrow(/at least one part/);
    await kemi.mutation(clinician.saveSoapNote, { caseRef: row.caseRef, subjective: detail.handover.subjective.join("\n"), objective: "Not examined yet", assessment: "Possible nerve root irritation", plan: "Video visit this week" });
    const again = await kemi.mutation(clinician.openCase, { caseRef: row.caseRef });
    expect(again.soapNote).toMatchObject({ assessment: "Possible nerve root irritation", plan: "Video visit this week" });
    expect((await allCases(t))[0]).toMatchObject({ status: "accepted" });
    const audits = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audits.some((a) => a.action === "case_soap_saved")).toBe(true);
  });

  it("refers a member for a visit: closes the case and puts them on the care team's queue", async () => {
    const { t, patientId } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    const kemi = await withClinician(t, "clerk_kemi");
    const [row] = await kemi.query(clinician.queue, { view: "open" });
    await expect(kemi.mutation(clinician.referForVisit, { caseRef: row.caseRef, mode: "home", note: " " })).rejects.toThrow(/what the visit is for/);
    await kemi.mutation(clinician.referForVisit, { caseRef: row.caseRef, mode: "home", note: "Leg symptoms, needs hands-on assessment" });
    expect((await allCases(t))[0]).toMatchObject({ status: "resolved", disposition: "referred", mode: "home" });
    const signals = await t.run((ctx) => ctx.db.query("careSignals").collect());
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ kind: "care_referral", patientId });
    expect(signals[0].detail).toContain(row.caseRef);
    await expect(kemi.mutation(clinician.referForVisit, { caseRef: row.caseRef, mode: "video", note: "Again" })).rejects.toThrow(/closed/);
  });

  it("a demo referral closes the case without telling the real care team", async () => {
    const { t } = await world({ demo: true });
    await runCheck(t, NEEDS_PHYSIO);
    const demoKemi = await withClinician(t, "clerk_demo_kemi", true);
    const [row] = await demoKemi.query(clinician.queue, { view: "open" });
    await demoKemi.mutation(clinician.referForVisit, { caseRef: row.caseRef, mode: "video", note: "Demo referral" });
    expect((await allCases(t))[0]).toMatchObject({ status: "resolved", disposition: "referred" });
    expect(await t.run((ctx) => ctx.db.query("careSignals").collect())).toHaveLength(0);
  });

  it("a case past its response time alerts the admins once", async () => {
    const { t, admin } = await world();
    await runCheck(t, NEEDS_PHYSIO);
    vi.setSystemTime(DAYTIME + 25 * 60 * 60 * 1000);
    expect(await t.mutation(anyApi.careClinician.slaSweep, {})).toEqual({ alerted: 1 });
    expect(await t.mutation(anyApi.careClinician.slaSweep, {})).toEqual({ alerted: 0 });
    const alerts = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(alerts.filter((n) => n.userId === admin && /past its response time/.test(String((n.payload as { title?: string })?.title)))).toHaveLength(1);
  });
});

describe("HMO analytics", () => {
  it("rolls up a day, hides small groups and shows them from 10 members", async () => {
    const { t, orgId } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const day = await t.run((ctx) => computeDay(ctx, orgId, dayKey(DAYTIME)));
    expect(day).toMatchObject({ opened: 1, verified: 1, completed: 1, plansStarted: 1, outcomes: { AUTONOMOUS: 1, CLINICIAN: 0, URGENT_MEDICAL: 0 } });
    const small = summarise([{ day: "2026-12-17", metrics: day }]);
    expect(small.funnel.completed).toBeNull();
    expect(small.outcomeMix).toBeNull();
    const big: DayMetrics = { ...emptyMetrics(), opened: 12, verified: 12, started: 11, completed: 10, outcomes: { AUTONOMOUS: 6, CLINICIAN: 3, URGENT_MEDICAL: 1 } };
    const shown = summarise([{ day: "2026-12-17", metrics: big }]);
    expect(shown.funnel).toMatchObject({ opened: 12, completed: 10 });
    expect(shown.outcomeMix).toEqual({ AUTONOMOUS: 60, CLINICIAN: 30, URGENT_MEDICAL: 10 });
    expect(shown.completionRate).toBe(83);
  });

  it("only the organisation's own staff see its analytics", async () => {
    const { t, orgId } = await world();
    const otherOrg = await seedOrg(t, "Beta HMO", "RH-O-100002");
    const staff = await seedUser(t, "clerk_staff");
    await seedMembership(t, otherOrg, staff, "hmo_admin");
    const asStaff = t.withIdentity({ subject: "clerk_staff" });
    await expect(asStaff.query(analytics.orgAnalytics, { orgId, from: "2026-12-01", to: "2026-12-31" })).rejects.toThrow();
    const own = await asStaff.query(analytics.orgAnalytics, { orgId: otherOrg, from: "2026-12-01", to: "2026-12-31" });
    expect(own.funnel.opened).toBeNull();
  });
});

describe("made-up demo numbers", () => {
  it("never get a WhatsApp", async () => {
    const { t } = await world({ demo: true, phone: "+2348000000101" });
    await runCheck(t, SELF_MANAGEABLE);
    expect(await outbox(t)).toHaveLength(0);
    const plan = await t.run((ctx) => ctx.db.query("carePlans").first());
    expect(plan).toMatchObject({ isDemo: true, status: "active" });
    void (plan?._id as Id<"carePlans">);
  });
});

describe("Joy chat with Care members on WhatsApp", () => {
  it("answers plan questions from fixed replies, with no case", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const r = await t.run((ctx) => careMemberMessage(ctx, { phone: PHONE, text: "When is the next check-in?" }));
    expect(r).toMatchObject({ handled: true, topic: "faq_checkins" });
    expect(r.caseRef).toBeUndefined();
    expect(await allCases(t)).toHaveLength(0);
    const events = await t.run((ctx) => ctx.db.query("careEvents").collect());
    expect(events.some((e) => e.type === "joy_chat")).toBe(true);
    expect(events.some((e) => e.type === "joy_reply")).toBe(true);
  });

  it("a health question opens a case with the member's words, and Joy gives the reference", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const r = await t.run((ctx) => careMemberMessage(ctx, { phone: PHONE, text: "Can I take ibuprofen for this?" }));
    expect(r).toMatchObject({ handled: true, topic: "clinical" });
    expect(r.reply).toContain(r.caseRef!);
    const [c] = await allCases(t);
    expect(c).toMatchObject({ priority: "high", caseRef: r.caseRef });
    const notes = await t.run((ctx) => ctx.db.query("careCaseNotes").collect());
    expect(notes.some((n) => n.author === "member" && n.text.includes("ibuprofen"))).toBe(true);
  });

  it("urgent words open an urgent case and pause the self-guided plan", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const r = await t.run((ctx) => careMemberMessage(ctx, { phone: PHONE, text: "I can't control my bladder since this morning" }));
    expect(r).toMatchObject({ handled: true, topic: "urgent" });
    expect((await allCases(t))[0]).toMatchObject({ priority: "urgent" });
    expect(await t.run((ctx) => ctx.db.query("carePlans").first())).toMatchObject({ status: "escalated" });
  });

  it("LINK sends a fresh plan link on WhatsApp", async () => {
    const { t } = await world();
    await runCheck(t, SELF_MANAGEABLE);
    const before = (await outbox(t)).length;
    const r = await t.run((ctx) => careMemberMessage(ctx, { phone: PHONE, text: "link" }));
    expect(r).toMatchObject({ handled: true, topic: "resend_link" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const msgs = await outbox(t);
    expect(msgs.length).toBe(before + 1);
    expect((msgs.at(-1)!.payload as { data: { kind: string; text: string } }).data).toMatchObject({ kind: "plan_link_resent" });
    expect((msgs.at(-1)!.payload as { data: { text: string } }).data.text).toMatch(/\/care\/plan\//);
  });

  it("leaves numbers with no Care plan to Joy's normal flow", async () => {
    const { t } = await world();
    expect(await t.run((ctx) => careMemberMessage(ctx, { phone: "+2348099999999", text: "hello" }))).toEqual({ handled: false });
    expect(await t.run((ctx) => careMemberMessage(ctx, { phone: PHONE, text: "hello" }))).toEqual({ handled: false });
  });
});
