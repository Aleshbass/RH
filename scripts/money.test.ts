/**
 * Checks for the money rules (no Convex, no network), run in CI with `pnpm test:money`:
 *   npx tsx scripts/money.test.ts
 * Patient cancellation tiers, the clinic 80/20 split with Paystack's fee and stamp duty, the
 * Rehabify Care Paystack split, the 3-way partner split, physio earnings, and promo codes
 * (out of Rehabify's share only).
 */
import assert from "node:assert/strict";
import { patientCancelOutcome, patientCancelTier } from "../lib/cancellationPolicy";
import { clinicPaymentSplit, paystackFeeKobo, stampDutyKobo } from "../convex/clinicFees";
import { heldBookingSplitFrom, rehabifyOnlySplitFrom, worstCaseFeeKobo } from "../convex/helpers/paystackRouting";
import { calculateSplit } from "../convex/platformSettings";
import { physioOutstandingKobo, physioPaidKobo } from "../convex/billing";
import { codeDiscountKobo, maxDiscountKobo, withDiscount, withoutDiscount, type PromoBooking } from "../convex/helpers/promoMath";
import { decideJoyPayment } from "../convex/helpers/joyPaymentDecision";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const HOUR = 60 * 60 * 1000;
const naira = (amount: number) => amount * 100;

// ── Patient cancellations (Payment Policy 4.3) ──────────────────────────────

test("cancel tiers change at exactly 24 h and 2 h before the start", () => {
  const start = Date.UTC(2026, 11, 10, 9);
  assert.equal(patientCancelTier(start, start - 24 * HOUR), "early");
  assert.equal(patientCancelTier(start, start - 24 * HOUR + 60_000), "late");
  assert.equal(patientCancelTier(start, start - 2 * HOUR), "late");
  assert.equal(patientCancelTier(start, start - 2 * HOUR + 60_000), "very_late");
  assert.equal(patientCancelTier(start, start + HOUR), "very_late", "after the start (no-show)");
});

test("cancel outcomes: refund and physio payout per tier", () => {
  const money = { paidKobo: naira(6000), travelKobo: naira(1000), payoutKobo: naira(4000), travelShareKobo: naira(800) };
  assert.deepEqual(patientCancelOutcome(money, "early", false), { tier: "early", refundKobo: naira(6000), physioPayoutKobo: 0, canReschedule: true });
  // Half the session fee back plus all the travel; the physio gets half their payout
  assert.deepEqual(patientCancelOutcome(money, "late", false), { tier: "late", refundKobo: naira(2500 + 1000), physioPayoutKobo: naira(2000), canReschedule: true });
  assert.equal(patientCancelOutcome(money, "late", true).canReschedule, false, "one free reschedule only");
  assert.deepEqual(patientCancelOutcome(money, "very_late", false), { tier: "very_late", refundKobo: 0, physioPayoutKobo: naira(4800), canReschedule: false });
});

test("a cancellation never refunds more than was paid", () => {
  for (const tier of ["early", "late", "very_late"] as const) {
    for (const paid of [0, 1, naira(1), naira(6000), naira(25000)]) {
      const travel = Math.min(paid, naira(1500));
      const r = patientCancelOutcome({ paidKobo: paid, travelKobo: travel, payoutKobo: naira(4000), travelShareKobo: 0 }, tier, false);
      assert.ok(r.refundKobo >= 0 && r.refundKobo <= paid, `${tier} ${paid}`);
    }
  }
});

// ── Clinic payments: 80/20 after Paystack's fee ─────────────────────────────

test("Paystack fee: 1.5% + ₦100, flat part waived under ₦2,500, capped at ₦2,000", () => {
  assert.equal(paystackFeeKobo(naira(2000)), naira(30));
  assert.equal(paystackFeeKobo(naira(2500)), naira(37.5) + naira(100));
  assert.equal(paystackFeeKobo(naira(10000)), naira(250));
  assert.equal(paystackFeeKobo(naira(200000)), naira(2000));
  assert.equal(paystackFeeKobo(50), 1, "never more than the payment");
});

test("stamp duty: ₦50 on payouts of ₦10,000 or more", () => {
  assert.equal(stampDutyKobo(naira(9999.99)), 0);
  assert.equal(stampDutyKobo(naira(10000)), naira(50));
  assert.equal(stampDutyKobo(0), 0);
});

