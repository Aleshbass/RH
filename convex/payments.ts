import { insertNotification } from "./helpers/pushNotify";
import { mutation, query, action, internalMutation, internalQuery, MutationCtx, internalAction } from "./_generated/server";
import { ConvexError, v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { requireAdmin } from "./helpers/partnerAccess";
import { mainAccountChargeKobo, paystackRequest } from "./clinicBilling";
import { Id, Doc } from "./_generated/dataModel";
import { getService } from "../lib/rehabify-services";
import { api } from "./_generated/api";
import { internal } from "./_generated/api";
import { closeInvoicePaymentLinks } from "./helpers/paymentLinks";
import { recordInvoicePartnerCommission } from "./helpers/partnerLedger";
import { issueReceipt } from "./helpers/receipts";
import { recordProviderSplitFee, rehabifySubaccountCodes } from "./helpers/paystackRouting";
import { auditAdminCall } from "./helpers/adminAudit";

// Payment status enum (aligned with schema.payments.status)
const paymentStatus = v.union(
  v.literal("pending"),
  v.literal("processing"),
  v.literal("completed"),
  v.literal("failed"),
  v.literal("cancelled")
);

// Payment method enum
const paymentMethod = v.union(
  v.literal("paystack"),
  v.literal("bank_transfer"),
  v.literal("cash")
);

/**
 * Internal mutation to create payment record
 */
export const createPaymentRecord = mutation({
  args: {
    invoiceId: v.id("invoices"),
    reference: v.string(),
    amount: v.number(),
    paymentMethod: v.string()
  },
  returns: v.object({
    success: v.boolean(),
    paymentId: v.optional(v.id("payments")),
    message: v.string()
  }),
  handler: async (ctx, args) => {
    // Get authenticated user
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      return { success: false, message: "Not authenticated" };
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      return { success: false, message: "User not found" };
    }

    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice || (invoice.patientId !== user._id && user.role !== "admin")) {
      return { success: false, message: "Invoice not found" };
    }
    if (invoice.status === "paid" || invoice.status === "void") {
      return { success: false, message: "This invoice can't be paid" };
    }
    // The checkout route's reference format, used once, for at least what the invoice is owed:
    // the record can't be pointed at someone else's payment or set below the amount due.
    if (!/^INV_[A-Za-z0-9_-]+$/.test(args.reference)) {
      return { success: false, message: "Invalid payment reference" };
    }
    const existing = await ctx.db
      .query("payments")
      .withIndex("by_paystack_reference", (q) => q.eq("paystackReference", args.reference))
      .first();
    if (existing) {
      return { success: false, message: "This payment reference is already in use" };
    }
    if (!Number.isInteger(args.amount) || args.amount < invoiceMinimumDueKobo(invoice)) {
      return { success: false, message: "Payment amount doesn't match the invoice" };
    }

    // Create payment record
    const paymentId = await ctx.db.insert("payments", {
      invoiceId: args.invoiceId,
      userId: user._id,
      amount: args.amount,
      currency: "NGN",
      paymentMethod: args.paymentMethod as any,
      status: "pending" as const,
      paystackReference: args.reference,
      transactionReference: args.reference,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    // Update invoice with payment reference
    await ctx.db.patch(args.invoiceId, {
      paymentReference: args.reference
    });

    return {
      success: true,
      paymentId,
      message: "Payment record created"
    };
  }
});

/**
 * Initialize Paystack payment (Server Action)
 */
export const initializePaystackPayment = internalAction({
  args: {
    reference: v.string(),
    amount: v.number(), // In kobo
    email: v.string(),
    metadata: v.any(),
    callback_url: v.string()
  },
  returns: v.object({
    success: v.boolean(),
    authorizationUrl: v.optional(v.string()),
    reference: v.optional(v.string()),
    error: v.optional(v.string())
  }),
  handler: async (ctx, args) => {
    const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

    if (!PAYSTACK_SECRET) {
      console.error("Paystack secret key not configured");
      return { success: false, error: "Payment service not configured" };
    }

    try {
      // Optional split to physiotherapist subaccount
      let subaccountCode: string | null = null;
      let platformShareKobo = 0;
      try {
        const invoiceId = (args.metadata as any)?.invoiceId;
        if (invoiceId) {
          const invoice = await ctx.runQuery(internal.billing.getInvoiceByIdInternal, { invoiceId });
          if (invoice && invoice.physiotherapistId) {
            const bankDetails = await ctx.runQuery(api.paystack.getPhysiotherapistBankDetails, {
              physiotherapistId: invoice.physiotherapistId,
            });
            subaccountCode = bankDetails?.subaccountCode || null;
          }
          // Determine platform fee (kobo)
          platformShareKobo = (invoice as any)?.feeBreakdown?.platformFee || (invoice as any)?.platformFeeAmount || 100000;
        }
      } catch (e) {
        console.warn("initializePayment: could not resolve subaccount/platform fee", e);
      }

      // Build Paystack payload
      const payload: any = {
        reference: args.reference,
        amount: args.amount, // native kobo
        email: args.email,
        callback_url: args.callback_url,
        metadata: {
          ...args.metadata,
          custom_fields: []
        }
      };

      if (subaccountCode) {
        payload.subaccount = subaccountCode;
        payload.transaction_charge = platformShareKobo; // Flat platform fee in kobo
      }

      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${PAYSTACK_SECRET}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      const data = await response.json();

      if (data.status) {
        return {
          success: true,
          authorizationUrl: data.data.authorization_url,
          reference: data.data.reference || args.reference
        };
      } else {
        console.error("Paystack initialization failed:", data);
        return {
          success: false,
          error: data.message || "Payment initialization failed"
        };
      }
    } catch (error) {
      console.error("Paystack API error:", error);
      return {
        success: false,
        error: "Payment service unavailable"
      };
    }
  }
});

/**
 * Verify an invoice payment with Paystack (the /payment/callback page calls this, so it works
 * even if the webhook is late). Only invoice references (INV_/CLN_/PHY_) are handled, the
 * amount is checked against the invoice, and only the invoice id is returned.
 */
export const verifyPaystackTransaction = action({
  args: {
    reference: v.string()
  },
  returns: v.object({
    success: v.boolean(),
    status: v.optional(v.string()),
    amount: v.optional(v.number()),
    metadata: v.optional(v.any()),
    error: v.optional(v.string())
  }),
  // Annotated so the generated api type doesn't depend on itself through runMutation
  handler: async (ctx, args): Promise<{ success: boolean; status?: string; amount?: number; metadata?: any; error?: string }> => {
    const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;

    if (!PAYSTACK_SECRET) {
      console.error("Paystack secret key not configured");
      return { success: false, error: "Payment service not configured" };
    }
    const reference = args.reference.trim();
    if (!isInvoicePaymentReference(reference)) {
      return { success: false, error: "Unknown payment reference" };
    }

    try {
      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        method: "GET",
        headers: {
          "Authorization": `Bearer ${PAYSTACK_SECRET}`
        },
        signal: AbortSignal.timeout(15_000),
      });

      const data = await response.json();

      if (data.status && data.data) {
        const transaction = data.data;

        if (transaction.status === "success" || transaction.status === "failed") {
          const result = await ctx.runMutation(internal.payments.updatePaymentStatus, {
            paystackReference: reference,
            status: transaction.status === "success" ? "completed" : "failed",
            paystackData: paystackEvidence(transaction),
          });
          if (transaction.status === "success" && !result.success) {
            return { success: false, status: "under_review", error: "We received your payment but couldn't match it to the invoice. Our team will check it." };
          }
          return {
            success: true,
            status: transaction.status,
            amount: transaction.amount,
            metadata: result.invoiceId ? { invoiceId: result.invoiceId } : undefined,
          };
        }

        // pending / ongoing / processing (bank transfer, USSD): not final yet
        return { success: true, status: transaction.status, amount: transaction.amount };
      } else {
        return {
          success: false,
          error: data.message || "Verification failed"
        };
      }
    } catch (error) {
      console.error("Paystack verification error:", error);
      return {
        success: false,
        error: "Verification service unavailable"
      };
    }
  }
});

