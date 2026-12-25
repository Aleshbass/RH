/**
 * Marketing emails from Admin › Email campaigns. One renderer for the real send (Convex,
 * convex/actions/marketingSend.ts) and the live preview in the composer, so what admins see is
 * what people get. Everything typed by the admin is escaped.
 */
import { actions, button, displayName, escapeEmailText, greeting, renderEmail } from "./layout";
import { emailPicture, renderEmailBody, safeImageSrc } from "./richText";

export type MarketingContent = {
  subject: string;
  previewText?: string;
  heading: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string;
  /** Where the top image opens when clicked (optional) */
  imageLinkUrl?: string;
  /** Who "Hello …," names: the person's first name (the default), their clinic's name, or nobody */
  greetBy?: GreetBy;
  /** Message and heading sizes in px, when the admin changed them (TEXT_SIZE, HEADING_SIZE) */
  textSize?: number;
  headingSize?: number;
};

type SizeRule = { min: number; max: number; usual: number; good: [number, number]; tooBig: number };
/** `good` reads well on phones and computers; from `tooBig` up it shouts. */
export const TEXT_SIZE: SizeRule = { min: 11, max: 24, usual: 15, good: [14, 16], tooBig: 18 };
export const HEADING_SIZE: SizeRule = { min: 16, max: 44, usual: 26, good: [20, 30], tooBig: 35 };

/** What the composer says about a size. */
export function sizeAdvice(px: number, rule: SizeRule): { level: "good" | "careful" | "bad"; text: string } {
  if (px < rule.good[0]) return { level: "bad", text: "Too small: hard to read, especially on a phone." };
  if (px <= rule.good[1]) return { level: "good", text: "Good size: easy to read on phones and computers." };
  if (px < rule.tooBig) return { level: "careful", text: "A little big." };
  return { level: "bad", text: "Too big: people will scroll a lot on a phone." };
}

/** A saved size: whole px inside the slider's range, or nothing when it's the usual one. */
export function cleanSize(px: number | undefined, rule: SizeRule): number | undefined {
  if (px === undefined || !Number.isFinite(px)) return undefined;
  const size = Math.round(Math.min(rule.max, Math.max(rule.min, px)));
  return size === rule.usual ? undefined : size;
}

export type GreetBy = "first_name" | "clinic_name" | "none";

/**
 * Tags an admin can type anywhere in the subject, heading or message; each email gets its own
 * (every campaign goes one email per person through Amazon SES). The clinic name is only known
 * for clinic owners, so it works when sending to Clinics or to chosen people (convex/marketing.ts).
 */
export const MERGE_TAGS = { firstName: "{first_name}", clinicName: "{clinic_name}" } as const;
const FIRST_NAME_TAG = /\{\s*first[_ ]name\s*\}/gi;
const CLINIC_NAME_TAG = /\{\s*clinic[_ ]name\s*\}/gi;
export type MergeValues = { firstName?: string; clinicName?: string };

const hasTag = (text: string | undefined, tag: RegExp) => (text ?? "").search(tag) !== -1;

/** The email names the clinic (greeting or a {clinic_name} tag). */
export function usesClinicName(content: MarketingContent) {
  return content.greetBy === "clinic_name" || [content.subject, content.previewText, content.heading, content.body].some((t) => hasTag(t, CLINIC_NAME_TAG));
}

/** The subject has a name tag (only one-by-one sends can fill a subject). */
export function subjectHasMergeTag(content: Pick<MarketingContent, "subject" | "previewText">) {
  return [content.subject, content.previewText].some((t) => hasTag(t, FIRST_NAME_TAG) || hasTag(t, CLINIC_NAME_TAG));
}

/** Plain text (subject, preview text) with the person's own values. */
export function fillMergeTags(text: string, values: MergeValues) {
  return text
    .replace(FIRST_NAME_TAG, () => (values.firstName?.trim() ? displayName(values.firstName) : "there"))
    .replace(CLINIC_NAME_TAG, () => values.clinicName?.trim() || "your clinic");
}