test("clinic split adds up to the payment, every time", () => {
  for (const total of [0, 1, 99, naira(2000), naira(2499), naira(2500), naira(6000), naira(10000), naira(20000), naira(133333.33), naira(500000)]) {
    const s = clinicPaymentSplit(total);
    assert.equal(s.paystackFeeKobo + s.rehabifyKobo + s.clinicShareKobo, s.totalKobo, `total ${total}`);
    assert.equal(s.clinicKobo + s.stampDutyKobo, s.clinicShareKobo);
    assert.ok(s.rehabifyKobo >= 0 && s.clinicKobo >= 0);
  }
});

test("clinic split on ₦20,000: fee ₦400, clinic ₦15,680 less ₦50 stamp duty, Rehabify ₦3,920", () => {
  const s = clinicPaymentSplit(naira(20000));
  assert.equal(s.paystackFeeKobo, naira(400));
  assert.equal(s.clinicShareKobo, naira(15680));
  assert.equal(s.stampDutyKobo, naira(50));
  assert.equal(s.clinicKobo, naira(15630));
  assert.equal(s.rehabifyKobo, naira(3920));
  assert.equal(s.rehabifySharePercent, 20);
});

// ── Rehabify Care: the Paystack split ───────────────────────────────────────

test("Care booking split keeps exactly the physio's share in the main account", () => {
  delete process.env.PAYSTACK_SECRET_KEY;
  const routing = { subaccountCode: "ACCT_rehabify", paystackMode: "test" as const, routingOn: true };
  assert.deepEqual(heldBookingSplitFrom(routing, naira(4000), naira(6000)), { subaccount: "ACCT_rehabify", transaction_charge: naira(4000), bearer: "subaccount" });
  assert.deepEqual(rehabifyOnlySplitFrom(routing), { subaccount: "ACCT_rehabify", transaction_charge: 0, bearer: "subaccount" });
});

test("no split when routing is off, the key mode differs, or Rehabify's part can't cover the fee", () => {
  const routing = { subaccountCode: "ACCT_rehabify", paystackMode: "test" as const, routingOn: true };
  assert.deepEqual(heldBookingSplitFrom(null, naira(4000), naira(6000)), {});
  assert.deepEqual(heldBookingSplitFrom({ ...routing, routingOn: false }, naira(4000), naira(6000)), {});
  // Rehabify Access: the patient pays little more than the physio's payout
  assert.ok(naira(6000) - naira(5800) < worstCaseFeeKobo(naira(6000)));
  assert.deepEqual(heldBookingSplitFrom(routing, naira(5800), naira(6000)), {});
  assert.deepEqual(heldBookingSplitFrom(routing, 0, naira(6000)), {});
  process.env.PAYSTACK_SECRET_KEY = "sk_live_not_a_real_key";
  try {
    assert.deepEqual(heldBookingSplitFrom(routing, naira(4000), naira(6000)), {}, "a test-mode sub-account isn't used with a live key");
  } finally {
    delete process.env.PAYSTACK_SECRET_KEY;
  }
});

// ── Partner 3-way split ─────────────────────────────────────────────────────

test("3-way split always adds up to the gross", () => {
  const settings = { rehabifyPercent: 20, physiotherapistPercent: 70, partnerPercent: 10 };
  for (const gross of [0, 1, 999_999, naira(6000), naira(12345.67)]) {
    const withPartner = calculateSplit(gross, settings, true);
    assert.equal(withPartner.physiotherapistAmount + withPartner.partnerAmount + withPartner.rehabifyAmount, gross);
    const noPartner = calculateSplit(gross, settings, false);
    assert.equal(noPartner.physiotherapistAmount + noPartner.rehabifyAmount, gross);
    assert.equal(noPartner.partnerAmount, 0);
  }
  assert.equal(calculateSplit(naira(10000), settings, false).physiotherapistAmount, naira(8000));
});

// ── Physio earnings ─────────────────────────────────────────────────────────

test("physio earnings: their share on Care invoices, the full amount on their own", () => {
  type Invoice = Parameters<typeof physioPaidKobo>[0];
  const care: Invoice = { invoiceNumber: "INV-MKT-000123", totalAmount: naira(6000), paidAmount: naira(6000), physiotherapistShare: naira(4000) };
  const own: Invoice = { invoiceNumber: "INV-000045", totalAmount: naira(15000), paidAmount: naira(15000) };
  assert.equal(physioPaidKobo(care), naira(4000));
  assert.equal(physioPaidKobo(own), naira(15000));
  assert.equal(physioPaidKobo({ ...own, payoutRoute: "held_by_platform", physiotherapistShare: naira(9000) }), naira(9000));
  assert.equal(physioOutstandingKobo({ invoiceNumber: "INV-000046", totalAmount: naira(15000), paidAmount: naira(5000) }), naira(10000));
  assert.equal(physioOutstandingKobo({ ...care, paidAmount: 0 }), naira(4000));
});