/**
 * Update patient balance after successful payment (internal: only called after a verified payment)
 */
export const updatePatientBalance = internalMutation({
  args: {
    invoiceId: v.id("invoices"),
    amountPaid: v.number()
  },
  handler: async (ctx, args) => {
    await applyPatientBalanceUpdate(ctx, args);
  }
});

async function applyPatientBalanceUpdate(
  ctx: MutationCtx,
  args: { invoiceId: Id<"invoices">; amountPaid: number }
) {
  {
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) return;

    // Patient balances are derived from invoices; patientProfiles has no balance field, and
    // patching one would fail schema validation and roll back the payment that triggered it.
    // Only record the event.
    await ctx.db.insert("analytics_events", {
      type: "balance_updated",
      userId: invoice.patientId,
      clinicId: invoice.clinicId,
      timestamp: Date.now(),
      metadata: {
        status: "completed",
        details: {
          invoiceId: args.invoiceId,
          amountPaid: args.amountPaid,
        }
      }
    });
  }
}

const paymentStatusResult = v.object({
  success: v.boolean(),
  message: v.string(),
  paymentId: v.optional(v.id("payments")),
  invoiceId: v.optional(v.id("invoices"))
});

/**
 * Update payment and invoice status (internal: callers must have verified the payment first)
 */
export const updatePaymentStatus = internalMutation({
  args: {
    paystackReference: v.string(),
    status: v.string(),
    paystackData: v.optional(v.any())
  },
  returns: paymentStatusResult,
  handler: async (ctx, args) => applyPaymentStatus(ctx, args),
});

