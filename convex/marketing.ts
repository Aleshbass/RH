/**
 * Marketing emails (Admin › Email campaigns).
 *
 * Since 26 Nov 2026 (owner: "move campaigns to SES") every campaign goes through Amazon SES, one
 * email per person from marketingQueue, so each person gets their own name (subject included),
 * their own unsubscribe link and an open pixel (convex/emailLinks.ts). A group campaign
 * ("preparing") first fills the queue segment by segment (everyone, patients, physiotherapists,
 * clinics, partners, added contacts); "one person or a few" is queued at once.
 *
 * People who unsubscribed, hard-bounced or marked an email as spam (emailSuppressions) are left
 * out. Campaign emails per UTC day stop at MARKETING_DAILY_LIMIT (default 20,000 of SES's 50,000);
 * the rest wait for the next day. The sending itself happens in actions/marketingSend.ts.
 * Older group campaigns were Resend Broadcasts; their records stay as they were.
 */
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";
import { partnerApprovalStatus } from "./helpers/partnerShared";
import { isJoyLoginEmail } from "../lib/auth/joyLoginEmail";
import {
  AUDIENCE_LABEL,
  HEADING_SIZE,
  MARKETING_SEGMENTS,
  TEXT_SIZE,
  cleanSize,
  greetAs,
  splitTitle,
  usesClinicName,
  type GreetBy,
  type MarketingSegment,
  type SignOffMode,
  type TitleMode,
} from "../lib/email/marketing";
import { nextSendAt, planProblem, type SendPlan } from "../lib/email/schedule";
import { notifyAllAdmins } from "./helpers/adminAlerts";
import { bodyHasText, isRichBody } from "../lib/email/richText";

/** autoTitle: what "their own title" gives this person (PT, Dr); title: one an admin set for them */
type Recipient = { email: string; name?: string; clinicName?: string; autoTitle?: string; title?: string };
type Audience = MarketingSegment | "everyone" | "individual";
type Content = {
  subject: string;
  previewText?: string;
  heading: string;
  body: string;
  ctaLabel?: string;
  ctaUrl?: string;
  imageUrl?: string;
  imageLinkUrl?: string;
  greetBy?: GreetBy;
  textSize?: number;
  headingSize?: number;
  titleMode?: TitleMode;
  titleText?: string;
  signOffMode?: SignOffMode;
  signOffClosing?: string;
  signOffName?: string;
  signOffRole?: string;
};
/** The test email and the composer preview name this clinic when an email uses the clinic name */
const SAMPLE_CLINIC_NAME = "Your Clinic Name";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_INDIVIDUAL = 50;

const audience = v.union(
  v.literal("everyone"),
  v.literal("patients"),
  v.literal("physiotherapists"),
  v.literal("clinics"),
  v.literal("partners"),
  v.literal("contacts"),
  v.literal("individual")
);

const content = {
  subject: v.string(),
  previewText: v.optional(v.string()),
  heading: v.string(),
  body: v.string(),
  ctaLabel: v.optional(v.string()),
  ctaUrl: v.optional(v.string()),
  imageUrl: v.optional(v.string()),
  imageLinkUrl: v.optional(v.string()),
  greetBy: v.optional(v.union(v.literal("first_name"), v.literal("clinic_name"), v.literal("none"))),
  textSize: v.optional(v.number()),
  headingSize: v.optional(v.number()),
  titleMode: v.optional(v.union(v.literal("auto"), v.literal("custom"))),
  titleText: v.optional(v.string()),
  signOffMode: v.optional(v.union(v.literal("custom"), v.literal("none"))),
  signOffClosing: v.optional(v.string()),
  signOffName: v.optional(v.string()),
  signOffRole: v.optional(v.string()),
};
const people = v.array(v.object({ email: v.string(), name: v.optional(v.string()), title: v.optional(v.string()) }));

// Plain references: these modules aren't in the generated api types until the next codegen
const processCampaignRef = makeFunctionReference<"action", { campaignId: Id<"marketingCampaigns"> }, null>(
  "actions/marketingSend:processCampaign"
);
const sendTestRef = makeFunctionReference<"action", { to: string; name?: string; clinicName?: string; title?: string } & Content, null>(
  "actions/marketingSend:sendTest"
);
const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
const directDailyLimit = () => Math.max(1, Number(process.env.MARKETING_DAILY_LIMIT) || 20_000);
/** Rows written per run while a group campaign's queue is filled */
const FILL_CHUNK = 1500;
const clean = (value: string | undefined, max: number) => (value ?? "").trim().slice(0, max);
const normalEmail = (email: string | undefined | null) => (email ?? "").trim().toLowerCase();
const usable = (email: string) => EMAIL_RE.test(email) && !isJoyLoginEmail(email);