// ── Promo and invite codes ──────────────────────────────────────────────────

const booking: PromoBooking = {
  serviceAmount: naira(6000),
  totalAmount: naira(6000),
  rehabifyEarnings: naira(2000),
  platformFee: naira(2000),
  paystackFeeEstimateKobo: naira(190),
};

test("a code can take off at most Rehabify's share after the card fee", () => {
  assert.equal(maxDiscountKobo(booking), naira(1810));
  assert.equal(codeDiscountKobo("percent", 50, naira(6000), maxDiscountKobo(booking)), naira(1810), "50% is capped");
  assert.equal(codeDiscountKobo("percent", 10, naira(6000), maxDiscountKobo(booking)), naira(600));
  assert.equal(codeDiscountKobo("amount", 1000, naira(6000), maxDiscountKobo(booking)), naira(1000));
  assert.equal(codeDiscountKobo("amount", -500, naira(6000), maxDiscountKobo(booking)), 0, "never adds to the price");
});

test("a discount never touches the physio's part and comes off cleanly", () => {
  const d = naira(1000);
  const discounted = { ...booking, ...withDiscount(booking, d) };
  assert.equal(discounted.serviceAmount, naira(5000));
  assert.equal(discounted.totalAmount, naira(5000));
  assert.equal(discounted.rehabifyEarnings, naira(1000));
  // The physio's payout is the amount less Rehabify's part: the same before and after
  assert.equal(discounted.serviceAmount - discounted.rehabifyEarnings!, booking.serviceAmount - booking.rehabifyEarnings!);
  // The cap is the same when a code is already on (it's replaced, not stacked)
  assert.equal(maxDiscountKobo(discounted), maxDiscountKobo(booking));
  const restored = { ...discounted, ...withoutDiscount(discounted) };
  for (const key of ["serviceAmount", "totalAmount", "rehabifyEarnings", "platformFee"] as const) assert.equal(restored[key], booking[key], key);
  assert.equal(restored.promoDiscountKobo, undefined);
});

test("the patient always pays at least ₦1, and tiny bookings take no code", () => {
  const small: PromoBooking = { serviceAmount: naira(50), totalAmount: naira(50), rehabifyEarnings: naira(500) };
  assert.equal(maxDiscountKobo(small), naira(49));
  assert.equal(maxDiscountKobo({ serviceAmount: 100, totalAmount: 100, rehabifyEarnings: 100 }), 0);
  assert.equal(maxDiscountKobo({ ...booking, paystackFeeEstimateKobo: naira(5000) }), 0, "fee bigger than Rehabify's part");
});

// ── Joy payments (helpers/joyPaymentDecision.ts) ───────────────────────────

test("a Joy payment is judged against what the visit costs now", () => {
  const base = { dueKobo: naira(6000), currency: "NGN", bookingPaid: false, bookingCancelled: false, legacyGrossKobo: naira(6190) };
  assert.deepEqual(decideJoyPayment({ ...base, paidKobo: naira(6000) }), { kind: "confirm", chargedKobo: naira(6000), excessKobo: 0 });
  // An older, dearer link: confirmed, the difference goes back
  assert.deepEqual(decideJoyPayment({ ...base, paidKobo: naira(7000) }), { kind: "confirm", chargedKobo: naira(6000), excessKobo: naira(1000) });
  // Too little: never confirmed, all of it goes back
  assert.deepEqual(decideJoyPayment({ ...base, paidKobo: naira(5000) }), { kind: "refund_all", reason: "short" });
  assert.deepEqual(decideJoyPayment({ ...base, paidKobo: naira(6000), currency: "USD" }), { kind: "refund_all", reason: "short" });
  // An old link that added Paystack's fee on top: confirmed in full
  assert.deepEqual(decideJoyPayment({ ...base, paidKobo: naira(6190) }), { kind: "confirm", chargedKobo: naira(6190), excessKobo: 0 });
});

test("a second payment, or one after a cancellation, always goes back", () => {
  const base = { paidKobo: naira(6000), dueKobo: naira(6000), currency: "NGN", legacyGrossKobo: naira(6190) };
  assert.deepEqual(decideJoyPayment({ ...base, bookingPaid: true, bookingCancelled: false }), { kind: "refund_all", reason: "paid_twice" });
  assert.deepEqual(decideJoyPayment({ ...base, bookingPaid: false, bookingCancelled: true }), { kind: "refund_all", reason: "after_cancel" });
});

console.log(`\n${passed} checks passed`);
