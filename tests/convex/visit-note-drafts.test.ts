import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { firstSessionNoteAt } from "../../convex/helpers/payoutStage";
import { HOUR, NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * A visit's plan, written before it starts and finalised after it (clinic feedback, 30 Dec 2026):
 * only its author sees it, it never counts as a clinical note, and finalising replaces it.
 */

vi.mock("../../lib/email/deliver", () => ({ deliverEmail: vi.fn(async () => ({ ok: true })) }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("APP_URL", "https://physioaroundme.com");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const care = anyApi.physioCare;

async function seed(t: TestConvex, status = "confirmed") {
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Peace" });
  const otherId = await seedUser(t, "clerk_other", { role: "physiotherapist", firstName: "Bola" });
  const patientId = await seedUser(t, "clerk_patient", { role: "patient", firstName: "Josephine" });
  const appointmentId = await t.run(async (ctx) => {
    for (const id of [physioId, otherId]) {
      const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: id });
      await ctx.db.patch(id, { physiotherapistProfileId: profileId });
      await ctx.db.insert("accountApprovalStatus", { userId: id, status: "approved", submittedAt: NOW } as never);
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: id,
        status: "active",
        isPrimaryPhysiotherapist: id === physioId,
        startDate: NOW,
        source: "existing_patient",
      });
    }
    // 3 hours from now: planning at 1 p.m. for 4 p.m.
    return await ctx.db.insert("appointments", {
      patientId,
      physiotherapistId: physioId,
      startTime: NOW + 3 * HOUR,
      endTime: NOW + 4 * HOUR,
      serviceType: "Follow-up",
      status,
      appointmentType: "in-person",
    } as never);
  });
  return {
    patientId,
    appointmentId: appointmentId as Id<"appointments">,
    asPhysio: t.withIdentity({ subject: "clerk_physio" }),
    asOther: t.withIdentity({ subject: "clerk_other" }),
    asPatient: t.withIdentity({ subject: "clerk_patient" }),
  };
}

describe("visit plans", () => {
  it("is saved before the visit starts, comes back, and is changed in place", async () => {
    const t = newTest();
    const { appointmentId, asPhysio } = await seed(t);
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).toBeNull();
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: " Progress squats ", toCheck: "Night pain?" });
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).toMatchObject({ treatmentAdministered: "Progress squats", toCheck: "Night pain?" });
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "Step-ups" });
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).toMatchObject({ treatmentAdministered: "Step-ups", toCheck: "" });
    expect(await t.run((ctx) => ctx.db.query("visitNoteDrafts").collect())).toHaveLength(1);
    // Emptied: gone
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "  " });
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).toBeNull();
  });

  it("is only its author's, and isn't a clinical note for anyone or for payouts", async () => {
    const t = newTest();
    const { appointmentId, patientId, asPhysio, asOther, asPatient } = await seed(t);
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "Plan" });
    expect(await asOther.query(care.getVisitDraft, { appointmentId })).toBeNull();
    expect(await asPatient.query(care.getVisitDraft, { appointmentId })).toBeNull();
    expect(await t.query(care.getVisitDraft, { appointmentId })).toBeNull();
    await expect(asOther.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "x" })).rejects.toThrow(/isn't on your schedule/);
    expect(await asPhysio.query(care.getClinicalNotes, { patientId })).toEqual([]);
    const noteAt = await t.run(async (ctx) => firstSessionNoteAt(ctx, (await ctx.db.get(appointmentId))!));
    expect(noteAt).toBeNull();
  });

  it("finalising makes the visit's one note, linked to it, and clears the plan", async () => {
    const t = newTest();
    const { appointmentId, patientId, asPhysio } = await seed(t);
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "Plan", toCheck: "Night pain?" });
    vi.setSystemTime(NOW + 4 * HOUR);
    await asPhysio.mutation(care.addClinicalNote, { patientId, appointmentId, noteType: "treatment_note", treatmentAdministered: "What we did" });
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).toBeNull();
    const notes = await asPhysio.query(care.getClinicalNotes, { patientId });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ appointmentId, treatmentAdministered: "What we did", mine: true });
    expect(JSON.stringify(notes)).not.toContain("Night pain?");
    await expect(asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "again" })).rejects.toThrow(/already finalised/);
  });

  it("a note for another visit leaves the plan alone, and a cancelled visit can't be planned", async () => {
    const t = newTest();
    const { appointmentId, patientId, asPhysio } = await seed(t);
    await asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "Plan" });
    await asPhysio.mutation(care.addClinicalNote, { patientId, noteType: "treatment_note", treatmentAdministered: "Phone advice" });
    expect(await asPhysio.query(care.getVisitDraft, { appointmentId })).not.toBeNull();
    await t.run((ctx) => ctx.db.patch(appointmentId, { status: "cancelled_by_patient" }));
    await expect(asPhysio.mutation(care.saveVisitDraft, { appointmentId, treatmentAdministered: "x" })).rejects.toThrow(/cancelled/);
  });
});