/** Tidied but not checked: a draft can be half-written. */
function tidyContent(args: Content) {
  const greetBy = args.greetBy && args.greetBy !== "first_name" ? args.greetBy : undefined;
  const titleText = clean(args.titleText, 20) || undefined;
  const ownSignOff = args.signOffMode === "custom";
  return {
    subject: clean(args.subject, 150),
    previewText: clean(args.previewText, 200) || undefined,
    heading: clean(args.heading, 150),
    // Rich text is saved as editor JSON, which is several times longer than the words in it
    body: (args.body ?? "").trim(),
    ctaLabel: clean(args.ctaLabel, 60) || undefined,
    ctaUrl: clean(args.ctaUrl, 500) || undefined,
    imageUrl: clean(args.imageUrl, 500) || undefined,
    // Only kept with an image to click
    imageLinkUrl: (clean(args.imageUrl, 500) && clean(args.imageLinkUrl, 500)) || undefined,
    greetBy,
    textSize: cleanSize(args.textSize, TEXT_SIZE),
    headingSize: cleanSize(args.headingSize, HEADING_SIZE),
    // Titles go before a first name only
    titleMode: greetBy ? undefined : args.titleMode,
    titleText: !greetBy && args.titleMode === "custom" ? titleText : undefined,
    signOffMode: args.signOffMode,
    signOffClosing: ownSignOff ? clean(args.signOffClosing, 60) || undefined : undefined,
    signOffName: ownSignOff ? clean(args.signOffName, 80) || undefined : undefined,
    signOffRole: ownSignOff ? clean(args.signOffRole, 120) || undefined : undefined,
  };
}

const bodyTooLong = (body: string) => body.length > (isRichBody(body) ? 120_000 : 10_000);

/** Ready to send: everything needed is there and every link is safe. */
function cleanContent(args: Content) {
  const out = tidyContent(args);
  if (!out.subject || !out.heading || !bodyHasText(out.body)) throw new ConvexError("Add a subject, a heading and a message.");
  if (bodyTooLong(out.body)) throw new ConvexError("The message is too long. Shorten it or split it into two emails.");
  if (out.ctaUrl && !/^https:\/\//i.test(out.ctaUrl)) throw new ConvexError("The button link must start with https://");
  if (out.ctaUrl && !out.ctaLabel) throw new ConvexError("Give the button a label, or remove its link.");
  if (out.imageUrl && !/^https:\/\//i.test(out.imageUrl)) throw new ConvexError("The image address must start with https://");
  if (out.imageLinkUrl && !/^https:\/\//i.test(out.imageLinkUrl)) throw new ConvexError("The link the image opens must start with https://");
  if (out.titleMode === "custom" && !out.titleText) throw new ConvexError("Type the title to put before each name, or choose No title.");
  if (out.signOffMode === "custom" && !out.signOffName) throw new ConvexError("Add the name to sign off with, or choose The Rehabify Team.");
  return out;
}

const ROLE_FOR: Partial<Record<MarketingSegment, "patient" | "physiotherapist" | "clinic_owner">> = {
  patients: "patient",
  physiotherapists: "physiotherapist",
  clinics: "clinic_owner",
};

/** The clinic a person owns (or belongs to), for {clinic_name}. */
async function clinicNameOf(ctx: QueryCtx, user: Doc<"users"> | null) {
  if (!user) return undefined;
  const owned = await ctx.db.query("clinics").withIndex("by_owner_id", (q) => q.eq("ownerId", user._id)).first();
  const clinic = owned ?? (user.clinicId ? await ctx.db.get(user.clinicId) : null);
  return clinic?.name?.trim() || undefined;
}

/** Addresses campaigns leave out: unsubscribed, hard-bounced or marked as spam. */
async function blockedEmails(ctx: QueryCtx): Promise<Set<string>> {
  return new Set((await ctx.db.query("emailSuppressions").collect()).map((row) => row.email));
}

/** Clinic owners, each with their clinic's name: the Clinics group when the email names the clinic. */
async function clinicRecipients(ctx: QueryCtx, blocked: Set<string>): Promise<Recipient[]> {
  const seen = new Set<string>(blocked);
  const out: Recipient[] = [];
  const owners = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", "clinic_owner")).collect();
  for (const owner of owners) {
    const email = normalEmail(owner.email);
    if (owner.deletedAt || !usable(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, name: owner.firstName?.trim() || undefined, autoTitle: splitTitle(owner.firstName).title, clinicName: await clinicNameOf(ctx, owner) });
  }
  return out;
}

/**
 * Everyone in a segment with a deliverable email. Deleted accounts, Joy placeholder logins and
 * anyone in `blocked` (unsubscribed, bounced, complained) are left out.
 */
async function segmentRecipients(ctx: QueryCtx, seg: MarketingSegment, blocked: Set<string>): Promise<Recipient[]> {
  const seen = new Set<string>(blocked);
  const out: Recipient[] = [];
  const push = (email: string | undefined | null, name?: string, autoTitle?: string) => {
    const e = normalEmail(email);
    if (!usable(e) || seen.has(e)) return;
    seen.add(e);
    out.push({ email: e, name: name?.trim() || undefined, autoTitle });
  };
  // From a full name, which may start with a title: "Dr. Ada Obi" is Ada, a Dr
  const pushFullName = (email: string | undefined | null, full?: string, autoTitle?: string) => {
    const { title, name } = splitTitle(full);
    push(email, name.split(/\s+/)[0], title ?? autoTitle);
  };

  const role = ROLE_FOR[seg];
  if (role) {
    const users = await ctx.db.query("users").withIndex("by_role", (q) => q.eq("role", role)).collect();
    // A clinic's private patients are the clinic's, not Rehabify's to email (helpers/clinicPatientPrivacy.ts).
    // Only patients linked to a clinic need the check.
    let clinicLinked = new Set<string>();
    const privacy = adminPatientPrivacy(ctx);
    if (role === "patient") {
      const rels = await ctx.db.query("patientPhysiotherapistRelationships").collect();
      clinicLinked = new Set(rels.filter((r) => r.clinicId).map((r) => r.patientId as string));
    }
    for (const u of users) {
      if (u.deletedAt) continue;
      if (role === "patient" && (u.clinicId || clinicLinked.has(u._id)) && (await privacy.isPrivate(u._id))) continue;
      push(u.email, u.firstName, role === "physiotherapist" ? "PT" : undefined);
    }
    return out;
  }

  if (seg === "partners") {
    const partners = await ctx.db.query("partners").collect();
    for (const p of partners) {
      if (partnerApprovalStatus(p) !== "approved" || !p.isActive) continue;
      pushFullName(p.contactEmail || p.ownerEmail, p.contactName, p.type === "doctor" ? "Dr" : undefined);
    }
    return out;
  }

  // Added contacts: people who aren't already reached through an account or a partner record
  const known = new Set<string>();
  for (const u of await ctx.db.query("users").collect()) if (u.email) known.add(normalEmail(u.email));
  for (const p of await ctx.db.query("partners").collect()) {
    if (p.contactEmail) known.add(normalEmail(p.contactEmail));
    if (p.ownerEmail) known.add(normalEmail(p.ownerEmail));
  }
  for (const c of await ctx.db.query("marketingContacts").collect()) {
    if (!known.has(normalEmail(c.email))) pushFullName(c.email, c.name);
  }
  return out;
}

async function segmentCounts(ctx: QueryCtx, blocked: Set<string>) {
  const counts = {} as Record<MarketingSegment, number>;
  const everyone = new Set<string>();
  for (const seg of MARKETING_SEGMENTS) {
    const list = await segmentRecipients(ctx, seg, blocked);
    counts[seg] = list.length;
    for (const r of list) everyone.add(r.email);
  }
  return { ...counts, everyone: everyone.size };
}

// ── Admin ─────────────────────────────────────────────────────────────────────

export const adminOverview = query({
  args: {},
  handler: async (ctx) => {
    const admin = await requireAdmin(ctx, "marketing:adminOverview");
    const usage = await ctx.db.query("marketingDailyUsage").withIndex("by_day", (q) => q.eq("day", utcDay())).first();
    const blocked = await blockedEmails(ctx);
    return {
      counts: await segmentCounts(ctx, blocked),
      directSentToday: usage?.count ?? 0,
      directDailyLimit: directDailyLimit(),
      // Left out of every campaign: unsubscribed, bounced or marked as spam
      suppressedCount: blocked.size,
      // Offered as the sign-off name
      adminName: nameOf(admin.user),
    };
  },
});

export const adminListCampaigns = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "marketing:adminListCampaigns");
    const campaigns = await ctx.db.query("marketingCampaigns").withIndex("by_created").order("desc").take(40);
    return Promise.all(
      campaigns.map(async (c) => {
        if (c.audience !== "individual" && !c.oneByOne) return { ...c, pendingCount: 0 };
        const pending = await ctx.db
          .query("marketingQueue")
          .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", c._id).eq("status", "pending"))
          .collect();
        return { ...c, pendingCount: pending.length };
      })
    );
  },
});