async function verifyPaystackSignature(rawBody: string, signature: string) {
  const secret = process.env.PAYSTACK_WEBHOOK_SECRET || process.env.PAYSTACK_SECRET_KEY;
  if (!secret || !signature) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"]
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const expected = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (expected.length !== signature.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) {
    mismatch |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return mismatch === 0;
}

/**
 * Record a Paystack charge webhook. The raw body and Paystack signature are verified here,
 * inside Convex, so this public entry point cannot be used to mark arbitrary payments paid.
 */
export const recordPaystackChargeWebhook = mutation({
  args: {
    rawBody: v.string(),
    signature: v.string(),
  },
  returns: paymentStatusResult,
  handler: async (ctx, args) => {
    if (!(await verifyPaystackSignature(args.rawBody, args.signature))) {
      throw new Error("Invalid Paystack webhook signature");
    }

    let payload: any;
    try {
      payload = JSON.parse(args.rawBody);
    } catch {
      throw new Error("Invalid webhook payload");
    }

    const data = payload?.data ?? {};
    const reference = typeof data.reference === "string" ? data.reference : "";
    if (!reference) {
      return { success: false, message: "Missing payment reference" };
    }

    if (payload.event === "charge.success") {
      return await applyPaymentStatus(ctx, {
        paystackReference: reference,
        status: "completed",
        paystackData: paystackEvidence(data),
      });
    }

    if (payload.event === "charge.failed") {
      return await applyPaymentStatus(ctx, {
        paystackReference: reference,
        status: "failed",
        paystackData: { status: data.status },
      });
    }

    return { success: false, message: `Unhandled event ${payload.event}` };
  },
});

/** The fields of a Paystack transaction (webhook data or /transaction/verify) we act on. */
export function paystackEvidence(data: any): PaystackEvidence {
  const subaccount = typeof data?.subaccount?.subaccount_code === "string" ? data.subaccount.subaccount_code : "";
  return {
    amount: typeof data?.amount === "number" ? data.amount : undefined,
    currency: typeof data?.currency === "string" ? data.currency : undefined,
    channel: typeof data?.channel === "string" ? data.channel : undefined,
    paid_at: typeof data?.paid_at === "string" ? data.paid_at : undefined,
    customer_email: typeof data?.customer?.email === "string" ? data.customer.email : undefined,
    subaccount_code: subaccount || undefined,
    metadata_invoice_id: typeof data?.metadata?.invoiceId === "string" ? data.metadata.invoiceId : undefined,
    status: typeof data?.status === "string" ? data.status : undefined,
    fees: typeof data?.fees === "number" ? data.fees : undefined,
  };
}

/** References of invoice payments (patient checkout, clinic and physio payment links). */
const INVOICE_REFERENCE = /^(INV|CLN|PHY)_[A-Za-z0-9_-]+$/;

export function isInvoicePaymentReference(reference: string): boolean {
  return INVOICE_REFERENCE.test(reference);
}

/** The least a genuine checkout for this invoice can charge (kobo). */
function invoiceMinimumDueKobo(invoice: Doc<"invoices">): number {
  const total = invoice.feeBreakdown?.total ?? invoice.totalAmount;
  return Math.max(0, Math.round(total - (invoice.paidAmount ?? 0)));
}

export type PaystackEvidence = {
  amount?: number; // kobo actually charged
  currency?: string;
  channel?: string;
  paid_at?: string;
  customer_email?: string;
  /** Set when Paystack split the payment to the provider's subaccount */
  subaccount_code?: string;
  /** The invoiceId our server put in the checkout metadata */
  metadata_invoice_id?: string;
  status?: string;
  /** Paystack's fee on this payment (kobo), when it reported it */
  fees?: number;
};

async function logPaymentProblem(ctx: MutationCtx, action: string, reference: string, details: Record<string, unknown>) {
  console.error(`invoice_payment_${action}`, { reference, ...details });
  await ctx.db.insert("systemLogs", {
    type: "payment",
    timestamp: Date.now(),
    action: `invoice_payment_${action}`,
    targetEntityType: "payment_reference",
    targetEntityId: reference,
    details,
  });
}

/**
 * Applies verified Paystack evidence (webhook or server-side verify) to an invoice payment.
 * Idempotent: a payment is completed once; repeats and late "failed" events change nothing.
 * A "completed" result needs the charged amount and currency, so a payment row can never
 * mark an invoice paid for less than it owes.
 */
async function applyPaymentStatus(
  ctx: MutationCtx,
  args: { paystackReference: string; status: string; paystackData?: PaystackEvidence }
) {
  const payment = await ctx.db
    .query("payments")
    .withIndex("by_paystack_reference", (q) => q.eq("paystackReference", args.paystackReference))
    .first();

  if (!payment) {
    console.error("Payment not found for reference:", args.paystackReference);
    return { success: false, message: "Payment not found" };
  }

  // Already settled: Paystack retries and repeat verifications are no-ops
  if (payment.status === "completed") {
    return { success: true, message: "Payment already recorded", paymentId: payment._id, invoiceId: payment.invoiceId };
  }

  const evidence = args.paystackData ?? {};
  const now = Date.now();

  if (args.status !== "completed") {
    if (args.status === "failed" && (payment.status === "pending" || payment.status === "processing")) {
      await ctx.db.patch(payment._id, { status: "failed", updatedAt: now, metadata: { status: evidence.status } });
    }
    return { success: true, message: "Payment status updated", paymentId: payment._id, invoiceId: payment.invoiceId };
  }

  const invoice = (await ctx.db.get(payment.invoiceId as Id<"invoices">)) as Doc<"invoices"> | null;
  if (!invoice) {
    await logPaymentProblem(ctx, "invoice_missing", args.paystackReference, { paymentId: payment._id });
    return { success: false, message: "Invoice not found" };
  }

  const paidKobo = typeof evidence.amount === "number" ? Math.round(evidence.amount) : NaN;
  const minimumDue = invoiceMinimumDueKobo(invoice);
  if (evidence.currency !== "NGN" || !Number.isFinite(paidKobo) || paidKobo < payment.amount || paidKobo < minimumDue) {
    await logPaymentProblem(ctx, "amount_mismatch", args.paystackReference, {
      invoiceId: invoice._id,
      paidKobo,
      currency: evidence.currency,
      expectedKobo: Math.max(payment.amount, minimumDue),
    });
    return { success: false, message: "Paid amount doesn't cover the invoice" };
  }
  if (evidence.metadata_invoice_id && evidence.metadata_invoice_id !== String(invoice._id)) {
    await logPaymentProblem(ctx, "invoice_mismatch", args.paystackReference, {
      invoiceId: invoice._id,
      checkoutInvoiceId: evidence.metadata_invoice_id,
    });
    return { success: false, message: "Payment belongs to another invoice" };
  }

  await ctx.db.patch(payment._id, {
    status: "completed",
    updatedAt: now,
    metadata: {
      amount: paidKobo,
      currency: evidence.currency,
      channel: evidence.channel,
      paid_at: evidence.paid_at,
      customer_email: evidence.customer_email,
      subaccount_code: evidence.subaccount_code,
    },
  });

  // Money arrived for an invoice that was voided or already settled another way: keep the
  // payment on record for a refund instead of re-marking the invoice.
  if (invoice.status === "void" || invoice.status === "paid") {
    await logPaymentProblem(ctx, invoice.status === "void" ? "paid_after_void" : "paid_twice", args.paystackReference, {
      invoiceId: invoice._id,
      paidKobo,
    });
    return { success: true, message: "Payment recorded; invoice was already settled", paymentId: payment._id, invoiceId: payment.invoiceId };
  }

  // Paystack names the subaccount when it split the payment. Rehabify's own revenue sub-account
  // (money routing, helpers/paystackRouting.ts) is never the provider's: a payment split there is
  // held by Rehabify exactly as an unsplit one, so the provider is still paid out what they're owed.
  // (Invoice checkouts aren't routed today; this keeps it right if one ever is.)
  const rehabifyCodes = await rehabifySubaccountCodes(ctx);
  const providerSubaccount =
    evidence.subaccount_code && !rehabifyCodes.has(evidence.subaccount_code) ? evidence.subaccount_code : undefined;
  await ctx.db.patch(invoice._id, {
    status: "paid" as const,
    paymentDate: now,
    paymentMethod: payment.paymentMethod,
    paymentReference: args.paystackReference,
    paidAmount: (invoice.paidAmount ?? 0) + paidKobo,
    // Paystack names the subaccount when it split the payment to the provider's bank
    payoutRoute: providerSubaccount ? "split_to_provider" : "held_by_platform",
  });
  // Split to the clinic's or physio's own account while money routing is on: Rehabify's fee (the
  // main account's transaction_charge, less the Paystack fee it bore) stays in the Paystack
  // balance. Recorded so an admin can move it to Rehabify's bank (nothing when routing is off).
  if (providerSubaccount) {
    await recordProviderSplitFee(ctx, {
      reference: args.paystackReference,
      invoiceId: invoice._id,
      mainChargeKobo: mainAccountChargeKobo(invoice),
      paidKobo,
      paystackFeeKobo: evidence.fees,
    });
  }
  // A physio's own invoice (not Rehabify Care, not a clinic's) that Paystack couldn't split to
  // their bank: that money is entirely theirs, so it's owed now rather than when a linked
  // session is completed (appointments.ts skips invoices that already have a payout)
  const ownInvoice = !invoice.clinicId && invoice.physiotherapistId && !invoice.invoiceNumber?.startsWith("INV-MKT-");
  if (ownInvoice && !providerSubaccount && invoice.physiotherapistId && (invoice.physiotherapistShare ?? 0) > 0) {
    const existingPayout = await ctx.db
      .query("payouts")
      .withIndex("by_payout_invoice_id", (q) => q.eq("invoiceId", invoice._id))
      .first();
    if (!existingPayout) {
      await ctx.db.insert("payouts", {
        invoiceId: invoice._id,
        paymentId: payment._id,
        amount: Math.min(invoice.physiotherapistShare ?? 0, paidKobo),
        status: "pending",
        type: "physiotherapist_earning",
        userId: invoice.physiotherapistId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }
  // Any other open link for this invoice must not collect again
  await closeInvoicePaymentLinks(ctx, invoice._id, { keepReference: args.paystackReference });
  // In the patient's receipts list too (the email below is the existing invoice receipt)
  const payer = await ctx.db.get(invoice.patientId);
  await issueReceipt(ctx, {
    kind: "payment",
    payerUserId: invoice.patientId,
    email: payer?.email ?? evidence.customer_email,
    name: payer ? [payer.firstName, payer.lastName].filter(Boolean).join(" ") || undefined : undefined,
    relatedType: "invoice",
    relatedId: invoice._id,
    relationship: invoice.clinicId ? "clinic" : invoice.invoiceNumber?.startsWith("INV-MKT-") ? "rehabify_care" : "independent",
    description: `invoice ${invoice.invoiceNumber ?? ""}`.trim(),
    lines: [{ label: `Invoice ${invoice.invoiceNumber ?? ""}`.trim(), amountKobo: paidKobo }],
    reference: args.paystackReference,
    dedupeKey: args.paystackReference,
    paidAt: now,
    notify: false,
  });
  await applyPatientBalanceUpdate(ctx, { invoiceId: invoice._id, amountPaid: paidKobo });
  // A patient a partner or referring doctor sent us earns them a commission here too (e.g. a
  // referral routed to a clinic, paid on the clinic's invoice). Charged on the service, not fees.
  await recordInvoicePartnerCommission(ctx, {
    invoice,
    paidKobo: invoice.subtotalAmount > 0 ? Math.min(paidKobo, invoice.subtotalAmount) : paidKobo,
    paymentReference: args.paystackReference,
    verified: true,
  });

  if (invoice.physiotherapistId) {
    await insertNotification(ctx, {
      userId: invoice.physiotherapistId,
      type: "payment_received",
      priority: "high",
      status: "pending",
      payload: {
        title: "Payment Received",
        body: `Invoice #${invoice.invoiceNumber} has been paid (₦${(paidKobo / 100).toLocaleString()})`,
        data: {
          entityId: invoice._id,
          entityType: "invoice",
          actionUrl: invoice.clinicId ? `/dashboard/clinic/billing` : `/dashboard/physiotherapist/billing`,
          invoiceNumber: invoice.invoiceNumber,
          amount: paidKobo,
        },
      },
      createdAt: now,
    });
  }

  // The clinician who asked for a clinic payment hears it too (the owner got it above)
  if (invoice.issuedById && invoice.issuedById !== invoice.physiotherapistId) {
    await insertNotification(ctx, {
      userId: invoice.issuedById,
      type: "payment_received",
      priority: "medium",
      status: "pending",
      payload: {
        title: "Payment received",
        body: `Invoice #${invoice.invoiceNumber} has been paid (₦${(paidKobo / 100).toLocaleString()})`,
        data: { entityId: invoice._id, entityType: "invoice", actionUrl: "/dashboard/physiotherapist/billing" },
      },
      createdAt: now,
    });
  }

  // Patients hear it from whoever they paid: their clinic by name, or their physio
  const paidTo = invoice.clinicId ? (await ctx.db.get(invoice.clinicId))?.name ?? null : null;
  await insertNotification(ctx, {
    userId: invoice.patientId,
    type: "payment_confirmed",
    priority: "medium",
    status: "pending",
    payload: {
      title: paidTo ? `${paidTo} received your payment` : "Payment Confirmed",
      body: `Your payment for invoice #${invoice.invoiceNumber} has been confirmed`,
      data: {
        entityId: invoice._id,
        entityType: "invoice",
        actionUrl: `/dashboard/patient/invoices/${invoice._id}`,
        invoiceNumber: invoice.invoiceNumber,
      },
    },
    createdAt: now,
  });

  // Email the patient a receipt (the printable one is on their invoice page). This runs once:
  // the payment is now "completed", so retries and repeat verifications return early above.
  const patient = await ctx.db.get(invoice.patientId);
  if (patient?.email) {
    const provider = invoice.clinicId ? await ctx.db.get(invoice.clinicId) : null;
    const physio = invoice.physiotherapistId ? await ctx.db.get(invoice.physiotherapistId) : null;
    const patientName = `${patient.firstName ?? ""} ${patient.lastName ?? ""}`.trim() || "Patient";
    await ctx.scheduler.runAfter(0, internal.actions.emails.sendPaymentReceiptEmail.sendPaymentReceiptEmail as any, {
      to: patient.email,
      recipientName: patientName,
      patientName,
      physiotherapistName:
        (provider as Doc<"clinics"> | null)?.name ??
        (`${physio?.firstName ?? ""} ${physio?.lastName ?? ""}`.trim() || "Rehabify"),
      amount: paidKobo,
      currency: "NGN",
      paymentReference: args.paystackReference,
      date: now,
      bookingId: invoice.invoiceNumber,
      patientEmail: patient.email,
      patientPhone: patient.phoneNumber,
      role: "patient",
      subjectOverride: `Payment receipt: invoice #${invoice.invoiceNumber}`,
    });
  }

  return { success: true, message: "Payment status updated", paymentId: payment._id, invoiceId: payment.invoiceId };
}

/**
 * Initialize payment for an invoice (DEPRECATED - use initializeInvoicePayment)
 * Creates payment record and prepares for Paystack processing
 */
export const initializePayment = mutation({
  args: {
    invoiceId: v.id("invoices"),
    paymentMethod: paymentMethod,
    metadata: v.optional(v.object({
      userAgent: v.optional(v.string()),
      ipAddress: v.optional(v.string()),
      deviceInfo: v.optional(v.string())
    }))
  },
  returns: v.object({
    success: v.boolean(),
    paymentId: v.optional(v.id("payments")),
    paystackReference: v.optional(v.string()),
    message: v.string()
  }),
  handler: async (ctx, args) => {
    // Get authenticated user
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    // Get invoice details
    const invoice = await ctx.db.get(args.invoiceId);
    if (!invoice) {
      throw new Error("Invoice not found");
    }

    // Verify user can pay this invoice
    if (invoice.patientId !== user._id && user.role !== "admin") {
      throw new Error("Unauthorized to pay this invoice");
    }

    // Check if invoice is already paid
    if (invoice.status === "paid") {
      return {
        success: false,
        message: "Invoice is already paid"
      };
    }

    // Generate payment reference
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 15);
    const paystackReference = `RH_${timestamp}_${random}`;

    // Create payment record
    const paymentId = await ctx.db.insert("payments", {
      invoiceId: args.invoiceId,
      userId: user._id,
      amount: invoice.totalAmount,
      currency: "NGN",
      paymentMethod: args.paymentMethod,
      status: "pending" as const,
      paystackReference,
      transactionReference: paystackReference,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });

    // Log payment initialization with correct metadata structure
    await ctx.db.insert("analytics_events", {
      type: "payment_initialized",
      userId: invoice.patientId,
      timestamp: Date.now(),
      metadata: {
        status: "pending",
        details: {
          invoiceId: args.invoiceId,
          paymentId: paymentId,
          paymentMethod: args.paymentMethod,
          amount: invoice.totalAmount,
          clientIP: args.metadata?.ipAddress || "unknown",
        }
      },
    });

    return {
      success: true,
      paymentId,
      paystackReference,
      message: "Payment initialized successfully"
    };
  }
});

// Removed duplicate updatePaymentStatus - using the one defined earlier

/**
 * Connect physiotherapist bank account
 */
export const connectBankAccount = mutation({
  args: {
    bankCode: v.string(),
    accountNumber: v.string(),
    accountName: v.string(),
    businessName: v.optional(v.string()),
    subaccountCode: v.optional(v.string())
  },
  returns: v.object({
    success: v.boolean(),
    bankAccountId: v.optional(v.id("bankAccounts")),
    message: v.string()
  }),
  handler: async (ctx, args) => {
    // Get authenticated user
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    // Allow physiotherapists and clinic owners to connect bank accounts
    if (user.role !== "physiotherapist" && user.role !== "clinic_owner") {
      throw new Error("Only physiotherapists and clinic owners can connect bank accounts");
    }

    // Check if bank account already connected
    const existingAccount = await ctx.db
      .query("bankAccounts")
      .withIndex("by_user_id", (q: any) => q.eq("userId", user._id))
      .first();

    if (existingAccount && existingAccount.status === "active") {
      return {
        success: false,
        message: "Bank account already connected"
      };
    }

    const timestamp = Date.now();
    const businessName = args.businessName || `${user.firstName} ${user.lastName}`;

    // Create or update bank account record
    const status = args.subaccountCode ? "active" : "pending" as const;

    let bankAccountId: Id<"bankAccounts">;
    if (existingAccount) {
      await ctx.db.patch(existingAccount._id, {
        bankCode: args.bankCode,
        accountNumber: args.accountNumber,
        accountName: args.accountName,
        businessName,
        paystackRecipientCode: args.subaccountCode || "",
        status,
        updatedAt: timestamp
      });
      bankAccountId = existingAccount._id;
    } else {
      bankAccountId = await ctx.db.insert("bankAccounts", {
        userId: user._id,
        bankCode: args.bankCode,
        accountNumber: args.accountNumber,
        accountName: args.accountName,
        businessName,
        bankName: "", // Add missing bankName
        paystackRecipientCode: args.subaccountCode || "",
        status,
        createdAt: timestamp,
        updatedAt: timestamp
      });
    }

    // Log bank account connection
    await ctx.db.insert("systemLogs", {
      type: "info",
      action: "bank_account_connect",
      userId: user._id,
      timestamp: timestamp,
      details: {
        message: "Bank account connection initiated",
        bankAccountId,
        bankCode: args.bankCode,
        accountNumber: args.accountNumber,
        businessName
      }
    });

    return {
      success: true,
      bankAccountId,
      message: args.subaccountCode ? "Bank account connected successfully" : "Bank account connection initiated. Verification in progress."
    };
  }
});

/**
 * Get payment history for user
 */
export const getPaymentHistory = query({
  args: {
    userId: v.optional(v.id("users")),
    limit: v.optional(v.number()),
    status: v.optional(paymentStatus)
  },
  returns: v.array(v.object({
    _id: v.id("payments"),
    invoiceId: v.id("invoices"),
    amount: v.number(),
    status: paymentStatus,
    paymentMethod: paymentMethod,
    paystackReference: v.string(),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
    invoice: v.object({
      invoiceNumber: v.string(),
      issueDate: v.number(),
      dueDate: v.number()
    })
  })),
  handler: async (ctx, args) => {
    // Get authenticated user
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) {
      throw new Error("Not authenticated");
    }

    const user = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q: any) => q.eq("clerkId", identity.subject))
      .unique();

    if (!user) {
      throw new Error("User not found");
    }

    const targetUserId = args.userId || user._id;

    // Verify access permissions
    if (targetUserId !== user._id && user.role !== "admin") {
      throw new Error("Unauthorized access");
    }

    // Query payments based on user role
    let payments: any[];

    if (user.role === "patient") {
      payments = await ctx.db.query("payments")
        .withIndex("by_user_id", (q: any) => q.eq("userId", targetUserId))
        .order("desc")
        .take(args.limit || 50);
    } else if (user.role === "admin" && !args.userId) {
      // Platform-wide history is for admins only
      payments = await ctx.db.query("payments")
        .order("desc")
        .take(args.limit || 50);
    } else {
      // Everyone else (and an admin looking at one user) sees that user's own payments
      payments = await ctx.db.query("payments")
        .withIndex("by_user_id", (q: any) => q.eq("userId", targetUserId))
        .order("desc")
        .take(args.limit || 50);
    }

    // Filter by status if provided
    const filteredPayments = args.status
      ? payments.filter(p => p.status === args.status)
      : payments;

    // Enrich with invoice data (and match declared return shape)
    const enrichedPayments = await Promise.all(
      filteredPayments.map(async (payment: any) => {
        const invoice = await ctx.db.get(payment.invoiceId as Id<"invoices">) as Doc<"invoices"> | null;
        return {
          _id: payment._id,
          invoiceId: payment.invoiceId as Id<"invoices">,
          amount: payment.amount,
          status: payment.status,
          paymentMethod: payment.paymentMethod,
          paystackReference: payment.paystackReference,
          createdAt: payment.createdAt,
          paidAt: payment.paidAt,
          invoice: invoice ? {
            invoiceNumber: invoice.invoiceNumber,
            issueDate: invoice.issueDate,
            dueDate: invoice.dueDate,
          } : {
            invoiceNumber: "",
            issueDate: 0,
            dueDate: 0,
          },
        };
      })
    );

    return enrichedPayments;
  }
});

