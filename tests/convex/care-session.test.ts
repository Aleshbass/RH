import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import { hashCareToken } from "../../convex/helpers/careOrg";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";
import { NOW, newTest, seedOrg, seedUser, type TestConvex } from "./setup";
import type { Id } from "../../convex/_generated/dataModel";

const check = anyApi.careSession;
const SECRET = "test-server-secret-that-is-long-enough-123456";
const TOKEN = "checkSessionTokenAbcdefghijklmnopqrstuvwxyz01";
const OTHER = "otherSessionTokenAbcdefghijklmnopqrstuvwxyz99";
const thisYear = new Date().getUTCFullYear();

beforeEach(() => vi.stubEnv("CONVEX_SERVER_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

let seq = 0;
const eid = () => `evt_${Date.now().toString(36)}_${(seq++).toString(36).padStart(4, "0")}`;

async function seeded(opts: { demo?: boolean; definition?: unknown; birthYear?: number; reverify?: boolean } = {}) {
  const t = newTest();
  const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
  const admin = await seedUser(t, "clerk_admin", { role: "admin" });
  const ids = await t.run(async (ctx) => {
    const pathwayId = await ctx.db.insert("pathways", { slug: "msk-low-back-pain", title: "Low back", createdAt: NOW });
    const versionId = await ctx.db.insert("pathwayVersions", {
      pathwayId,
      version: "0.1.0",
      definition: opts.definition ?? MSK_LOW_BACK_PAIN_V0,
      status: "draft",
      createdAt: NOW,
    });
    const enroleeId = await ctx.db.insert("enrolees", {
      orgId,
      enroleeRef: "A1",
      phoneE164: "+2348031234567",
      status: "active",
      shareOutcomesWithHmo: false,
      createdAt: NOW,
      updatedAt: NOW,
    });
    const now = Date.now();
    const base = {
      orgId,
      enroleeId,
      pathwayVersionId: versionId,
      status: "verified" as const,
      locale: "en",
      isDemo: !!opts.demo,
      sessionExpiresAt: now + 3_600_000,
      verifiedAt: now,
      // A sales demo link skips the phone check (careMember.beginSession)
      verifiedMethod: opts.demo ? ("none" as const) : ("whatsapp" as const),
      reverifyRequired: opts.reverify ? true : undefined,
      birthYear: opts.demo ? undefined : opts.birthYear ?? 1985,
      eventSeq: 0,
      startedAt: now,
      lastActiveAt: now,
    };
    const sessionId = await ctx.db.insert("careSessions", { ...base, sessionTokenHash: await hashCareToken(TOKEN) });
    const otherId = await ctx.db.insert("careSessions", { ...base, sessionTokenHash: await hashCareToken(OTHER) });
    return { versionId, sessionId, otherId };
  });
  return { t, orgId, admin, ...ids };
}

const args = (token = TOKEN) => ({ serverSecret: SECRET, sessionToken: token });

async function answer(t: TestConvex, nodeId: string, value: unknown, token = TOKEN, clientEventId = eid()) {
  return await t.mutation(check.answer, { ...args(token), nodeId, answer: value, clientEventId });
}

/** Answers that lead to the self-guided plan in the draft seed pathway */
const SELF_MANAGEABLE: [string, unknown][] = [
  ["intro", true],
  ["red_flags", ["none"]],
  ["pain_region", "back_only"],
  ["duration", "lt6w"],
  ["severity", 3],
  ["function", "fn_ok"],
  ["leg_symptoms", ["none"]],
  ["movement_bend", "mv_easy"],
];

async function events(t: TestConvex, sessionId: Id<"careSessions">) {
  return await t.run((ctx) => ctx.db.query("careEvents").withIndex("by_session_seq", (q) => q.eq("sessionId", sessionId)).collect());
}
async function cases(t: TestConvex) {
  return await t.run((ctx) => ctx.db.query("careCases").collect());
}
async function adminAlerts(t: TestConvex, admin: Id<"users">) {
  return await t.run((ctx) => ctx.db.query("notifications").collect()).then((rows) => rows.filter((n) => n.userId === admin));
}

describe("starting the check", () => {
  it("shows the first question with steps, and nothing about the rules", async () => {
    const { t, sessionId } = await seeded();
    const before = await t.query(check.view, args());
    expect(before).toMatchObject({ started: false, node: null, decision: null, org: { name: "Alpha HMO" }, maskedPhone: "+234803 *** 67" });

    const view = await t.mutation(check.start, args());
    expect(view.started).toBe(true);
    expect(view.node).toMatchObject({ id: "intro", kind: "info", stage: "screening" });
    expect(view.progress).toEqual({ step: 1, total: 4, label: "Safety questions" });
    expect(view.canUndo).toBe(false);

    const second = await answer(t, "intro", true);
    expect(second.node.id).toBe("red_flags");
    // Labels only: no values, tags or flags (the browser never learns which answer leads where)
    for (const o of second.node.options) expect(Object.keys(o).sort()).toEqual(["id", "label"]);
    // The seed's TODO_CLINICIAN transcript note never reaches a member
    expect(second.node.transcript).toBeNull();

    const started = (await events(t, sessionId)).find((e) => e.type === "engine_started");
    expect(started?.payload).toMatchObject({ age: thisYear - 1985, safeMode: false, version: "0.1.0" });
    // Starting twice changes nothing
    await t.mutation(check.start, args());
    expect((await events(t, sessionId)).filter((e) => e.type === "engine_started")).toHaveLength(1);
  });

  it("starts by itself when the first answer arrives before Start was recorded", async () => {
    const { t } = await seeded();
    const view = await answer(t, "intro", true);
    expect(view.node.id).toBe("red_flags");
  });

  it("sends a member outside the pathway's age range to a clinician straight away", async () => {
    const { t } = await seeded({ birthYear: thisYear - 90 });
    const view = await t.mutation(check.start, args());
    expect(view.decision).toMatchObject({ level: "CLINICIAN" });
    expect((await cases(t))[0].summary.reasonCodes).toContain("AGE_OUT_OF_RANGE");
  });

  it("a pathway that can't be read goes to a clinician (fail safe)", async () => {
    const { t } = await seeded({ definition: { meta: { id: "broken" } } });
    const view = await t.mutation(check.start, args());
    expect(view.decision?.level).toBe("CLINICIAN");
    expect((await cases(t))[0].summary.reasonCodes).toEqual(["PATHWAY_INVALID"]);
  });

  it("needs the phone check again after a resume on a new device", async () => {
    const { t } = await seeded({ reverify: true });
    expect(await t.query(check.view, args())).toBeNull();
    await expect(t.mutation(check.start, args())).rejects.toThrow(/verify your phone/);
  });

  it("an unknown session token gets nothing", async () => {
    const { t } = await seeded();
    expect(await t.query(check.view, args("noSuchSessionTokenAbcdefghijklmnopqrstuvwxyz"))).toBeNull();
    await expect(answer(t, "intro", true, "noSuchSessionTokenAbcdefghijklmnopqrstuvwxyz")).rejects.toThrow(/session has ended/);
  });
});

describe("answers and outcomes", () => {
  it("a self-manageable member gets the self-guided plan, with no clinician case", async () => {
    const { t, sessionId, admin } = await seeded();
    await t.mutation(check.start, args());
    let view;
    for (const [node, value] of SELF_MANAGEABLE) view = await answer(t, node, value);
    expect(view.decision).toMatchObject({ level: "AUTONOMOUS", caseRef: null, humanRequested: false });
    expect(view.decision.plan.weeks).toBe(2);
    expect(view.decision.plan.exercises).toHaveLength(5);
    expect(view.decision.plan.exercises[0].name).not.toBe("knee-rolling"); // the library name, not the slug
    expect(view.node).toBeNull();
    expect(view.progress).toEqual({ step: 4, total: 4, label: "Your result" });
    const session = await t.run((ctx) => ctx.db.get(sessionId));
    expect(session).toMatchObject({ status: "completed", outcome: { level: "AUTONOMOUS", reasonCodes: ["SELF_MANAGEABLE"] } });
    expect(await cases(t)).toHaveLength(0);
    expect(await adminAlerts(t, admin)).toHaveLength(0);
  });

  it("a red flag ends the check in urgent help, with an urgent case and an admin alert", async () => {
    const { t, sessionId, admin } = await seeded();
    await answer(t, "intro", true);
    const view = await answer(t, "red_flags", ["rf_cauda"]);
    expect(view.decision).toMatchObject({ level: "URGENT_MEDICAL" });
    expect(view.decision.explanation).toMatch(/0806 152 5811/);
    expect(view.decision.caseRef).toMatch(/^RH-CASE-\d{6,}$/);
    const [c] = await cases(t);
    expect(c).toMatchObject({ trigger: "urgent", priority: "urgent", mode: "urgent_medical", status: "open", isDemo: false });
    expect(c.slaDueAt! - c.createdAt).toBe(60 * 60_000);
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.status).toBe("escalated_urgent");
    const alerts = await adminAlerts(t, admin);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].priority).toBe("urgent");
    // No answers, names or numbers in the alert (it can show on a lock screen)
    expect(JSON.stringify(alerts[0].payload)).not.toMatch(/bladder|\+234|Ada/);
  });

  it("a clinician outcome opens a case with the structured handover", async () => {
    const { t, sessionId } = await seeded();
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["none"]);
    await answer(t, "pain_region", "below_knee");
    for (const [node, value] of SELF_MANAGEABLE.slice(3)) await answer(t, node, value);
    const view = await t.query(check.view, args());
    expect(view.decision).toMatchObject({ level: "CLINICIAN", mode: "video" });
    const [c] = await cases(t);
    expect(c).toMatchObject({ trigger: "engine", priority: "normal", mode: "video" });
    expect(c.summary.reasonCodes).toContain("LEG_PAIN_BELOW_KNEE");
    expect(c.summary.subjective.join(" ")).toMatch(/Down the leg, below the knee/);
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.status).toBe("escalated_human");
  });

  it("a repeated clientEventId (a retry on a bad connection) is ignored", async () => {
    const { t, sessionId } = await seeded();
    await answer(t, "intro", true);
    const id = eid();
    await answer(t, "red_flags", ["none"], TOKEN, id);
    const again = await answer(t, "red_flags", ["none"], TOKEN, id);
    expect(again.node.id).toBe("pain_region");
    expect((await events(t, sessionId)).filter((e) => e.type === "answer")).toHaveLength(2);
  });

  it("a tap for an earlier question changes nothing", async () => {
    const { t, sessionId } = await seeded();
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["none"]);
    const stale = await answer(t, "red_flags", ["rf_cauda"]);
    expect(stale.stale).toBe(true);
    expect(stale.node.id).toBe("pain_region");
    expect(stale.decision).toBeNull();
    expect((await events(t, sessionId)).filter((e) => e.type === "answer")).toHaveLength(2);
  });

  it("an answer the question doesn't allow goes to a clinician (fail safe)", async () => {
    const { t } = await seeded();
    await answer(t, "intro", true);
    const view = await answer(t, "red_flags", ["made_up_option"]);
    expect(view.decision.level).toBe("CLINICIAN");
    expect((await cases(t))[0].summary.reasonCodes).toContain("INVALID_ANSWER");
  });

  it("a member's session can't touch another member's check", async () => {
    const { t, sessionId, otherId } = await seeded();
    await answer(t, "intro", true, OTHER);
    await answer(t, "red_flags", ["rf_chest"], OTHER);
    expect((await t.query(check.view, args())).decision).toBeNull();
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.status).toBe("verified");
    expect((await t.run((ctx) => ctx.db.get(otherId)))?.status).toBe("escalated_urgent");
  });

  it("safe mode turned on mid-check makes a self-guided outcome a clinician one", async () => {
    const { t, orgId } = await seeded();
    await t.mutation(check.start, args());
    await t.run((ctx) => ctx.db.patch(orgId, { careSafeMode: true }));
    let view;
    for (const [node, value] of SELF_MANAGEABLE) view = await answer(t, node, value);
    expect(view.decision.level).toBe("CLINICIAN");
    expect((await cases(t))[0].summary.reasonCodes).toContain("SAFE_MODE");
  });
});

