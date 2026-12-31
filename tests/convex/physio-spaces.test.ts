import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { anyApi } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { HOUR, NOW, newTest, seedUser, type TestConvex } from "./setup";

/**
 * One login, two spaces (convex/helpers/physioSpace.ts): a clinic's physio with a private practice
 * never sees one space's records from the other, and the clinic never sees the private ones.
 */

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

const DAY = 24 * HOUR;

async function seed(t: TestConvex, twoSpaces = true) {
  const physioId = await seedUser(t, "clerk_physio", { role: "physiotherapist", firstName: "Peace" });
  const clinicPatient = await seedUser(t, "clerk_ada", { role: "patient", firstName: "Ada" });
  const privatePatient = await seedUser(t, "clerk_bola", { role: "patient", firstName: "Bola" });
  const ids = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", { clerkId: "clerk_owner", onboarded: true, firstName: "Owner", role: "clinic_owner" });
    const clinicId = await ctx.db.insert("clinics", { name: "King's Clinic", ownerId, hasPrivatePractices: twoSpaces } as never);
    await ctx.db.insert("accountApprovalStatus", { userId: ownerId, status: "approved", submittedAt: NOW } as never);
    await ctx.db.insert("accountApprovalStatus", { userId: physioId, status: "approved", submittedAt: NOW } as never);
    const profileId = await ctx.db.insert("physiotherapistProfiles", { userId: physioId, clinicId });
    await ctx.db.patch(physioId, {
      clinicId,
      status: "active",
      physiotherapistProfileId: profileId,
      ...(twoSpaces ? { ownPractice: { status: "on" as const, since: NOW - DAY, answeredAt: NOW - DAY } } : {}),
    });
    await ctx.db.patch(clinicPatient, { clinicId });
    const visits: Record<string, Id<"appointments">> = {};
    for (const [key, patientId, clinic, hour] of [
      ["clinic", clinicPatient, clinicId, 3],
      ["own", privatePatient, undefined, 6],
    ] as const) {
      await ctx.db.insert("patientPhysiotherapistRelationships", {
        patientId,
        physiotherapistId: physioId,
        clinicId: clinic,
        status: "active",
        isPrimaryPhysiotherapist: true,
        startDate: NOW,
      } as never);
      visits[key] = await ctx.db.insert("appointments", {
        patientId,
        physiotherapistId: physioId,
        clinicId: clinic,
        startTime: NOW + hour * HOUR,
        endTime: NOW + (hour + 1) * HOUR,
        serviceType: "Follow-up",
        status: "confirmed",
        appointmentType: "in-person",
      } as never);
    }
    return { ownerId, clinicId, visits };
  });
  const open = (space: "clinic" | "own") => t.run((ctx) => ctx.db.patch(physioId, { practiceSpace: space }));
  return { ...ids, physioId, clinicPatient, privatePatient, open, asPhysio: t.withIdentity({ subject: "clerk_physio" }), asOwner: t.withIdentity({ subject: "clerk_owner" }) };
}

const patientsOf = (visits: { patientId: string }[]) => visits.map((v) => v.patientId).sort();

