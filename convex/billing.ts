import { insertNotification } from "./helpers/pushNotify";
import { query, mutation, internalMutation, internalQuery, QueryCtx, MutationCtx } from "./helpers/spaceServer";
import { caregiverCan } from "./helpers/careCircleAccess";
import { ConvexError, v } from "convex/values";
import { api } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import { publicAppUrl } from "./helpers/appUrl";
import { closeInvoicePaymentLinks } from "./helpers/paymentLinks";
import { recordInvoicePartnerCommission, reverseCommissionsForPayment } from "./helpers/partnerLedger";
import { getAuthenticatedUser } from "./auth";
import { isServerCaller } from "./helpers/serverSecret";
import { canUseArea, clinicInvoiceMoney, insertClinicInvoice, resolveClinicMember } from "./clinicTools";
import { findRelationship, requireClinicCareAccess } from "./helpers/careAccess";
import { isRehabifyCare } from "./rehabifyFollowUps";
import { isRehabifyCareInvoice, rehabifyCarePayoutKobo } from "./helpers/marketplaceInvoices";
import { alertAdminsOfPayment } from "./helpers/adminPaymentAlerts";
import { issueManualInvoiceReceipt } from "./helpers/receipts";
import { formatMoney, practiceSettings } from "../lib/practiceCountries";

/**
 * True when the signed-in caller is a party to the invoice: its patient, its
 * physiotherapist, a physiotherapist of its clinic whose clinic role includes Billing, the
 * clinic owner, or an admin. Signed-out callers are never parties.
 */
async function isInvoiceParty(ctx: QueryCtx | MutationCtx, invoice: Doc<"invoices">): Promise<boolean> {
  const viewer = await getAuthenticatedUser(ctx).catch(() => null);
  if (!viewer) return false;
  if (viewer.role === "admin") return true;
  if (viewer._id === invoice.patientId || viewer._id === invoice.physiotherapistId) return true;
  // A family member or caregiver the patient lets pay for their care
  if (await caregiverCan(ctx, viewer._id, invoice.patientId, "pay")) return true;
  if (!invoice.clinicId) return false;
  const clinic = await ctx.db.get(invoice.clinicId);
  if (clinic && clinic.ownerId === viewer._id) return true;
  if (viewer.role === "physiotherapist") return (await billingClinicOf(ctx, viewer)) === invoice.clinicId;
  return false;
}

// Billing Flow according to PRD:
// 1. PT completes session → can create invoice
// 2. Invoice sent to patient → 'sent'
// 3. Patient views invoice → status remains 'sent'
// 4. Patient pays → 'paid'
// 5. Automated reminders for unpaid invoices

/**
 * Create an invoice for a patient session
 * Following PRD: Generate, send, track payments
 */
/** The team hears about money a physio or clinic says they took themselves (no Paystack, no Rehabify share). */
async function alertManualPayment(ctx: MutationCtx, user: Doc<"users">, invoice: Doc<"invoices">, amountKobo: number, method: string) {
  if (user.role === "admin") return;
  const clinic = invoice.clinicId ? await ctx.db.get(invoice.clinicId) : null;
  const person = [user.firstName, user.lastName].filter(Boolean).join(" ") || "A physiotherapist";
  await alertAdminsOfPayment(ctx, {
    amountKobo,
    description: `invoice ${invoice.invoiceNumber ?? ""}`.trim(),
    relationship: invoice.clinicId ? "clinic" : "independent",
    payerUserId: invoice.patientId,
    recordedOutside: { by: clinic?.name ?? person, method },
  });
}

export const createInvoice = mutation({
  args: {
    patientId: v.id("users"),
    appointmentIds: v.array(v.id("appointments")),
    items: v.array(v.object({
      description: v.string(),
      quantity: v.number(),
      unitPrice: v.number(),
      totalPrice: v.number(),
    })),
    discountAmount: v.optional(v.number()),
    notes: v.optional(v.string()),
    dueDate: v.number(),
    // Count these sessions as a package (owner and Mary, 22 Dec 2026): each visit marked attended
    // uses one, and the calendars show "3/10" by the patient's name (sessionTags.ts)
    countAsPackage: v.optional(v.object({ sessions: v.number(), name: v.optional(v.string()) })),
  },
  returns: v.object({
    success: v.boolean(),
    invoiceId: v.optional(v.id("invoices")),
    invoiceNumber: v.optional(v.string()),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    // Get authenticated physiotherapist
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const physiotherapist = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!physiotherapist || physiotherapist.role !== "physiotherapist") {
      throw new ConvexError("Only physiotherapists can create invoices");
    }

    // Get physiotherapist profile to find clinic
    const physiotherapistProfile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q: any) => q.eq("userId", physiotherapist._id))
      .first();

    if (!physiotherapistProfile) {
      throw new ConvexError("Physiotherapist profile not found");
    }

    // Who bills follows the patient, not the physio: a clinic's patient is billed by that clinic
    // (below); anyone else is the physio's own patient, billed by them with no clinic attached

    // Verify patient relationship exists
    const relationship = await ctx.db
      .query("patientPhysiotherapistRelationships")
      .withIndex("by_patient_and_physiotherapist", (q: any) =>
        q.eq("patientId", args.patientId).eq("physiotherapistId", physiotherapist._id)
      )
      .filter((q: any) => q.eq(q.field("status"), "active"))
      .first();

    if (!relationship) {
      throw new ConvexError("No active relationship with this patient");
    }
    // Rehabify patients pay Rehabify's set prices per session, never an amount typed here
    if (await isRehabifyCare(ctx, args.patientId, physiotherapist._id)) {
      throw new ConvexError("This is a Rehabify patient, so sessions are paid at Rehabify's prices. Book the session and they'll pay to confirm it.");
    }

    // A due date the page couldn't read (e.g. left blank) would break every invoice list
    if (!Number.isFinite(args.dueDate) || args.dueDate < Date.now() - 24 * 60 * 60 * 1000) {
      throw new ConvexError("Pick a due date from today onwards.");
    }
    if (args.items.length === 0 || args.items.some((item) => !item.description.trim() || !(item.unitPrice > 0))) {
      throw new ConvexError("Each item needs a description and an amount.");
    }
    // Sessions × the price of one (owner, 22 Dec 2026: 10 sessions on one line). The line total is
    // worked out here, never taken from the page
    if (args.items.some((item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 100)) {
      throw new ConvexError("Sessions must be a whole number from 1 to 100.");
    }
    const items = args.items.map((item) => ({
      description: item.description.trim(),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      totalPrice: item.quantity * item.unitPrice,
    }));
    const linesTotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    const discount = args.discountAmount ?? 0;
    if (!Number.isFinite(discount) || discount < 0 || (discount > 0 && discount >= linesTotal)) {
      throw new ConvexError("The discount must be less than the total.");
    }
    // A payment request can be for specific visits: they must be this patient's visits with you
    for (const appointmentId of args.appointmentIds) {
      const appointment = await ctx.db.get(appointmentId);
      if (!appointment || appointment.patientId !== args.patientId || appointment.physiotherapistId !== physiotherapist._id) {
        throw new ConvexError("That visit isn't one of this patient's visits with you.");
      }
    }
    const asPackage = packageSpec(args.countAsPackage, items);

    // A clinic's patient is billed by the clinic: its fee split and payout account. Only a
    // clinician whose clinic role includes Billing can ask (the clinic administers its invoices);
    // patients billing is allowed while the clinic is read-only for Rehabify's own invoice
    if (relationship.clinicId) {
      await requireClinicCareAccess(ctx, physiotherapist, relationship.clinicId, { area: "billing", allowBillingReadOnly: true });
      // The clinic sets its prices; a discount here would be dropped without a word
      if (discount > 0) throw new ConvexError("Your clinic sets its prices, so there’s no discount on a clinic patient’s request.");
      const clinic = await ctx.db.get(relationship.clinicId);
      if (clinic) {
        const created = await insertClinicInvoice(ctx, clinic, {
          patientId: args.patientId,
          items: items.map((item) => ({
            description: item.description,
            quantity: item.quantity,
            unitPrice: Math.round(item.unitPrice * 100),
            totalPrice: Math.round(item.unitPrice * 100) * item.quantity,
          })),
          notes: args.notes,
          dueDate: args.dueDate,
          appointmentIds: args.appointmentIds,
          issuedById: physiotherapist._id,
        });
        if (asPackage) {
          const priceKobo = items.reduce((sum, item) => sum + Math.round(item.unitPrice * 100) * item.quantity, 0);
          await countRequestAsPackage(ctx, asPackage, { clinicId: clinic._id }, args.patientId, created.invoiceId, priceKobo, physiotherapist._id);
        }
        return {
          success: true,
          invoiceId: created.invoiceId,
          invoiceNumber: created.invoiceNumber,
          message: `Payment request sent for ${clinic.name}`,
        };
      }
    }

    const created = await insertPhysioInvoice(ctx, physiotherapist, {
      patientId: args.patientId,
      items: items.map((item) => ({
        ...item,
        unitPrice: Math.round(item.unitPrice * 100),
        totalPrice: Math.round(item.unitPrice * 100) * item.quantity,
      })),
      discountKobo: Math.round(discount * 100),
      notes: args.notes,
      dueDate: args.dueDate,
      appointmentIds: args.appointmentIds,
    });
    if (asPackage) {
      const priceKobo = Math.round((linesTotal - discount) * 100);
      await countRequestAsPackage(ctx, asPackage, { physioId: physiotherapist._id }, args.patientId, created.invoiceId, priceKobo, physiotherapist._id);
    }
    return {
      success: true,
      invoiceId: created.invoiceId,
      invoiceNumber: created.invoiceNumber,
      message: "Invoice created and sent to patient successfully",
    };
  },
});

