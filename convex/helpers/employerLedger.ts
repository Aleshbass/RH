/**
 * Changes to an employer's balance (convex/employers.ts): one ledger row and the new balance,
 * together, so they never disagree.
 */
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export async function moveEmployerMoney(
  ctx: MutationCtx,
  employer: Doc<"employerAccounts">,
  entry: {
    kind: Doc<"employerLedger">["kind"];
    /** Signed, in kobo: + adds to the balance, - takes from it */
    amountKobo: number;
    bookingId?: Id<"marketplaceBookings">;
    patientId?: Id<"users">;
    note?: string;
    by?: Id<"users">;
  }
) {
  const now = Date.now();
  await ctx.db.patch(employer._id, { balanceKobo: employer.balanceKobo + entry.amountKobo, updatedAt: now });
  await ctx.db.insert("employerLedger", { employerId: employer._id, ...entry, at: now });
}

export const nairaText = (kobo: number) => `₦${(Math.round(kobo) / 100).toLocaleString("en-NG")}`;
