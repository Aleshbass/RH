/**
 * Admin invoices to patients and families for Rehabify Care sessions (owner, 21 Dec 2026: "admin
 * should also be able to generate invoices ... really smart").
 *
 *   - invoiceSetup: everything the form needs, pre-filled (their physio, the right service for
 *     where they are in care, list prices with the travel fee for their area, a due date)
 *   - createInvoice / sendInvoice: an RH-INV invoice, sent by email and WhatsApp (Joy) with a
 *     private link /invoice/<token> to view, print and pay
 *   - Paid online (Paystack, references PINV_<invoiceId>_<ms>) or by a transfer, cash or POS an
 *     admin records. Paid in full, every line becomes Paid sessions (prepaidCare) with the physio,
 *     who books them with no payment step; a part payment is kept until the rest comes in
 *   - Reminders (cron): 2 days before it's due, on the day, then 3 and 7 days late
 *
 * Money rules: lib/invoices/invoiceMath.ts (tested in scripts/invoice-math.test.ts).
 */
import { makeFunctionReference } from "convex/server";
import { ConvexError, v } from "convex/values";
import { action, internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireAdmin } from "./helpers/partnerAccess";
import { insertNotification } from "./helpers/pushNotify";
import { appLink, publicAppUrl } from "./helpers/appUrl";
import { patientFacts, personName, reachableEmail } from "./helpers/patientFacts";
import { adminPatientPrivacy } from "./helpers/clinicPatientPrivacy";
import { hasPriorAssessment, loadTariffs, zoneForArea } from "./helpers/rehabifyPricing";
import { allocateRehabifyId } from "./helpers/rehabifyIds";
import { issueReceipt } from "./helpers/receipts";
import { getOpsSetting, setOpsSetting } from "./helpers/opsSettings";
import { verifyPaystackSignature } from "./helpers/paystackSignature";
import { heldBookingSplit, initializeWithRouting } from "./helpers/paystackRouting";
import { currentPaystackMode } from "./helpers/paystackMode";
import { randomToken, sha256Hex } from "./helpers/exerciseCrypto";
import { normalizePhone } from "./helpers/partnerShared";
import { paystackRequest } from "./clinicBilling";
import { queueJoyCareMessage } from "./carePlans";
import { ownPatientPhysiosOf, readyToBook, rehabifyPhysiosOf } from "./adminPatients";
import { BOOKABLE_SERVICE_IDS, getService, isBookableServiceId, quoteService, type BookableServiceId } from "../lib/rehabify-services";
import {
  belowPayoutLines,
  invoiceTotals,
  lineAmountsAfterDiscount,
  lineProblems,
  nairaText,
  nextReminder,
  shownStatus,
  statusAfterPayment,
  type ReminderStage,
} from "../lib/invoices/invoiceMath";

const DAY = 24 * 60 * 60 * 1000;
const BANK_KEY = "rehabify_bank_account";
// The invoice id is checked with normalizeId, so anything up to the next underscore is fine here
const REFERENCE = /^PINV_([^_]+)_(\d{12,})$/;
const TOKEN = /^[A-Za-z0-9]{40,64}$/;
const MAX_CHECKOUT_REFS = 20;

const sendEmail = makeFunctionReference<
  "action",
  { to: string; subject: string; greetingName?: string; heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string; footnote?: string }
>("actions/emails/sendPatientCareEmail:sendPatientCareEmail");

const payMethod = v.union(v.literal("bank_transfer"), v.literal("cash"), v.literal("pos"));
const lineArg = v.object({ serviceId: v.string(), sessions: v.number(), unitKobo: v.number() });

type BankDetails = { bankName: string; accountName: string; accountNumber: string };
type Invoice = Doc<"patientInvoices">;