const EVENT_TYPES = ["delivered", "opened", "clicked", "bounced", "complained"] as const;
type EventType = (typeof EVENT_TYPES)[number];
const DETAIL_LIMIT = 2000;

/**
 * One sent campaign: what it said and who it went to. One-to-one sends list their queue rows,
 * group sends the people saved when each segment went out (marketingRecipients). Campaigns sent
 * before that list was kept fall back to the people Resend reported events for.
 */
export const adminCampaignDetail = query({
  args: { campaignId: v.id("marketingCampaigns") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminCampaignDetail");
    const campaign = await ctx.db.get(args.campaignId);
    if (!campaign) return null;

    // What Resend reported back, per person
    const events = new Map<string, Set<EventType>>();
    for (const type of EVENT_TYPES) {
      const rows = await ctx.db
        .query("marketingEvents")
        .withIndex("by_campaign_type", (q) => q.eq("campaignId", campaign._id).eq("type", type))
        .take(DETAIL_LIMIT * 2);
      for (const row of rows) {
        const set = events.get(row.email) ?? new Set<EventType>();
        set.add(type);
        events.set(row.email, set);
      }
    }

    type Row = { email: string; name?: string; segment?: string; status: "sent" | "pending" | "failed"; error?: string; sentAt?: number };
    let rows: Row[] = [];
    let listSource: "queue" | "saved" | "events" = "saved";
    if (campaign.audience === "individual" || campaign.oneByOne) {
      listSource = "queue";
      for (const status of ["sent", "pending", "failed"] as const) {
        const queued = await ctx.db
          .query("marketingQueue")
          .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", campaign._id).eq("status", status))
          .take(DETAIL_LIMIT);
        rows.push(...queued.map((r) => ({ email: r.email, name: r.name, segment: r.segment, status, error: r.lastError, sentAt: r.sentAt })));
      }
    } else {
      const saved = await ctx.db
        .query("marketingRecipients")
        .withIndex("by_campaign_and_email", (q) => q.eq("campaignId", campaign._id))
        .take(DETAIL_LIMIT + 1);
      rows = saved.map((r) => ({ email: r.email, name: r.name, segment: r.segment, status: "sent" as const }));
      if (rows.length === 0 && events.size > 0) {
        listSource = "events";
        rows = Array.from(events.keys()).map((email) => ({ email, status: "sent" as const }));
      }
    }

    const recipients = await Promise.all(
      rows.slice(0, DETAIL_LIMIT).map(async (r) => {
        const user = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", r.email)).first();
        const got = events.get(r.email);
        return {
          ...r,
          name: r.name || [user?.firstName, user?.lastName].filter(Boolean).join(" ") || undefined,
          userId: user && !user.deletedAt ? user._id : undefined,
          role: user?.role,
          delivered: got?.has("delivered") ?? false,
          opened: got?.has("opened") ?? false,
          clicked: got?.has("clicked") ?? false,
          bounced: got?.has("bounced") ?? false,
          complained: got?.has("complained") ?? false,
        };
      })
    );
    recipients.sort((a, b) => (a.name ?? a.email).localeCompare(b.name ?? b.email));

    const pendingCount = rows.filter((r) => r.status === "pending").length;
    return { campaign: { ...campaign, pendingCount }, recipients, listSource, truncated: rows.length > DETAIL_LIMIT };
  },
});

