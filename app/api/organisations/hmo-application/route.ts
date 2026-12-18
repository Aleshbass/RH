import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { checkRateLimit, createRateLimitResponse, getClientIp } from "@/lib/rate-limiter";
import { sendEmailWithBackup } from "@/lib/email/deliver";
import { actions, button, checklist, details, escapeEmailText, greeting, heading, link, paragraph, renderEmail } from "@/lib/email/layout";
import { publicAppUrl } from "@/lib/public-app-url";
import { convexServerSecret } from "@/lib/convex-server-secret";
import { TERMS_OF_SERVICE } from "@/lib/legal/termsOfService";
import { PRIVACY_POLICY } from "@/lib/legal/privacyPolicy";
import {
  REVIEW_BUSINESS_DAYS,
  applicationSubmissionSchema,
  type ApplicationResult,
  type DocumentKind,
  splitHoneypot,
} from "@/lib/care/hmoApplication";

// A plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const submitRef = makeFunctionReference<
  "action",
  {
    serverSecret: string;
    organisation: {
      name: string;
      nhiaLicenceNo: string;
      cacNo: string;
      enroleeBand: string;
      yearsBand: string;
      address: string;
      state: string;
      website?: string;
    };
    contact: { firstName: string; lastName: string; role: string; email: string; phoneE164: string; whatsappE164?: string };
    documents: { kind: DocumentKind; storageId: string; filename: string }[];
    consent: { termsVersion: string; privacyVersion: string };
    ipHash?: string;
    spamSuspected?: boolean;
  },
  ApplicationResult
>("careApplications:submit");

// Who hears about new HMO applications
const TEAM_INBOXES = (process.env.PARTNERSHIPS_EMAIL || process.env.DEMO_REQUEST_EMAIL || "support@physioaroundme.com,hello@myrehabifyhealth.com")
  .split(",")
  .map((address) => address.trim())
  .filter(Boolean);

/** The visitor's IP, hashed with a server-side salt: enough to rate-limit, never the address itself. */
function ipHash(ip: string): string | undefined {
  const salt = process.env.CARE_IP_SALT || process.env.CONVEX_SERVER_SECRET;
  if (!salt || ip === "unknown") return undefined;
  return createHash("sha256").update(`${salt}:${ip}`).digest("hex");
}

/** "Become a partner" on /organisations/hmos: save the application, then email the team and the applicant. */
export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const limit = await checkRateLimit(`hmo-application:${ip}`, "public_form");
    if (!limit.success) {
      return createRateLimitResponse({
        rateLimitResult: limit,
        customMessage: "Too many applications from this connection. Please wait a few minutes and try again.",
      });
    }

    const { honeypot, rest } = splitHoneypot(await request.json().catch(() => null));
    const parsed = applicationSubmissionSchema.safeParse(rest);
    if (!parsed.success) {
      // A bot that filled the hidden field: answer like a success so it learns nothing
      if (honeypot) {
        console.warn("HMO application: hidden field filled and the form invalid; dropped as a bot");
        return NextResponse.json({ status: "created", appRef: null });
      }
      const message = parsed.error.issues[0]?.message ?? "Please check the form and try again.";
      return NextResponse.json({ status: "invalid", message }, { status: 400 });
    }
    const form = parsed.data;
    // A complete, valid application is never thrown away: if the hidden field was filled it's kept
    // for the team marked "possible spam", and no emails go out
    if (honeypot) console.warn("HMO application: hidden field filled on a valid form; saved as possible spam");

    const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!.trim());
    const result = await convex.action(submitRef, {
      serverSecret: convexServerSecret(),
      organisation: form.organisation,
      contact: {
        firstName: form.contact.firstName,
        lastName: form.contact.lastName,
        role: form.contact.role,
        email: form.contact.email,
        phoneE164: form.contact.phone,
        whatsappE164: form.contact.whatsapp,
      },
      documents: form.documents,
      consent: { termsVersion: TERMS_OF_SERVICE.version, privacyVersion: PRIVACY_POLICY.version },
      ipHash: ipHash(ip),
      spamSuspected: honeypot || undefined,
    });

    if (result.status === "rate_limited") {
      return NextResponse.json(
        { status: "rate_limited", message: "Too many applications from this connection. Please try again in an hour." },
        { status: 429 }
      );
    }
    if (result.status === "invalid") return NextResponse.json(result, { status: 400 });
    if (result.status === "duplicate") return NextResponse.json(result);

    // Saved: a mail outage is logged, never shown to the applicant
    if (!honeypot) await sendEmails(result.appRef, form).catch((error) => console.error("HMO application saved, but the emails failed:", error));
    return NextResponse.json(result);
  } catch (error) {
    console.error("HMO application failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ status: "invalid", message: "We couldn't send your application. Please try again." }, { status: 500 });
  }
}