const clean = (value: string | undefined, max: number) => {
  const text = (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
  return text || undefined;
};
const invoiceLink = (token: string) => `${publicAppUrl()}/invoice/${token}`;
const dayText = (t: number) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", year: "numeric" }).format(t);

/** A YYYY-MM-DD date in Lagos, as noon that day. */
function parseLagosDay(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ConvexError("Choose a date.");
  const t = Date.parse(`${day}T12:00:00+01:00`);
  if (!Number.isFinite(t)) throw new ConvexError("Choose a date.");
  return t;
}

async function loadBank(ctx: QueryCtx): Promise<BankDetails | null> {
  const bank = await getOpsSetting<BankDetails | null>(ctx, BANK_KEY, null);
  return bank && bank.accountNumber ? bank : null;
}

/** The patient's travel zone (for home-visit prices), from the area on their record. */
async function patientZone(ctx: QueryCtx, patient: Doc<"users">) {
  const facts = await patientFacts(ctx, patient);
  if (!facts.area) return { facts, zone: null };
  const zones = (await ctx.db.query("travelZones").collect()).filter((z) => z.active);
  const zone =
    zoneForArea(zones, facts.city ?? facts.state ?? "", facts.area) ?? (facts.state ? zoneForArea(zones, facts.state, facts.area) : null);
  return { facts, zone };
}

/** List price and the physio's payout per session, with the travel fee for their area on home visits. */
function priceFor(serviceId: BookableServiceId, tariffs: Awaited<ReturnType<typeof loadTariffs>>["tariffs"], zone: Doc<"travelZones"> | null) {
  const service = getService(serviceId)!;
  const tariff = tariffs[serviceId];
  if (service.mode === "home" && zone) {
    const quote = quoteService({ serviceId, tariffs, zone });
    return { listKobo: quote.chargeKobo, payoutKobo: quote.physioEarningsKobo, travelIncluded: quote.travelSurchargeKobo > 0 };
  }
  return { listKobo: tariff.priceKobo, payoutKobo: tariff.payoutKobo, travelIncluded: false };
}

async function loadPatientForBilling(ctx: QueryCtx, patientId: Id<"users">) {
  const patient = await ctx.db.get(patientId);
  if (!patient || patient.role !== "patient" || patient.deletedAt) throw new ConvexError("Patient not found.");
  // A clinic's private patient isn't Rehabify's to bill
  if ((await adminPatientPrivacy(ctx).of(patient)).view !== "open") {
    throw new ConvexError("This patient belongs to a clinic that keeps its patients private. The clinic bills them itself.");
  }
  return patient;
}

// ─────────────────────────────────────────────────────────────────────────────
// Admin: the form, the lists
// ─────────────────────────────────────────────────────────────────────────────

/** What the New invoice form needs, pre-filled for this patient. */
export const invoiceSetup = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "patientInvoices:invoiceSetup");
    const patient = await ctx.db.get(args.patientId);
    if (!patient || patient.role !== "patient") return null;
    if ((await adminPatientPrivacy(ctx).of(patient)).view !== "open") return { allowed: false as const };

    const { facts, zone } = await patientZone(ctx, patient);
    const { tariffs } = await loadTariffs(ctx);
    const services = BOOKABLE_SERVICE_IDS.filter((id) => tariffs[id].active).map((id) => {
      const service = getService(id)!;
      return { id, name: service.name, mode: service.mode, kind: service.kind, ...priceFor(id, tariffs, zone) };
    });

    // Where they are in care decides the first line: an assessment until they've had one, then treatment
    const mode = facts.format === "online" ? "virtual" : facts.format === "home_visit" ? "home" : zone ? "home" : "virtual";
    const credits = await ctx.db.query("prepaidCare").withIndex("by_patient", (q) => q.eq("patientId", patient._id)).take(50);
    const assessed =
      (await hasPriorAssessment(ctx, patient._id)) ||
      credits.some((c) => c.status === "active" && getService(c.serviceId)?.kind === "assessment");
    const suggestedService = services.find((s) => s.mode === mode && s.kind === (assessed ? "treatment" : "assessment")) ?? services[0];

    const physios = await rehabifyPhysiosOf(ctx, patient._id);
    const open = await ctx.db.query("patientInvoices").withIndex("by_patient", (q) => q.eq("patientId", patient._id)).order("desc").take(20);
    const unpaid = open.filter((i) => i.status === "sent" || i.status === "part_paid" || i.status === "draft");
    const phone = normalizePhone(patient.phoneNumber);
    const email = reachableEmail(patient.email);

    return {
      allowed: true as const,
      patientName: facts.name,
      email,
      phone,
      area: facts.area,
      zoneName: zone?.name ?? null,
      // Home-visit prices include travel only when we know their area
      needsArea: mode === "home" && !zone,
      physios,
      // Physios who added them as their own patient: Rehabify doesn't bill those (Make Rehabify Care)
      ownLinks: await ownPatientPhysiosOf(ctx, patient._id),
      services,
      suggested: {
        physioId: physios[0]?.physioId ?? null,
        serviceId: suggestedService?.id ?? null,
        reason: assessed ? "They've been assessed, so a treatment session" : "Not assessed yet, so an assessment first",
      },
      unpaid: unpaid.map((i) => ({ id: i._id, number: i.invoiceNumber, totalKobo: i.totalKobo, paidKobo: i.paidKobo, status: shownStatus(i, Date.now()) })),
      bankReady: Boolean(await loadBank(ctx)),
      canDeliver: Boolean(email || phone),
    };
  },
});

function rowOf(invoice: Invoice, now: number) {
  return {
    id: invoice._id,
    number: invoice.invoiceNumber,
    status: shownStatus(invoice, now),
    totalKobo: invoice.totalKobo,
    paidKobo: invoice.paidKobo,
    balanceKobo: Math.max(0, invoice.totalKobo - invoice.paidKobo),
    overpaidKobo: Math.max(0, invoice.paidKobo - invoice.totalKobo),
    dueAt: invoice.dueAt,
    createdAt: invoice.createdAt,
    sentAt: invoice.sentAt ?? null,
    paidAt: invoice.paidAt ?? null,
    lines: invoice.lines.map((l) => ({ description: l.description, sessions: l.sessions, unitKobo: l.unitKobo })),
    discountKobo: invoice.discountKobo,
    payments: invoice.payments.map((p) => ({ amountKobo: p.amountKobo, method: p.method, paidAt: p.paidAt, reference: p.reference ?? null })),
    remindersSent: invoice.remindersSent.length,
    voidReason: invoice.voidReason ?? null,
    // Money that came in after it was cancelled must be refunded by hand
    paidAfterVoid: invoice.status === "void" && invoice.paidKobo > 0,
  };
}

/** A patient's invoices, newest first (their record). */
export const forPatient = query({
  args: { patientId: v.id("users") },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "patientInvoices:forPatient");
    const now = Date.now();
    const invoices = await ctx.db.query("patientInvoices").withIndex("by_patient", (q) => q.eq("patientId", args.patientId)).order("desc").take(50);
    return Promise.all(
      invoices.map(async (i) => ({ ...rowOf(i, now), physioName: personName(await ctx.db.get(i.physiotherapistId), "Physiotherapist") }))
    );
  },
});

