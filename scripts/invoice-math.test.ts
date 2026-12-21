/**
 * Checks for admin invoice money and timing rules (no Convex, no network):
 *   npx tsx scripts/invoice-math.test.ts
 */
import assert from 'node:assert/strict'
import {
  belowPayoutLines,
  endOfLagosDay,
  invoiceTotals,
  lineAmountsAfterDiscount,
  lineProblems,
  nairaText,
  nextReminder,
  shownStatus,
  startOfLagosDay,
  statusAfterPayment,
} from '../lib/invoices/invoiceMath'

const DAY = 86_400_000
const assess = { serviceId: 'home_assessment', sessions: 1, unitKobo: 3_600_000, payoutKobo: 2_000_000 }
const follow = { serviceId: 'home_followup', sessions: 6, unitKobo: 2_500_000, payoutKobo: 1_500_000 }

// Totals and discount
assert.deepEqual(invoiceTotals([assess, follow]), { subtotalKobo: 18_600_000, discountKobo: 0, totalKobo: 18_600_000 })
assert.deepEqual(invoiceTotals([assess], 5_000_000), { subtotalKobo: 3_600_000, discountKobo: 3_600_000, totalKobo: 0 }, 'discount capped at subtotal')
assert.equal(invoiceTotals([assess], -100).discountKobo, 0, 'no negative discount')

// The discount is shared across lines and the amounts add up exactly
{
  const amounts = lineAmountsAfterDiscount([assess, follow], 1_000_001)
  assert.equal(amounts.reduce((s, n) => s + n, 0), 18_600_000 - 1_000_001)
  assert.ok(amounts[0] < 3_600_000 && amounts[1] < 15_000_000)
  assert.deepEqual(lineAmountsAfterDiscount([assess, follow]), [3_600_000, 15_000_000])
  assert.deepEqual(lineAmountsAfterDiscount([]), [])
}

// Loss-making prices are flagged per line
assert.deepEqual(belowPayoutLines([assess, follow]), [])
assert.deepEqual(belowPayoutLines([assess, { ...follow, unitKobo: 1_000_000 }]), [1])
assert.deepEqual(belowPayoutLines([assess, follow], 9_000_000), [0, 1], 'a big discount takes both below payout')

// Line checks
assert.deepEqual(lineProblems([assess]), [])
assert.equal(lineProblems([]).length, 1)
assert.match(lineProblems([{ ...assess, sessions: 0 }])[0], /whole number/)
assert.match(lineProblems([{ ...assess, sessions: 1.5 }])[0], /whole number/)
assert.match(lineProblems([{ ...assess, unitKobo: 0 }])[0], /price/)

// Status
const due = Date.UTC(2026, 11, 24, 11) // 24 Dec, noon Lagos
assert.equal(shownStatus({ status: 'sent', dueAt: due }, due + 10 * 60_000), 'sent', 'still due on the day')
assert.equal(shownStatus({ status: 'sent', dueAt: due }, endOfLagosDay(due) + 1), 'overdue')
assert.equal(shownStatus({ status: 'part_paid', dueAt: due }, due + 3 * DAY), 'overdue')
assert.equal(shownStatus({ status: 'paid', dueAt: due }, due + 30 * DAY), 'paid')
assert.equal(shownStatus({ status: 'draft', dueAt: due }, due + 30 * DAY), 'draft', 'a draft is never overdue')
assert.equal(statusAfterPayment(3_600_000, 3_600_000), 'paid')
assert.equal(statusAfterPayment(3_600_000, 4_000_000), 'paid')
assert.equal(statusAfterPayment(3_600_000, 1_000_000), 'part_paid')
assert.equal(statusAfterPayment(3_600_000, 0), 'sent')

// Lagos days (UTC+1): 23:30 UTC on the 23rd is 00:30 on the 24th in Lagos
assert.equal(startOfLagosDay(Date.UTC(2026, 11, 23, 23, 30)), Date.UTC(2026, 11, 23, 23))
assert.equal(startOfLagosDay(due), Date.UTC(2026, 11, 23, 23))

// Reminders
{
  const sentAt = due - 10 * DAY
  const inv = { status: 'sent' as const, dueAt: due, sentAt, remindersSent: [] as string[] }
  assert.equal(nextReminder(inv, due - 5 * DAY), null, 'nothing a week early')
  assert.equal(nextReminder(inv, due - 2 * DAY), 'due_soon')
  assert.equal(nextReminder({ ...inv, remindersSent: ['due_soon'] }, due - DAY), null, 'not twice')
  assert.equal(nextReminder({ ...inv, remindersSent: ['due_soon'] }, due), 'due_today')
  assert.equal(nextReminder({ ...inv, remindersSent: ['due_soon', 'due_today'] }, due + 3 * DAY), 'late_3')
  assert.equal(nextReminder(inv, due + 8 * DAY), 'late_7', 'only the latest stage when the cron missed some')
  assert.equal(nextReminder({ ...inv, status: 'paid' }, due), null, 'paid: no reminders')
  assert.equal(nextReminder({ ...inv, status: 'draft' }, due), null, 'draft: no reminders')
  assert.equal(nextReminder({ ...inv, sentAt: due - 60 * 60_000 }, due), null, 'not on the day it was sent')
}

// Money text
assert.equal(nairaText(3_600_000), '₦36,000')
assert.equal(nairaText(3_600_050), '₦36,000.50')

console.log('invoice-math: all checks passed')