/** The package a payment request for several sessions counts as, or null when it isn't counted. */
function packageSpec(input: { sessions: number; name?: string } | undefined, items: { description: string; quantity: number }[]) {
  if (!input) return null;
  if (!Number.isInteger(input.sessions) || input.sessions < 2 || input.sessions > 100) {
    throw new ConvexError("To count it as a package, it needs 2 to 100 sessions.");
  }
  const name = (input.name?.trim() || items.find((item) => item.quantity > 1)?.description || `${input.sessions} sessions`).slice(0, 80);
  return { sessions: input.sessions, name };
}

/**
 * The sessions on a payment request, kept as a package (clinicPackages.ts): each visit marked
 * attended uses one (helpers/packageSessions.ts), and the calendars count them (sessionTags.ts).
 */
async function countRequestAsPackage(
  ctx: MutationCtx,
  spec: { sessions: number; name: string },
  owner: { clinicId: Id<"clinics"> } | { physioId: Id<"users"> },
  patientId: Id<"users">,
  invoiceId: Id<"invoices">,
  priceKobo: number,
  soldBy: Id<"users">
) {
  await ctx.db.insert("patientPackages", {
    ...owner,
    patientId,
    name: spec.name,
    sessionsTotal: spec.sessions,
    sessionsUsed: 0,
    priceKobo: Math.max(0, priceKobo),
    invoiceId,
    soldAt: Date.now(),
    soldBy,
    status: "active",
    note: "Counted from a payment request",
  });
}

/**
 * A physio's own invoice (no clinic): the money is all theirs, only Paystack's card fee is added
 * for online payment. Amounts in kobo (hundredths outside Nigeria). Used by createInvoice and by
 * the practice tools for independents (packages, missed-visit fees: helpers/practiceInvoices.ts).
 * The caller checks the patient is the physio's own, and not a Rehabify patient.
 */
export async function insertPhysioInvoice(
  ctx: MutationCtx,
  physiotherapist: Doc<"users">,
  input: {
    patientId: Id<"users">;
    items: { description: string; quantity: number; unitPrice: number; totalPrice: number }[];
    discountKobo?: number;
    notes?: string;
    dueDate: number;
    appointmentIds?: Id<"appointments">[];
    /** Tell the patient (and the physio) it was sent; off for a payment recorded at once */
    notify?: boolean;
  }
): Promise<{ invoiceId: Id<"invoices">; invoiceNumber: string }> {
    // Outside Nigeria the invoice is in the physio's own currency and paid to them directly
    // (no payment link, so no card fee); amounts are still kept in hundredths, like kobo
    const physioProfile = physiotherapist.physiotherapistProfileId
      ? await ctx.db.get(physiotherapist.physiotherapistProfileId)
      : null;
    const practice = practiceSettings(physioProfile?.country, physioProfile?.timeZone);

    // Calculate totals - ALL amounts should be in Naira from the UI
    // Convert ALL amounts to kobo (multiply by 100)
    const convertedItems = input.items;

    // Calculate totals in kobo
    const subtotalAmount = convertedItems.reduce((sum, item) => sum + item.totalPrice, 0);
    const discountAmount = Math.max(0, Math.round(input.discountKobo ?? 0));
    
    // Fee calculations:
    // A physio's own patients: the money is entirely theirs. Rehabify takes no platform fee;
    // only Paystack's card fee is added, and that goes to Paystack.
    const platformFeeAmount = 0;

    // Calculate base amount after discount (this is the physiotherapist-set amount)
    const baseAmount = subtotalAmount - discountAmount;

    // Paystack fees: 1.5% + ₦100
    const paystackPercentageFee = practice.onlinePayments ? Math.round((baseAmount + platformFeeAmount) * 0.015) : 0; // 1.5%
    const paystackFlatFee = practice.onlinePayments ? 10000 : 0; // ₦100 in kobo
    const paystackFeeAmount = paystackPercentageFee + paystackFlatFee;
    
    // Patient payable total (for checkout) = base + platform fee + paystack fee
    const totalPayableAmount = baseAmount + platformFeeAmount + paystackFeeAmount;
    
    // The invoice totalAmount should reflect the physiotherapist-entered amount only (base)
    const totalAmount = baseAmount;
    
    // Calculate shares
    const physiotherapistShare = baseAmount; // They get the base amount after discount
    const platformShare = platformFeeAmount; // Nothing: Rehabify takes no share of a physio's own invoices

    // Generate invoice number
    const invoiceNumber = await generateInvoiceNumber(ctx, undefined);

    // Validate clinic ID exists

    // Create invoice object with all required fields and fee breakdown
    const invoiceData = {
      invoiceNumber,
      patientId: input.patientId,
      clinicId: undefined, // The physio's own patient: no clinic
      physiotherapistId: physiotherapist._id,
      issueDate: Date.now(),
      dueDate: input.dueDate,
      items: convertedItems, // Use converted items with proper kobo amounts
      subtotalAmount,
      discountAmount,
      platformFeeAmount,
      paystackFeeAmount,
      totalAmount,
      physiotherapistShare,
      platformShare,
      currency: practice.currency,
      status: "sent" as const,
      notes: input.notes || "",
      relatedAppointmentIds: input.appointmentIds || [],
      // Fee breakdown for transparency
      feeBreakdown: {
        subtotal: subtotalAmount,
        discount: discountAmount,
        platformFee: platformFeeAmount,
        paystackPercentage: paystackPercentageFee,
        paystackFlat: paystackFlatFee,
        total: totalPayableAmount,
        physiotherapistEarnings: physiotherapistShare,
      },
    };


    // Insert invoice into database
    const invoiceId = await ctx.db.insert("invoices", invoiceData);

    // Get patient details for notification
    const patient = await ctx.db.get(input.patientId);

    // Create enhanced notification for patient
    if (input.notify !== false) {
      const practitionerName = `${physiotherapist.firstName ?? ""} ${physiotherapist.lastName ?? ""}`.trim() || "Your physiotherapist";
      
      await insertNotification(ctx, {
        userId: input.patientId,
        type: "invoice_created" as any,
        priority: "high",
        status: "pending",
        payload: {
          title: "New Invoice Received",
          body: `${practitionerName} has sent you an invoice #${invoiceNumber} for ${formatMoney(totalAmount / 100, practice.currency)}. Due date: ${new Date(input.dueDate).toLocaleDateString()}`,
          data: {
            entityId: invoiceId,
            entityType: "invoice",
            actionUrl: `/dashboard/patient/invoices/${invoiceId}`,
            invoiceNumber,
            totalAmount,
            dueDate: input.dueDate,
            clinicName: practitionerName,
          },
        },
        createdAt: Date.now(),
      });

      // Create notification for physiotherapist
      await insertNotification(ctx, {
        userId: physiotherapist._id,
        type: "invoice_sent" as any,
        priority: "medium",
        status: "pending",
        payload: {
          title: "Invoice Sent Successfully",
          body: `Invoice #${invoiceNumber} for ${formatMoney(totalAmount / 100, practice.currency)} has been sent to ${patient?.firstName} ${patient?.lastName}`,
          data: {
            entityId: invoiceId,
            entityType: "invoice",
            actionUrl: `/dashboard/physiotherapist/billing`,
            invoiceNumber,
            patientName: `${patient?.firstName} ${patient?.lastName}`,
          },
        },
        createdAt: Date.now(),
      });

    }
    return {
      invoiceId,
      invoiceNumber,
    };
}

/**
 * A physio's own invoice paid in full outside Paystack (cash, transfer, POS), recorded by them:
 * marked paid, the online link closed, admins told, and the patient notified. For the practice
 * tools (a package sold as already paid, a missed-visit fee taken at the desk).
 */