describe("change my last answer", () => {
  it("takes back the last answer with an appended event and asks again", async () => {
    const { t, sessionId } = await seeded();
    await answer(t, "intro", true);
    const afterFlags = await answer(t, "red_flags", ["none"]);
    expect(afterFlags).toMatchObject({ canUndo: true, node: { id: "pain_region" } });
    const back = await t.mutation(check.undo, { ...args(), clientEventId: eid() });
    expect(back.node.id).toBe("red_flags");
    const again = await answer(t, "red_flags", ["none"]);
    expect(again.node.id).toBe("pain_region");
    const rows = await events(t, sessionId);
    expect(rows.filter((e) => e.type === "answer_retracted")).toHaveLength(1);
    // Nothing was edited or deleted: three answers stored, one taken back
    expect(rows.filter((e) => e.type === "answer")).toHaveLength(3);
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.currentNodeId).toBe("pain_region");
  });

  it("can't undo an outcome", async () => {
    const { t } = await seeded();
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["rf_chest"]);
    const view = await t.mutation(check.undo, { ...args(), clientEventId: eid() });
    expect(view.decision.level).toBe("URGENT_MEDICAL");
    expect(view.canUndo).toBe(false);
  });
});

describe("talk to a clinician", () => {
  it("opens a case with how and when to call, and pauses the check", async () => {
    const { t, sessionId, admin } = await seeded();
    await answer(t, "intro", true);
    const res = await t.mutation(check.requestHuman, { ...args(), channel: "whatsapp_call", bestTime: "evening", phone: "0803 111 2222", clientEventId: eid() });
    expect(res.caseRef).toMatch(/^RH-CASE-/);
    expect(res.view.decision).toMatchObject({ level: "CLINICIAN", humanRequested: true, contact: { channel: "whatsapp_call", bestTime: "evening" } });
    const [c] = await cases(t);
    expect(c).toMatchObject({ trigger: "member_request", priority: "high", contactPhoneE164: "+2348031112222", contactPreference: { channel: "whatsapp_call", bestTime: "evening" } });
    expect(c.summary.reasonCodes).toContain("MEMBER_REQUESTED_HUMAN");
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.status).toBe("escalated_human");
    expect((await adminAlerts(t, admin))[0].priority).toBe("high");
    // The phone number is on the case only, never in the event log
    expect(JSON.stringify(await events(t, sessionId))).not.toMatch(/2348031112222|0803 111/);
  });

  it("works before the check has started", async () => {
    const { t } = await seeded();
    const res = await t.mutation(check.requestHuman, { ...args(), channel: "home", clientEventId: eid() });
    expect(res.view.decision).toMatchObject({ level: "CLINICIAN", mode: "home" });
  });

  it("after a clinician outcome, keeps one case and the earlier reasons", async () => {
    const { t } = await seeded();
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["none"]);
    await answer(t, "pain_region", "elsewhere");
    for (const [node, value] of SELF_MANAGEABLE.slice(3)) await answer(t, node, value);
    await t.mutation(check.requestHuman, { ...args(), channel: "in_person", clientEventId: eid() });
    const all = await cases(t);
    expect(all).toHaveLength(1);
    expect(all[0].summary.reasonCodes).toEqual(expect.arrayContaining(["OUTSIDE_PATHWAY", "MEMBER_REQUESTED_HUMAN"]));
    expect(all[0].mode).toBe("in_person");
  });

  it("after a self-guided outcome, still reaches a clinician", async () => {
    const { t } = await seeded();
    for (const [node, value] of SELF_MANAGEABLE) await answer(t, node, value);
    const res = await t.mutation(check.requestHuman, { ...args(), channel: "video", clientEventId: eid() });
    expect(res.view.decision.level).toBe("CLINICIAN");
    expect(await cases(t)).toHaveLength(1);
  });

  it("an urgent outcome stays urgent", async () => {
    const { t } = await seeded();
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["rf_calf"]);
    const res = await t.mutation(check.requestHuman, { ...args(), channel: "video", clientEventId: eid() });
    expect(res.view.decision.level).toBe("URGENT_MEDICAL");
    const all = await cases(t);
    expect(all).toHaveLength(1);
    expect(all[0].priority).toBe("urgent");
  });

  it("rejects a phone number that isn't Nigerian", async () => {
    const { t } = await seeded();
    await expect(t.mutation(check.requestHuman, { ...args(), channel: "video", phone: "12", clientEventId: eid() })).rejects.toThrow(/Check the phone number/);
  });
});