export const adminListContacts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "marketing:adminListContacts");
    const contacts = await ctx.db.query("marketingContacts").collect();
    return contacts.sort((a, b) => b.createdAt - a.createdAt);
  },
});

export const adminAddContacts = mutation({
  args: { contacts: v.array(v.object({ email: v.string(), name: v.optional(v.string()) })), tags: v.optional(v.array(v.string())) },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminAddContacts");
    if (args.contacts.length > 1000) throw new ConvexError("Add up to 1,000 contacts at a time.");
    const tags = (args.tags ?? []).map((t) => clean(t, 40)).filter(Boolean).slice(0, 10);
    let added = 0;
    let skipped = 0;
    for (const c of args.contacts) {
      const email = normalEmail(c.email);
      if (!usable(email)) {
        skipped++;
        continue;
      }
      const existing = await ctx.db.query("marketingContacts").withIndex("by_email", (q) => q.eq("email", email)).first();
      if (existing) {
        skipped++;
        continue;
      }
      await ctx.db.insert("marketingContacts", { email, name: clean(c.name, 120) || undefined, tags, createdAt: Date.now() });
      added++;
    }
    return { added, skipped };
  },
});

export const adminRemoveContact = mutation({
  args: { id: v.id("marketingContacts") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminRemoveContact");
    await ctx.db.delete(args.id);
    return { success: true };
  },
});

/** People to email one-to-one: name or email search across accounts with a real email. */
export const adminFindPeople = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminFindPeople");
    const q = args.q.trim().toLowerCase();
    if (q.length < 2) return [];
    const users = await ctx.db.query("users").collect();
    const matches: { email: string; name: string; role: string }[] = [];
    for (const u of users) {
      if (u.deletedAt || !u.email || !usable(normalEmail(u.email))) continue;
      const name = [u.firstName, u.lastName].filter(Boolean).join(" ");
      if (normalEmail(u.email).includes(q) || name.toLowerCase().includes(q)) {
        matches.push({ email: normalEmail(u.email), name: name || u.email, role: u.role ?? "user" });
        if (matches.length >= 8) break;
      }
    }
    return matches;
  },
});

// Pictures for campaigns, kept in Convex file storage. PNG, JPG and GIF only: some email apps
// (Outlook on Windows among them) can't show WebP or SVG.
const EMAIL_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif"]);
const EMAIL_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** The composer: a one-time address to upload a picture to. */
export const adminImageUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "marketing:adminImageUploadUrl");
    return await ctx.storage.generateUploadUrl();
  },
});

/** After an upload: checks it's a picture every email app can show, and gives its public link. */
export const adminImageSaved = mutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminImageSaved");
    const file = await ctx.db.system.get(args.storageId);
    if (!file) throw new ConvexError("The picture didn't arrive. Try again.");
    if (!EMAIL_IMAGE_TYPES.has(file.contentType ?? "")) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError("Use a PNG, JPG or GIF picture. Some email apps can't show other kinds.");
    }
    if (file.size > EMAIL_IMAGE_MAX_BYTES) {
      await ctx.storage.delete(args.storageId);
      throw new ConvexError("Pictures can be up to 5 MB. Make it smaller and try again.");
    }
    const url = await ctx.storage.getUrl(args.storageId);
    if (!url) throw new ConvexError("The picture didn't save. Try again.");
    return { url };
  },
});

export const adminSendTest = mutation({
  args: content,
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminSendTest");
    const to = normalEmail(admin.user.email);
    if (!usable(to)) throw new ConvexError("Your admin account has no email to send a test to.");
    const cleaned = cleanContent(args);
    await ctx.scheduler.runAfter(0, sendTestRef, {
      ...cleaned,
      to,
      ...greetAs(cleaned, { name: admin.user.firstName, autoTitle: "PT" }),
      ...(usesClinicName(cleaned) ? { clinicName: SAMPLE_CLINIC_NAME } : {}),
    });
    return { to };
  },
});

/** Chosen people with a usable address, each once. */
function cleanPeople(list: { email: string; name?: string; title?: string }[]) {
  const byEmail = new Map<string, { email: string; name?: string; title?: string }>();
  for (const p of list) {
    const email = normalEmail(p.email);
    if (!usable(email) || byEmail.has(email)) continue;
    byEmail.set(email, { email, name: clean(p.name, 120) || undefined, title: clean(p.title, 20) || undefined });
  }
  return Array.from(byEmail.values());
}

