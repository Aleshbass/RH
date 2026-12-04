/**
 * The money side of promo and invite codes on a Rehabify Care booking (convex/promoCodes.ts),
 * kept pure so it can be tested (scripts/money.test.ts). A discount comes out of Rehabify's own
 * share only: the physio's payout never changes, Rehabify's part can't go below the card fee, and
 * the patient always pays at least ₦1.
 */
export type PromoBooking = {
  serviceAmount: number;
  totalAmount: number;
  undiscountedKobo?: number;
  rehabifyEarnings?: number;
  platformFee?: number;
  promoDiscountKobo?: number;
  paystackFeeEstimateKobo?: number;
  paystackFee?: number;
};

/** The most Rehabify can take off this booking: its own share after the card fee. */
export function maxDiscountKobo(booking: PromoBooking): number {
  const base = booking.undiscountedKobo ?? booking.serviceAmount;
  const rehabify = (booking.rehabifyEarnings ?? booking.platformFee ?? 0) + (booking.promoDiscountKobo ?? 0);
  const fee = booking.paystackFeeEstimateKobo ?? booking.paystackFee ?? 0;
  return Math.max(0, Math.min(rehabify - fee, base - 100));
}

/** What a code of this kind and value takes off, within the cap. */
export function codeDiscountKobo(kind: string, value: number, baseKobo: number, capKobo: number): number {
  const raw = kind === "percent" ? Math.round((baseKobo * value) / 100) : Math.round(value * 100);
  return Math.max(0, Math.min(capKobo, raw));
}

/** The booking's amounts with a discount taken off (the booking must have no discount yet). */
export function withDiscount(booking: PromoBooking, discountKobo: number) {
  return {
    undiscountedKobo: booking.serviceAmount,
    serviceAmount: booking.serviceAmount - discountKobo,
    totalAmount: booking.totalAmount - discountKobo,
    platformFee: (booking.platformFee ?? 0) - discountKobo,
    rehabifyEarnings: (booking.rehabifyEarnings ?? 0) - discountKobo,
    promoDiscountKobo: discountKobo,
  };
}

/** The booking's amounts with its discount put back: exactly the inverse of withDiscount. */
export function withoutDiscount(booking: PromoBooking) {
  const d = booking.promoDiscountKobo ?? 0;
  return {
    serviceAmount: booking.serviceAmount + d,
    totalAmount: booking.totalAmount + d,
    platformFee: (booking.platformFee ?? 0) + d,
    rehabifyEarnings: (booking.rehabifyEarnings ?? 0) + d,
    promoDiscountKobo: undefined,
    undiscountedKobo: undefined,
  };
}