export async function settlePhysioInvoiceOffline(ctx: MutationCtx, user: Doc<"users">, invoice: Doc<"invoices">, method: string, paidAt: number) {
  const remaining = Math.max(0, invoice.totalAmount - (invoice.paidAmount || 0));
  await ctx.db.patch(invoice._id, {
    paymentMethod: method,
    paymentReference: `REC-${paidAt}`,
    paymentDate: paidAt,
    paidAmount: invoice.totalAmount,
    status: "paid",
  });
  await alertManualPayment(ctx, user, invoice, remaining, method);
  await issueManualInvoiceReceipt(ctx, invoice, {
    amountKobo: remaining,
    method,
    paidAt,
    recordedBy: [user.firstName, user.lastName].filter(Boolean).join(" ") || "Your physiotherapist",
  });
  await closeInvoicePaymentLinks(ctx, invoice._id);
  await recordInvoicePartnerCommission(ctx, {
    invoice,
    paidKobo: invoice.subtotalAmount > 0 ? invoice.subtotalAmount : invoice.totalAmount,
    paymentReference: await manualPaymentReference(ctx, invoice._id, paidAt),
    verified: false,
  });
  await insertNotification(ctx, {
    userId: invoice.patientId,
    type: "payment_confirmed" as any,
    priority: "medium",
    status: "pending",
    payload: {
      title: "Payment Confirmed",
      body: `Your payment of ${formatMoney(remaining / 100, invoice.currency ?? "NGN")} for invoice #${invoice.invoiceNumber} has been recorded`,
      data: { entityId: invoice._id, entityType: "invoice", paymentAmount: remaining, isFullPayment: true },
    },
    createdAt: Date.now(),
  });
}

/**
 * Generate invoice PDF (returns a shareable URL for now)
 */
export const generateInvoicePDF = mutation({
  args: { invoiceId: v.id("invoices") },
  returns: v.object({
    success: v.boolean(),
    pdfUrl: v.optional(v.string()),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || !(await isInvoiceParty(ctx, invoice))) {
      throw new ConvexError("Invoice not found");
    }
    // For now, reuse the share page (parties only) as a printable/downloadable view
    const baseUrl = publicAppUrl();
    const pdfUrl = `${baseUrl}/invoices/shared/${args.invoiceId}?download=pdf`;
    return { success: true, pdfUrl, message: "PDF generated successfully" };
  },
});

/**
 * Send an invoice to a patient (marks status as 'sent' and notifies)
 */
export const sendInvoice = mutation({
  args: { invoiceId: v.id("invoices") },
  returns: v.object({
    success: v.boolean(),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    const caller = await getAuthenticatedUser(ctx);

    const invoice = await ctx.db.get(args.invoiceId);
    // Only the physio who issued it can (re)send an invoice
    if (!invoice || invoice.physiotherapistId !== caller._id) throw new ConvexError("Invoice not found");

    if (invoice.status === "paid") {
      return { success: false, message: "Invoice already paid" };
    }
    // A cancelled invoice stays cancelled; issue a new one instead
    if (invoice.status === "void") {
      return { success: false, message: "This invoice was cancelled. Create a new one instead." };
    }

    // Mark as sent
    await ctx.db.patch(args.invoiceId, {
      status: "sent",
      issueDate: (invoice as any).issueDate || Date.now(),
    });

    // Notify patient
    await insertNotification(ctx, {
      userId: invoice.patientId,
      type: "invoice_sent" as any,
      priority: "medium",
      status: "pending",
      payload: {
        title: "Invoice Sent",
        body: `Invoice #${invoice.invoiceNumber} for ₦${(invoice.totalAmount / 100).toLocaleString()} has been sent`,
        data: { entityId: args.invoiceId, entityType: "invoice" },
      },
      createdAt: Date.now(),
    });

    return { success: true, message: "Invoice sent successfully" };
  },
});

/**
 * Send payment reminders for one or more invoices
 */
export const sendPaymentReminders = mutation({
  args: { invoiceIds: v.array(v.id("invoices")) },
  returns: v.object({
    success: v.boolean(),
    message: v.string(),
    count: v.number(),
  }),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");

    let count = 0;
    for (const id of args.invoiceIds.slice(0, 100)) {
      const invoice = await ctx.db.get(id);
      if (!invoice || invoice.status === "paid") continue;
      // Only someone on the invoice (its physio/clinic, or an admin) can send its reminder
      if (!(await isInvoiceParty(ctx, invoice))) continue;

      await insertNotification(ctx, {
        userId: invoice.patientId,
        type: "payment_reminder" as any,
        priority: "medium",
        status: "pending",
        payload: {
          title: "Payment Reminder",
          body: `Reminder: Invoice #${invoice.invoiceNumber} of ₦${(invoice.totalAmount / 100).toLocaleString()} is due on ${new Date(invoice.dueDate).toLocaleDateString()}`,
          data: { entityId: id, entityType: "invoice" },
        },
        createdAt: Date.now(),
      });
      count++;
    }

    return { success: true, message: `Sent ${count} reminder(s)`, count };
  },
});

/**
 * Get invoice details for patient view
 */
const patientPaymentFields = {
  /** What checkout charges, in kobo (the invoice amount plus any fees the patient pays) */
  payableAmount: v.number(),
  patientFees: v.array(v.object({ label: v.string(), amount: v.number() })),
  lastPaymentStatus: v.optional(v.string()),
  lastPaymentAt: v.optional(v.number()),
  paymentReference: v.optional(v.string()),
};

/**
 * What the patient sees about paying an invoice: the amount checkout will charge (feeBreakdown.total,
 * which payments.ts checks every payment against), the fees inside it, and the latest attempt.
 */
async function patientPaymentView(ctx: QueryCtx, invoice: Doc<"invoices">) {
  const payableAmount = invoice.feeBreakdown?.total ?? invoice.totalAmount;
  const extra = Math.max(0, payableAmount - invoice.totalAmount);
  const serviceFee = Math.min(extra, invoice.feeBreakdown?.platformFee ?? 0);
  const patientFees = [
    ...(serviceFee > 0 ? [{ label: "Rehabify service fee", amount: serviceFee }] : []),
    ...(extra - serviceFee > 0 ? [{ label: "Payment processing", amount: extra - serviceFee }] : []),
  ];
  const lastAttempt = await ctx.db
    .query("payments")
    .withIndex("by_invoice_id", (q: any) => q.eq("invoiceId", invoice._id))
    .order("desc")
    .first();
  return {
    payableAmount,
    patientFees,
    lastPaymentStatus: lastAttempt?.status,
    lastPaymentAt: lastAttempt?.updatedAt,
    paymentReference: invoice.status === "paid" ? invoice.paymentReference : undefined,
  };
}

export const getInvoiceForPatient = query({
  args: { invoiceId: v.id("invoices") },
  returns: v.union(
    v.null(),
    v.object({
      ...patientPaymentFields,
      _id: v.id("invoices"),
      invoiceNumber: v.string(),
      clinicName: v.optional(v.string()),
      items: v.array(v.object({
        description: v.string(),
        quantity: v.number(),
        unitPrice: v.number(),
        totalPrice: v.number(),
      })),
      subtotalAmount: v.number(),
      discountAmount: v.optional(v.number()),
      platformFeeAmount: v.number(),
      totalAmount: v.number(),
      status: v.string(),
      issueDate: v.number(),
      dueDate: v.number(),
      notes: v.optional(v.string()),
      isOverdue: v.boolean(),
      canPay: v.boolean(),
      // Online payment (Paystack) charges Naira only; other currencies are paid to the physio directly
      payOnline: v.optional(v.boolean()),
      currency: v.string(),
      paymentMethod: v.optional(v.string()),
      paymentDate: v.optional(v.number()),
    })
  ),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      return null;
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    // Check if user has access to this invoice
    let hasAccess = false;
    if (user.role === "patient") {
      hasAccess = user._id === invoice.patientId;
    } else if (user.role === "physiotherapist") {
      // Check if physiotherapist has relationship with patient
      const relationship = await ctx.db
        .query("patientPhysiotherapistRelationships")
        .withIndex("by_patient_and_physiotherapist", (q: any) =>
          q.eq("patientId", invoice.patientId).eq("physiotherapistId", user._id)
        )
        .first();
      hasAccess = !!relationship;
    }

    if (!hasAccess) {
      throw new ConvexError("Access denied");
    }

    // Get clinic details
    let clinicName: string | undefined;
    if (invoice.clinicId) {
      const clinic = invoice.clinicId ? await ctx.db.get(invoice.clinicId as Id<"clinics">) : null;
      clinicName = clinic?.name;
    }

    const isOverdue = Date.now() > invoice.dueDate && invoice.status !== "paid" && invoice.status !== "void";
    const canPay = invoice.status !== "paid" && invoice.status !== "void";

    return {
      ...(await patientPaymentView(ctx, invoice)),
      _id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      clinicName,
      items: invoice.items,
      subtotalAmount: invoice.subtotalAmount,
      discountAmount: invoice.discountAmount,
      platformFeeAmount: invoice.platformFeeAmount ?? 0, // a physio's own invoices carry no platform fee
      totalAmount: invoice.totalAmount,
      status: invoice.status,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      notes: invoice.notes,
      isOverdue,
      canPay,
      payOnline: (invoice.currency || "NGN") === "NGN",
      currency: invoice.currency,
      paymentMethod: invoice.paymentMethod,
      paymentDate: invoice.paymentDate,
    };
  },
});

/**
 * Process payment for an invoice
 */
/**
 * Who may mark an invoice paid without a card payment (cash, transfer): an admin, the
 * physiotherapist who issued it, or the owner/team of the clinic it belongs to.
 */