describe("two spaces on one login", () => {
  it("shows only the open space's visits", async () => {
    const t = newTest();
    const s = await seed(t);
    expect(patientsOf(await s.asPhysio.query(anyApi.appointments.getMyAppointments, {}))).toEqual([s.clinicPatient]);
    await s.open("own");
    expect(patientsOf(await s.asPhysio.query(anyApi.appointments.getMyAppointments, {}))).toEqual([s.privatePatient]);
  });

  it("opens a patient's record only in their own space", async () => {
    const t = newTest();
    const s = await seed(t);
    const get = (patientId: string) => s.asPhysio.query(anyApi.physioCare.getPatientWorkspace, { patientId }).catch(() => null);
    expect(await get(s.clinicPatient)).toBeTruthy();
    expect(await get(s.privatePatient)).toBeNull();
    await s.open("own");
    expect(await get(s.clinicPatient)).toBeNull();
    expect(await get(s.privatePatient)).toBeTruthy();
  });

  it("files a new patient under the open space", async () => {
    const t = newTest();
    const s = await seed(t);
    const add = async (firstName: string, phoneNumber: string) => {
      const { patientId } = await s.asPhysio.mutation(anyApi.physioPatients.addPatientRecord, { firstName, lastName: "Test", phoneNumber });
      return await t.run((ctx) => ctx.db.get(patientId as Id<"users">));
    };
    await s.open("own");
    expect((await add("Chi", "08031234567"))?.clinicId).toBeUndefined();
    await s.open("clinic");
    expect((await add("Dayo", "08031234568"))?.clinicId).toBe(s.clinicId);
  });

  it("never double-books across spaces", async () => {
    const t = newTest();
    const s = await seed(t);
    await s.open("own");
    await expect(
      s.asPhysio.mutation(anyApi.appointments.createAppointment, {
        patientId: s.privatePatient,
        startTime: NOW + 3 * HOUR,
        endTime: NOW + 4 * HOUR,
        serviceType: "Follow-up",
      })
    ).rejects.toThrow(/overlaps/);
  });

  it("gives the clinic owner busy times but no private patients or visits", async () => {
    const t = newTest();
    const s = await seed(t);
    const team = await s.asOwner.query(anyApi.clinicTools.getClinicCliniciansWithCaseload, {});
    expect(team).toMatchObject([{ activeCaseload: 1, monthlyAppointmentsCount: 1 }]);
    const busy = await s.asOwner.query(anyApi.repeatPlanner.busyTimes, { physiotherapistId: s.physioId, from: NOW, to: NOW + DAY });
    expect(busy).toHaveLength(2);
    expect(Object.keys(busy[0]).sort()).toEqual(["end", "start"]);
  });

  it("changes nothing for a clinic physio without a private practice", async () => {
    const t = newTest();
    const s = await seed(t, false);
    expect(patientsOf(await s.asPhysio.query(anyApi.appointments.getMyAppointments, {}))).toEqual([s.clinicPatient, s.privatePatient].sort());
  });
});

/** A clinic physio who hasn't been asked yet; `invited` = vetted by the clinic, not by Rehabify. */
async function seedUnasked(t: TestConvex, invited = false) {
  const s = await seed(t, false);
  await t.run(async (ctx) => {
    const approval = await ctx.db.query("accountApprovalStatus").withIndex("by_user_id", (q) => q.eq("userId", s.physioId)).first();
    if (invited) await ctx.db.patch(approval!._id, { comments: "Automatically approved via clinic invitation" });
  });
  const ownerNotices = () =>
    t.run(async (ctx) => (await ctx.db.query("notifications").collect()).filter((n) => n.userId === s.ownerId && n.type === "clinician_private_practice").length);
  return { ...s, ownerNotices };
}

