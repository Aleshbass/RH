/**
 * How a patient signs in, and the invite status chip on the physio and clinic patient lists
 * (patientJoin.ts). Kept free of heavy imports so list queries can use it.
 */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { isPlaceholderUser } from "./whatsappLink";
import { isJoyLoginEmail } from "../../lib/auth/joyLoginEmail";

type Ctx = QueryCtx | MutationCtx;

/**
 * - placeholder: added by a physio or clinic, no login yet (a join link sets one up)
 * - pin: phone + PIN (a new link chooses a new PIN)
 * - rehabify_login: a login Rehabify made for them (Joy), on a private address: a link adds a PIN
 * - own_account: they signed up with their own email or Google; they sign in with that
 */
export type AccountKind = "placeholder" | "pin" | "rehabify_login" | "own_account";

export type JoinStatus = "not_invited" | "invited" | "joined" | "programme_started";

/**
 * `recordOnly`: the clinic added them with "Add record only" and hasn't sent the invite yet.
 * `appLogin`: they can sign in to the app (a patient who only said YES to Joy can't yet).
 */
export type PatientJoinState = {
  status: JoinStatus;
  canSendLink: boolean;
  sentAt: number | null;
  openedAt: number | null;
  recordOnly: boolean;
  appLogin: boolean;
};

/**
 * The patient accepted: they have their own login (own email, Google, or the PIN from their
 * link), replied YES to Joy's invite on WhatsApp, came to Joy themselves, or a family member who
 * manages their care set them up. Until then Joy, their home programme and messages stay off.
 */
export function patientHasAccepted(patient: Doc<"users">) {
  if (!isPlaceholderUser(patient)) return true;
  if (patient.whatsappLinkedAt) return true;
  return patient.clerkId.startsWith("joy-whatsapp:") || patient.clerkId.startsWith("managed_");
}

/** Added with "Add record only" and not invited yet: Rehabify sends them nothing (schema users.recordOnly). */
export function isRecordOnly(patient: Doc<"users"> | null | undefined) {
  return Boolean(patient?.recordOnly) && !patientHasAccepted(patient as Doc<"users">);
}

export async function pinLoginOf(ctx: Ctx, userId: Id<"users">) {
  return await ctx.db.query("patientPinLogins").withIndex("by_user", (q) => q.eq("userId", userId)).first();
}

export async function accountKind(ctx: Ctx, patient: Doc<"users">): Promise<AccountKind> {
  if (isPlaceholderUser(patient)) return "placeholder";
  if (await pinLoginOf(ctx, patient._id)) return "pin";
  if (isJoyLoginEmail(patient.email)) return "rehabify_login";
  return "own_account";
}

/**
 * Record only · Invited · Joined · Programme started. `canSendLink` is false only for patients
 * who sign in with their own email or Google.
 */
export async function patientJoinStatus(ctx: Ctx, patient: Doc<"users">): Promise<PatientJoinState> {
  const kind = await accountKind(ctx, patient);
  if (kind === "placeholder" && !patientHasAccepted(patient)) {
    // Record only until the clinic sends the invite (a link made but never sent doesn't count)
    if (patient.recordOnly) {
      return { status: "not_invited", canSendLink: true, sentAt: null, openedAt: null, recordOnly: true, appLogin: false };
    }
    const link = await ctx.db
      .query("patientJoinLinks")
      .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
      .order("desc")
      .first();
    // Joy's WhatsApp hello counts as an invite too (planned, sent, or answered "not me")
    const joy = link
      ? null
      : (
          await ctx.db
            .query("joyAutoInvites")
            .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
            .order("desc")
            .take(5)
        ).find((i) => i.status === "scheduled" || i.status === "sent" || i.status === "declined");
    return {
      status: link || joy ? "invited" : "not_invited",
      canSendLink: true,
      // Only when someone tapped Send (or copied the message); a link made but not sent doesn't count
      sentAt: link?.sentAt ?? joy?.sentAt ?? null,
      openedAt: link?.openedAt ?? null,
      recordOnly: false,
      appLogin: false,
    };
  }
  const tick = await ctx.db
    .query("exerciseProgramTicks")
    .withIndex("by_patient", (q) => q.eq("patientId", patient._id))
    .first();
  return {
    status: tick ? "programme_started" : "joined",
    canSendLink: kind !== "own_account",
    sentAt: null,
    openedAt: null,
    recordOnly: false,
    appLogin: kind !== "placeholder",
  };
}

/** A real email for display: never the private login address. */
export function shownEmail(email: string | undefined | null) {
  return email && !isJoyLoginEmail(email) ? email : undefined;
}