async function assertCanRecordManualPayment(ctx: any, user: Doc<"users">, invoice: Doc<"invoices">) {
  if (invoice.status === "void") {
    throw new ConvexError("This invoice was voided and can't be paid.");
  }
  if (user.role === "admin") return;
  // Rehabify's own invoices, and a clinic's invoice for a patient Rehabify referred, are paid online so
  // Rehabify's share comes with the money. Marking them paid by hand would skip it.
  if (isRehabifyCareInvoice(invoice) || invoice.patientSource === "rehabify_referral") {
    throw new ConvexError("This patient came through Rehabify, so they pay online with the payment link. Send them the link instead.");
  }
  if (invoice.physiotherapistId && invoice.physiotherapistId === user._id) return;
  if (invoice.clinicId) {
    const clinic = await ctx.db.get(invoice.clinicId);
    if (clinic && clinic.ownerId === user._id) return;
    // The clinic administers its invoices: team members only with Billing in their role
    if ((user.role === "physiotherapist" || user.role === "clinic_staff") && (await billingClinicOf(ctx, user)) === invoice.clinicId) {
      return;
    }
  }
  throw new ConvexError("Only the clinic or physiotherapist who issued this invoice can record a payment.");
}

export const processPayment = mutation({
  args: {
    invoiceId: v.id("invoices"),
    paymentMethod: v.string(),
    paymentReference: v.string(),
  },
  returns: v.object({
    success: v.boolean(),
    message: v.string(),
  }),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new Error("Invoice not found");
    }

    if (invoice.status === "paid") {
      return {
        success: false,
        message: "This invoice has already been paid",
      };
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    // Recording a payment by hand is for staff only. Patients pay through Paystack, which
    // verifies the money arrived before the invoice is marked paid.
    await assertCanRecordManualPayment(ctx, user, invoice);

    // Update invoice with payment details
    const paidAt = Date.now();
    await ctx.db.patch(args.invoiceId, {
      status: "paid",
      paymentMethod: args.paymentMethod,
      paymentDate: paidAt,
    });
    // Recorded by hand: the online payment link must not collect a second time
    await closeInvoicePaymentLinks(ctx, args.invoiceId);
    await alertManualPayment(ctx, user, invoice, Math.max(0, invoice.totalAmount - (invoice.paidAmount ?? 0)), args.paymentMethod);
    // A referred patient's partner or doctor earns on this too, once an admin approves it
    await recordInvoicePartnerCommission(ctx, {
      invoice,
      paidKobo: invoice.subtotalAmount > 0 ? invoice.subtotalAmount : invoice.totalAmount,
      paymentReference: await manualPaymentReference(ctx, args.invoiceId, paidAt),
      verified: false,
    });

    // Create payment confirmation notification
    await insertNotification(ctx, {
      userId: invoice.patientId,
      type: "payment_confirmed" as any,
      priority: "medium",
      status: "pending",
      payload: {
        title: "Payment Confirmed",
        body: `Payment for invoice ${invoice.invoiceNumber} has been processed successfully`,
        data: {
          actionUrl: `/dashboard/patient/invoices/${args.invoiceId}`,
        },
      },
      createdAt: Date.now(),
    });

    return {
      success: true,
      message: "Payment processed successfully",
    };
  },
});

/**
 * Get invoices for a physiotherapist
 */
/** Most invoices the billing list and stats read: the newest 1,000 keeps big clinics fast. */
const INVOICE_SCOPE_CAP = 1000;

/**
 * The clinic whose invoices this physio administers: their clinic, only when their clinic role
 * includes Billing (the clinic owner administers invoices; clinicians need to be given access).
 */
async function billingClinicOf(ctx: QueryCtx, physio: Doc<"users">): Promise<Id<"clinics"> | undefined> {
  if (!physio.clinicId) return undefined;
  const member = await resolveClinicMember(ctx, physio);
  return member && member.clinic._id === physio.clinicId && canUseArea(member, "billing") ? physio.clinicId : undefined;
}

/** Whether a physio sees this invoice: their own (no clinic), or their clinic's with Billing access. */
function inInvoiceScope(invoice: Doc<"invoices">, physiotherapistId: Id<"users">, billingClinicId?: Id<"clinics">) {
  return invoice.clinicId ? invoice.clinicId === billingClinicId : invoice.physiotherapistId === physiotherapistId;
}

/** Invoices a physiotherapist can see (newest first): their own, plus their clinic's with Billing access. */
async function myInvoiceScope(ctx: any, physiotherapistId: Id<"users">, billingClinicId?: Id<"clinics">): Promise<Doc<"invoices">[]> {
  const own: Doc<"invoices">[] = (
    await ctx.db
      .query("invoices")
      .withIndex("by_physiotherapist_id", (q: any) => q.eq("physiotherapistId", physiotherapistId))
      .order("desc")
      .take(INVOICE_SCOPE_CAP)
  ).filter((invoice: Doc<"invoices">) => !invoice.clinicId);
  if (!billingClinicId) return own;
  const clinic: Doc<"invoices">[] = await ctx.db
    .query("invoices")
    .withIndex("by_clinic_id", (q: any) => q.eq("clinicId", billingClinicId))
    .order("desc")
    .take(INVOICE_SCOPE_CAP);
  return [...own, ...clinic].sort((a, b) => b._creationTime - a._creationTime).slice(0, INVOICE_SCOPE_CAP);
}

export const getMyInvoices = query({
  args: {
    status: v.optional(v.union(
      v.literal("draft"),
      v.literal("sent"),
      v.literal("paid"),
      v.literal("overdue"),
      v.literal("void")
    )),
    limit: v.optional(v.number()),
    /** One patient's invoices (the patient record's Payments tab), still limited to this physio's scope */
    patientId: v.optional(v.id("users")),
  },
  returns: v.array(v.object({
    _id: v.id("invoices"),
    invoiceNumber: v.string(),
    patientId: v.id("users"),
    patientName: v.string(),
    patientEmail: v.optional(v.string()),
    patientPhone: v.optional(v.string()),
    /** The invoice amount; for a Rehabify Care invoice, the physio's payout (never what the patient paid) */
    totalAmount: v.number(),
    /** A Rehabify Care session paid through Rehabify: totalAmount is then the physio's payout */
    rehabifyCare: v.boolean(),
    currency: v.string(),
    status: v.string(),
    issueDate: v.number(),
    dueDate: v.number(),
    paymentDate: v.optional(v.number()),
    isOverdue: v.boolean(),
    /** The latest checkout attempt, so a failed or pending payment shows here as it does to the patient */
    lastPaymentStatus: v.optional(v.string()),
  })),
  handler: async (ctx, args) => {
    // Signed out for a moment (a phone coming back from the background while its sign-in
    // refreshes): nothing yet instead of a "Server Error" that crashed Billing
    // (Sentry REHABIFY-HEALTH-3G). It runs again once the sign-in is back.
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];

    const physiotherapist = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!physiotherapist || physiotherapist.role !== "physiotherapist") return [];

    // Get physiotherapist's clinic
    const physiotherapistProfile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q: any) => q.eq("userId", physiotherapist._id))
      .unique();

    // Their own patients' invoices, plus their clinic's when their clinic role includes Billing
    const billingClinicId = await billingClinicOf(ctx, physiotherapist);
    const scoped = args.patientId
      ? (
          await ctx.db
            .query("invoices")
            .withIndex("by_patient_id", (q: any) => q.eq("patientId", args.patientId))
            .order("desc")
            .take(200)
        ).filter((invoice: Doc<"invoices">) => inInvoiceScope(invoice, physiotherapist._id, billingClinicId))
      : await myInvoiceScope(ctx, physiotherapist._id, billingClinicId);
    const now = Date.now();
    // Rehabify Care invoices show the physio their payout (never the patient price), also to an
    // independent physio who kept Rehabify patients (rehabifyFollowUps.isRehabifyCare)
    const invoices = scoped
      .filter((invoice) => {
        if (!args.status) return true;
        if (args.status === "overdue") return invoice.status !== "paid" && invoice.dueDate < now;
        return invoice.status === args.status;
      })
      .sort((a, b) => b.issueDate - a.issueDate)
      .slice(0, args.limit || 50);

    const invoicesWithDetails = await Promise.all(
      invoices.map(async (invoice) => {
        const patientUser = await ctx.db.get(invoice.patientId);

        const isOverdue = Date.now() > invoice.dueDate && invoice.status !== "paid" && invoice.status !== "void";
        const lastAttempt = await ctx.db
          .query("payments")
          .withIndex("by_invoice_id", (q: any) => q.eq("invoiceId", invoice._id))
          .order("desc")
          .first();
        // Physios only ever see their payout on Rehabify Care, never what the patient paid
        const rehabifyCare = isRehabifyCareInvoice(invoice);

        return {
          _id: invoice._id,
          invoiceNumber: invoice.invoiceNumber,
          patientId: invoice.patientId,
          patientName: `${patientUser?.firstName || "Unknown"} ${patientUser?.lastName || "Patient"}`,
          patientEmail: patientUser?.email,
          patientPhone: patientUser?.phoneNumber,
          totalAmount: rehabifyCare ? rehabifyCarePayoutKobo(invoice) : invoice.totalAmount,
          rehabifyCare,
          currency: invoice.currency || "NGN",
          status: invoice.status,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          paymentDate: invoice.paymentDate,
          isOverdue,
          lastPaymentStatus: lastAttempt?.status,
        };
      })
    );

    return invoicesWithDetails;
  },
});