const isHttps = (url?: string) => !!url && /^https:\/\/[^\s"'<>]+$/i.test(url.trim());

export function renderMarketingEmail(
  content: MarketingContent,
  opts: {
    /** The person's first name ("Hello there," when it isn't known) */
    greetingName?: string;
    /** This person's unsubscribe link (convex/helpers/emailLinks.ts); "#" in previews and tests */
    unsubscribeUrl?: string;
    /** Fills {first_name} / {clinic_name} with this person's values */
    merge?: MergeValues;
  } = {}
): string {
  const merge = opts.merge;
  const greetingName =
    content.greetBy === "none"
      ? undefined
      : content.greetBy === "clinic_name"
        ? merge?.clinicName?.trim() || opts.greetingName
        : opts.greetingName;
  const html = renderMarketingHtml(content, { ...opts, greetingName });
  if (!merge) return html;
  // Tags are plain text in the admin's words, so they appear in the HTML as typed
  return html
    .replace(FIRST_NAME_TAG, () => escapeEmailText(merge?.firstName?.trim() ? displayName(merge.firstName) : "there"))
    .replace(CLINIC_NAME_TAG, () => escapeEmailText(merge?.clinicName?.trim() || "your clinic"));
}

function renderMarketingHtml(content: MarketingContent, opts: { greetingName?: string; unsubscribeUrl?: string }): string {
  const imageSrc = safeImageSrc(content.imageUrl);
  const image = imageSrc ? emailPicture(imageSrc, { href: isHttps(content.imageLinkUrl) ? content.imageLinkUrl!.trim() : null, margin: "0 0 24px" }) : "";
  // Rich text from the editor, or plain text from older campaigns (lib/email/richText.ts)
  const paragraphs = renderEmailBody(content.body);
  const cta =
    content.ctaLabel?.trim() && isHttps(content.ctaUrl)
      ? actions(button(escapeEmailText(content.ctaLabel.trim()), escapeEmailText(content.ctaUrl!.trim())))
      : "";
  const hello = opts.greetingName ? greeting(escapeEmailText(opts.greetingName)) : "";

  // Headings, lists and quotes in the message grow and shrink with its text
  const textSize = cleanSize(content.textSize, TEXT_SIZE);
  const resized = (html: string) =>
    textSize ? html.replace(/font-size:(\d+)px/g, (all, px) => (Number(px) < 8 ? all : `font-size:${Math.round((Number(px) * textSize) / TEXT_SIZE.usual)}px`)) : html;

  return renderEmail({
    title: escapeEmailText(content.heading),
    titleSize: cleanSize(content.headingSize, HEADING_SIZE),
    textSize,
    preheader: content.previewText?.trim() || content.heading,
    body: image + resized(hello + paragraphs) + cta,
    safetyNote: false,
    footerNote: opts.unsubscribeUrl
      ? `You're receiving this because you're part of the Rehabify community. <a href="${escapeEmailText(opts.unsubscribeUrl)}" style="color:#ffffff;text-decoration:underline;">Unsubscribe</a>`
      : "You're receiving this email from Rehabify Health.",
  });
}

export type MarketingAudience = "everyone" | "patients" | "physiotherapists" | "clinics" | "partners" | "contacts" | "individual";
export type MarketingSegment = Exclude<MarketingAudience, "everyone" | "individual">;

/** "Everyone" is queued segment by segment, in this order, each person only once. */
export const MARKETING_SEGMENTS: MarketingSegment[] = ["patients", "physiotherapists", "clinics", "partners", "contacts"];

export const AUDIENCE_LABEL: Record<MarketingAudience, string> = {
  everyone: "Everyone",
  patients: "Patients",
  physiotherapists: "Physiotherapists",
  clinics: "Clinics",
  partners: "Partners",
  contacts: "Added contacts",
  individual: "One person or a few",
};
