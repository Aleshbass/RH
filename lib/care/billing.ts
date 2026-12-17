/**
 * Rehabify Care HMO billing: types only for now (build prompt P3's finance hook).
 *
 * Approval stores the agreed commercial terms on the organisation (organisations.commercial).
 * Invoicing will live in Admin › Finance › HMO billing (build prompt P11), from billable events
 * (member activated, assessment completed, clinician case opened), and never in payouts or clinic
 * fees. Finance views show RH-O / RH-P IDs, not names.
 */

export type CommercialTerms = {
  pricingModel: string;
  pilotMemberCap?: number;
  /** YYYY-MM-DD */
  startDate?: string;
  /** YYYY-MM-DD */
  endDate?: string;
  notes?: string;
};

export type BillableEventKind = "member_activated" | "assessment_completed" | "clinician_case_opened";

export type HmoInvoiceDraft = {
  orgNumber: string;
  periodStart: string;
  periodEnd: string;
  lines: { kind: BillableEventKind; quantity: number; unitKobo: number | null }[];
  pilotCapUsed: number | null;
};

/** TODO(P11): build the draft from billable events once pricing per event is agreed. */
export function draftHmoInvoice(): HmoInvoiceDraft {
  throw new Error("HMO invoicing arrives with Admin › Finance › HMO billing (P11).");
}