/** Admin › Finance › Patient invoices: newest first with totals. Finance shows IDs, not names. */
export const listInvoices = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "patientInvoices:listInvoices");
    const now = Date.now();
    const invoices = await ctx.db.query("patientInvoices").withIndex("by_created").order("desc").take(400);
    const rows = await Promise.all(
      invoices.map(async (i) => {
        const patient = await ctx.db.get(i.patientId);
        const physio = await ctx.db.get(i.physiotherapistId);
        return { ...rowOf(i, now), patientId: i.patientId, patientRef: patient?.patientNumber ?? null, physioRef: physio?.staffNumber ?? null };
      })
    );
    const open = rows.filter((r) => r.status === "sent" || r.status === "part_paid" || r.status === "overdue");
    const since = now - 30 * DAY;
    return {
      rows,
      capped: invoices.length === 400,
      outstandingKobo: open.reduce((s, r) => s + r.balanceKobo, 0),
      overdueKobo: open.filter((r) => r.status === "overdue").reduce((s, r) => s + r.balanceKobo, 0),
      overdueCount: open.filter((r) => r.status === "overdue").length,
      collected30dKobo: invoices.flatMap((i) => i.payments).filter((p) => p.paidAt >= since).reduce((s, p) => s + p.amountKobo, 0),
      drafts: rows.filter((r) => r.status === "draft").length,
      bank: await loadBank(ctx),
    };
  },
});

/** Rehabify's account for transfers, shown on every invoice. */
export const saveBankDetails = mutation({
  args: { bankName: v.string(), accountName: v.string(), accountNumber: v.string() },
  handler: async (ctx, args) => {
    const { user } = await requireAdmin(ctx, "patientInvoices:saveBankDetails");
    const accountNumber = args.accountNumber.replace(/\D/g, "");
    if (!/^\d{10}$/.test(accountNumber)) throw new ConvexError("A Nigerian account number has 10 digits.");
    const bankName = clean(args.bankName, 60);
    const accountName = clean(args.accountName, 80);
    if (!bankName || !accountName) throw new ConvexError("Enter the bank and the account name.");
    await setOpsSetting(ctx, BANK_KEY, { bankName, accountName, accountNumber }, user._id);
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Admin: create, send, record a payment, cancel
// ─────────────────────────────────────────────────────────────────────────────

const createRef = makeFunctionReference<
  "mutation",
  {
    patientId: Id<"users">;
    physiotherapistId: Id<"users">;
    lines: { serviceId: string; sessions: number; unitKobo: number }[];
    discountKobo: number;
    dueOn: string;
    noteToPatient?: string;
    internalNote?: string;
    send: boolean;
    tokenHash: string;
    link: string;
  },
  { invoiceId: Id<"patientInvoices">; invoiceNumber: string; sentBy: string[]; lossLines: number[] }
>("patientInvoices:createInvoiceRecord");

const linkRef = makeFunctionReference<
  "mutation",
  { invoiceId: Id<"patientInvoices">; tokenHash: string; link: string; send: boolean },
  { sentBy: string[]; invoiceNumber: string }
>("patientInvoices:addInvoiceLink");

/**
 * Make an invoice (a draft, or sent straight away). The private link's token is made here, in an
 * action, where randomness is real; only its hash is stored.
 */
export const createInvoice = action({
  args: {
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    lines: v.array(lineArg),
    discountKobo: v.optional(v.number()),
    dueOn: v.string(),
    noteToPatient: v.optional(v.string()),
    internalNote: v.optional(v.string()),
    send: v.boolean(),
  },
  handler: async (ctx, args): Promise<{ invoiceId: Id<"patientInvoices">; invoiceNumber: string; link: string; sentBy: string[]; lossLines: number[] }> => {
    const token = randomToken(48);
    const link = invoiceLink(token);
    const result = await ctx.runMutation(createRef, { ...args, discountKobo: args.discountKobo ?? 0, tokenHash: await sha256Hex(token), link });
    return { ...result, link };
  },
});

/** Send (or send again) an invoice, or just get a new link to share. Earlier links keep working. */
export const sendInvoice = action({
  args: { invoiceId: v.id("patientInvoices"), send: v.boolean() },
  handler: async (ctx, args): Promise<{ link: string; sentBy: string[]; invoiceNumber: string }> => {
    const token = randomToken(48);
    const link = invoiceLink(token);
    const result = await ctx.runMutation(linkRef, { invoiceId: args.invoiceId, tokenHash: await sha256Hex(token), link, send: args.send });
    return { ...result, link };
  },
});

export const createInvoiceRecord = internalMutation({
  args: {
    patientId: v.id("users"),
    physiotherapistId: v.id("users"),
    lines: v.array(lineArg),
    discountKobo: v.number(),
    dueOn: v.string(),
    noteToPatient: v.optional(v.string()),
    internalNote: v.optional(v.string()),
    send: v.boolean(),
    tokenHash: v.string(),
    link: v.string(),
  },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "patientInvoices:createInvoice");
    const patient = await loadPatientForBilling(ctx, args.patientId);
    const physio = await ctx.db.get(args.physiotherapistId);
    if (!physio || physio.role !== "physiotherapist" || physio.deletedAt) throw new ConvexError("Physiotherapist not found.");
    if (!(await rehabifyPhysiosOf(ctx, patient._id)).some((p) => p.physioId === physio._id)) {
      throw new ConvexError(
        `${personName(physio, "This physio")} isn't their Rehabify Care physio. Pair them, or if the physio added them as their own patient, use "Make Rehabify Care" in Their physio.`
      );
    }

    // Prices are checked here, never trusted from the screen: the list price and payout come from the tariffs
    const { tariffs } = await loadTariffs(ctx);
    const { zone } = await patientZone(ctx, patient);
    const problems = lineProblems(args.lines);
    if (problems.length) throw new ConvexError(problems[0]);
    const lines = args.lines.map((line) => {
      if (!isBookableServiceId(line.serviceId) || !tariffs[line.serviceId]?.active) throw new ConvexError("Choose a Rehabify service for every line.");
      const service = getService(line.serviceId)!;
      const price = priceFor(line.serviceId, tariffs, zone);
      return {
        serviceId: line.serviceId,
        description: `${service.name}${service.mode === "home" && zone ? ` (${zone.name})` : ""}`,
        sessions: line.sessions,
        unitKobo: Math.round(line.unitKobo),
        listUnitKobo: price.listKobo,
        payoutKobo: price.payoutKobo,
        travelZoneId: service.mode === "home" && zone ? zone._id : undefined,
      };
    });
    const totals = invoiceTotals(lines, args.discountKobo);
    if (totals.totalKobo < 100) throw new ConvexError("The invoice total must be more than ₦0.");

    const now = Date.now();
    const dueAt = parseLagosDay(args.dueOn);
    if (dueAt < now - DAY || dueAt > now + 90 * DAY) throw new ConvexError("The due date must be between today and 90 days from now.");

    const invoiceNumber = await allocateRehabifyId(ctx, "invoice");
    const invoiceId = await ctx.db.insert("patientInvoices", {
      invoiceNumber,
      patientId: patient._id,
      physiotherapistId: physio._id,
      lines,
      ...totals,
      paidKobo: 0,
      status: "draft",
      dueAt,
      noteToPatient: clean(args.noteToPatient, 500),
      internalNote: clean(args.internalNote, 500),
      payments: [],
      remindersSent: [],
      createdBy: admin._id,
      createdAt: now,
      updatedAt: now,
    });
    await ctx.db.insert("patientInvoiceLinks", { invoiceId, tokenHash: args.tokenHash, createdAt: now });
    const sentBy = args.send ? await deliver(ctx, (await ctx.db.get(invoiceId))!, args.link, "new") : [];
    if (args.send) await ctx.db.patch(invoiceId, { status: "sent", sentAt: now, updatedAt: now });
    return { invoiceId, invoiceNumber, sentBy, lossLines: belowPayoutLines(lines, totals.discountKobo) };
  },
});

export const addInvoiceLink = internalMutation({
  args: { invoiceId: v.id("patientInvoices"), tokenHash: v.string(), link: v.string(), send: v.boolean() },
  handler: async (ctx, args) => {
    await requireAdmin(ctx, "patientInvoices:sendInvoice");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) throw new ConvexError("Invoice not found.");
    if (invoice.status === "void") throw new ConvexError("This invoice was cancelled.");
    if (args.send && invoice.status === "paid") throw new ConvexError("This invoice is paid. There's nothing to send.");
    const now = Date.now();
    await ctx.db.insert("patientInvoiceLinks", { invoiceId: invoice._id, tokenHash: args.tokenHash, createdAt: now });
    let sentBy: string[] = [];
    if (args.send) {
      sentBy = await deliver(ctx, invoice, args.link, invoice.sentAt ? "again" : "new");
      await ctx.db.patch(invoice._id, { status: invoice.status === "draft" ? "sent" : invoice.status, sentAt: invoice.sentAt ?? now, updatedAt: now });
    }
    return { sentBy, invoiceNumber: invoice.invoiceNumber };
  },
});