// Helper function to get physiotherapist from invoice
async function getPhysiotherapistFromInvoice(ctx: any, invoiceId: Id<"invoices">) {
  const invoice = await ctx.db.get(invoiceId);
  if (!invoice) return undefined;

  // Return physiotherapist ID if exists
  return (invoice as any).physiotherapistId;
}

// Removed duplicate initializeInvoicePayment - using the action defined earlier

// ─────────────────────────────────────────────────────────────────────────────
// Refund requests: an admin approves every refund (owner's rule). Approving sends it to
// Paystack; Paystack's refund webhook then settles it and the patient gets a refund receipt
// (helpers/refunds.ts settleRefundRequest). Payment Policy 5: decide within 3 business days.
// ─────────────────────────────────────────────────────────────────────────────

const sendRefundRef = makeFunctionReference<"action", { requestId: Id<"refundRequests"> }>("payments:sendRefundToPaystack");
const refundForSendingRef = makeFunctionReference<"query", { requestId: Id<"refundRequests"> }, { reference: string; amountKobo: number } | null>(
  "payments:refundRequestForSending"
);
const markRefundRef = makeFunctionReference<"mutation", { requestId: Id<"refundRequests">; paystackRefundId?: string; error?: string }>(
  "payments:markRefundSendResult"
);
const refundEmailRef = makeFunctionReference<
  "action",
  { to: string; subject: string; greetingName?: string; heading: string; paragraphs: string[]; buttonLabel?: string; buttonUrl?: string; footnote?: string }
