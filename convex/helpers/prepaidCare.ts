/**
 * Prepaid sessions (owner, 17 Dec 2026): a patient paid Rehabify outside the app (bank transfer,
 * cash, POS) for a number of sessions of one service with one physio, and an admin recorded it
 * (adminPatients.recordPrepaidSessions). The physio books those sessions with no payment step
 * (rehabifyFollowUps.scheduleRehabifyFollowUp): each booking is confirmed at once, carries its
 * share of the amount, and pays the physio their usual fixed payout once the session is done.
 *
 * A session counts as used while its booking stands, or when it was cancelled late (prepaidKept).
 * Cancelled early, by the patient or the physio, it goes back to the patient's sessions.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

type Ctx = Pick<QueryCtx, "db">;

export async function prepaidSessionsUsed(ctx: Ctx, credit: Doc<"prepaidCare">): Promise<number> {
  const bookings = await ctx.db
    .query("marketplaceBookings")
    .withIndex("by_prepaid_care", (q) => q.eq("prepaidCareId", credit._id))
    .collect();
  return bookings.filter((b) => b.paymentStatus === "completed" && (b.bookingStatus !== "cancelled" || b.prepaidKept)).length;
}

export type PrepaidLeft = { credit: Doc<"prepaidCare">; used: number; left: number };

/** The patient's prepaid sessions with this physio (oldest first), with what's used and left. */
export async function prepaidWithPhysio(ctx: Ctx, patientId: Id<"users">, physiotherapistId: Id<"users">): Promise<PrepaidLeft[]> {
  const credits = await ctx.db
    .query("prepaidCare")
    .withIndex("by_patient_and_physio", (q) => q.eq("patientId", patientId).eq("physiotherapistId", physiotherapistId))
    .take(50);
  const rows: PrepaidLeft[] = [];
  for (const credit of credits.filter((c) => c.status === "active").sort((a, b) => a.createdAt - b.createdAt)) {
    const used = await prepaidSessionsUsed(ctx, credit);
    rows.push({ credit, used, left: Math.max(0, credit.sessionsPaid - used) });
  }
  return rows;
}

/** The oldest prepaid sessions with sessions left for this service, or null. */
export async function usablePrepaid(
  ctx: Ctx,
  patientId: Id<"users">,
  physiotherapistId: Id<"users">,
  serviceId: string
): Promise<PrepaidLeft | null> {
  return (await prepaidWithPhysio(ctx, patientId, physiotherapistId)).find((row) => row.credit.serviceId === serviceId && row.left > 0) ?? null;
}

/**
 * One session's share of the amount paid: an even split, with the kobo left over on the last
 * session, so the shares add up to exactly what was paid. `index` counts from 0.
 */
export function prepaidShareKobo(credit: Pick<Doc<"prepaidCare">, "amountPaidKobo" | "sessionsPaid">, index: number): number {
  const sessions = Math.max(1, credit.sessionsPaid);
  const base = Math.floor(credit.amountPaidKobo / sessions);
  return index >= sessions - 1 ? credit.amountPaidKobo - base * (sessions - 1) : base;
}