/** A transfer, cash or POS payment the team received. Paid in full, the sessions are made. */
export const recordInvoicePayment = mutation({
  args: { invoiceId: v.id("patientInvoices"), amountNaira: v.number(), method: payMethod, paidOn: v.string(), reference: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "patientInvoices:recordInvoicePayment");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) throw new ConvexError("Invoice not found.");
    if (invoice.status === "void") throw new ConvexError("This invoice was cancelled. Make a new one.");
    if (invoice.status === "draft") throw new ConvexError("Send the invoice first, or record this under Paid sessions.");
    const amountKobo = Math.round(args.amountNaira * 100);
    if (!Number.isFinite(amountKobo) || amountKobo < 100) throw new ConvexError("Enter the amount they paid.");
    const balance = invoice.totalKobo - invoice.paidKobo;
    if (balance <= 0) throw new ConvexError("This invoice is already paid.");
    if (amountKobo > balance) throw new ConvexError(`That's more than the ${nairaText(balance)} still owed. Check the amount.`);
    const paidAt = parseLagosDay(args.paidOn);
    if (paidAt > Date.now() + DAY || paidAt < Date.now() - 366 * DAY) throw new ConvexError("The payment date must be within the last year.");
    return await applyPayment(ctx, invoice, {
      amountKobo,
      method: args.method,
      reference: clean(args.reference, 120),
      paidAt,
      recordedBy: admin._id,
      byName: "Rehabify",
    });
  },
});