async function sendEmails(appRef: string, form: ReturnType<typeof applicationSubmissionSchema.parse>) {
  // Everything here came from a public form, so it is escaped before going into HTML
  const safe = {
    hmo: escapeEmailText(form.organisation.name),
    state: escapeEmailText(form.organisation.state),
    band: escapeEmailText(form.organisation.enroleeBand),
    name: escapeEmailText(`${form.contact.firstName} ${form.contact.lastName}`),
    firstName: escapeEmailText(form.contact.firstName),
    role: escapeEmailText(form.contact.role),
    email: escapeEmailText(form.contact.email),
    phone: escapeEmailText(form.contact.phone),
  };
  const from =
    process.env.RESEND_FROM_EMAIL ||
    (process.env.NODE_ENV === "production" ? "Rehabify Care <info@physioaroundme.com>" : "Rehabify Care <onboarding@resend.dev>");

  await sendEmailWithBackup("hmo-application", {
    from,
    to: TEAM_INBOXES,
    replyTo: form.contact.email,
    subject: `HMO application ${appRef}: ${form.organisation.name}`,
    html: renderEmail({
      eyebrow: "Rehabify Care",
      tone: "warning",
      title: "New HMO partnership application",
      preheader: `${form.organisation.name} applied to partner with Rehabify Care.`,
      body: [
        paragraph(`<strong>${safe.hmo}</strong> applied to partner with Rehabify Care. Review it within ${REVIEW_BUSINESS_DAYS} business days.`),
        details([
          ["Reference", appRef],
          ["HMO", safe.hmo],
          ["State", safe.state],
          ["Enrolees", safe.band],
          ["Contact", `${safe.name}, ${safe.role}`],
          ["Email", link(safe.email, `mailto:${safe.email}`)],
          ["Phone", link(safe.phone, `tel:${safe.phone}`)],
          ["Documents", String(form.documents.length)],
        ]),
        actions(button("Review in admin", `${publicAppUrl()}/dashboard/admin/hmo-partners`)),
      ].join(""),
      signOff: false,
      safetyNote: false,
      footerNote: "Internal notification for the Rehabify team.",
    }),
  });

  await sendEmailWithBackup("hmo-application", {
    from,
    to: form.contact.email,
    subject: `We've received your application (${appRef}) - Rehabify Care`,
    html: renderEmail({
      eyebrow: "Rehabify Care",
      tone: "success",
      title: "Application received",
      preheader: `We'll review it within ${REVIEW_BUSINESS_DAYS} business days.`,
      body: [
        greeting(safe.firstName),
        paragraph(
          `Thank you for applying to partner with Rehabify Care on behalf of ${safe.hmo}. Your reference is <strong>${appRef}</strong>.`
        ),
        heading("What happens next"),
        checklist([
          `We check your NHIA licence and CAC registration within ${REVIEW_BUSINESS_DAYS} business days.`,
          "A member of our partnerships team calls or emails you to agree the pilot.",
          "Once approved, you get an invitation to set up your organisation's portal.",
        ]),
        paragraph("If anything in your application changes, reply to this email with your reference."),
      ].join(""),
      footerNote: "You're receiving this because you applied to partner with Rehabify Care.",
    }),
  });
}
