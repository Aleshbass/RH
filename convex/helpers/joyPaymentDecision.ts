/**
 * What to do with a payment Paystack confirms for a Joy booking (joyIntegration
 * .recordJoyPaymentWebhook), kept pure for scripts/money.test.ts. It's judged against what the
 * visit costs now, not the link the patient paid on, since an older link can be for another amount.
 */
export type JoyPaymentDecision =
  | { kind: "refund_all"; reason: "paid_twice" | "after_cancel" | "short" }
  | { kind: "confirm"; chargedKobo: number; excessKobo: number };

export function decideJoyPayment(input: {
  paidKobo: number;
  dueKobo: number;
  currency: string;
  bookingPaid: boolean;
  bookingCancelled: boolean;
  /** The price grossed up by Paystack's fee, as links made before all-inclusive pricing charged */
  legacyGrossKobo: number;
}): JoyPaymentDecision {
  if (input.bookingPaid) return { kind: "refund_all", reason: "paid_twice" };
  if (input.bookingCancelled) return { kind: "refund_all", reason: "after_cancel" };
  const legacy = input.paidKobo === input.legacyGrossKobo;
  if (input.currency !== "NGN" || (input.paidKobo < input.dueKobo && !legacy)) return { kind: "refund_all", reason: "short" };
  const excessKobo = legacy ? 0 : input.paidKobo - input.dueKobo;
  return { kind: "confirm", chargedKobo: input.paidKobo - excessKobo, excessKobo };
}