>("actions/emails/sendPatientCareEmail:sendPatientCareEmail");

/** Admin: refund requests, those waiting for a decision first. */
export const adminRefundRequests = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx, "payments:adminRefundRequests");
    const byStatus = (status: Doc<"refundRequests">["status"], take: number, order: "asc" | "desc" = "desc") =>
      ctx.db.query("refundRequests").withIndex("by_status", (q) => q.eq("status", status)).order(order).take(take);
    const rows = [
      ...(await byStatus("pending", 200, "asc")),
      ...(await byStatus("failed", 100)),
      ...(await byStatus("processing", 100)),
      ...(await byStatus("refunded", 100)),
      ...(await byStatus("declined", 50)),
    ];
    return Promise.all(
      rows.map(async (row) => {
        const payer = row.payerUserId ? await ctx.db.get(row.payerUserId) : null;
        const decider = row.decidedBy ? await ctx.db.get(row.decidedBy) : null;
        return {
          id: row._id,
          status: row.status,
          amountKobo: row.amountKobo,
          reason: row.reason,
          reasonText: row.reasonText,
          requestedBy: row.requestedBy,
          relatedType: row.relatedType,
          relatedId: row.relatedId,
          reference: row.reference,
          payerName: payer ? [payer.firstName, payer.lastName].filter(Boolean).join(" ") || payer.email || "Patient" : "Patient",
          payerEmail: payer?.email ?? null,
          payerReference: payer?.patientNumber ?? null,
          createdAt: row.createdAt,
          decidedAt: row.decidedAt ?? null,
          decidedByName: decider ? [decider.firstName, decider.lastName].filter(Boolean).join(" ") || decider.email || "Admin" : null,
          decisionNote: row.decisionNote ?? null,
          error: row.error ?? null,
        };
      })
    );
  },
});

