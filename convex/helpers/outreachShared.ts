/**
 * Shared by clinic outreach (outreach.ts, outreachSend.ts) and employer outreach
 * (employerOutreach.ts): which list a lead or sequence belongs to, the do-not-contact check, and
 * the employer pipeline's automatic moves and activity log.
 *
 * Clinic leads have no `kind` (older rows) or "clinic"; employers always have "employer". Every
 * clinic list filters with isClinicLead, so companies never show up among clinics.
 */
import { makeFunctionReference } from "convex/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { canAutoAdvance, STAGE_LABEL, type EmployerStage } from "../../lib/employerOutreach";

type Ctx = QueryCtx | MutationCtx;

// Internal steps of clinic outreach that Employer outreach also runs (neither is an admin
// function). Named here rather than in employerOutreach.ts, so the admin-access map
// (scripts/admin-access/gen-function-pages.mjs) doesn't open Clinic outreach's admin functions to
// admins who only have Employer outreach.
export const crawlPendingRef = makeFunctionReference<"action", Record<string, never>, null>("outreach:crawlPending");
export const testPayloadRef = makeFunctionReference<
  "query",
  { sequenceId: Id<"outreachSequences">; leadId?: Id<"outreachLeads"> },
  { fromName: string; emails: { subject: string; text: string }[] }
>("outreachSend:testPayload");

/**
 * Did the AI refuse because its model was switched off ("The model `…` has been deprecated")?
 * The searches lists leave those saved failures out (owner, 25 Dec 2026): they say nothing about
 * the city that was searched, and the model has been replaced since (OPENAI_DEFAULT_MODEL).
 */
export const isRetiredModelError = (error: string | undefined) =>
  /\bmodel\b.*\b(deprecated|does not exist|not found|retired|shut ?down|decommissioned)\b/i.test(error ?? "");

export const isClinicLead = (lead: Pick<Doc<"outreachLeads">, "kind">) => lead.kind !== "employer";
export const isClinicSequence = (seq: Pick<Doc<"outreachSequences">, "audience">) => seq.audience !== "employer";

/** Clinic leads, newest first: rows without a kind, plus any tagged "clinic". */
export async function clinicLeadsDesc(ctx: Ctx, limit: number): Promise<Doc<"outreachLeads">[]> {
  const unset = await ctx.db
    .query("outreachLeads")
    .withIndex("by_kind_stage", (q) => q.eq("kind", undefined))
    .order("desc")
    .take(limit);
  const tagged = await ctx.db
    .query("outreachLeads")
    .withIndex("by_kind_stage", (q) => q.eq("kind", "clinic"))
    .order("desc")
    .take(limit);
  if (tagged.length === 0) return unset;
  return [...unset, ...tagged].sort((a, b) => b._creationTime - a._creationTime).slice(0, limit);
}

/**
 * Is this address on the do-not-contact list? A lead marked so, or a person at a company who asked
 * not to be emailed. It sticks to the address, whichever list it turns up in later.
 */
export async function emailDoNotContact(ctx: Ctx, email: string | undefined): Promise<boolean> {
  if (!email) return false;
  const leads = await ctx.db.query("outreachLeads").withIndex("by_email", (q) => q.eq("email", email)).take(20);
  if (leads.some((r) => r.status === "do_not_contact")) return true;
  const people = await ctx.db.query("outreachContacts").withIndex("by_email", (q) => q.eq("email", email)).take(20);
  return people.some((p) => p.doNotContact === true);
}

/**
 * Did an email to this address bounce? Its enrollment is the record (an address is only ever
 * enrolled once), so searches, websites and contact providers can't bring the address back.
 */
export async function emailBounced(ctx: Ctx, email: string | undefined): Promise<boolean> {
  if (!email) return false;
  const rows = await ctx.db.query("outreachEnrollments").withIndex("by_email", (q) => q.eq("email", email)).take(5);
  return rows.some((e) => e.status === "bounced");
}

/**
 * Removes a bounced address from both lists (owner, 25 Dec 2026): every clinic, company and person
 * that has it. They stay on the list, without the address, so the team can add a working one; the
 * sent email and its bounce stay on record. "Do not contact" rows keep theirs, because that is how
 * the address stays blocked. Returns how many rows lost the address.
 */
export async function removeBouncedEmail(ctx: MutationCtx, email: string, reason?: string, dryRun = false): Promise<number> {
  const now = Date.now();
  let removed = 0;
  for (const lead of await ctx.db.query("outreachLeads").withIndex("by_email", (q) => q.eq("email", email)).take(20)) {
    if (lead.status === "do_not_contact") continue;
    removed++;
    if (dryRun) continue;
    const keepStatus = lead.status === "replied" || lead.status === "not_interested" || lead.status === "on_rehabify";
    await ctx.db.patch(lead._id, {
      email: undefined,
      emailSource: undefined,
      otherEmails: lead.otherEmails?.filter((e) => e !== email),
      ...(keepStatus ? {} : { status: "bounced" as const }),
      note: lead.note ?? reason,
      updatedAt: now,
    });
  }
  for (const person of await ctx.db.query("outreachContacts").withIndex("by_email", (q) => q.eq("email", email)).take(20)) {
    if (person.doNotContact) continue;
    removed++;
    if (dryRun) continue;
    await ctx.db.patch(person._id, {
      email: undefined,
      emailStatus: undefined,
      verifyStatus: undefined,
      verifiedBy: undefined,
      verifiedAt: undefined,
      sendAnyway: undefined,
      confidence: undefined,
      bouncedAt: person.bouncedAt ?? now,
      updatedAt: now,
    });
  }
  return removed;
}

/** Takes an enrollment out of the schedule (nothing more is sent). */
export async function stopEnrollment(
  ctx: MutationCtx,
  e: Doc<"outreachEnrollments">,
  status: Doc<"outreachEnrollments">["status"],
  reason?: string
) {
  await ctx.db.patch(e._id, { status, nextSendAt: undefined, claimedAt: undefined, stoppedReason: reason, updatedAt: Date.now() });
}

/** Updates a person at a company if they're still there (a reply can arrive after the team removed them). */
export async function patchPerson(ctx: MutationCtx, contactId: Id<"outreachContacts">, patch: Partial<Doc<"outreachContacts">>) {
  if (await ctx.db.get(contactId)) await ctx.db.patch(contactId, patch);
}

export async function logActivity(
  ctx: MutationCtx,
  leadId: Id<"outreachLeads">,
  kind: Doc<"outreachActivities">["kind"],
  text: string,
  byUserId?: Id<"users">
) {
  await ctx.db.insert("outreachActivities", { leadId, kind, text: text.slice(0, 600), byUserId, at: Date.now() });
}

/**
 * The pipeline's automatic moves (contacts found, first email sent, a reply): forward only, never
 * over a stage the team set further on, "lost" or "do not contact". Clinics are left alone.
 */
export async function autoAdvanceStage(ctx: MutationCtx, leadId: Id<"outreachLeads">, next: EmployerStage, why: string): Promise<boolean> {
  const lead = await ctx.db.get(leadId);
  if (!lead || lead.kind !== "employer" || !canAutoAdvance(lead.stage, next)) return false;
  const now = Date.now();
  await ctx.db.patch(lead._id, { stage: next, stageChangedAt: now, updatedAt: now });
  await logActivity(ctx, lead._id, "stage", `${STAGE_LABEL[next]}: ${why}`);
  return true;
}
