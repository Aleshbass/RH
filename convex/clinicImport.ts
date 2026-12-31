/**
 * Importing a clinic's existing patients from a spreadsheet (owner, 4 Dec 2026): a clinic moving
 * from Excel or paper shouldn't type hundreds of patients in by hand. The page reads the CSV in the
 * browser and sends rows here in batches; each row is added exactly like "Add patient" (same
 * duplicate checks, Rehabify ID, clinician), and nobody is messaged unless the clinic asks.
 */
import { ConvexError, v } from "convex/values";
import { mutation } from "./helpers/spaceServer";
import type { Id } from "./_generated/dataModel";
import { assertStaffInClinic, enrolClinicPatient, requireAssignedClinician } from "./clinicTools";
import { logClinicActivity } from "./helpers/clinicActivity";
import { getPractice, logPracticeActivity, type Practice } from "./helpers/practiceScope";
import { addPhysioPatient } from "./physioPatients";
import type { MutationCtx } from "./helpers/spaceServer";
import type { Infer } from "convex/values";

const MAX_ROWS_PER_CALL = 50;

const rowValidator = v.object({
  // The row's line in the spreadsheet, so problems can be found there
  rowNumber: v.number(),
  firstName: v.string(),
  lastName: v.string(),
  phoneNumber: v.optional(v.string()),
  email: v.optional(v.string()),
  dateOfBirth: v.optional(v.string()),
  gender: v.optional(v.union(v.literal("male"), v.literal("female"), v.literal("other"), v.literal("prefer_not_to_say"))),
  address: v.optional(v.string()),
  city: v.optional(v.string()),
  medicalHistorySummary: v.optional(v.string()),
  initialDiagnosis: v.optional(v.string()),
  // A clinician on the team (matched by name in the browser); else the import's default
  clinicianId: v.optional(v.id("users")),
  // Their HMO and enrollee ID: saved as cover when the HMO is on the clinic's list
  hmoName: v.optional(v.string()),
  enrolleeId: v.optional(v.string()),
});

type RowResult = {
  rowNumber: number;
  status: "added" | "linked" | "existing" | "skipped";
  reason?: string;
  patientId?: Id<"users">;
  note?: string;
};

const clip = (value: string | undefined, max: number) => {
  const text = value?.trim();
  return text ? text.slice(0, max) : undefined;
};

/**
 * An independent physio's import: each row added like "Add patient" in the physio portal
 * (physioPatients.addPhysioPatient), with a phone number required as there. HMO cover is saved
 * when the HMO is on their list (Billing › HMO claims).
 */
async function importSolo(ctx: MutationCtx, practice: Practice, rows: Infer<typeof rowValidator>[], notify: boolean) {
  const physioId = practice.physioId!;
  const hmos = (await ctx.db.query("clinicHmos").withIndex("by_physio", (q) => q.eq("physioId", physioId)).collect()).filter((h) => !h.clinicId && h.active);
  const hmoByName = new Map(hmos.map((h) => [h.name.trim().toLowerCase(), h]));
  const results: RowResult[] = [];
  for (const row of rows) {
    const firstName = clip(row.firstName, 60);
    const lastName = clip(row.lastName, 60);
    if (!firstName || !lastName) {
      results.push({ rowNumber: row.rowNumber, status: "skipped", reason: "First and last name are both needed." });
      continue;
    }
    try {
      const added = await addPhysioPatient(
        ctx,
        practice.user,
        {
          firstName,
          lastName,
          email: clip(row.email, 120),
          phoneNumber: clip(row.phoneNumber, 30),
          gender: row.gender,
          mainComplaint: clip(row.initialDiagnosis, 300),
          source: "existing_patient",
        },
        {
          notify,
          profile: {
            dateOfBirth: clip(row.dateOfBirth, 20),
            address: clip(row.address, 200),
            city: clip(row.city, 80),
            medicalHistorySummary: clip(row.medicalHistorySummary, 2000),
          },
        }
      );
      const patientId = added.patientId;
      let note: string | undefined;
      const hmoName = clip(row.hmoName, 80);
      const enrolleeId = clip(row.enrolleeId, 60);
      if (patientId && hmoName && enrolleeId) {
        const hmo = hmoByName.get(hmoName.toLowerCase());
        if (!hmo) {
          note = `${hmoName} isn't on your HMO list, so the cover wasn't saved.`;
        } else {
          const covers = (
            await ctx.db.query("hmoCovers").withIndex("by_physio_and_patient", (q) => q.eq("physioId", physioId).eq("patientId", patientId)).collect()
          ).filter((c) => !c.clinicId);
          if (!covers.some((c) => c.active && c.hmoId === hmo._id)) {
            await ctx.db.insert("hmoCovers", { physioId, patientId, hmoId: hmo._id, enrolleeId, active: true, createdAt: Date.now(), createdBy: physioId, updatedAt: Date.now() });
          }
        }
      }
      results.push({
        rowNumber: row.rowNumber,
        status: added.mode === "existing" ? "existing" : added.mode === "invited" ? "linked" : "added",
        patientId: patientId ?? undefined,
        note: added.mode === "invited" ? "Already on Rehabify: they were invited to join your list." : note,
      });
    } catch (err) {
      results.push({ rowNumber: row.rowNumber, status: "skipped", reason: err instanceof ConvexError ? String(err.data) : "Could not add this row." });
    }
  }
  const added = results.filter((r) => r.status === "added" || r.status === "linked").length;
  if (added > 0) {
    await logPracticeActivity(ctx, practice, {
      action: "clinic_patients_imported",
      entityType: "user",
      entityId: physioId,
      details: { added, skipped: results.filter((r) => r.status === "skipped").length, notified: notify },
    });
  }
  return { results };
}