/** Admin: approve (sends the refund to Paystack) or decline (the patient is told why). */
export const adminDecideRefund = mutation({
  args: { requestId: v.id("refundRequests"), approve: v.boolean(), note: v.optional(v.string()) },
  handler: async (ctx, args) => {
    // Admin audit trail (helpers/adminAudit.ts): only kept if this succeeds
    await auditAdminCall(ctx, "payments:adminDecideRefund", args);
    const { user: admin } = await requireAdmin(ctx, "payments:adminDecideRefund");
    const request = await ctx.db.get(args.requestId);
    if (!request) throw new ConvexError("Refund request not found.");
    if (request.status !== "pending" && request.status !== "failed") throw new ConvexError("This refund has already been decided.");
    const note = args.note?.trim().slice(0, 500) || undefined;
    const now = Date.now();
    if (!args.approve) {
      if (!note) throw new ConvexError("Say why it's declined; the patient sees this.");
      await ctx.db.patch(request._id, { status: "declined", decidedBy: admin._id, decidedAt: now, decisionNote: note, updatedAt: now });
      const payer = request.payerUserId ? await ctx.db.get(request.payerUserId) : null;
      if (payer?.email) {
        await ctx.scheduler.runAfter(0, refundEmailRef, {
          to: payer.email,
          subject: "About your refund request",
          greetingName: payer.firstName ?? undefined,
          heading: "We couldn't approve your refund",
          paragraphs: [
            `We looked at your refund request of ₦${(request.amountKobo / 100).toLocaleString("en-NG")}: ${note}`,
            "If you think we've got this wrong, write to support@physioaroundme.com and we'll look again.",
          ],
          footnote: "You're receiving this because you asked Rehabify for a refund.",
        });
      }
      return { status: "declined" as const };
    }
    await ctx.db.patch(request._id, { status: "processing", decidedBy: admin._id, decidedAt: now, decisionNote: note, error: undefined, updatedAt: now });
    await ctx.scheduler.runAfter(0, sendRefundRef, { requestId: request._id });
    return { status: "processing" as const };
  },
});