/** Checks that can be made before the send: enough people chosen, and the clinic name only where it's known. */
function checkAudience(cleaned: Content, to: Audience, chosen: unknown[]) {
  if (to === "individual") {
    if (chosen.length === 0) throw new ConvexError("Add at least one email address.");
    if (chosen.length > MAX_INDIVIDUAL) throw new ConvexError(`Send to up to ${MAX_INDIVIDUAL} people this way, or use a group.`);
  } else if (usesClinicName(cleaned) && to !== "clinics") {
    // The clinic name is only known for clinic owners (and chosen people who own a clinic)
    throw new ConvexError("The clinic name only works when you send to Clinics or to people you choose.");
  }
}

/** A chosen person's first name, title and clinic: from their account, else their contact entry, else what was typed. */
async function chosenRecipient(ctx: QueryCtx, person: { email: string; name?: string; title?: string }, byClinic: boolean): Promise<Recipient> {
  const { email, title } = person;
  const user = await ctx.db.query("users").withIndex("by_email", (q) => q.eq("email", email)).first();
  if (user?.firstName) {
    let autoTitle = user.role === "physiotherapist" ? "PT" : undefined;
    if (user.role === "doctor") {
      const profile = await ctx.db.query("referringDoctorProfiles").withIndex("by_user_id", (q) => q.eq("userId", user._id)).first();
      autoTitle = profile?.title?.trim().replace(/\.$/, "") || "Dr";
    }
    return { email, title, name: user.firstName, autoTitle, clinicName: byClinic ? await clinicNameOf(ctx, user) : undefined };
  }
  const contact = await ctx.db.query("marketingContacts").withIndex("by_email", (q) => q.eq("email", email)).first();
  const own = splitTitle(contact?.name || person.name);
  return { email, title, name: own.name.split(/\s+/)[0] || undefined, autoTitle: own.title, clinicName: byClinic ? await clinicNameOf(ctx, user) : undefined };
}

/**
 * Starts a campaign now: used by "Send" and by scheduled emails when their time comes. Every
 * ConvexError is thrown before anything is written, so a caller may catch it (internalRunScheduled).
 */
async function startCampaign(
  ctx: MutationCtx,
  args: { content: Content; audience: Audience; people: { email: string; name?: string; title?: string }[]; createdBy: Id<"users">; createdByName: string; scheduled?: boolean }
) {
  const cleaned = cleanContent(args.content);
  const now = Date.now();
  const chosen = args.audience === "individual" ? cleanPeople(args.people) : [];
  checkAudience(cleaned, args.audience, chosen);
  const byClinic = usesClinicName(cleaned);
  const blocked = await blockedEmails(ctx);

  let recipientCount = 0;
  let leftOut = 0;
  let individuals: Recipient[] = [];
  // Group campaigns fill their queue in the background (internalFillQueue), segment by segment
  let segmentsToSend: string[] = [];
  if (args.audience === "individual") {
    const reachable = chosen.filter((p) => !blocked.has(p.email));
    leftOut = chosen.length - reachable.length;
    if (reachable.length === 0) {
      throw new ConvexError(chosen.length === 1 ? "This person unsubscribed from Rehabify emails (or their address bounced)." : "Everyone you chose unsubscribed from Rehabify emails (or their addresses bounced).");
    }
    individuals = await Promise.all(reachable.map((p) => chosenRecipient(ctx, p, byClinic)));
    recipientCount = individuals.length;
  } else if (byClinic) {
    individuals = await clinicRecipients(ctx, blocked);
    recipientCount = individuals.length;
    if (recipientCount === 0) throw new ConvexError("No clinic owner has an email address yet.");
  } else {
    const counts = await segmentCounts(ctx, blocked);
    recipientCount = counts[args.audience];
    if (recipientCount === 0) throw new ConvexError("Nobody in this audience has an email address yet.");
    segmentsToSend = args.audience === "everyone" ? [...MARKETING_SEGMENTS] : [args.audience];
  }

  const campaignId = await ctx.db.insert("marketingCampaigns", {
    ...cleaned,
    audience: args.audience,
    ...(args.audience !== "individual" ? { oneByOne: true } : {}),
    ...(args.scheduled ? { scheduled: true } : {}),
    status: segmentsToSend.length > 0 ? "preparing" : "sending",
    segmentsToSend,
    broadcastIds: [],
    recipientCount,
    sentCount: 0,
    failedCount: 0,
    createdBy: args.createdBy,
    createdByName: args.createdByName,
    createdAt: now,
    updatedAt: now,
  });

  for (const r of individuals) {
    await ctx.db.insert("marketingQueue", {
      campaignId,
      email: r.email,
      ...greetAs(cleaned, r),
      ...(r.clinicName ? { clinicName: r.clinicName } : {}),
      ...(args.audience === "clinics" ? { segment: "clinics" } : {}),
      status: "pending",
      attempts: 0,
    });
  }

  await ctx.scheduler.runAfter(0, processCampaignRef, { campaignId });
  return { campaignId, recipientCount, leftOut };
}

const nameOf = (user: Doc<"users">) => [user.firstName, user.lastName].filter(Boolean).join(" ") || "Admin";