describe("I need urgent help", () => {
  it("ends the check on the urgent screen with an urgent case", async () => {
    const { t, sessionId } = await seeded();
    await answer(t, "intro", true);
    const res = await t.mutation(check.urgentHelp, { ...args(), clientEventId: eid() });
    expect(res.caseRef).toMatch(/^RH-CASE-/);
    const view = await t.query(check.view, args());
    expect(view.decision).toMatchObject({ level: "URGENT_MEDICAL" });
    expect(view.node).toBeNull();
    const [c] = await cases(t);
    expect(c).toMatchObject({ trigger: "urgent", priority: "urgent" });
    expect(c.summary.reasonCodes).toContain("MEMBER_URGENT_HELP");
    expect((await t.run((ctx) => ctx.db.get(sessionId)))?.status).toBe("escalated_urgent");
    // A second tap changes nothing
    await t.mutation(check.urgentHelp, { ...args(), clientEventId: eid() });
    expect(await cases(t)).toHaveLength(1);
  });

  it("lists the HMO's facilities in the member's state, hospitals first", async () => {
    const { t, orgId } = await seeded();
    await t.run(async (ctx) => {
      const base = { orgId, services: [], importBatchId: "b1", createdAt: NOW };
      await ctx.db.insert("orgProviders", { ...base, name: "Zed Pharmacy", type: "Pharmacy", state: "Lagos" });
      await ctx.db.insert("orgProviders", { ...base, name: "Mainland General", type: "Hospital", state: "Lagos", phoneE164: "+2348000000001" });
      await ctx.db.insert("orgProviders", { ...base, name: "Abuja Clinic", type: "Hospital", state: "FCT" });
    });
    const list = await t.query(check.urgentFacilities, { ...args(), state: "Lagos" });
    expect(list.map((p: { name: string }) => p.name)).toEqual(["Mainland General", "Zed Pharmacy"]);
    expect(await t.query(check.urgentFacilities, { ...args(), state: "Atlantis" })).toEqual([]);
  });
});