export const refundRequestForSending = internalQuery({
  args: { requestId: v.id("refundRequests") },
  handler: async (ctx, args) => {
    const request = await ctx.db.get(args.requestId);
    return request && request.status === "processing" && !request.paystackRefundId
      ? { reference: request.reference, amountKobo: request.amountKobo }
      : null;
  },
});

/** Sends an approved refund to Paystack (full or partial, back to the original payment method). */
export const sendRefundToPaystack = internalAction({
  args: { requestId: v.id("refundRequests") },
  handler: async (ctx, args) => {
    const request = await ctx.runQuery(refundForSendingRef, { requestId: args.requestId });
    if (!request) return;
    try {
      const data = await paystackRequest("/refund", {
        method: "POST",
        body: JSON.stringify({ transaction: request.reference, amount: request.amountKobo }),
      });
      await ctx.runMutation(markRefundRef, { requestId: args.requestId, paystackRefundId: String(data?.id ?? "") || undefined });
    } catch (error) {
      await ctx.runMutation(markRefundRef, {
        requestId: args.requestId,
        error: error instanceof Error ? error.message.slice(0, 300) : "Paystack refused the refund",
      });
    }
  },
});

export const markRefundSendResult = internalMutation({
  args: { requestId: v.id("refundRequests"), paystackRefundId: v.optional(v.string()), error: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const request = await ctx.db.get(args.requestId);
    if (!request || request.status !== "processing") return;
    await ctx.db.patch(
      request._id,
      args.error ? { status: "failed", error: args.error, updatedAt: Date.now() } : { paystackRefundId: args.paystackRefundId, updatedAt: Date.now() }
    );
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Receipts (helpers/receipts.ts issues them; Payment Policy 7)
// ─────────────────────────────────────────────────────────────────────────────

function receiptView(row: Doc<"receipts">) {
  return {
    number: row.number,
    kind: row.kind,
    name: row.name ?? null,
    email: row.email ?? null,
    description: row.description,
    lines: row.lines,
    totalKobo: row.totalKobo,
    reference: row.reference ?? null,
    relationship: row.relationship ?? null,
    paidAt: row.paidAt,
    token: row.accessToken,
    // Paid in person (cash, transfer, POS) and recorded by the clinic or physio
    paidOutside: row.paidOutside ?? null,
  };
}

/** A receipt from its emailed link (/receipt/<token>). The long random token is the key. */
export const receiptByToken = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!/^[A-Za-z0-9]{16,64}$/.test(token)) return null;
    const row = await ctx.db
      .query("receipts")
      .withIndex("by_token", (q) => q.eq("accessToken", token))
      .unique();
    if (!row) return null;
    // A clinic payment's receipt names the clinic it was paid to
    let paidTo: string | null = null;
    if (row.relationship === "clinic" && row.relatedType === "invoice") {
      const invoiceId = ctx.db.normalizeId("invoices", row.relatedId);
      const invoice = invoiceId ? await ctx.db.get(invoiceId) : null;
      paidTo = invoice?.clinicId ? ((await ctx.db.get(invoice.clinicId))?.name ?? null) : null;
    }
    return { ...receiptView(row), paidTo };
  },
});