export const importClinicPatients = mutation({
  args: {
    rows: v.array(rowValidator),
    // A clinic's clinician for rows without one; an independent physio's patients are their own
    defaultClinicianId: v.optional(v.id("users")),
    // Send each new patient the email invite and Joy's WhatsApp hello now
    notify: v.boolean(),
  },
  handler: async (ctx, args) => {
    const practice = await getPractice(ctx, "patients", { write: true });
    if (args.rows.length === 0) return { results: [] as RowResult[] };
    if (args.rows.length > MAX_ROWS_PER_CALL) throw new ConvexError(`Send at most ${MAX_ROWS_PER_CALL} rows at a time.`);
    if (practice.kind === "solo") return await importSolo(ctx, practice, args.rows, args.notify);

    const member = practice.member!;
    const clinic = practice.clinic!;
    const defaultClinicianId = args.defaultClinicianId;
    if (!defaultClinicianId) throw new ConvexError("Choose the clinician for patients without one.");
    // Checked once: a wrong clinician must not stop halfway through a row
    await requireAssignedClinician(ctx, clinic, defaultClinicianId);
    const checkedClinicians = new Map<string, boolean>([[defaultClinicianId, true]]);
    const clinicianFor = async (id: Id<"users"> | undefined) => {
      if (!id || id === clinic.ownerId) return defaultClinicianId;
      if (!checkedClinicians.has(id)) {
        try {
          await assertStaffInClinic(ctx, clinic, id);
          checkedClinicians.set(id, true);
        } catch {
          checkedClinicians.set(id, false);
        }
      }
      return checkedClinicians.get(id) ? id : defaultClinicianId;
    };

    const hmos = await ctx.db.query("clinicHmos").withIndex("by_clinic", (q) => q.eq("clinicId", clinic._id)).collect();
    const hmoByName = new Map(hmos.filter((h) => h.active).map((h) => [h.name.trim().toLowerCase(), h]));

    const results: RowResult[] = [];
    for (const row of args.rows) {
      const firstName = clip(row.firstName, 60);
      const lastName = clip(row.lastName, 60);
      if (!firstName || !lastName) {
        results.push({ rowNumber: row.rowNumber, status: "skipped", reason: "First and last name are both needed." });
        continue;
      }
      try {
        const enrolled = await enrolClinicPatient(
          ctx,
          member,
          {
            firstName,
            lastName,
            email: clip(row.email, 120),
            phoneNumber: clip(row.phoneNumber, 30),
            dateOfBirth: clip(row.dateOfBirth, 20),
            gender: row.gender,
            address: clip(row.address, 200),
            city: clip(row.city, 80),
            medicalHistorySummary: clip(row.medicalHistorySummary, 2000),
            initialDiagnosis: clip(row.initialDiagnosis, 300),
            assignedClinicianId: await clinicianFor(row.clinicianId),
          },
          // Not invited now: "Record only" until the clinic sends each invite from their record
          { notify: args.notify, recordOnly: !args.notify }
        );

        // HMO cover, when the HMO is on the clinic's list and they don't have it yet
        let note: string | undefined;
        const hmoName = clip(row.hmoName, 80);
        const enrolleeId = clip(row.enrolleeId, 60);
        if (hmoName && enrolleeId) {
          const hmo = hmoByName.get(hmoName.toLowerCase());
          if (!hmo) {
            note = `${hmoName} isn't on your HMO list, so the cover wasn't saved.`;
          } else {
            const covers = await ctx.db
              .query("hmoCovers")
              .withIndex("by_clinic_and_patient", (q) => q.eq("clinicId", clinic._id).eq("patientId", enrolled.patientId))
              .collect();
            if (!covers.some((c) => c.active && c.hmoId === hmo._id)) {
              await ctx.db.insert("hmoCovers", {
                clinicId: clinic._id,
                patientId: enrolled.patientId,
                hmoId: hmo._id,
                enrolleeId,
                active: true,
                createdAt: Date.now(),
                createdBy: member.user._id,
                updatedAt: Date.now(),
              });
            }
          }
        }

        results.push({
          rowNumber: row.rowNumber,
          status: enrolled.alreadyInCare ? "existing" : enrolled.existingAccount ? "linked" : "added",
          patientId: enrolled.patientId,
          note,
        });
      } catch (err) {
        results.push({
          rowNumber: row.rowNumber,
          status: "skipped",
          reason: err instanceof ConvexError ? String(err.data) : "Could not add this row.",
        });
      }
    }

    const added = results.filter((r) => r.status === "added" || r.status === "linked").length;
    if (added > 0) {
      await logClinicActivity(ctx, {
        clinicId: clinic._id,
        actorUserId: member.user._id,
        action: "clinic_patients_imported",
        entityType: "clinic",
        entityId: clinic._id,
        details: { added, skipped: results.filter((r) => r.status === "skipped").length, notified: args.notify },
      });
    }
    return { results };
  },
});