/**
 * Get invoices for the authenticated patient
 */
export const getPatientInvoices = query({
  args: { limit: v.optional(v.number()) },
  returns: v.array(v.object({
    ...patientPaymentFields,
    _id: v.id("invoices"),
    invoiceNumber: v.string(),
    clinicName: v.optional(v.string()),
    items: v.array(v.object({
      description: v.string(),
      quantity: v.number(),
      unitPrice: v.number(),
      totalPrice: v.number(),
    })),
    subtotalAmount: v.number(),
    discountAmount: v.optional(v.number()),
    platformFeeAmount: v.number(),
    totalAmount: v.number(),
    status: v.string(),
    issueDate: v.number(),
    dueDate: v.number(),
    paymentDate: v.optional(v.number()),
    notes: v.optional(v.string()),
    currency: v.string(),
    isOverdue: v.boolean(),
    canPay: v.boolean(),
    // Online payment (Paystack) charges Naira only; other currencies are paid to the physio directly
    payOnline: v.optional(v.boolean()),
  })),
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user || user.role !== "patient") throw new Error("Only patients can view their invoices");

    const invoices = await ctx.db
      .query("invoices")
      .withIndex("by_patient_id", (q: any) => q.eq("patientId", user._id))
      .order("desc")
      .collect();

    const mapped = await Promise.all(invoices.map(async (inv) => {
      let clinicName: string | undefined;
      if (inv.clinicId) {
        const clinic = await ctx.db.get(inv.clinicId as Id<"clinics">);
        clinicName = clinic?.name;
      }
      const isOverdue = Date.now() > inv.dueDate && inv.status !== "paid" && inv.status !== "void";
      const canPay = inv.status !== "paid" && inv.status !== "void";
      return {
        ...(await patientPaymentView(ctx, inv)),
        _id: inv._id,
        invoiceNumber: inv.invoiceNumber,
        clinicName,
        items: inv.items || [],
        subtotalAmount: inv.subtotalAmount,
        discountAmount: inv.discountAmount,
        platformFeeAmount: inv.platformFeeAmount || 100000,
        totalAmount: inv.totalAmount,
        status: inv.status,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        paymentDate: inv.paymentDate,
        notes: inv.notes,
        currency: inv.currency,
        isOverdue,
        canPay,
        payOnline: (inv.currency || "NGN") === "NGN",
      };
    }));

    return mapped.slice(0, args.limit || 50);
  },
});

const invoicePaymentView = v.union(
  v.null(),
  v.object({
    _id: v.id("invoices"),
    invoiceNumber: v.string(),
    totalAmount: v.number(),
    status: v.string(),
    patientId: v.id("users"),
    physiotherapistId: v.optional(v.id("users")),
    patientEmail: v.optional(v.string()),
    platformFeeAmount: v.optional(v.number()),
    paystackFeeAmount: v.optional(v.number()),
    feeBreakdown: v.optional(v.object({
      subtotal: v.number(),
      discount: v.number(),
      platformFee: v.number(),
      paystackPercentage: v.number(),
      paystackFlat: v.number(),
      total: v.number(),
      physiotherapistEarnings: v.number(),
    })),
    // Checkout charges Naira only (/api/payments/initiate refuses other currencies)
    currency: v.optional(v.string()),
  })
);

async function loadInvoicePaymentView(ctx: QueryCtx, invoice: Doc<"invoices">) {
  const patient = await ctx.db.get(invoice.patientId);
  return {
    _id: invoice._id,
    invoiceNumber: invoice.invoiceNumber,
    totalAmount: invoice.totalAmount,
    status: invoice.status,
    patientId: invoice.patientId,
    physiotherapistId: (invoice as any).physiotherapistId,
    patientEmail: patient?.email,
    platformFeeAmount: (invoice as any).platformFeeAmount,
    paystackFeeAmount: (invoice as any).paystackFeeAmount,
    feeBreakdown: (invoice as any).feeBreakdown,
    currency: invoice.currency,
  };
}

/**
 * Lightweight fetch of an invoice by ID for payment initialization.
 * Our server (CONVEX_SERVER_SECRET) or a signed-in party to the invoice; otherwise null.
 * /api/payments/initiate calls this as the signed-in patient.
 */
export const getInvoiceById = query({
  args: { invoiceId: v.id("invoices"), serverSecret: v.optional(v.string()) },
  returns: invoicePaymentView,
  handler: async (ctx, args) => {
    const fromServer = isServerCaller(args.serverSecret);
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) return null;
    if (!fromServer && !(await isInvoiceParty(ctx, invoice))) return null;
    // Physios never see what a patient paid Rehabify for Rehabify Care (patients and admins do)
    if (!fromServer && isRehabifyCareInvoice(invoice)) {
      const viewer = await getAuthenticatedUser(ctx).catch(() => null);
      const payer = viewer && (viewer._id === invoice.patientId || viewer.role === "admin" || (await caregiverCan(ctx, viewer._id, invoice.patientId, "pay")));
      if (!payer) return null;
    }
    return await loadInvoicePaymentView(ctx, invoice);
  },
});

/** Same data as getInvoiceById, for Convex actions (convex/payments.ts). */
export const getInvoiceByIdInternal = internalQuery({
  args: { invoiceId: v.id("invoices") },
  returns: invoicePaymentView,
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) return null;
    return await loadInvoicePaymentView(ctx, invoice);
  },
});

type EarningsInvoice = { invoiceNumber?: string; payoutRoute?: string; physiotherapistShare?: number; totalAmount: number; paidAmount?: number };

/** Rehabify marketplace invoices carry the patient's full charge; the physio earns physiotherapistShare. */
function isMarketplaceInvoice(invoice: EarningsInvoice): boolean {
  return Boolean(invoice.invoiceNumber?.startsWith("INV-MKT-")) || invoice.payoutRoute === "held_by_platform";
}

/** What the physio earned from a paid invoice, in kobo. */
export function physioPaidKobo(invoice: EarningsInvoice): number {
  const received = invoice.paidAmount || invoice.totalAmount;
  return isMarketplaceInvoice(invoice) ? invoice.physiotherapistShare ?? received : received;
}

/** What the physio is still owed on an unpaid invoice, in kobo. */
export function physioOutstandingKobo(invoice: EarningsInvoice): number {
  const outstanding = invoice.totalAmount - (invoice.paidAmount || 0);
  return isMarketplaceInvoice(invoice) ? invoice.physiotherapistShare ?? outstanding : outstanding;
}

/**
 * Get billing statistics for physiotherapist dashboard
 */
export const getBillingStats = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user || user.role !== "physiotherapist") throw new Error("Access denied");

    const profile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q: any) => q.eq("userId", user._id))
      .unique();
    const allInvoices = await myInvoiceScope(ctx, user._id, await billingClinicOf(ctx, user));

    const now = Date.now();
    const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();

    const totalRevenue = allInvoices.filter(i => i.status === "paid")
      .reduce((sum, i) => sum + physioPaidKobo(i), 0);
    const pendingPayments = allInvoices
      .filter(i => i.status === "sent" || i.status === "partial_payment")
      .reduce((sum, i) => sum + physioOutstandingKobo(i), 0);
    const overdueInvoices = allInvoices
      .filter(i => i.status !== "paid" && i.dueDate < now).length;
    const paidInvoices = allInvoices.filter(i => i.status === "paid").length;
    const monthlyRevenue = allInvoices
      .filter(i => i.status === "paid" && i.paymentDate && i.paymentDate >= startOfMonth)
      .reduce((sum, i) => sum + physioPaidKobo(i), 0);

    return { totalRevenue, pendingPayments, overdueInvoices, paidInvoices, monthlyRevenue };
  },
});

/**
 * Invoice share page (/invoices/shared/[id]). Links carry only the invoice id, so the
 * viewer must be signed in and a party to the invoice (or an admin); otherwise null.
 */