/**
 * What a patient needs to claim a paid visit back from their HMO (app/receipt/[token]/claim): the
 * receipt, the visit date and service, and who treated them with their licence number. The
 * diagnosis isn't included (receipt links get forwarded); the patient adds it on the form.
 */
export const claimByToken = query({
  args: { token: v.string() },
  handler: async (ctx, { token }) => {
    if (!/^[A-Za-z0-9]{16,64}$/.test(token)) return null;
    const row = await ctx.db.query("receipts").withIndex("by_token", (q) => q.eq("accessToken", token)).unique();
    if (!row || row.kind !== "payment") return null;
    let physioId: Id<"users"> | undefined;
    let clinicId: Id<"clinics"> | undefined;
    let serviceDate: number | null = null;
    let service: string | null = null;
    if (row.relatedType === "marketplace_booking") {
      const bookingId = ctx.db.normalizeId("marketplaceBookings", row.relatedId);
      const booking = bookingId ? await ctx.db.get(bookingId) : null;
      if (booking) {
        physioId = booking.physiotherapistId ?? undefined;
        const appointment = booking.appointmentId ? await ctx.db.get(booking.appointmentId) : null;
        serviceDate = appointment?.startTime ?? booking.sessionDate ?? null;
        service = (booking.serviceId ? getService(booking.serviceId)?.name : undefined) ?? "Physiotherapy session";
      }
    } else if (row.relatedType === "invoice") {
      const invoiceId = ctx.db.normalizeId("invoices", row.relatedId);
      const invoice = invoiceId ? await ctx.db.get(invoiceId) : null;
      if (invoice) {
        const appointment = invoice.relatedAppointmentIds?.[0] ? await ctx.db.get(invoice.relatedAppointmentIds[0]) : null;
        physioId = appointment?.physiotherapistId ?? invoice.issuedById ?? invoice.physiotherapistId ?? undefined;
        clinicId = invoice.clinicId ?? undefined;
        serviceDate = appointment?.startTime ?? invoice.issueDate ?? null;
        service = invoice.items?.[0]?.description ?? "Physiotherapy session";
      }
    } else {
      return null; // plans, courses and subscriptions aren't treatment
    }
    const physio = physioId ? await ctx.db.get(physioId) : null;
    const profile = physio ? await ctx.db.query("physiotherapistProfiles").withIndex("by_user_id", (q) => q.eq("userId", physio._id)).first() : null;
    const clinic = clinicId ? await ctx.db.get(clinicId) : null;
    return {
      receipt: receiptView(row),
      serviceDate,
      service,
      clinician: physio && physio.role === "physiotherapist"
        ? {
            name: `${physio.firstName ?? ""} ${physio.lastName ?? ""}`.trim() || "Physiotherapist",
            licenceNumber: profile?.licenseNumber ?? null,
            board: profile?.certificationBoard ?? null,
          }
        : null,
      facility: clinic ? { name: clinic.name, address: clinic.address ?? null } : null,
    };
  },
});

/** The signed-in person's receipts for payments and refunds, newest first. */
export const myReceipts = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db.query("users").withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject)).unique();
    if (!user) return [];
    const rows = await ctx.db
      .query("receipts")
      .withIndex("by_payer", (q) => q.eq("payerUserId", user._id))
      .order("desc")
      .take(100);
    return rows.map(receiptView);
  },
});
