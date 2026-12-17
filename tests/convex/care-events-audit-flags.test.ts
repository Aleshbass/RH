import { describe, expect, it } from "vitest";
import { anyApi } from "convex/server";
import { appendCareEvent, getCareFlags, logCareAudit, requireCareClinician } from "../../convex/helpers/careOrg";
import { NOW, newTest, seedOrg, seedPathwayVersion, seedSession, seedUser } from "./setup";

const careOrgs = anyApi.careOrgs;

describe("care events", () => {
  async function setup() {
    const t = newTest();
    const pathwayVersionId = await seedPathwayVersion(t);
    const sessionId = await seedSession(t, { pathwayVersionId, token: "sessionTokenForEvents0000000000000000001" });
    return { t, sessionId };
  }

  it("ignores a repeated clientEventId", async () => {
    const { t, sessionId } = await setup();
    const [first, again] = await t.run(async (ctx) => [
      await appendCareEvent(ctx, sessionId, { type: "answer", nodeId: "pain", payload: { v: 4 }, clientEventId: "evt_00000001", actor: "member" }, NOW),
      await appendCareEvent(ctx, sessionId, { type: "answer", nodeId: "pain", payload: { v: 9 }, clientEventId: "evt_00000001", actor: "member" }, NOW + 1),
    ]);
    expect(first.duplicate).toBe(false);
    expect(again).toEqual({ eventId: first.eventId, seq: 1, duplicate: true });
    const { events, session } = await t.run(async (ctx) => ({
      events: await ctx.db.query("careEvents").collect(),
      session: await ctx.db.get(sessionId),
    }));
    expect(events).toHaveLength(1);
    expect(events[0].payload).toEqual({ v: 4 });
    expect(session?.eventSeq).toBe(1);
  });

  it("numbers events in order and keeps the duplicate check per session", async () => {
    const { t, sessionId } = await setup();
    const pathwayVersionId = await seedPathwayVersion(t);
    const other = await seedSession(t, { pathwayVersionId, token: "sessionTokenForEvents0000000000000000002" });
    const seqs = await t.run(async (ctx) => [
      (await appendCareEvent(ctx, sessionId, { type: "consent_given", actor: "member", clientEventId: "evt_a_000001" }, NOW)).seq,
      (await appendCareEvent(ctx, sessionId, { type: "verified", actor: "system" }, NOW)).seq,
      (await appendCareEvent(ctx, sessionId, { type: "answer", actor: "member", clientEventId: "evt_a_000002" }, NOW)).seq,
      // Same clientEventId in another session is a different event
      (await appendCareEvent(ctx, other, { type: "consent_given", actor: "member", clientEventId: "evt_a_000001" }, NOW)).seq,
    ]);
    expect(seqs).toEqual([1, 2, 3, 1]);
  });

  it("rejects a malformed clientEventId", async () => {
    const { t, sessionId } = await setup();
    await expect(
      t.run((ctx) => appendCareEvent(ctx, sessionId, { type: "answer", actor: "member", clientEventId: "bad id!" }, NOW))
    ).rejects.toThrow("Invalid event id.");
  });
});

describe("audit log", () => {
  it("scrubs contact details, answers and secrets from metadata", async () => {
    const t = newTest();
    await t.run((ctx) =>
      logCareAudit(ctx, {
        actorKind: "system",
        action: "test",
        entity: "session",
        metadata: { phoneE164: "+2348000000000", answer: "numbness", token: "abc", outcome: "CLINICIAN", nested: { email: "a@b.c", count: 2 } },
      }, NOW)
    );
    const [row] = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(row.metadata).toEqual({
      phoneE164: "(hidden)",
      answer: "(hidden)",
      token: "(hidden)",
      outcome: "CLINICIAN",
      nested: { email: "(hidden)", count: 2 },
    });
  });
});

describe("kill switches", () => {
  it("are off by default, and an organisation opens only when enabled and approved", async () => {
    const t = newTest();
    const orgId = await seedOrg(t, "Alpha HMO", "RH-O-100001");
    const flags = await t.run(async (ctx) => getCareFlags(ctx, await ctx.db.get(orgId)));
    expect(flags).toEqual({ careDisabled: false, careSafeMode: false, orgOpen: false });
    await t.run((ctx) => ctx.db.patch(orgId, { careEnabled: true, goLiveApprovedAt: NOW, careSafeMode: true }));
    const open = await t.run(async (ctx) => getCareFlags(ctx, await ctx.db.get(orgId)));
    expect(open).toEqual({ careDisabled: false, careSafeMode: true, orgOpen: true });
    await t.run((ctx) => ctx.db.patch(orgId, { status: "suspended" }));
    const suspended = await t.run(async (ctx) => getCareFlags(ctx, await ctx.db.get(orgId)));
    expect(suspended.orgOpen).toBe(false);
  });

  it("only admins can flip the global switches, and every flip is audited", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    await seedUser(t, "clerk_patient", { role: "patient" });
    await expect(
      t.withIdentity({ subject: "clerk_patient" }).mutation(careOrgs.adminSetCareFlag, { flag: "care_safe_mode", value: true })
    ).rejects.toThrow();
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    await asAdmin.mutation(careOrgs.adminSetCareFlag, { flag: "care_safe_mode", value: true });
    expect(await asAdmin.query(careOrgs.adminCareFlags, {})).toEqual({ careSafeMode: true, careDisabled: false });
    const flags = await t.run((ctx) => getCareFlags(ctx, null));
    expect(flags.careSafeMode).toBe(true);
    const audit = await t.run((ctx) => ctx.db.query("careAuditLogs").collect());
    expect(audit.map((a) => [a.action, a.entityId])).toEqual([["flag_set", "care_safe_mode"]]);
  });
});

describe("care clinicians", () => {
  it("only an approved physio flagged by an admin passes", async () => {
    const t = newTest();
    await seedUser(t, "clerk_admin", { role: "admin" });
    const physio = await seedUser(t, "clerk_physio", { role: "physiotherapist" });
    const patient = await seedUser(t, "clerk_patient", { role: "patient" });
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    const asPhysio = t.withIdentity({ subject: "clerk_physio" });

    // Not approved yet: the admin can't flag them
    await expect(asAdmin.mutation(careOrgs.adminSetCareClinician, { userId: physio, active: true })).rejects.toThrow(
      "Only approved Rehabify physiotherapists"
    );
    await expect(asAdmin.mutation(careOrgs.adminSetCareClinician, { userId: patient, active: true })).rejects.toThrow();

    await t.run((ctx) => ctx.db.insert("accountApprovalStatus", { userId: physio, status: "approved", submittedAt: NOW }));
    await expect(asPhysio.run((ctx) => requireCareClinician(ctx))).rejects.toThrow();
    await asAdmin.mutation(careOrgs.adminSetCareClinician, { userId: physio, active: true });
    expect(await asPhysio.run(async (ctx) => (await requireCareClinician(ctx))._id)).toBe(physio);

    await asAdmin.mutation(careOrgs.adminSetCareClinician, { userId: physio, active: false });
    await expect(asPhysio.run((ctx) => requireCareClinician(ctx))).rejects.toThrow();
  });
});