export const getShareableInvoice = query({
  args: { invoiceId: v.id("invoices") },
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id("invoices"),
      invoiceNumber: v.string(),
      clinicName: v.optional(v.string()),
      // Who the invoice is from: the clinic, or the physio for their own patients
      providerName: v.optional(v.string()),
      // Paystack's card and transfer fee added for paying online (kobo), if any
      processingFeeAmount: v.optional(v.number()),
      patientEmail: v.optional(v.string()),
      patientPhone: v.optional(v.string()),
      clinicAddress: v.optional(v.string()),
      clinicPhone: v.optional(v.string()),
      patientName: v.string(),
      items: v.array(v.object({
        description: v.string(),
        quantity: v.number(),
        unitPrice: v.number(),
        totalPrice: v.number(),
      })),
      subtotalAmount: v.number(),
      discountAmount: v.optional(v.number()),
      platformFeeAmount: v.number(),
      totalAmount: v.number(),
      status: v.string(),
      issueDate: v.number(),
      dueDate: v.number(),
      notes: v.optional(v.string()),
      isOverdue: v.boolean(),
      currency: v.string(),
      paymentMethod: v.optional(v.string()),
      paymentDate: v.optional(v.number()),
    })
  ),
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || !(await isInvoiceParty(ctx, invoice))) {
      return null;
    }
    // A Rehabify Care invoice shows what the patient paid Rehabify: only the patient and admins
    // see it. The physio sees their payout on their billing page instead.
    if (isRehabifyCareInvoice(invoice)) {
      const viewer = await getAuthenticatedUser(ctx).catch(() => null);
      if (!viewer || (viewer._id !== invoice.patientId && viewer.role !== "admin")) return null;
    }

    // Get clinic and patient details for the share page
    const clinic = invoice.clinicId ? await ctx.db.get(invoice.clinicId as Id<"clinics">) : null;
    const patient = await ctx.db.get(invoice.patientId);
    const physio = !clinic && invoice.physiotherapistId ? await ctx.db.get(invoice.physiotherapistId) : null;
    const fullName = (u: { firstName?: string; lastName?: string } | null) => [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim();
    
    const isOverdue = Date.now() > invoice.dueDate && invoice.status !== "paid";
    
    return {
      _id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      clinicName: clinic?.name,
      providerName: clinic?.name ?? (fullName(physio) || undefined),
      processingFeeAmount: invoice.paystackFeeAmount ?? undefined,
      clinicAddress: clinic?.address,
      clinicPhone: clinic?.contactPhone,
      patientName: fullName(patient) || 'Patient',
      patientEmail: patient?.email,
      patientPhone: patient?.phoneNumber,
      items: invoice.items,
      subtotalAmount: invoice.subtotalAmount,
      discountAmount: invoice.discountAmount,
      platformFeeAmount: invoice.platformFeeAmount ?? 0, // a physio's own invoices carry no platform fee
      totalAmount: invoice.totalAmount,
      status: invoice.status,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      notes: invoice.notes,
      isOverdue,
      currency: invoice.currency,
      paymentMethod: invoice.paymentMethod,
      paymentDate: invoice.paymentDate,
    };
  },
});

/**
 * Enhanced payment processing with notifications
 */
export const processPatientPayment = mutation({
  args: {
    invoiceId: v.id("invoices"),
    paymentMethod: v.string(),
    paymentReference: v.string(),
    paymentAmount: v.optional(v.number()), // For partial payments
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new Error("Invoice not found");
    }

    if (invoice.status === "paid") {
      throw new Error("This invoice has already been paid");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    // Recording a payment by hand is for staff only. Patients pay through Paystack, which
    // verifies the money arrived before the invoice is marked paid.
    await assertCanRecordManualPayment(ctx, user, invoice);

    const paymentAmount = args.paymentAmount || invoice.totalAmount;
    const isFullPayment = paymentAmount >= invoice.totalAmount;
    
    // Update invoice with payment details
    const updates: any = {
      paymentMethod: args.paymentMethod,
      paymentDate: Date.now(),
      paidAmount: (invoice.paidAmount || 0) + paymentAmount,
    };

    if (isFullPayment) {
      updates.status = "paid";
    } else {
      updates.status = "partial_payment";
    }

    await ctx.db.patch(args.invoiceId, updates);

    // Get clinic and patient details for notifications
    const patient = await ctx.db.get(invoice.patientId);
    const clinic = invoice.clinicId ? await ctx.db.get(invoice.clinicId as Id<"clinics">) : null;

    // Get physiotherapist details from clinic
    const physiotherapistProfile = invoice.clinicId
      ? await ctx.db
          .query("physiotherapistProfiles")
          .withIndex("by_clinic_id", (q) => q.eq("clinicId", invoice.clinicId as Id<"clinics">))
          .first()
      : null;

    // Create payment confirmation notification for patient
    await insertNotification(ctx, {
      userId: invoice.patientId,
      type: "payment_confirmed" as any,
      priority: "medium",
      status: "pending",
      payload: {
        title: isFullPayment ? "Payment Confirmed" : "Partial Payment Received",
        body: `Your ${isFullPayment ? 'payment' : 'partial payment'} of ₦${(paymentAmount / 100).toLocaleString()} for invoice #${invoice.invoiceNumber} has been processed successfully`,
        data: {
          entityId: args.invoiceId,
          entityType: "invoice",
          actionUrl: `/dashboard/patient/invoices/${args.invoiceId}`,
          paymentAmount,
          isFullPayment,
        },
      },
      createdAt: Date.now(),
    });

    // Create notification for physiotherapist if found
    if (physiotherapistProfile) {
      await insertNotification(ctx, {
        userId: physiotherapistProfile.userId,
        type: "payment_received" as any,
        priority: "medium",
        status: "pending",
        payload: {
          title: "Payment Received",
          body: `${patient?.firstName} ${patient?.lastName} paid ₦${(paymentAmount / 100).toLocaleString()} for invoice #${invoice.invoiceNumber}`,
          data: {
            entityId: args.invoiceId,
            entityType: "invoice",
            actionUrl: `/dashboard/physiotherapist/billing`,
            paymentAmount,
            patientName: `${patient?.firstName} ${patient?.lastName}`,
          },
        },
        createdAt: Date.now(),
      });
    }

    return {
      success: true,
      message: isFullPayment ? "Payment processed successfully" : "Partial payment recorded",
      isFullPayment,
      remainingAmount: isFullPayment ? 0 : invoice.totalAmount - (invoice.paidAmount || 0) - paymentAmount,
    };
  },
});

/**
 * Record a payment from the physiotherapist dashboard (full or partial)
 * Proxies to processPatientPayment to reuse validation and notifications.
 */
/**
 * An independent physio records money a patient has already paid them (cash, transfer, POS),
 * without sending an invoice first (owner, 8 Dec 2026). It's saved as a paid invoice with a
 * receipt for the patient, so it shows in billing, earnings and the patient's record. Rehabify
 * patients pay through Rehabify, and a clinic's patients are recorded in the clinic's Billing.
 */
export const recordPaymentReceived = mutation({
  args: {
    patientId: v.id("users"),
    amountNaira: v.number(),
    description: v.optional(v.string()),
    method: v.union(v.literal("cash"), v.literal("bank_transfer"), v.literal("pos"), v.literal("other")),
    paidAt: v.optional(v.number()),
    appointmentId: v.optional(v.id("appointments")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new ConvexError("Please sign in again.");
    const physio = await ctx.db.query("users").withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject)).unique();
    if (!physio || physio.role !== "physiotherapist") throw new ConvexError("Only physiotherapists can record payments here.");
    const relationship = await findRelationship(ctx, physio._id, args.patientId);
    if (!relationship || relationship.status !== "active") throw new ConvexError("This isn't one of your patients.");
    if (relationship.clinicId) throw new ConvexError("This is your clinic's patient: record the payment in the clinic's Billing.");
    if (await isRehabifyCare(ctx, args.patientId, physio._id)) {
      throw new ConvexError("This is a Rehabify patient, so they pay through Rehabify, not to you directly.");
    }
    const amountKobo = Math.round(args.amountNaira * 100);
    if (!Number.isFinite(amountKobo) || amountKobo <= 0 || amountKobo > 1_000_000_000) throw new ConvexError("Enter the amount you received.");
    const now = Date.now();
    const paidAt = args.paidAt ?? now;
    if (!Number.isFinite(paidAt) || paidAt > now + 60 * 60 * 1000 || paidAt < now - 365 * 24 * 60 * 60 * 1000) {
      throw new ConvexError("Pick when you were paid: today or in the last year.");
    }
    if (args.appointmentId) {
      const visit = await ctx.db.get(args.appointmentId);
      if (!visit || visit.patientId !== args.patientId || visit.physiotherapistId !== physio._id) throw new ConvexError("That visit isn't one of this patient's visits with you.");
    }
    const description = args.description?.trim().slice(0, 200) || "Physiotherapy session";
    const { invoiceId, invoiceNumber } = await insertPhysioInvoice(ctx, physio, {
      patientId: args.patientId,
      items: [{ description, quantity: 1, unitPrice: amountKobo, totalPrice: amountKobo }],
      dueDate: paidAt,
      appointmentIds: args.appointmentId ? [args.appointmentId] : undefined,
      notify: false,
    });
    const invoice = await ctx.db.get(invoiceId);
    if (!invoice) throw new ConvexError("Couldn't save the payment. Please try again.");
    await settlePhysioInvoiceOffline(ctx, physio, invoice, args.method, paidAt);
    return { invoiceId, invoiceNumber };
  },
});