describe("demo sessions", () => {
  it("run with a synthetic age and alert nobody", async () => {
    const { t, sessionId, admin } = await seeded({ demo: true });
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["rf_trauma"]);
    const started = (await events(t, sessionId)).find((e) => e.type === "engine_started");
    expect(started?.payload).toMatchObject({ age: 35 });
    expect((await cases(t))[0].isDemo).toBe(true);
    expect(await adminAlerts(t, admin)).toHaveLength(0);
    expect((await t.query(check.view, args())).maskedPhone).toBeNull();
  });
});

describe("telemetry", () => {
  it("stores known player events and drops anything else", async () => {
    const { t, sessionId } = await seeded();
    const res = await t.mutation(check.track, {
      ...args(),
      items: [
        { name: "clip_started", nodeId: "intro", ms: 1234.4 },
        { name: "fallback_used", nodeId: "intro", reason: "timeout" },
        { name: "free_text", value: "my back hurts" },
        { name: "clip_error", nodeId: "Robert'); DROP", reason: "my answer was yes" },
      ],
    });
    expect(res.stored).toBe(3);
    const rows = (await events(t, sessionId)).filter((e) => e.type.startsWith("ui_"));
    expect(rows.map((r) => r.type)).toEqual(["ui_clip_started", "ui_fallback_used", "ui_clip_error"]);
    expect(rows[0].payload).toMatchObject({ ms: 1234 });
    expect(rows[2].nodeId).toBeUndefined();
    expect(rows[2].payload.reason).toBeUndefined();
  });
});

