/**
 * Invoices raised by the practice tools (packages, missed-visit fees): a clinic's go through
 * insertClinicInvoice (its fee split and payout account), an independent physio's through
 * billing.insertPhysioInvoice (all theirs, no Rehabify share). Amounts in kobo.
 */
import { ConvexError } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { insertClinicInvoice } from "../clinicTools";
import { insertPhysioInvoice, settlePhysioInvoiceOffline } from "../billing";
import { settleClinicInvoiceOffline, type ClinicOfflineMethod } from "./clinicOfflinePayment";
import { isRehabifyCare } from "../rehabifyFollowUps";
import type { Practice } from "./practiceScope";

const DAY = 24 * 60 * 60 * 1000;

export async function insertPracticeInvoice(
  ctx: MutationCtx,
  practice: Practice,
  input: {
    patientId: Id<"users">;
    items: { description: string; quantity: number; unitPrice: number; totalPrice: number }[];
    notes?: string;
    dueDate?: number;
    appointmentIds?: Id<"appointments">[];
    notifyPatient?: boolean;
    discountKobo?: number;
    /** Who asked for it (clinic invoices keep it); defaults to the person acting */
    issuedById?: Id<"users">;
  }
): Promise<{ invoiceId: Id<"invoices">; invoiceNumber: string }> {
  if (practice.clinic) {
    const created = await insertClinicInvoice(ctx, practice.clinic, { ...input, issuedById: input.issuedById ?? practice.user._id });
    return { invoiceId: created.invoiceId, invoiceNumber: created.invoiceNumber };
  }
  // A Rehabify patient pays Rehabify's prices online, never a physio's own invoice
  if (await isRehabifyCare(ctx, input.patientId, practice.physioId!)) {
    throw new ConvexError("This is a Rehabify patient, so they pay Rehabify's prices online. Packages and fees don't apply.");
  }
  const itemsKobo = input.items.reduce((sum, item) => sum + item.totalPrice, 0);
  if (itemsKobo - (input.discountKobo ?? 0) <= 0) throw new ConvexError("After the discount there's nothing to pay.");
  return await insertPhysioInvoice(ctx, practice.user, {
    patientId: input.patientId,
    items: input.items,
    discountKobo: input.discountKobo,
    notes: input.notes,
    dueDate: input.dueDate ?? Date.now() + 7 * DAY,
    appointmentIds: input.appointmentIds,
    notify: input.notifyPatient,
  });
}

/** The invoice paid in full outside Paystack, recorded by the practice. */
export async function settlePracticeInvoiceOffline(ctx: MutationCtx, practice: Practice, invoice: Doc<"invoices">, method: ClinicOfflineMethod, paidAt: number) {
  if (practice.clinic) return await settleClinicInvoiceOffline(ctx, practice.clinic, invoice, method, paidAt);
  return await settlePhysioInvoiceOffline(ctx, practice.user, invoice, method, paidAt);
}