export const adminCreateCampaign = mutation({
  // `emails` is what pages open since before 31 Dec 2026 send; `draftId` is the draft this came from
  args: { ...content, audience, people: v.optional(people), emails: v.optional(v.array(v.string())), draftId: v.optional(v.id("marketingDrafts")) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminCreateCampaign");
    const { audience: to, people: chosen, emails, draftId, ...words } = args;
    const draft = draftId ? await ctx.db.get(draftId) : null;
    if (draftId && !draft) throw new ConvexError("This email was already sent or deleted. Check Sent before sending it again.");
    if (draft?.status === "scheduled") throw new ConvexError("This email is now scheduled. Stop it under Drafts & scheduled first.");
    const result = await startCampaign(ctx, {
      content: words,
      audience: to,
      people: chosen ?? (emails ?? []).map((email) => ({ email })),
      createdBy: admin.user._id,
      createdByName: nameOf(admin.user),
    });
    if (draft) await ctx.db.delete(draft._id);
    return result;
  },
});

// ── Drafts and scheduled emails ───────────────────────────────────────────────

const runScheduledRef = makeFunctionReference<"mutation", { draftId: Id<"marketingDrafts">; sendAt: number }, null>("marketing:internalRunScheduled");
const planArgs = {
  date: v.string(),
  time: v.string(),
  timeZone: v.string(),
  repeat: v.optional(v.union(v.literal("weekly"), v.literal("two_weeks"), v.literal("monthly"))),
  until: v.optional(v.string()),
};
const DRAFTS_PAGE = "/dashboard/admin/emails?tab=drafts";

function contentOfDraft(d: Doc<"marketingDrafts">): Content {
  const { subject, previewText, heading, body, ctaLabel, ctaUrl, imageUrl, imageLinkUrl, greetBy, textSize, headingSize } = d;
  const { titleMode, titleText, signOffMode, signOffClosing, signOffName, signOffRole } = d;
  return {
    subject, previewText, heading, body, ctaLabel, ctaUrl, imageUrl, imageLinkUrl, greetBy, textSize, headingSize,
    titleMode, titleText, signOffMode, signOffClosing, signOffName, signOffRole,
  };
}

async function cancelJob(ctx: MutationCtx, d: Doc<"marketingDrafts">) {
  if (d.jobId) await ctx.scheduler.cancel(d.jobId).catch(() => undefined);
}

/** Drafts (last changed first) and scheduled emails, shared by every admin with this page. Without the message. */
export const adminListDrafts = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "marketing:adminListDrafts");
    const list = (status: "draft" | "scheduled") =>
      ctx.db.query("marketingDrafts").withIndex("by_status_and_updated", (q) => q.eq("status", status)).order("desc").take(60);
    const [scheduled, drafts] = await Promise.all([list("scheduled"), list("draft")]);
    const row = (d: Doc<"marketingDrafts">) => ({
      _id: d._id,
      subject: d.subject,
      heading: d.heading,
      audience: d.audience,
      peopleCount: d.people?.length ?? 0,
      status: d.status,
      plan: d.plan,
      sendAt: d.sendAt,
      sentTimes: d.sentTimes ?? 0,
      lastSentAt: d.lastSentAt,
      lastError: d.lastError,
      updatedByName: d.updatedByName,
      updatedAt: d.updatedAt,
    });
    return {
      scheduled: scheduled.map(row).sort((a, b) => (a.sendAt ?? 0) - (b.sendAt ?? 0)),
      drafts: drafts.map(row),
    };
  },
});

export const adminGetDraft = query({
  args: { draftId: v.id("marketingDrafts") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminGetDraft");
    return await ctx.db.get(args.draftId);
  },
});

/** Saves the composer as it is, finished or not. A scheduled email must be stopped before it's changed. */
export const adminSaveDraft = mutation({
  args: { ...content, audience, people: v.optional(people), draftId: v.optional(v.id("marketingDrafts")) },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminSaveDraft");
    const { audience: to, people: chosen, draftId, ...words } = args;
    const tidy = tidyContent(words);
    if (bodyTooLong(tidy.body)) throw new ConvexError("The message is too long. Shorten it or split it into two emails.");
    const now = Date.now();
    const fields = {
      ...tidy,
      audience: to,
      people: to === "individual" ? cleanPeople(chosen ?? []).slice(0, 200) : undefined,
      updatedByName: nameOf(admin.user),
      updatedAt: now,
    };
    if (draftId) {
      const draft = await ctx.db.get(draftId);
      if (!draft) throw new ConvexError("This draft was sent or deleted.");
      if (draft.status === "scheduled") throw new ConvexError("This email is now scheduled. Stop it under Drafts & scheduled to change it.");
      await ctx.db.patch(draftId, fields);
      return { draftId };
    }
    const id = await ctx.db.insert("marketingDrafts", {
      ...fields,
      status: "draft",
      createdBy: admin.user._id,
      createdByName: nameOf(admin.user),
      createdAt: now,
    });
    return { draftId: id };
  },
});

export const adminDeleteDraft = mutation({
  args: { draftId: v.id("marketingDrafts") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "marketing:adminDeleteDraft");
    const draft = await ctx.db.get(args.draftId);
    if (!draft) return null;
    await cancelJob(ctx, draft);
    await ctx.db.delete(draft._id);
    return null;
  },
});

