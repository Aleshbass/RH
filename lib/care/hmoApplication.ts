/**
 * The public HMO partnership application (/organisations/hmos#apply): field rules shared by the
 * browser form, the Next.js route and the Convex action, so all three agree. Pure, no imports
 * beyond zod, so Convex and tests can use it too.
 */
import { z } from "zod";

/** Promised on the success screen and in the receipt email. */
export const REVIEW_BUSINESS_DAYS = 5;

export const ENROLEE_BANDS = ["1,000-5,000", "5,000-20,000", "20,000-50,000", "50,000-100,000", "100,000+"] as const;
export const YEARS_BANDS = ["Less than 2 years", "2-5 years", "5-10 years", "10+ years"] as const;

/** The 36 states and the FCT. */
export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta",
  "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT (Abuja)", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina",
  "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers",
  "Sokoto", "Taraba", "Yobe", "Zamfara",
] as const;

export const DOCUMENT_KINDS = ["nhia_licence", "cac_certificate", "company_profile", "provider_network"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LABELS: Record<DocumentKind, { label: string; required: boolean }> = {
  nhia_licence: { label: "NHIA operating licence", required: true },
  cac_certificate: { label: "CAC certificate", required: true },
  company_profile: { label: "Company profile", required: false },
  provider_network: { label: "Provider network list", required: false },
};

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png"] as const;
export const ALLOWED_MIME = ["application/pdf", "image/jpeg", "image/png"] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];

/**
 * Nigerian phone numbers to +234 E.164: 08012345678, 2348012345678, +234 801 234 5678 and
 * 8012345678 all work. Returns null for anything else. Same rules as lib/partner-api/phone.ts.
 */
export function normalizeNigerianPhone(raw: string | undefined | null): string | null {
  if (!raw) return null;
  let digits = raw.trim().replace(/[\s().\-]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+234")) digits = digits.slice(1);
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith("234") && digits.length === 13) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 11) return `+234${digits.slice(1)}`;
  if (/^[789]\d{9}$/.test(digits)) return `+234${digits}`;
  return null;
}

/** Registration numbers compared without case, spaces or punctuation (duplicate checks). */
export function registrationKey(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function extensionOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot).toLowerCase();
}

/** Allowed by name, type and size (the server checks the file's real bytes too). */
export function fileProblem(file: { name: string; type: string; size: number }): string | null {
  if (!(ALLOWED_EXTENSIONS as readonly string[]).includes(extensionOf(file.name))) return "Use a PDF, JPG or PNG file.";
  if (file.type && !(ALLOWED_MIME as readonly string[]).includes(file.type)) return "Use a PDF, JPG or PNG file.";
  if (file.size <= 0) return "This file is empty.";
  if (file.size > MAX_FILE_BYTES) return "Files must be 5 MB or smaller.";
  return null;
}

/** What the first bytes of a file say it is; null when it's none of PDF, PNG or JPEG. */
export function sniffMime(bytes: Uint8Array): AllowedMime | null {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return "application/pdf"; // %PDF-
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  return null;
}

/** The sniffed type must agree with the file name. */
export function mimeMatchesExtension(mime: AllowedMime, filename: string): boolean {
  const ext = extensionOf(filename);
  if (mime === "application/pdf") return ext === ".pdf";
  if (mime === "image/png") return ext === ".png";
  return ext === ".jpg" || ext === ".jpeg";
}

const text = (label: string, max = 160) =>
  z.string().trim().min(1, `Enter ${label}.`).max(max, `${label[0].toUpperCase()}${label.slice(1)} is too long.`);

export const organisationStepSchema = z.object({
  name: text("your HMO's name"),
  nhiaLicenceNo: text("your NHIA operating licence number", 60),
  cacNo: text("your CAC number", 40),
  enroleeBand: z.enum(ENROLEE_BANDS, { errorMap: () => ({ message: "Choose how many enrolees you have." }) }),
  yearsBand: z.enum(YEARS_BANDS, { errorMap: () => ({ message: "Choose how long you've operated." }) }),
  address: text("your head office address", 300),
  state: z.enum(NIGERIAN_STATES, { errorMap: () => ({ message: "Choose a state." }) }),
  website: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => !v || /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(v), "Enter a valid website, e.g. www.example.com."),
});

const phoneField = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter ${label}.`)
    .refine((v) => normalizeNigerianPhone(v) !== null, "Enter a Nigerian number, e.g. 0803 123 4567.")
    .transform((v) => normalizeNigerianPhone(v) as string);

export const contactStepSchema = z.object({
  firstName: text("your first name", 80),
  lastName: text("your last name", 80),
  role: text("your role", 120),
  email: z.string().trim().toLowerCase().min(1, "Enter your work email.").max(200).email("Enter a valid email address."),
  phone: phoneField("your phone number"),
  whatsapp: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => !v || normalizeNigerianPhone(v) !== null, "Enter a Nigerian number, e.g. 0803 123 4567.")
    .transform((v) => (v ? (normalizeNigerianPhone(v) as string) : undefined)),
});

export const uploadedDocumentSchema = z.object({
  kind: z.enum(DOCUMENT_KINDS),
  storageId: z.string().min(1).max(64),
  filename: z.string().min(1).max(255),
});

/**
 * The hidden anti-bot field. It used to be called "companyFax": browsers' autofill filled it in from
 * people's saved company details, and real applications were dropped as spam (found 18 Dec 2026).
 * Now it has a meaningless name inside a display:none box (autofill never fills those), and the
 * route takes it out before checking the form. "companyFax" is still read from older open pages.
 */
export const HONEYPOT_FIELD = "hp";

export function splitHoneypot(body: unknown): { honeypot: boolean; rest: unknown } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { honeypot: false, rest: body };
  const { [HONEYPOT_FIELD]: hp, companyFax, ...rest } = body as Record<string, unknown>;
  const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;
  return { honeypot: filled(hp) || filled(companyFax), rest };
}

/** What the browser sends to /api/organisations/hmo-application (honeypot already taken out). */
export const applicationSubmissionSchema = z
  .object({
    organisation: organisationStepSchema,
    contact: contactStepSchema,
    documents: z.array(uploadedDocumentSchema).max(DOCUMENT_KINDS.length),
    consent: z.literal(true, { errorMap: () => ({ message: "Please accept the Terms and Privacy Policy." }) }),
  })
  .superRefine((value, ctx) => {
    const kinds = value.documents.map((d) => d.kind);
    if (new Set(kinds).size !== kinds.length) {
      ctx.addIssue({ code: "custom", path: ["documents"], message: "Upload one file for each document." });
    }
    for (const kind of DOCUMENT_KINDS) {
      if (DOCUMENT_LABELS[kind].required && !kinds.includes(kind)) {
        ctx.addIssue({ code: "custom", path: ["documents"], message: `Upload your ${DOCUMENT_LABELS[kind].label}.` });
      }
    }
  });

export type ApplicationSubmission = z.infer<typeof applicationSubmissionSchema>;

export type ApplicationResult =
  | { status: "created"; appRef: string }
  | { status: "duplicate"; appRef: string }
  | { status: "rate_limited" }
  | { status: "invalid"; message: string };
