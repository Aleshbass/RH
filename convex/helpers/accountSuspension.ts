/**
 * Whether someone's account is paused. Two different switches:
 * - `status` "suspended"/"terminated": their clinic owner paused or removed them from the team
 *   (clinics.updateStaffStatus, clinicTools);
 * - `adminSuspendedAt`: Rehabify suspended the account (convex/adminAccountSuspend.ts). Only
 *   Rehabify can undo it.
 */
import type { Doc } from "../_generated/dataModel";

type Person = Pick<Doc<"users">, "status" | "adminSuspendedAt">;

export function isSuspendedByRehabify(user: Person | null | undefined): boolean {
  return Boolean(user?.adminSuspendedAt);
}

/** Paused either way: not bookable, not listed, not assignable. */
export function isAccountSuspended(user: Person | null | undefined): boolean {
  return Boolean(user && (user.status === "suspended" || user.status === "terminated" || user.adminSuspendedAt));
}