/** Cancel an invoice nobody has paid. Its links stop working. */
export const voidInvoice = mutation({
  args: { invoiceId: v.id("patientInvoices"), reason: v.string() },
  handler: async (ctx, args) => {
    const { user: admin } = await requireAdmin(ctx, "patientInvoices:voidInvoice");
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || invoice.status === "void") throw new ConvexError("This invoice is already cancelled.");
    if (invoice.paidKobo > 0) throw new ConvexError("Part of this invoice is paid, so it can't be cancelled. Refund the payment first.");
    const reason = clean(args.reason, 300);
    if (!reason || reason.length < 3) throw new ConvexError("Say why it's cancelled.");
    const now = Date.now();
    await ctx.db.patch(invoice._id, { status: "void", voidedAt: now, voidReason: reason, voidedBy: admin._id, updatedAt: now });
    for (const link of await ctx.db.query("patientInvoiceLinks").withIndex("by_invoice", (q) => q.eq("invoiceId", invoice._id)).take(100)) {
      await ctx.db.delete(link._id);
    }
    return { ok: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Sending: email, WhatsApp (Joy) and the app
// ─────────────────────────────────────────────────────────────────────────────

type DeliveryKind = "new" | "again" | ReminderStage;

function messageFor(invoice: Invoice, kind: DeliveryKind, physioName: string) {
  const balance = Math.max(0, invoice.totalKobo - invoice.paidKobo);
  const amount = nairaText(balance);
  const due = dayText(invoice.dueAt);
  const what = invoice.lines.map((l) => `${l.description} × ${l.sessions}`).join(", ");
  switch (kind) {
    case "due_soon":
      return { subject: `Reminder: ${invoice.invoiceNumber} is due on ${due}`, heading: "Your invoice is due soon", lead: `A friendly reminder that ${amount} for your sessions with ${physioName} is due on ${due}.` };
    case "due_today":
      return { subject: `${invoice.invoiceNumber} is due today`, heading: "Your invoice is due today", lead: `${amount} for your sessions with ${physioName} is due today.` };
    case "late_3":
    case "late_7":
      return {
        subject: `${invoice.invoiceNumber} is overdue`,
        heading: "Your invoice is overdue",
        lead: `${amount} for your sessions with ${physioName} was due on ${due}. Once it's paid, ${physioName} can book your sessions.`,
      };
    default:
      return {
        subject: `Invoice ${invoice.invoiceNumber} from Rehabify: ${amount}`,
        heading: "Your invoice from Rehabify",
        lead: `Here's your invoice for ${what} with ${physioName}: ${amount}, due on ${due}.`,
      };
  }
}

/** Sends the invoice or a reminder by email and WhatsApp, and in the app. Returns how it went out. */
async function deliver(ctx: MutationCtx, invoice: Invoice, link: string, kind: DeliveryKind): Promise<string[]> {
  const patient = await ctx.db.get(invoice.patientId);
  if (!patient) return [];
  const physioName = personName(await ctx.db.get(invoice.physiotherapistId), "your physiotherapist");
  const { subject, heading, lead } = messageFor(invoice, kind, physioName);
  const now = Date.now();
  const sentBy: string[] = [];

  const email = reachableEmail(patient.email);
  if (email) {
    await ctx.scheduler.runAfter(0, sendEmail, {
      to: email,
      subject,
      greetingName: patient.firstName,
      heading,
      paragraphs: [
        lead,
        ...(invoice.noteToPatient && (kind === "new" || kind === "again") ? [invoice.noteToPatient] : []),
        "Open it to pay online by card, transfer or USSD, or to see our bank details. You can also print it or save it as a PDF.",
      ],
      buttonLabel: "View and pay",
      buttonUrl: link,
    });
    sentBy.push("email");
  }

  const phone = normalizePhone(patient.phoneNumber);
  if (phone) {
    const text = `${lead}\n\nView and pay: ${link}`;
    await queueJoyCareMessage(ctx, { eventId: `pinv:${invoice._id}:${kind}:${now}`, phone, text, kind: "invoice" }, now);
    sentBy.push("WhatsApp");
  }

  await insertNotification(ctx, {
    userId: patient._id,
    type: kind === "new" || kind === "again" ? "invoice_created" : "invoice_payment_reminder",
    priority: kind === "new" || kind === "again" ? "medium" : "high",
    status: "pending",
    payload: { title: heading, body: lead, link, data: { actionUrl: link } },
    createdAt: now,
  });
  return sentBy;
}

const dueRemindersRef = makeFunctionReference<"query", { now: number }, { invoiceId: Id<"patientInvoices">; stage: ReminderStage }[]>(
  "patientInvoices:dueReminders"
);
const sendReminderRef = makeFunctionReference<
  "mutation",
  { invoiceId: Id<"patientInvoices">; stage: ReminderStage; tokenHash: string; link: string },
  { sent: boolean }
>("patientInvoices:sendReminder");

/** Unpaid invoices whose next reminder is due (lib/invoices/invoiceMath.ts nextReminder). */
export const dueReminders = internalQuery({
  args: { now: v.number() },
  handler: async (ctx, { now }) => {
    const due: { invoiceId: Id<"patientInvoices">; stage: ReminderStage }[] = [];
    for (const status of ["sent", "part_paid"] as const) {
      // Reminders start 2 days before the due date
      const invoices = await ctx.db
        .query("patientInvoices")
        .withIndex("by_status_due", (q) => q.eq("status", status).lte("dueAt", now + 3 * DAY))
        .take(200);
      for (const invoice of invoices) {
        const stage = nextReminder(invoice, now);
        if (stage) due.push({ invoiceId: invoice._id, stage });
      }
    }
    return due;
  },
});

/** Daily (crons.ts): each due reminder goes out with a fresh private link, made here where randomness is real. */
export const runInvoiceReminders = internalAction({
  args: {},
  handler: async (ctx): Promise<{ sent: number }> => {
    const due = await ctx.runQuery(dueRemindersRef, { now: Date.now() });
    let sent = 0;
    for (const item of due) {
      const token = randomToken(48);
      const result = await ctx.runMutation(sendReminderRef, { ...item, tokenHash: await sha256Hex(token), link: invoiceLink(token) });
      if (result.sent) sent++;
    }
    return { sent };
  },
});

export const sendReminder = internalMutation({
  args: {
    invoiceId: v.id("patientInvoices"),
    stage: v.union(v.literal("due_soon"), v.literal("due_today"), v.literal("late_3"), v.literal("late_7")),
    tokenHash: v.string(),
    link: v.string(),
  },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    const now = Date.now();
    // Checked again: it may have been paid, or reminded, since the list was made
    if (!invoice || nextReminder(invoice, now) !== args.stage) return { sent: false };
    await ctx.db.insert("patientInvoiceLinks", { invoiceId: invoice._id, tokenHash: args.tokenHash, createdAt: now });
    await deliver(ctx, invoice, args.link, args.stage);
    await ctx.db.patch(invoice._id, { remindersSent: [...invoice.remindersSent, args.stage], lastReminderAt: now, updatedAt: now });
    return { sent: true };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Payments and turning them into sessions
// ─────────────────────────────────────────────────────────────────────────────

type IncomingPayment = {
  amountKobo: number;
  method: "paystack" | "bank_transfer" | "cash" | "pos";
  reference?: string;
  paidAt: number;
  recordedBy?: Id<"users">;
  paystackMode?: "test" | "live";
  byName?: string;
};

/** Adds a payment (once per reference), sends its receipt and, once paid in full, makes the sessions. */
async function applyPayment(ctx: MutationCtx, invoice: Invoice, payment: IncomingPayment) {
  // A Paystack reference is unique, so the webhook, the return page and reconciliation can all
  // confirm the same payment safely. A typed reference (e.g. the sender's name) can repeat.
  if (payment.method === "paystack" && payment.reference && invoice.payments.some((p) => p.reference === payment.reference)) {
    return { ok: true, duplicate: true, status: invoice.status, sessionsMade: 0, addedAreas: [] as string[], warnings: [] as string[] };
  }
  const now = Date.now();
  const paidKobo = invoice.paidKobo + payment.amountKobo;
  const payments = [
    ...invoice.payments,
    {
      amountKobo: payment.amountKobo,
      method: payment.method,
      reference: payment.reference,
      paidAt: payment.paidAt,
      recordedBy: payment.recordedBy,
      paystackMode: payment.paystackMode,
    },
  ];
  // Money after a cancellation is kept on the record (and shown) so the team can refund it
  const status = invoice.status === "void" ? "void" : statusAfterPayment(invoice.totalKobo, paidKobo);
  await ctx.db.patch(invoice._id, { paidKobo, payments, status, updatedAt: now, ...(status === "paid" && !invoice.paidAt ? { paidAt: now } : {}) });

  const patient = await ctx.db.get(invoice.patientId);
  await issueReceipt(ctx, {
    kind: "payment",
    payerUserId: invoice.patientId,
    email: reachableEmail(patient?.email) ?? undefined,
    name: personName(patient, "Patient"),
    relatedType: "patient_invoice",
    relatedId: invoice._id,
    relationship: "rehabify_care",
    description: `Payment towards invoice ${invoice.invoiceNumber}`,
    lines: [{ label: `${invoice.invoiceNumber}${status === "paid" ? " (paid in full)" : ""}`, amountKobo: payment.amountKobo }],
    reference: payment.reference,
    dedupeKey: payment.method === "paystack" ? `pinv:${invoice._id}:${payment.reference}` : `pinv:${invoice._id}:manual:${payments.length}`,
    paidAt: payment.paidAt,
    ...(payment.method === "paystack" ? {} : { paidOutside: { by: payment.byName ?? "Rehabify", method: payment.method } }),
    alertAdmins: payment.method === "paystack",
  });

  if (status !== "paid" || invoice.creditIds?.length) {
    return { ok: true, duplicate: false, status, sessionsMade: 0, addedAreas: [] as string[], warnings: [] as string[] };
  }
  return { ok: true, duplicate: false, status, ...(await makeSessions(ctx, (await ctx.db.get(invoice._id))!)) };
}

/** Paid in full: each line becomes Paid sessions with the physio (as Patient record › Paid sessions). */
async function makeSessions(ctx: MutationCtx, invoice: Invoice) {
  const patient = (await ctx.db.get(invoice.patientId))!;
  const physio = await ctx.db.get(invoice.physiotherapistId);
  if (!physio) return { sessionsMade: 0, addedAreas: [], warnings: ["The physio's account is gone. Pair the patient with another physio and record the sessions under Paid sessions."] };
  const amounts = lineAmountsAfterDiscount(invoice.lines, invoice.discountKobo);
  const last = invoice.payments[invoice.payments.length - 1];
  const method = invoice.payments.some((p) => p.method === "paystack") ? "paystack" : (last?.method ?? "bank_transfer");
  const now = Date.now();
  const creditIds: Id<"prepaidCare">[] = [];
  const addedAreas: string[] = [];
  const warnings: string[] = [];
  for (const [i, line] of invoice.lines.entries()) {
    const ready = await readyToBook(ctx, physio, patient, line.serviceId);
    if (ready.addedArea) addedAreas.push(ready.addedArea);
    if (ready.warning && !warnings.includes(ready.warning)) warnings.push(ready.warning);
    creditIds.push(
      await ctx.db.insert("prepaidCare", {
        patientId: invoice.patientId,
        physiotherapistId: physio._id,
        serviceId: line.serviceId,
        sessionsPaid: line.sessions,
        amountPaidKobo: amounts[i],
        method,
        paidAt: invoice.paidAt ?? now,
        reference: invoice.invoiceNumber,
        note: `Invoice ${invoice.invoiceNumber}`,
        invoiceId: invoice._id,
        status: "active",
        recordedBy: invoice.createdBy,
        createdAt: now,
        updatedAt: now,
      })
    );
  }
  await ctx.db.patch(invoice._id, { creditIds, updatedAt: now });

  // The physio books them: no payment step, their usual payout after each
  const patientName = personName(patient, "Your patient");
  const what = invoice.lines.map((l) => `${l.sessions} × ${getService(l.serviceId)?.shortName ?? l.description}`).join(", ");
  const link = `/dashboard/physiotherapist/patients/${patient._id}`;
  await insertNotification(ctx, {
    userId: physio._id,
    type: "referral_assigned",
    priority: "high",
    status: "pending",
    payload: {
      title: "Prepaid sessions to book",
      body: `${patientName} has paid for ${what}. Book them from their record: they're confirmed straight away, with no payment step.`,
      link,
      data: { entityType: "patient", entityId: patient._id, actionUrl: link },
    },
    createdAt: now,
  });
  const physioEmail = reachableEmail(physio.email);
  if (physioEmail) {
    await ctx.scheduler.runAfter(0, sendEmail, {
      to: physioEmail,
      subject: `Prepaid sessions to book: ${patientName}`,
      greetingName: physio.firstName,
      heading: "Prepaid sessions to book",
      paragraphs: [
        // Nothing about how much or how they paid: billing stays with the care team (owner, 21 Dec 2026)
        `${patientName} has paid for ${what} with you.`,
        "Book each one from their record. They're confirmed straight away, with no payment step, and you're paid your usual payout once each session is done.",
      ],
      buttonLabel: "Open their record",
      buttonUrl: appLink(link),
    });
  }
  return { sessionsMade: invoice.lines.reduce((s, l) => s + l.sessions, 0), addedAreas, warnings };
}

// ─────────────────────────────────────────────────────────────────────────────
// The patient's page (/invoice/<token>) and paying online
// ─────────────────────────────────────────────────────────────────────────────

async function invoiceByToken(ctx: QueryCtx, token: string): Promise<Invoice | null> {
  if (!TOKEN.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const link = await ctx.db.query("patientInvoiceLinks").withIndex("by_token_hash", (q) => q.eq("tokenHash", tokenHash)).first();
  if (!link) return null;
  return await ctx.db.get(link.invoiceId);
}

/** What the patient sees on their invoice page. Nothing about their health beyond the service names. */
export const publicInvoice = query({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const invoice = await invoiceByToken(ctx, args.token);
    if (!invoice || invoice.status === "draft") return null;
    const patient = await ctx.db.get(invoice.patientId);
    const physio = await ctx.db.get(invoice.physiotherapistId);
    const now = Date.now();
    return {
      number: invoice.invoiceNumber,
      status: shownStatus(invoice, now),
      issuedAt: invoice.sentAt ?? invoice.createdAt,
      dueAt: invoice.dueAt,
      billTo: { name: personName(patient, "Patient"), ref: patient?.patientNumber ?? null },
      physioName: personName(physio, "Your physiotherapist"),
      lines: invoice.lines.map((l) => ({
        description: l.description,
        sessions: l.sessions,
        unitKobo: l.unitKobo,
        listUnitKobo: l.listUnitKobo,
        totalKobo: l.sessions * l.unitKobo,
      })),
      subtotalKobo: invoice.subtotalKobo,
      discountKobo: invoice.discountKobo,
      totalKobo: invoice.totalKobo,
      paidKobo: invoice.paidKobo,
      balanceKobo: Math.max(0, invoice.totalKobo - invoice.paidKobo),
      payments: invoice.payments.map((p) => ({ amountKobo: p.amountKobo, paidAt: p.paidAt, method: p.method })),
      note: invoice.noteToPatient ?? null,
      bank: invoice.status === "void" ? null : await loadBank(ctx),
      canPayOnline: (invoice.status === "sent" || invoice.status === "part_paid") && invoice.totalKobo > invoice.paidKobo,
    };
  },
});

const checkoutInfoRef = makeFunctionReference<
  "query",
  { token: string },
  { invoiceId: Id<"patientInvoices">; number: string; balanceKobo: number; physioShareKobo: number; email: string; patientName: string } | null
>("patientInvoices:checkoutInfo");
const noteCheckoutRef = makeFunctionReference<"mutation", { invoiceId: Id<"patientInvoices">; reference: string }, null>(
  "patientInvoices:noteCheckout"
);
const completeRef = makeFunctionReference<
  "mutation",
  { reference: string; amountKobo: number; currency: string },
  { handled: boolean; status?: string }
>("patientInvoices:completeVerifiedInvoicePayment");

export const checkoutInfo = internalQuery({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    const invoice = await invoiceByToken(ctx, args.token);
    if (!invoice || (invoice.status !== "sent" && invoice.status !== "part_paid")) return null;
    const balanceKobo = invoice.totalKobo - invoice.paidKobo;
    if (balanceKobo <= 0) return null;
    const patient = await ctx.db.get(invoice.patientId);
    // What stays in the Paystack balance for the physio's payouts: their share of this payment
    const payoutTotal = invoice.lines.reduce((s, l) => s + l.payoutKobo * l.sessions, 0);
    const physioShareKobo = Math.min(balanceKobo, Math.round((payoutTotal * balanceKobo) / Math.max(1, invoice.totalKobo)));
    // Paystack needs an email; a patient without one gets a Rehabify billing address
    const email = patient?.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(patient.email) ? patient.email : `billing+${invoice.invoiceNumber.toLowerCase()}@physioaroundme.com`;
    return { invoiceId: invoice._id, number: invoice.invoiceNumber, balanceKobo, physioShareKobo, email, patientName: personName(patient, "Patient") };
  },
});

export const noteCheckout = internalMutation({
  args: { invoiceId: v.id("patientInvoices"), reference: v.string() },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) return null;
    await ctx.db.patch(invoice._id, { checkoutRefs: [...(invoice.checkoutRefs ?? []), args.reference].slice(-MAX_CHECKOUT_REFS) });
    return null;
  },
});

/** Opens Paystack for what's still owed. The physio's share stays in the balance for payouts. */
export const startInvoicePayment = action({
  args: { token: v.string() },
  handler: async (ctx, args): Promise<{ authorizationUrl: string }> => {
    const info = await ctx.runQuery(checkoutInfoRef, { token: args.token });
    if (!info) throw new ConvexError("This invoice can't be paid online right now. It may already be paid.");
    const reference = `PINV_${info.invoiceId}_${Date.now()}`;
    const split = await heldBookingSplit(ctx, info.physioShareKobo, info.balanceKobo);
    const data = await initializeWithRouting(ctx, "patient_invoice", split, { reference, amountKobo: info.balanceKobo }, (routed) =>
      paystackRequest("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          reference,
          amount: info.balanceKobo,
          email: info.email,
          currency: "NGN",
          callback_url: `${publicAppUrl()}/invoice/${args.token}`,
          channels: ["card", "bank", "ussd", "bank_transfer"],
          ...routed,
          metadata: {
            source: "patient_invoice",
            invoiceId: info.invoiceId,
            custom_fields: [{ display_name: "Invoice", variable_name: "invoice_number", value: info.number }],
          },
        }),
      })
    );
    const authorizationUrl = typeof data?.authorization_url === "string" ? data.authorization_url : "";
    if (!authorizationUrl.startsWith("https://")) throw new ConvexError("We couldn't start the payment. Please try again.");
    await ctx.runMutation(noteCheckoutRef, { invoiceId: info.invoiceId, reference });
    return { authorizationUrl };
  },
});