/** "Use again": a sent email's words and settings as a new draft. The people aren't copied for one-to-one sends. */
export const adminDraftFromCampaign = mutation({
  args: { campaignId: v.id("marketingCampaigns") },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminDraftFromCampaign");
    const campaign = await ctx.db.get(args.campaignId);
    if (!campaign) throw new ConvexError("We couldn't find this email.");
    const now = Date.now();
    const draftId = await ctx.db.insert("marketingDrafts", {
      ...tidyContent(campaign),
      audience: campaign.audience,
      status: "draft",
      createdBy: admin.user._id,
      createdByName: nameOf(admin.user),
      updatedByName: nameOf(admin.user),
      createdAt: now,
      updatedAt: now,
    });
    return { draftId };
  },
});

/** Schedules a draft, or moves a scheduled email to another time. */
export const adminScheduleDraft = mutation({
  args: { draftId: v.id("marketingDrafts"), ...planArgs },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminScheduleDraft");
    const { draftId, ...chosen } = args;
    const plan: SendPlan = { ...chosen, until: chosen.repeat ? chosen.until || undefined : undefined };
    const draft = await ctx.db.get(draftId);
    if (!draft) throw new ConvexError("This draft was sent or deleted.");
    const now = Date.now();
    const problem = planProblem(plan, now);
    if (problem) throw new ConvexError(problem);
    // Everything a send checks that won't change by then, so it doesn't fail when nobody is watching
    checkAudience(cleanContent(contentOfDraft(draft)), draft.audience, draft.people ?? []);

    const sendAt = nextSendAt(plan, now)!;
    await cancelJob(ctx, draft);
    const jobId = await ctx.scheduler.runAt(sendAt, runScheduledRef, { draftId, sendAt });
    await ctx.db.patch(draftId, { status: "scheduled", plan, sendAt, jobId, lastError: undefined, updatedByName: nameOf(admin.user), updatedAt: now });
    return { sendAt };
  },
});

/** Stops a scheduled email: it goes back to drafts, with its time remembered. */
export const adminStopScheduled = mutation({
  args: { draftId: v.id("marketingDrafts") },
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx, "marketing:adminStopScheduled");
    const draft = await ctx.db.get(args.draftId);
    if (!draft) throw new ConvexError("This email already went out. Look under Sent.");
    if (draft.status !== "scheduled") return null;
    await cancelJob(ctx, draft);
    await ctx.db.patch(draft._id, { status: "draft", sendAt: undefined, jobId: undefined, updatedByName: nameOf(admin.user), updatedAt: Date.now() });
    return null;
  },
});

/**
 * A scheduled email's time has come. `sendAt` must still be the one on the record, so a job left
 * over from an earlier schedule does nothing. If it can't go out, admins get a bell and a push:
 * a one-off goes back to drafts, a repeating one waits for its next date.
 */
export const internalRunScheduled = internalMutation({
  args: { draftId: v.id("marketingDrafts"), sendAt: v.number() },
  handler: async (ctx, args) => {
    const draft = await ctx.db.get(args.draftId);
    if (!draft || draft.status !== "scheduled" || draft.sendAt !== args.sendAt || !draft.plan) return null;
    const now = Date.now();

    let error: string | undefined;
    try {
      await startCampaign(ctx, {
        content: contentOfDraft(draft),
        audience: draft.audience,
        people: draft.people ?? [],
        createdBy: draft.createdBy,
        createdByName: draft.updatedByName,
        scheduled: true,
      });
    } catch (e) {
      // startCampaign writes nothing before a ConvexError; anything else must roll back
      if (!(e instanceof ConvexError)) throw e;
      error = String(e.data);
    }

    const next = nextSendAt(draft.plan, Math.max(now, args.sendAt));
    if (error) {
      await notifyAllAdmins(ctx, {
        title: "A scheduled email didn't go out",
        body: `"${draft.subject}" to ${AUDIENCE_LABEL[draft.audience].toLowerCase()}: ${error}`,
        link: DRAFTS_PAGE,
        priority: "high",
      });
    }
    if (next === null) {
      if (error) await ctx.db.patch(draft._id, { status: "draft", sendAt: undefined, jobId: undefined, lastError: error, updatedAt: now });
      else await ctx.db.delete(draft._id);
      return null;
    }
    const jobId = await ctx.scheduler.runAt(next, runScheduledRef, { draftId: draft._id, sendAt: next });
    await ctx.db.patch(draft._id, {
      sendAt: next,
      jobId,
      lastError: error,
      ...(error ? {} : { sentTimes: (draft.sentTimes ?? 0) + 1, lastSentAt: now }),
    });
    return null;
  },
});

// ── Internal (used by actions/marketingSend.ts) ───────────────────────────────

export const internalGetCampaign = internalQuery({
  args: { campaignId: v.id("marketingCampaigns") },
  handler: async (ctx, args) => ctx.db.get(args.campaignId),
});

/**
 * A group campaign's next step while it is "preparing": queue the people of its first segment
 * still to go (up to FILL_CHUNK per run, each person once per campaign), then move on. When the
 * last segment is queued the campaign starts sending with its real count.
 */
