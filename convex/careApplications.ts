/**
 * The public HMO partnership application (P2). The browser uploads documents to Convex storage
 * (files.generateUploadUrl, images and PDFs only), then posts the form to our Next.js route
 * (app/api/organisations/hmo-application), which rate-limits by IP and calls `submit` here with
 * the server secret. `submit` checks each file's real bytes, then `insertApplication` saves it.
 * Admins review it in Admin › Partners (P3). Field rules: lib/care/hmoApplication.ts.
 */
import { v, type Infer } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { action, internalMutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { assertServerCaller } from "./helpers/serverSecret";
import { allocateRehabifyId } from "./helpers/rehabifyIds";
import { logCareAudit } from "./helpers/careOrg";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import {
  DOCUMENT_LABELS,
  MAX_FILE_BYTES,
  mimeMatchesExtension,
  registrationKey,
  sniffMime,
  type ApplicationResult,
} from "../lib/care/hmoApplication";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Applications one connection may send in an hour */
export const APPLICATIONS_PER_IP_PER_HOUR = 5;
/** The same CAC or NHIA number within this window is the same application */
export const DUPLICATE_WINDOW_MS = 30 * DAY;

const documentKindV = v.union(
  v.literal("nhia_licence"),
  v.literal("cac_certificate"),
  v.literal("company_profile"),
  v.literal("provider_network")
);

const organisationV = v.object({
  name: v.string(),
  nhiaLicenceNo: v.string(),
  cacNo: v.string(),
  enroleeBand: v.string(),
  yearsBand: v.string(),
  address: v.string(),
  state: v.string(),
  website: v.optional(v.string()),
});

const contactV = v.object({
  firstName: v.string(),
  lastName: v.string(),
  role: v.string(),
  email: v.string(),
  phoneE164: v.string(),
  whatsappE164: v.optional(v.string()),
});

const consentV = v.object({ termsVersion: v.string(), privacyVersion: v.string() });

type InsertResult = ApplicationResult & { applicationId?: Id<"orgApplications"> };

// A plain reference: the generated `internal` type is at TypeScript's depth limit (TS2589)
const insertApplicationRef = makeFunctionReference<
  "mutation",
  {
    organisation: Infer<typeof organisationV>;
    contact: Infer<typeof contactV>;
    documents: { kind: Infer<typeof documentKindV>; storageId: Id<"_storage">; filename: string; mime: string; size: number }[];
    consent: Infer<typeof consentV>;
    ipHash?: string;
    spamSuspected?: boolean;
  },
  InsertResult
>("careApplications:insertApplication");

/** Called only by our Next.js route. Checks the uploaded files, then saves the application. */
export const submit = action({
  args: {
    serverSecret: v.string(),
    organisation: organisationV,
    contact: contactV,
    documents: v.array(v.object({ kind: documentKindV, storageId: v.id("_storage"), filename: v.string() })),
    consent: consentV,
    ipHash: v.optional(v.string()),
    spamSuspected: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<ApplicationResult> => {
    assertServerCaller(args.serverSecret);
    const discard = async () => {
      for (const doc of args.documents) await ctx.storage.delete(doc.storageId).catch(() => undefined);
    };

    const kinds = args.documents.map((d) => d.kind);
    const missing = (Object.keys(DOCUMENT_LABELS) as (keyof typeof DOCUMENT_LABELS)[]).find(
      (kind) => DOCUMENT_LABELS[kind].required && !kinds.includes(kind)
    );
    if (missing || new Set(kinds).size !== kinds.length || args.documents.length > 4) {
      await discard();
      return { status: "invalid", message: missing ? `Upload your ${DOCUMENT_LABELS[missing].label}.` : "Upload one file for each document." };
    }

    // Trust the bytes, not the browser: size, real type and a matching file name
    const checked = [];
    for (const doc of args.documents) {
      const blob = await ctx.storage.get(doc.storageId);
      const problem = !blob
        ? "One of your files didn't upload. Please choose it again."
        : blob.size <= 0 || blob.size > MAX_FILE_BYTES
          ? "Files must be 5 MB or smaller."
          : null;
      const mime = blob && !problem ? sniffMime(new Uint8Array(await blob.slice(0, 8).arrayBuffer())) : null;
      if (problem || !blob || !mime || !mimeMatchesExtension(mime, doc.filename)) {
        await discard();
        return { status: "invalid", message: problem ?? `${DOCUMENT_LABELS[doc.kind].label}: use a real PDF, JPG or PNG file.` };
      }
      checked.push({ ...doc, filename: doc.filename.slice(0, 255), mime, size: blob.size });
    }

    const result = await ctx.runMutation(insertApplicationRef, {
      organisation: args.organisation,
      contact: args.contact,
      documents: checked,
      consent: args.consent,
      ipHash: args.ipHash,
      spamSuspected: args.spamSuspected,
    });
    // Nothing was saved, so the uploads would only sit in storage
    if (result.status !== "created") await discard();
    const { applicationId: _saved, ...publicResult } = result;
    return publicResult as ApplicationResult;
  },
});

export const insertApplication = internalMutation({
  args: {
    organisation: organisationV,
    contact: contactV,
    documents: v.array(
      v.object({ kind: documentKindV, storageId: v.id("_storage"), filename: v.string(), mime: v.string(), size: v.number() })
    ),
    consent: consentV,
    ipHash: v.optional(v.string()),
    spamSuspected: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<InsertResult> => {
    const now = Date.now();

    if (args.ipHash) {
      const ipHash = args.ipHash;
      const recent = await ctx.db
        .query("orgApplications")
        .withIndex("by_ip_hash", (q) => q.eq("submittedIpHash", ipHash).gt("createdAt", now - HOUR))
        .take(APPLICATIONS_PER_IP_PER_HOUR);
      if (recent.length >= APPLICATIONS_PER_IP_PER_HOUR) return { status: "rate_limited" };
    }

    const cacKey = registrationKey(args.organisation.cacNo);
    const nhiaKey = registrationKey(args.organisation.nhiaLicenceNo);
    const since = now - DUPLICATE_WINDOW_MS;
    const duplicate =
      (await ctx.db
        .query("orgApplications")
        .withIndex("by_cac_key", (q) => q.eq("cacKey", cacKey).gt("createdAt", since))
        .first()) ??
      (await ctx.db
        .query("orgApplications")
        .withIndex("by_nhia_key", (q) => q.eq("nhiaKey", nhiaKey).gt("createdAt", since))
        .first());
    if (duplicate) return { status: "duplicate", appRef: duplicate.appRef };

    const appRef = await allocateRehabifyId(ctx, "application");
    const applicationId = await ctx.db.insert("orgApplications", {
      appRef,
      status: "submitted",
      organisation: args.organisation,
      cacKey,
      nhiaKey,
      contact: args.contact,
      documents: args.documents.map((d) => ({
        kind: d.kind,
        storageId: d.storageId,
        filename: d.filename,
        mime: d.mime,
        size: d.size,
      })),
      consent: { ...args.consent, acceptedAt: now, ipHash: args.ipHash },
      review: { checklist: [], notes: [] },
      submittedIpHash: args.ipHash,
      spamSuspected: args.spamSuspected || undefined,
      createdAt: now,
      updatedAt: now,
    });

    await logCareAudit(
      ctx,
      {
        actorKind: "system",
        action: "application_submitted",
        entity: "orgApplication",
        entityId: appRef,
        ipHash: args.ipHash,
        metadata: { state: args.organisation.state, enroleeBand: args.organisation.enroleeBand, documents: args.documents.length },
      },
      now
    );
    await notifyAllAdmins(ctx, {
      title: args.spamSuspected ? "HMO application (possible spam)" : "New HMO partnership application",
      body: args.spamSuspected
        ? `${args.organisation.name} (${appRef}): the form's anti-bot field was filled. Check it's real before replying; no emails were sent.`
        : `${args.organisation.name} applied to partner with Rehabify Care (${appRef}).`,
      link: "/dashboard/admin/hmo-partners",
      type: "system_alert",
      priority: "high",
    });

    return { status: "created", appRef, applicationId };
  },
});
