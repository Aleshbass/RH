"use node";

import { internalAction } from "../../_generated/server";
import { v } from "convex/values";
import { sendEmail } from "../../../lib/email/emailService";

/**
 * Incident and maintenance notices to partners' technical contacts (status page, Admin › Status
 * with "Email partners" ticked). Internal only: scheduled by convex/statusPage.ts.
 */
const result = v.object({ success: v.boolean(), messageId: v.optional(v.string()), error: v.optional(v.string()) });

function when(ms: number | undefined): string {
  if (!ms) return "";
  return new Date(ms).toLocaleString("en-GB", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }) + " WAT";
}

export const sendPartnerIncidentEmail = internalAction({
  args: {
    to: v.string(),
    kind: v.union(v.literal("opened"), v.literal("resolved")),
    title: v.string(),
    impact: v.string(),
    components: v.array(v.string()),
    message: v.string(),
    scheduledFor: v.optional(v.number()),
    scheduledUntil: v.optional(v.number()),
    incidentUrl: v.string(),
  },
  returns: result,
  handler: async (_ctx, args) => {
    const maintenance = args.impact === "maintenance";
    const affected = args.components.join(", ");
    const subject =
      args.kind === "resolved"
        ? `Resolved: ${args.title}`
        : maintenance
          ? `Scheduled maintenance: ${args.title}`
          : `Incident: ${args.title}`;
    const paragraphs =
      args.kind === "resolved"
        ? [`This is resolved. Affected: ${affected}.`, "If you still see errors, reply to this email with a request_id and we'll look into it."]
        : maintenance
          ? [`Planned maintenance from ${when(args.scheduledFor)} to ${when(args.scheduledUntil)}. Affected: ${affected}.`, "Webhooks that can't be delivered during the window are retried automatically."]
          : [`We're working on an issue affecting: ${affected}.`, "Requests that fail with 5xx errors are safe to retry with the same Idempotency-Key. Webhooks are retried automatically."];
    try {
      const sent = await sendEmail({
        to: args.to,
        subject: `${subject} — Rehabify status`,
        template: "PARTNER_NOTICE",
        data: {
          badge: args.kind === "resolved" ? "Resolved" : maintenance ? "Scheduled maintenance" : "Incident",
          heading: args.title,
          subheading: "Rehabify Partner API status",
          paragraphs,
          calloutTitle: args.kind === "resolved" ? "Final update" : "Latest update",
          calloutText: args.message.slice(0, 1500),
          ctaLabel: "Follow on the status page",
          ctaUrl: args.incidentUrl,
        },
      });
      return sent.success ? { success: true, messageId: sent.messageId } : { success: false, error: sent.error };
    } catch (error) {
      console.error("sendPartnerIncidentEmail failed:", error instanceof Error ? error.message : String(error));
      return { success: false, error: String(error) };
    }
  },
});