/** Back from Paystack: confirm the payment straight away instead of waiting for the webhook. */
export const verifyInvoicePayment = action({
  args: { reference: v.string() },
  handler: async (ctx, args): Promise<{ status: string }> => {
    if (!REFERENCE.test(args.reference)) return { status: "unknown" };
    let tx: { status?: string; amount?: number; currency?: string; reference?: string } | null = null;
    try {
      tx = await paystackRequest(`/transaction/verify/${encodeURIComponent(args.reference)}`, { method: "GET" });
    } catch {
      return { status: "pending" };
    }
    if (!tx || tx.reference !== args.reference) return { status: "pending" };
    if (tx.status !== "success") return { status: tx.status === "abandoned" || tx.status === "ongoing" ? "pending" : "failed" };
    const result = await ctx.runMutation(completeRef, { reference: args.reference, amountKobo: Number(tx.amount) || 0, currency: String(tx.currency || "") });
    return { status: result.status ?? "paid" };
  },
});

async function completePayment(ctx: MutationCtx, reference: string, paid: { amountKobo: number; currency: string }) {
  const match = REFERENCE.exec(reference);
  if (!match) return { handled: false };
  const invoiceId = ctx.db.normalizeId("patientInvoices", match[1]);
  const invoice = invoiceId ? await ctx.db.get(invoiceId) : null;
  if (!invoice) {
    console.warn("patient invoice payment for an unknown invoice", { reference });
    return { handled: true, status: "unknown_invoice" };
  }
  if (paid.currency !== "NGN" || paid.amountKobo <= 0) {
    console.warn("patient invoice payment not in NGN", { reference, currency: paid.currency });
    return { handled: true, status: "wrong_currency" };
  }
  const result = await applyPayment(ctx, invoice, {
    amountKobo: paid.amountKobo,
    method: "paystack",
    reference,
    paidAt: Date.now(),
    paystackMode: currentPaystackMode(),
  });
  return { handled: true, status: result.status };
}

