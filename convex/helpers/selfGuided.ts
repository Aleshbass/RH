/**
 * Shared by selfGuided.ts and exercisePrograms.ts: spotting a self-guided programme (the patient
 * made it themselves) and sending the patient to a physio when the rules say so.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { raiseCareSignal } from "./careSignals";
import { insertNotification } from "./pushNotify";
import { programmeByKey } from "../selfGuidedData";
import { weekOf, DAY_MS, STOP_PAIN } from "./selfGuidedRules";

/** Shown where a programme normally says which physio sent it */
export const SELF_GUIDED_SENDER = "Rehabify self-guided";
export const SELF_GUIDED_PATH = "/dashboard/patient/self-guided";

/** A self-guided programme is the only kind a patient creates for themselves. */
export function isSelfGuidedProgram(program: Pick<Doc<"exercisePrograms">, "createdBy" | "patientId">) {
  return program.createdBy === program.patientId;
}

export async function enrolmentForProgram(ctx: QueryCtx, programId: Id<"exercisePrograms">) {
  return await ctx.db
    .query("selfGuidedEnrolments")
    .withIndex("by_program", (q) => q.eq("programId", programId))
    .first();
}

export async function archiveProgram(ctx: MutationCtx, programId: Id<"exercisePrograms">, now = Date.now()) {
  const program = await ctx.db.get(programId);
  if (program && program.status === "active") await ctx.db.patch(programId, { status: "archived", archivedAt: now, updatedAt: now });
}

/** The physio looking after them now, if any (primary first). */
async function currentPhysioId(ctx: QueryCtx, patientId: Id<"users">) {
  const active = (
    await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient", (q) => q.eq("patientId", patientId))
      .collect()
  ).filter((r) => r.status === "active");
  const current = active.find((r) => r.isPrimaryPhysiotherapist) ?? active.sort((a, b) => b.startDate - a.startDate)[0];
  return current?.physiotherapistId ?? null;
}

/**
 * The rules say a physio should see them: stop the programme, hide its exercises, put them in the
 * care queue (Patients looking for care) and tell their physio if they have one. Demo patients
 * stay out of the real team's queue.
 */
export async function referSelfGuided(
  ctx: MutationCtx,
  enrolment: Doc<"selfGuidedEnrolments">,
  reason: string,
  opts: { tellPatient?: boolean } = {}
) {
  const now = Date.now();
  const patient = await ctx.db.get(enrolment.patientId);
  const programme = programmeByKey(enrolment.programmeKey);
  const title = programme?.title ?? "Self-guided";
  const week = weekOf(Math.floor((now - enrolment.startedAt) / DAY_MS));
  await archiveProgram(ctx, enrolment.programId, now);

  let careSignalId: Id<"careSignals"> | undefined;
  if (!patient?.isDemo) {
    careSignalId = await raiseCareSignal(ctx, {
      kind: "self_guided",
      patientId: enrolment.patientId,
      detail: `${title} programme, week ${week}: ${reason}. Help them book a physio.`,
    });
    const physioId = await currentPhysioId(ctx, enrolment.patientId);
    if (physioId) {
      const name = [patient?.firstName, patient?.lastName].filter(Boolean).join(" ") || "Your patient";
      await insertNotification(ctx, {
        userId: physioId,
        type: "exercise_pain_flag",
        priority: "high",
        status: "pending",
        payload: {
          title: `${name} stopped a self-guided programme`,
          body: `${title}, week ${week}: ${reason}. They've been told to see a physio.`,
          data: { actionUrl: `/dashboard/physiotherapist/patients/${enrolment.patientId}?tab=exercises` },
        },
        createdAt: now,
      });
    }
  }
  if (opts.tellPatient) {
    await insertNotification(ctx, {
      userId: enrolment.patientId,
      type: "self_guided_check_in",
      priority: "high",
      status: "pending",
      payload: {
        title: "Please pause your exercises",
        body: `${reason}. A physio should look at this before you carry on. Our care team will help you book.`,
        link: SELF_GUIDED_PATH,
        data: { actionUrl: SELF_GUIDED_PATH },
      },
      createdAt: now,
    });
  }
  await ctx.db.patch(enrolment._id, {
    status: "referred",
    endedAt: now,
    endReason: reason,
    latestPain: enrolment.latestPain,
    ...(careSignalId ? { careSignalId } : {}),
    updatedAt: now,
  });
}

/**
 * High pain logged during a self-guided exercise (exercisePrograms.ts): the same stop rule as the
 * check-in, so the programme stops and a physio is found.
 */
export async function selfGuidedPainLogged(ctx: MutationCtx, program: Doc<"exercisePrograms">, pain: number, exerciseName: string) {
  if (!isSelfGuidedProgram(program) || pain < STOP_PAIN) return;
  const enrolment = await enrolmentForProgram(ctx, program._id);
  if (!enrolment || enrolment.status !== "active") return;
  await ctx.db.patch(enrolment._id, { latestPain: pain });
  await referSelfGuided(ctx, { ...enrolment, latestPain: pain }, `Pain ${pain}/10 during ${exerciseName}`, { tellPatient: true });
}