export const recordPayment = mutation({
  args: {
    invoiceId: v.id("invoices"),
    paymentAmount: v.number(),
    paymentMethod: v.string(),
    paymentReference: v.optional(v.string()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Authenticate and ensure physiotherapist role
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();
    if (!user) throw new Error("User not found");

    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) throw new Error("Invoice not found");
    if (invoice.status === "paid") throw new ConvexError("This invoice is already paid.");
    // Same rule as every hand-recorded payment: the issuing physio, their clinic, or an admin
    await assertCanRecordManualPayment(ctx, user, invoice);

    const ref = args.paymentReference || `REC-${Date.now()}`;
    const alreadyPaid = invoice.paidAmount || 0;
    const remaining = Math.max(0, invoice.totalAmount - alreadyPaid);
    const amt = Math.max(0, Math.min(args.paymentAmount, remaining));
    const isFullPayment = amt >= remaining;

    // Update invoice
    const paidAt = Date.now();
    const updates: any = {
      paymentMethod: args.paymentMethod,
      paymentReference: ref,
      paymentDate: paidAt,
      paidAmount: alreadyPaid + amt,
      status: isFullPayment ? "paid" : "partial_payment",
    };
    await ctx.db.patch(args.invoiceId, updates);
    await alertManualPayment(ctx, user, invoice, amt, args.paymentMethod);
    // The patient gets a receipt for money they paid in person too
    const recordedBy =
      user.role === "admin"
        ? "Rehabify"
        : invoice.clinicId
          ? (await ctx.db.get(invoice.clinicId))?.name ?? "Your clinic"
          : [user.firstName, user.lastName].filter(Boolean).join(" ") || "Your physiotherapist";
    await issueManualInvoiceReceipt(ctx, invoice, { amountKobo: amt, method: args.paymentMethod, paidAt, recordedBy });
    if (isFullPayment) {
      // Paid by hand: the online link must not collect again, and a referrer's commission waits
      // for an admin's approval
      await closeInvoicePaymentLinks(ctx, args.invoiceId);
      await recordInvoicePartnerCommission(ctx, {
        invoice,
        paidKobo: invoice.subtotalAmount > 0 ? invoice.subtotalAmount : invoice.totalAmount,
        paymentReference: await manualPaymentReference(ctx, args.invoiceId, paidAt),
        verified: false,
      });
    }

    // Notifications
    const patient = await ctx.db.get(invoice.patientId);
    const physiotherapistProfile = await ctx.db
      .query("physiotherapistProfiles")
      .withIndex("by_user_id", (q: any) => q.eq("userId", user._id))
      .unique();

    await insertNotification(ctx, {
      userId: invoice.patientId,
      type: "payment_confirmed" as any,
      priority: "medium",
      status: "pending",
      payload: {
        title: isFullPayment ? "Payment Confirmed" : "Partial Payment Recorded",
        body: `Your ${isFullPayment ? 'payment' : 'partial payment'} of ₦${(amt / 100).toLocaleString()} for invoice #${invoice.invoiceNumber} has been recorded`,
        data: {
          entityId: args.invoiceId,
          entityType: "invoice",
          paymentAmount: amt,
          isFullPayment,
        },
      },
      createdAt: Date.now(),
    });

    if (physiotherapistProfile) {
      await insertNotification(ctx, {
        userId: user._id,
        type: "payment_received" as any,
        priority: "medium",
        status: "pending",
        payload: {
          title: "Payment Recorded",
          body: `${patient?.firstName || 'Patient'} ${patient?.lastName || ''} paid ₦${(amt / 100).toLocaleString()} for invoice #${invoice.invoiceNumber}`,
          data: {
            entityId: args.invoiceId,
            entityType: "invoice",
            paymentAmount: amt,
          },
        },
        createdAt: Date.now(),
      });
    }

    return { success: true, paymentReference: ref, isFullPayment } as const;
  },
});

/**
 * Helper function to generate unique invoice number
 */
async function generateInvoiceNumber(ctx: any, clinicId?: string) {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  
  // Get clinic prefix or use default
  let prefix = "RH";
  if (clinicId) {
    const clinic = await ctx.db.get(clinicId);
    if (clinic?.name) {
      prefix = clinic.name.substring(0, 2).toUpperCase();
    }
  }
  
  // Find the next sequential number for this month
  const startOfMonth = new Date(year, now.getMonth(), 1).getTime();
  const endOfMonth = new Date(year, now.getMonth() + 1, 0, 23, 59, 59).getTime();
  
  const existingInvoices = await ctx.db
    .query("invoices")
    .filter((q: any) => 
      q.and(
        q.gte(q.field("issueDate"), startOfMonth),
        q.lte(q.field("issueDate"), endOfMonth)
      )
    )
    .collect();
  
  const sequenceNumber = String(existingInvoices.length + 1).padStart(4, '0');
  
  return `${prefix}-${year}${month}-${sequenceNumber}`;
}

/**
 * Update invoice status after payment
 */
export const updateInvoiceStatus = internalMutation({
  args: {
    invoiceId: v.id("invoices"),
    status: v.union(v.literal("paid"), v.literal("failed"), v.literal("sent")),
    paymentReference: v.optional(v.string()),
    paidAmount: v.optional(v.number())
  },
  handler: async (ctx, args) => {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new Error("Invoice not found");
    }

    const updateData: any = {
      status: args.status
    };

    if (args.paymentReference) {
      updateData.paymentReference = args.paymentReference;
    }

    if (args.status === "paid" && args.paidAmount) {
      updateData.paidAmount = args.paidAmount;
      updateData.paymentDate = Date.now();
    }

    await ctx.db.patch(args.invoiceId, updateData);

    return { success: true };
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Correcting mistakes on an invoice (physio portal): edit an unpaid invoice, cancel it, or
// undo a payment recorded by hand. A physio's own invoices, or their clinic's with Billing.
// ─────────────────────────────────────────────────────────────────────────────

/** Payment methods a person records by hand (cash, transfer, POS), as opposed to Paystack or MediLoan. */
const ONLINE_METHODS = new Set(["paystack", "card", "mediloan", "ussd"]);

/** The invoice, if the signed-in physio may correct it. */
async function correctableInvoice(ctx: MutationCtx, invoiceId: Id<"invoices">) {
  const user = await getAuthenticatedUser(ctx);
  if (user.role !== "physiotherapist") throw new ConvexError("Only physiotherapists can change invoices here.");
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice) throw new ConvexError("Invoice not found");
  if (isRehabifyCareInvoice(invoice)) {
    throw new ConvexError("This session was paid through Rehabify at Rehabify's price, so it can't be changed here.");
  }
  if (invoice.clinicId) {
    // The clinic administers its invoices: clinicians only with Billing in their role
    await requireClinicCareAccess(ctx, user, invoice.clinicId, { area: "billing", allowBillingReadOnly: true });
  } else if (invoice.physiotherapistId !== user._id) {
    throw new ConvexError("Invoice not found");
  }
  return { user, invoice };
}

/** Money has moved on this invoice (online, by loan, or partly by hand): it can't simply be changed. */
async function assertNothingPaid(ctx: MutationCtx, invoice: Doc<"invoices">, what: string) {
  if (invoice.status === "paid") {
    throw new ConvexError(`This invoice is paid, so it can't be ${what}. If it was recorded as paid by mistake, undo that first.`);
  }
  if (invoice.status === "void") throw new ConvexError("This invoice was cancelled. Create a new one instead.");
  if (invoice.status === "partial_payment" || (invoice.paidAmount ?? 0) > 0) {
    throw new ConvexError(`Part of this invoice has been paid, so it can't be ${what}. Undo the recorded payment first, or contact Rehabify support.`);
  }
  const payments = await ctx.db
    .query("payments")
    .withIndex("by_invoice_id", (q) => q.eq("invoiceId", invoice._id))
    .collect();
  if (payments.some((p) => p.status === "completed")) {
    throw new ConvexError("A payment has gone through on this invoice. Contact Rehabify support.");
  }
  const loans = await ctx.db
    .query("loanApplications")
    .withIndex("by_invoice", (q) => q.eq("invoiceId", invoice._id))
    .collect();
  if (loans.some((loan) => !["declined", "expired", "cancelled", "failed"].includes(String(loan.status)))) {
    throw new ConvexError(`The patient has a MediLoan for this invoice, so it can't be ${what}. Contact Rehabify support.`);
  }
}

/** The patient hears about a corrected or cancelled invoice. */
async function tellPatientAboutInvoice(ctx: MutationCtx, invoice: Doc<"invoices">, title: string, body: string) {
  await insertNotification(ctx, {
    userId: invoice.patientId,
    type: "invoice_created" as any,
    priority: "medium",
    status: "pending",
    payload: {
      title,
      body,
      data: { entityId: invoice._id, entityType: "invoice", actionUrl: `/dashboard/patient/invoices/${invoice._id}` },
    },
    createdAt: Date.now(),
  });
}

/** Reverses every partner commission recorded for hand-recorded payments on this invoice. */
async function reverseManualCommissions(ctx: MutationCtx, invoiceId: Id<"invoices">, reason: string) {
  const prefix = `manual:${invoiceId}`;
  const rows = await ctx.db
    .query("partnerCommissions")
    .withIndex("by_payment_reference", (q) => q.gte("paymentReference", prefix).lt("paymentReference", `${prefix};`))
    .collect();
  for (const reference of new Set(rows.map((row) => row.paymentReference).filter((ref): ref is string => Boolean(ref)))) {
    await reverseCommissionsForPayment(ctx, reference, reason);
  }
}

/**
 * The reference a hand-recorded payment's commission is kept under. After an undo the first
 * one is reversed, so a new payment gets its own reference and earns again.
 */
async function manualPaymentReference(ctx: MutationCtx, invoiceId: Id<"invoices">, at: number) {
  const earlier = await ctx.db
    .query("partnerCommissions")
    .withIndex("by_payment_reference", (q) => q.eq("paymentReference", `manual:${invoiceId}`))
    .first();
  return earlier?.status === "reversed" ? `manual:${invoiceId}:${at}` : `manual:${invoiceId}`;
}

/** An invoice as the edit form needs it (amounts in naira), or null when this physio can't change it. */
export const getInvoiceForEdit = query({
  args: { invoiceId: v.id("invoices") },
  handler: async (ctx, args) => {
    const user = await getAuthenticatedUser(ctx).catch(() => null);
    if (!user || user.role !== "physiotherapist") return null;
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || isRehabifyCareInvoice(invoice)) return null;
    if (!inInvoiceScope(invoice, user._id, await billingClinicOf(ctx, user))) return null;
    const paid = invoice.status === "paid" || invoice.status === "partial_payment";
    return {
      _id: invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      clinicInvoice: Boolean(invoice.clinicId),
      items: invoice.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        unitPriceNaira: Math.round(item.unitPrice) / 100,
      })),
      discountNaira: (invoice.discountAmount ?? 0) / 100,
      dueDate: invoice.dueDate,
      paymentMethod: invoice.paymentMethod ?? null,
      // Recorded by hand, so it can be undone (online and MediLoan payments can't)
      paidByHand:
        paid &&
        !ONLINE_METHODS.has(String(invoice.paymentMethod ?? "")) &&
        !String(invoice.paymentReference ?? "").startsWith("MEDILOAN_") &&
        !invoice.payoutRoute &&
        !(invoice.refundedAmount ?? 0),
    };
  },
});