describe("choosing and switching", () => {
  it("opens at once for a physio Rehabify approved, and tells the owner once", async () => {
    const t = newTest();
    const s = await seedUnasked(t);
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ needsAnswer: true, both: false, needsLicenceCheck: false });
    // No switching before it's on
    await expect(s.asPhysio.mutation(anyApi.physioSpaces.switchSpace, { to: "own" })).rejects.toThrow(/private practice/);
    expect(await s.asPhysio.mutation(anyApi.physioSpaces.choosePrivatePractice, { wanted: true })).toEqual({ status: "on" });
    expect(await s.ownerNotices()).toBe(1);
    await s.asPhysio.mutation(anyApi.physioSpaces.switchSpace, { to: "own" });
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ needsAnswer: false, both: true, open: "own", clinicName: "King's Clinic" });

    // Can't be closed while private patients are still in care
    await expect(s.asPhysio.mutation(anyApi.physioSpaces.choosePrivatePractice, { wanted: false })).rejects.toThrow(/active private patient/);
    await t.run(async (ctx) => {
      for (const r of await ctx.db.query("patientPhysiotherapistRelationships").collect()) if (!r.clinicId) await ctx.db.patch(r._id, { status: "inactive" });
      await ctx.db.patch(s.visits.own, { status: "completed" });
    });
    expect(await s.asPhysio.mutation(anyApi.physioSpaces.choosePrivatePractice, { wanted: false })).toEqual({ status: "off" });
    // Closed, but the clinic still can't see what was private, and nor can the clinic space
    expect(patientsOf(await s.asPhysio.query(anyApi.appointments.getMyAppointments, {}))).toEqual([s.clinicPatient]);
    // Opening it again doesn't tell the owner twice
    await s.asPhysio.mutation(anyApi.physioSpaces.choosePrivatePractice, { wanted: true });
    expect(await s.ownerNotices()).toBe(1);
  });

  it("waits for Rehabify's licence check when only the clinic vetted them", async () => {
    const t = newTest();
    const s = await seedUnasked(t, true);
    await seedUser(t, "clerk_admin", { role: "admin", firstName: "Admin" });
    const asAdmin = t.withIdentity({ subject: "clerk_admin" });
    expect(await s.asPhysio.mutation(anyApi.physioSpaces.choosePrivatePractice, { wanted: true })).toEqual({ status: "review" });
    await expect(s.asPhysio.mutation(anyApi.physioSpaces.switchSpace, { to: "own" })).rejects.toThrow();
    expect(await s.ownerNotices()).toBe(0);

    const send = async () => {
      await t.run(async (ctx) => {
        const profile = (await ctx.db.query("physiotherapistProfiles").collect()).find((p) => p.userId === s.physioId)!;
        await ctx.db.insert("licenceRenewals", { userId: s.physioId, profileId: profile._id, licenseNumber: "MRTB1", expiryDate: "2027-12-31", status: "pending", submittedAt: NOW } as never);
      });
      expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ status: "review", licenceSent: true });
      return await t.run(async (ctx) => (await ctx.db.query("licenceRenewals").collect()).find((r) => r.status === "pending")!._id);
    };
    await asAdmin.mutation(anyApi.licences.decideRenewal, { renewalId: await send(), approve: false, note: "The photo is blurred" });
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ status: "review", declinedNote: "The photo is blurred", both: false });
    await asAdmin.mutation(anyApi.licences.decideRenewal, { renewalId: await send(), approve: true, registerChecked: true });
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ status: "on", both: true, needsLicenceCheck: false });
    expect(await s.ownerNotices()).toBe(1);
  });

  it("points to the other space for a patient or visit there, and blocks its times without names", async () => {
    const t = newTest();
    const s = await seed(t);
    const locate = (args: Record<string, string>) => s.asPhysio.query(anyApi.physioSpaces.locate, args);
    expect(await locate({ patientId: s.privatePatient })).toBe("own");
    expect(await locate({ appointmentId: s.visits.own })).toBe("own");
    expect(await locate({ patientId: s.clinicPatient })).toBeNull();
    expect(await locate({ patientId: "not-an-id" })).toBeNull();
    const busy = await s.asPhysio.query(anyApi.physioSpaces.otherSpaceBusy, { from: NOW, to: NOW + DAY });
    expect(busy).toEqual([{ id: s.visits.own, start: NOW + 6 * HOUR, end: NOW + 7 * HOUR }]);
    // Nobody else can use them
    expect(await s.asOwner.query(anyApi.physioSpaces.otherSpaceBusy, { from: NOW, to: NOW + DAY })).toEqual([]);
    expect(await s.asOwner.query(anyApi.physioSpaces.locate, { patientId: s.privatePatient })).toBeNull();
  });

  it("keeps chats in their own space and counts unread ones in the other", async () => {
    const t = newTest();
    const s = await seed(t);
    await t.run(async (ctx) => {
      for (const [patient, n] of [[s.clinicPatient, 1], [s.privatePatient, 3]] as const) {
        await ctx.db.insert("conversations", { participant1Id: patient, participant2Id: s.physioId, lastMessageAt: NOW, unreadCount1: 0, unreadCount2: n, createdAt: NOW, updatedAt: NOW });
      }
    });
    const chats = async () =>
      (await s.asPhysio.query(anyApi.chat.getMyConversations, {})).map((c: { otherParticipant: { _id: string } }) => c.otherParticipant._id);
    expect(await chats()).toEqual([s.clinicPatient]);
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ otherUnread: 3 });
    await s.asPhysio.mutation(anyApi.physioSpaces.switchSpace, { to: "own" });
    expect(await chats()).toEqual([s.privatePatient]);
    expect(await s.asPhysio.query(anyApi.physioSpaces.getMySpaces, {})).toMatchObject({ otherUnread: 1 });
  });

  it("opens a private patient's record to nobody at the clinic", async () => {
    const t = newTest();
    const s = await seed(t);
    const seen = await s.asOwner.query(anyApi.physioCare.getPatientWorkspace, { patientId: s.privatePatient }).catch(() => null);
    expect(seen).toBeNull();
    // The same call works for the clinic's own patient, so the refusal above is about the space
    expect(await s.asOwner.query(anyApi.physioCare.getPatientWorkspace, { patientId: s.clinicPatient })).toBeTruthy();
    // The physio's own visit details follow the open space too
    const details = (id: string) => s.asPhysio.query(anyApi.appointments.getAppointmentDetails, { appointmentId: id });
    expect(await details(s.visits.clinic)).toBeTruthy();
    await expect(details(s.visits.own)).rejects.toThrow(/not found/);
  });
});