export const completeVerifiedInvoicePayment = internalMutation({
  args: { reference: v.string(), amountKobo: v.number(), currency: v.string() },
  handler: async (ctx, args) => completePayment(ctx, args.reference, { amountKobo: args.amountKobo, currency: args.currency }),
});

/** Paystack webhook (app/api/webhooks/paystack/route.ts, PINV_ references). The signature is checked again here. */
export const recordInvoicePaystackWebhook = mutation({
  args: { rawBody: v.string(), signature: v.string() },
  handler: async (ctx, args) => {
    if (!(await verifyPaystackSignature(args.rawBody, args.signature))) throw new Error("Invalid Paystack webhook signature");
    let payload: { event?: string; data?: { reference?: unknown; status?: unknown; amount?: unknown; currency?: unknown } };
    try {
      payload = JSON.parse(args.rawBody);
    } catch {
      throw new Error("Invalid webhook payload");
    }
    const data = payload?.data ?? {};
    const reference = typeof data.reference === "string" ? data.reference : "";
    if (!reference.startsWith("PINV_")) return { handled: false };
    if (payload.event !== "charge.success") return { handled: true, ignored: String(payload.event) };
    if (data.status !== undefined && data.status !== "success") return { handled: true, success: false };
    return await completePayment(ctx, reference, { amountKobo: Number(data.amount) || 0, currency: typeof data.currency === "string" ? data.currency : "" });
  },
});
