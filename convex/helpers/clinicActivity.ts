import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

/**
 * One line in a clinic's activity log (systemLogs, indexed by clinic): who did what to which
 * record. The clinic's Activity page reads these. Never put patient health details or money
 * account numbers in `details`; names of things and amounts are fine.
 */
export async function logClinicActivity(
  ctx: MutationCtx,
  input: {
    clinicId: Id<"clinics">;
    actorUserId: Id<"users">;
    action: string;
    entityType: string;
    entityId: string;
    /** Who the record is about, when it's a patient's (lets the log be filtered per patient) */
    patientId?: Id<"users">;
    details?: Record<string, unknown>;
  }
) {
  await ctx.db.insert("systemLogs", {
    type: "clinic_activity",
    clinicId: input.clinicId,
    userId: input.actorUserId,
    actorUserId: input.actorUserId,
    action: input.action,
    targetEntityType: input.entityType,
    targetEntityId: input.entityId,
    details: { ...(input.details ?? {}), ...(input.patientId ? { patientId: input.patientId } : {}) },
    timestamp: Date.now(),
  });
}