describe("Admin › Care cases", () => {
  const casesAdmin = anyApi.careCasesAdmin;
  const asAdmin = (t: TestConvex) => t.withIdentity({ subject: "clerk_admin" });

  async function twoCases() {
    const s = await seeded();
    // A clinician outcome (normal), then another member's urgent red flag
    await answer(s.t, "intro", true);
    await answer(s.t, "red_flags", ["none"]);
    await answer(s.t, "pain_region", "below_knee");
    for (const [node, value] of SELF_MANAGEABLE.slice(3)) await answer(s.t, node, value);
    await answer(s.t, "intro", true, OTHER);
    await answer(s.t, "red_flags", ["rf_cauda"], OTHER);
    return s;
  }

  it("lists open cases urgent first, with no names, numbers or answers", async () => {
    const { t } = await twoCases();
    const list = await asAdmin(t).query(casesAdmin.adminListCases, { view: "open" });
    expect(list.map((c: { priority: string }) => c.priority)).toEqual(["urgent", "normal"]);
    expect(list[0]).toMatchObject({ trigger: "urgent", org: { name: "Alpha HMO", orgNumber: "RH-O-100001" } });
    expect(JSON.stringify(list)).not.toMatch(/\+234|bladder|below the knee/i);
    expect(await asAdmin(t).query(casesAdmin.adminListCases, { view: "closed" })).toEqual([]);
  });

  it("opening a case shows the number and the handover, and every view is audit-logged", async () => {
    const { t } = await twoCases();
    const [urgentCase] = await asAdmin(t).query(casesAdmin.adminListCases, { view: "open" });
    const detail = await asAdmin(t).mutation(casesAdmin.adminOpenCase, { caseRef: urgentCase.caseRef });
    expect(detail).toMatchObject({ priority: "urgent", phone: "+2348031234567", enroleeRef: "A1" });
    expect(detail.summary.reasonCodes.join(" ")).toMatch(/RED_FLAG/);
    await asAdmin(t).mutation(casesAdmin.adminOpenCase, { caseRef: urgentCase.caseRef });
    const views = (await t.run((ctx) => ctx.db.query("careAuditLogs").collect())).filter((a) => a.action === "case_viewed");
    expect(views).toHaveLength(2);
    expect(JSON.stringify(views)).not.toMatch(/\+234/);
  });

  it("marks contacted, then closes with what happened; a closed case can't change", async () => {
    const { t } = await twoCases();
    const [first] = await asAdmin(t).query(casesAdmin.adminListCases, { view: "open" });
    await asAdmin(t).mutation(casesAdmin.adminUpdateCase, { caseRef: first.caseRef, status: "contacted" });
    await expect(asAdmin(t).mutation(casesAdmin.adminUpdateCase, { caseRef: first.caseRef, status: "resolved" })).rejects.toThrow(/what happened/);
    await asAdmin(t).mutation(casesAdmin.adminUpdateCase, { caseRef: first.caseRef, status: "resolved", disposition: "referred" });
    await expect(asAdmin(t).mutation(casesAdmin.adminUpdateCase, { caseRef: first.caseRef, status: "contacted" })).rejects.toThrow(/already closed/);
    const closed = await asAdmin(t).query(casesAdmin.adminListCases, { view: "closed" });
    expect(closed.map((c: { caseRef: string }) => c.caseRef)).toEqual([first.caseRef]);
    expect(await asAdmin(t).query(casesAdmin.adminListCases, { view: "open" })).toHaveLength(1);
  });

  it("hides demo cases unless asked, and refuses people who aren't admins", async () => {
    const { t } = await seeded({ demo: true });
    await answer(t, "intro", true);
    await answer(t, "red_flags", ["rf_chest"]);
    expect(await asAdmin(t).query(casesAdmin.adminListCases, { view: "open" })).toEqual([]);
    expect(await asAdmin(t).query(casesAdmin.adminListCases, { view: "open", includeDemo: true })).toHaveLength(1);
    await seedUser(t, "clerk_patient", { role: "patient" });
    const asPatient = t.withIdentity({ subject: "clerk_patient" });
    await expect(asPatient.query(casesAdmin.adminListCases, { view: "open" })).rejects.toThrow();
    await expect(t.mutation(casesAdmin.adminOpenCase, { caseRef: "RH-CASE-100001" })).rejects.toThrow();
  });
});