/** Correct the lines (services, quantities, prices) or due date of an unpaid invoice. It keeps its number. */
export const updateMyInvoice = mutation({
  args: {
    invoiceId: v.id("invoices"),
    items: v.array(v.object({ description: v.string(), quantity: v.number(), unitPrice: v.number() })),
    dueDate: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { user, invoice } = await correctableInvoice(ctx, args.invoiceId);
    await assertNothingPaid(ctx, invoice, "changed");

    if (args.items.length === 0 || args.items.length > 20) throw new ConvexError("An invoice needs 1 to 20 lines.");
    const items = args.items.map((item) => {
      const description = item.description.trim().slice(0, 200);
      const quantity = Math.round(item.quantity);
      const unitPrice = Math.round(item.unitPrice * 100);
      if (!description) throw new ConvexError("Each line needs a description.");
      if (!(quantity >= 1 && quantity <= 100)) throw new ConvexError("Quantities are 1 to 100.");
      if (!(unitPrice > 0 && unitPrice <= 1_000_000_000)) throw new ConvexError("Each line needs an amount.");
      return { description, quantity, unitPrice, totalPrice: unitPrice * quantity };
    });
    const subtotal = items.reduce((sum, item) => sum + item.totalPrice, 0);
    if (args.dueDate !== undefined && (!Number.isFinite(args.dueDate) || args.dueDate < Date.now() - 24 * 60 * 60 * 1000)) {
      throw new ConvexError("Pick a due date from today onwards.");
    }

    let money: Partial<Doc<"invoices">>;
    if (invoice.clinicId) {
      // The clinic's split for this patient (their own, or a Rehabify referral)
      const source = invoice.patientSource === "rehabify_referral" ? "rehabify_referral" : "clinic_direct";
      money = await clinicInvoiceMoney(ctx, source, subtotal, invoice.relatedAppointmentIds?.length ?? 0);
    } else {
      // A physio's own patient: all theirs; Paystack's card fee is added at checkout (as createInvoice)
      const discount = invoice.discountAmount ?? 0;
      if (discount >= subtotal) throw new ConvexError("The discount on this invoice is more than the new total. Lower it first, or create a new invoice.");
      const base = subtotal - discount;
      const paystackPercentageFee = Math.round(base * 0.015);
      const paystackFlatFee = 10000;
      money = {
        subtotalAmount: subtotal,
        discountAmount: discount,
        platformFeeAmount: 0,
        paystackFeeAmount: paystackPercentageFee + paystackFlatFee,
        totalAmount: base,
        physiotherapistShare: base,
        platformShare: 0,
        feeBreakdown: {
          subtotal,
          discount,
          platformFee: 0,
          paystackPercentage: paystackPercentageFee,
          paystackFlat: paystackFlatFee,
          total: base + paystackPercentageFee + paystackFlatFee,
          physiotherapistEarnings: base,
        },
      };
    }

    // A link made for the old amount must not be paid: it's closed and the next one uses the new amount
    await closeInvoicePaymentLinks(ctx, invoice._id);
    await ctx.db.patch(invoice._id, {
      items,
      ...money,
      ...(args.dueDate !== undefined ? { dueDate: args.dueDate } : {}),
      paymentLinkSubaccount: undefined,
    });
    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      action: "invoice_corrected",
      targetEntityType: "invoice",
      targetEntityId: invoice._id,
      timestamp: Date.now(),
      details: {
        invoiceNumber: invoice.invoiceNumber,
        before: { items: invoice.items, totalAmount: invoice.totalAmount, dueDate: invoice.dueDate },
        after: { items, totalAmount: money.totalAmount, dueDate: args.dueDate ?? invoice.dueDate },
      },
    });
    const amount = `₦${((money.totalAmount ?? subtotal) / 100).toLocaleString("en-NG")}`;
    await tellPatientAboutInvoice(
      ctx,
      invoice,
      "Invoice corrected",
      `Invoice #${invoice.invoiceNumber} was corrected and is now ${amount}. If you had a payment link for it, use the new one.`
    );
    return { success: true };
  },
});

/** Cancel an unpaid invoice (e.g. raised for the wrong patient or service). */
export const cancelMyInvoice = mutation({
  args: { invoiceId: v.id("invoices"), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { user, invoice } = await correctableInvoice(ctx, args.invoiceId);
    await assertNothingPaid(ctx, invoice, "cancelled");
    await ctx.db.patch(invoice._id, { status: "void" });
    await closeInvoicePaymentLinks(ctx, invoice._id);
    const reason = args.reason?.trim().slice(0, 300) || undefined;
    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      action: "invoice_cancelled",
      targetEntityType: "invoice",
      targetEntityId: invoice._id,
      timestamp: Date.now(),
      details: { invoiceNumber: invoice.invoiceNumber, totalAmount: invoice.totalAmount, reason },
    });
    await tellPatientAboutInvoice(
      ctx,
      invoice,
      "Invoice cancelled",
      `Invoice #${invoice.invoiceNumber} was cancelled, so there's nothing to pay on it.${reason ? ` ${reason}` : ""}`
    );
    return { success: true };
  },
});

/**
 * Undo a payment recorded by hand by mistake (cash, transfer, POS). Online and MediLoan payments
 * are refunded instead. The invoice goes back to unpaid.
 */
export const undoMyRecordedPayment = mutation({
  args: { invoiceId: v.id("invoices") },
  handler: async (ctx, args) => {
    const { user, invoice } = await correctableInvoice(ctx, args.invoiceId);
    if (invoice.status !== "paid" && invoice.status !== "partial_payment") {
      throw new ConvexError("No payment is recorded on this invoice.");
    }
    const payments = await ctx.db
      .query("payments")
      .withIndex("by_invoice_id", (q) => q.eq("invoiceId", invoice._id))
      .collect();
    const online =
      ONLINE_METHODS.has(String(invoice.paymentMethod ?? "")) ||
      String(invoice.paymentReference ?? "").startsWith("MEDILOAN_") ||
      Boolean(invoice.payoutRoute) ||
      (invoice.refundedAmount ?? 0) > 0 ||
      payments.some((p) => p.status === "completed");
    if (online) {
      throw new ConvexError("This invoice was paid online or by MediLoan, so it can't be undone here. Contact Rehabify support about a refund.");
    }
    await ctx.db.patch(invoice._id, {
      status: "sent",
      paidAmount: 0,
      paymentMethod: undefined,
      paymentDate: undefined,
      paymentReference: undefined,
    });
    await reverseManualCommissions(ctx, invoice._id, "Payment recorded by mistake was undone");
    await ctx.db.insert("auditLogs", {
      actorUserId: user._id,
      action: "invoice_payment_undone",
      targetEntityType: "invoice",
      targetEntityId: invoice._id,
      timestamp: Date.now(),
      details: {
        invoiceNumber: invoice.invoiceNumber,
        method: invoice.paymentMethod,
        paidAmount: invoice.paidAmount ?? invoice.totalAmount,
        recordedAt: invoice.paymentDate,
      },
    });
    await tellPatientAboutInvoice(
      ctx,
      invoice,
      "Invoice reopened",
      `A payment on invoice #${invoice.invoiceNumber} was recorded by mistake and has been removed, so it shows as unpaid again.`
    );
    return { success: true };
  },
});