export const internalFillQueue = internalMutation({
  args: { campaignId: v.id("marketingCampaigns") },
  handler: async (ctx, args) => {
    const c = await ctx.db.get(args.campaignId);
    if (!c || c.status !== "preparing") return { more: false };
    const seg = c.segmentsToSend[0] as MarketingSegment | undefined;
    if (seg) {
      const queued = new Set<string>();
      for (const status of ["pending", "sent", "failed"] as const) {
        const rows = await ctx.db
          .query("marketingQueue")
          .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", c._id).eq("status", status))
          .collect();
        for (const row of rows) queued.add(row.email);
      }
      const people = (await segmentRecipients(ctx, seg, await blockedEmails(ctx))).filter((p) => !queued.has(p.email));
      for (const p of people.slice(0, FILL_CHUNK)) {
        await ctx.db.insert("marketingQueue", { campaignId: c._id, email: p.email, ...greetAs(c, p), segment: seg, status: "pending", attempts: 0 });
      }
      if (people.length > FILL_CHUNK) return { more: true };
    }

    const rest = c.segmentsToSend.slice(1);
    if (rest.length > 0) {
      await ctx.db.patch(c._id, { segmentsToSend: rest, updatedAt: Date.now() });
      return { more: true };
    }
    const total = (
      await ctx.db
        .query("marketingQueue")
        .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", c._id).eq("status", "pending"))
        .collect()
    ).length;
    await ctx.db.patch(c._id, {
      segmentsToSend: [],
      recipientCount: total,
      status: total > 0 ? "sending" : "failed",
      ...(total === 0 ? { lastError: "Nobody in this audience has an email address." } : {}),
      updatedAt: Date.now(),
    });
    return { more: total > 0 };
  },
});

export const internalCampaignFailed = internalMutation({
  args: { campaignId: v.id("marketingCampaigns"), error: v.string() },
  handler: async (ctx, args) => {
    const c = await ctx.db.get(args.campaignId);
    if (!c) return;
    await ctx.db.patch(c._id, { status: c.sentCount > 0 ? "partial" : "failed", lastError: args.error.slice(0, 300), updatedAt: Date.now() });
  },
});

/** The next one-to-one batch, and how many more can go out today. */
export const internalDirectBatch = internalQuery({
  args: { campaignId: v.id("marketingCampaigns"), limit: v.number() },
  handler: async (ctx, args) => {
    const usage = await ctx.db.query("marketingDailyUsage").withIndex("by_day", (q) => q.eq("day", utcDay())).first();
    const remainingToday = Math.max(0, directDailyLimit() - (usage?.count ?? 0));
    const pending = await ctx.db
      .query("marketingQueue")
      .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", args.campaignId).eq("status", "pending"))
      .take(Math.min(args.limit, remainingToday || 1));
    return { pending, remainingToday };
  },
});

/**
 * What a sending run did. An email SES took counts as delivered straight away (SES has no
 * delivery report here); a later hard bounce takes that back (emailEvents.ts).
 */
export const internalRecordDirect = internalMutation({
  args: {
    campaignId: v.id("marketingCampaigns"),
    sent: v.array(v.object({ id: v.id("marketingQueue"), messageId: v.optional(v.string()) })),
    failed: v.array(v.object({ id: v.id("marketingQueue"), error: v.string(), final: v.boolean() })),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    let finalFailures = 0;
    let delivered = 0;
    for (const s of args.sent) {
      const row = await ctx.db.get(s.id);
      if (!row) continue;
      await ctx.db.patch(s.id, { status: "sent", sentAt: now });
      const already = await ctx.db
        .query("marketingEvents")
        .withIndex("by_campaign_email_type", (q) => q.eq("campaignId", args.campaignId).eq("email", row.email).eq("type", "delivered"))
        .first();
      if (!already) {
        await ctx.db.insert("marketingEvents", {
          campaignId: args.campaignId,
          email: row.email,
          type: "delivered",
          at: now,
          eventId: `ses-sent:${s.messageId ?? s.id}`,
        });
        delivered++;
      }
    }
    for (const f of args.failed) {
      const row = await ctx.db.get(f.id);
      if (!row) continue;
      await ctx.db.patch(f.id, { status: f.final ? "failed" : "pending", attempts: row.attempts + 1, lastError: f.error.slice(0, 200) });
      if (f.final) finalFailures++;
    }
    if (args.sent.length > 0) {
      const day = utcDay(now);
      const usage = await ctx.db.query("marketingDailyUsage").withIndex("by_day", (q) => q.eq("day", day)).first();
      if (usage) await ctx.db.patch(usage._id, { count: usage.count + args.sent.length });
      else await ctx.db.insert("marketingDailyUsage", { day, count: args.sent.length });
    }

    const c = await ctx.db.get(args.campaignId);
    if (!c) return { pendingLeft: 0 };
    const pendingLeft = (
      await ctx.db
        .query("marketingQueue")
        .withIndex("by_campaign_and_status", (q) => q.eq("campaignId", args.campaignId).eq("status", "pending"))
        .collect()
    ).length;
    const sentCount = c.sentCount + args.sent.length;
    const failedCount = c.failedCount + finalFailures;
    await ctx.db.patch(c._id, {
      sentCount,
      failedCount,
      ...(delivered ? { deliveredCount: (c.deliveredCount ?? 0) + delivered } : {}),
      status: pendingLeft > 0 ? "sending" : failedCount === 0 ? "sent" : sentCount > 0 ? "partial" : "failed",
      sentAt: pendingLeft === 0 ? now : c.sentAt,
      lastError: args.failed[0]?.error ?? c.lastError,
      updatedAt: now,
    });
    return { pendingLeft };
  },
});
