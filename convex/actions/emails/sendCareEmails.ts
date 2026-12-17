"use node";

/**
 * Rehabify Care emails to HMO applicants and partners (P3): the portal invitation, a request for
 * more information, and a rejection. Internal: scheduled or run by convex/careAdmin.ts.
 * Everything typed by people is escaped before it goes into HTML.
 */
import { v } from "convex/values";
import { internalAction } from "../../_generated/server";
import { deliverEmail } from "../../../lib/email/deliver";
import { actions, button, checklist, emailDate, greeting, heading, paragraph, quote, renderEmail } from "../../../lib/email/layout";
import { escapeHtml } from "../../helpers/escapeHtml";

const FROM = "Rehabify Care <info@physioaroundme.com>";

async function send(to: string, subject: string, html: string, source: string) {
  const result = await deliverEmail({ from: FROM, to: [to], subject, html }, source);
  if (!result.success) console.error(`Care email (${source}) was not sent:`, result.error);
  return null;
}

/** The HMO's primary contact is invited to set up their organisation's portal (link valid 7 days). */
export const sendHmoInvite = internalAction({
  args: { to: v.string(), firstName: v.string(), orgName: v.string(), inviteUrl: v.string(), expiresAt: v.number() },
  handler: async (_ctx, args) => {
    const org = escapeHtml(args.orgName);
    const html = renderEmail({
      eyebrow: "Rehabify Care",
      tone: "success",
      title: "You're approved. Set up your portal",
      preheader: `${args.orgName} is approved to partner with Rehabify Care.`,
      body: [
        greeting(escapeHtml(args.firstName)),
        paragraph(`Good news: <strong>${org}</strong> is approved to partner with Rehabify Care. Use the button below to create your account and set up your organisation's portal.`),
        actions(button("Set up your portal", args.inviteUrl)),
        heading("What you'll do"),
        checklist([
          "Create your account and turn on two-step sign-in",
          "Read and accept the data processing agreement",
          "Add your team, provider network and member list",
          "Try the member journey, then ask us to go live",
        ]),
        paragraph(`This link is just for you and works until ${emailDate(args.expiresAt)}. If it expires, reply to this email and we'll send a new one.`, {
          muted: true,
          size: 15,
        }),
      ].join(""),
      footerNote: "You're receiving this because your organisation applied to partner with Rehabify Care.",
    });
    return await send(args.to, `${args.orgName} is approved: set up your Rehabify Care portal`, html, "care-hmo-invite");
  },
});

const ROLE_LABEL: Record<string, string> = { hmo_admin: "an admin", hmo_staff: "a staff member", hmo_viewer: "a viewer" };

/** A colleague invited to an HMO's Rehabify Care portal (link valid 7 days). */
export const sendHmoTeamInvite = internalAction({
  args: { to: v.string(), orgName: v.string(), inviterName: v.string(), role: v.string(), inviteUrl: v.string(), expiresAt: v.number() },
  handler: async (_ctx, args) => {
    const html = renderEmail({
      eyebrow: "Rehabify Care",
      tone: "brand",
      title: `Join ${escapeHtml(args.orgName)} on Rehabify Care`,
      preheader: `${args.inviterName} invited you to your organisation's Rehabify Care portal.`,
      body: [
        paragraph(
          `${escapeHtml(args.inviterName)} invited you to join <strong>${escapeHtml(args.orgName)}</strong>'s Rehabify Care portal as ${ROLE_LABEL[args.role] ?? "a team member"}.`
        ),
        actions(button("Accept the invitation", args.inviteUrl)),
        paragraph(`Sign in or create an account with this email address. The link works until ${emailDate(args.expiresAt)}.`, { muted: true, size: 15 }),
      ].join(""),
      footerNote: "You're receiving this because a colleague invited you to Rehabify Care.",
    });
    return await send(args.to, `You're invited to ${args.orgName} on Rehabify Care`, html, "care-hmo-team-invite");
  },
});

export const sendApplicationInfoRequest = internalAction({
  args: { to: v.string(), firstName: v.string(), appRef: v.string(), message: v.string() },
  handler: async (_ctx, args) => {
    const html = renderEmail({
      eyebrow: "Rehabify Care",
      tone: "warning",
      title: "We need a little more information",
      preheader: `About your application ${args.appRef}`,
      body: [
        greeting(escapeHtml(args.firstName)),
        paragraph(`Thank you for applying to partner with Rehabify Care. Before we can finish reviewing application <strong>${escapeHtml(args.appRef)}</strong>, we need the following:`),
        quote(escapeHtml(args.message).replace(/\n/g, "<br>")),
        paragraph("Please reply to this email with the information or documents, quoting your reference."),
      ].join(""),
      footerNote: "You're receiving this because you applied to partner with Rehabify Care.",
    });
    return await send(args.to, `More information needed for your application (${args.appRef})`, html, "care-application-info");
  },
});

export const sendApplicationRejected = internalAction({
  args: { to: v.string(), firstName: v.string(), appRef: v.string(), reason: v.string() },
  handler: async (_ctx, args) => {
    const html = renderEmail({
      eyebrow: "Rehabify Care",
      tone: "brand",
      title: "About your application",
      preheader: `An update on application ${args.appRef}`,
      body: [
        greeting(escapeHtml(args.firstName)),
        paragraph(`Thank you for applying to partner with Rehabify Care. We've reviewed application <strong>${escapeHtml(args.appRef)}</strong> and aren't able to approve it at this time.`),
        quote(escapeHtml(args.reason).replace(/\n/g, "<br>")),
        paragraph("If your situation changes, you're welcome to apply again. Reply to this email if you have any questions."),
      ].join(""),
      footerNote: "You're receiving this because you applied to partner with Rehabify Care.",
    });
    return await send(args.to, `Your Rehabify Care application (${args.appRef})`, html, "care-application-rejected");
  },
});
