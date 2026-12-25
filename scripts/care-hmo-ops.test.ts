/**
 * Checks for the HMO partnership operations (no Convex, no network): the review-deadline alerts and
 * the go-live checklist.
 *   npx tsx scripts/care-hmo-ops.test.ts
 */
import assert from 'node:assert/strict'
import { businessDaysBetween, reviewAlertToSend } from '../lib/care/businessDays'
import { goLiveChecks, type GoLiveFacts } from '../lib/care/goLive'

// ── Review deadline alerts (5 business days, Lagos time) ──
const H = 60 * 60 * 1000
// Monday 21 Dec 2026, 10:00 Lagos (09:00 UTC)
const mon = Date.UTC(2026, 11, 21, 9, 0)
const day = (n: number) => mon + n * 24 * H
assert.equal(businessDaysBetween(mon, day(4)), 4) // Friday
assert.equal(businessDaysBetween(mon, day(7)), 5) // next Monday (weekend skipped)

assert.equal(reviewAlertToSend(mon, day(4), 5, undefined), null) // Friday: 4 days, fine
assert.equal(reviewAlertToSend(mon, day(5), 5, undefined), null) // Saturday doesn't count
assert.equal(reviewAlertToSend(mon, day(7), 5, undefined), 'due_soon') // Monday: the last day
assert.equal(reviewAlertToSend(mon, day(7), 5, { dueSoonAt: day(7) }), null) // said once
assert.equal(reviewAlertToSend(mon, day(8), 5, { dueSoonAt: day(7) }), 'overdue') // Tuesday: overdue
assert.equal(reviewAlertToSend(mon, day(9), 5, { dueSoonAt: day(7), overdueAt: day(8) }), null) // said once
assert.equal(reviewAlertToSend(mon, day(10), 5, undefined), 'overdue') // found late: only overdue
assert.equal(reviewAlertToSend(mon, day(7), 5, { overdueAt: day(7) }), null)

// ── Go-live checklist ──
const ready: GoLiveFacts = {
  asked: true,
  dpaAccepted: true,
  testOrDemo: false,
  pathways: [{ title: 'Low back pain', publishedVersion: '1.0.0', signedOffBy: 'Mary A.' }],
  activeClinicians: 2,
  escalation: { name: 'Ngozi', phone: '+2348000000000' },
  providers: 12,
}
assert.equal(goLiveChecks(ready).ready, true)
assert.deepEqual(goLiveChecks(ready).missing, [])

// A draft pathway blocks a real HMO, but not a test or demo organisation
const draft = { ...ready, pathways: [{ title: 'Low back pain', publishedVersion: null, signedOffBy: null }] }
assert.equal(goLiveChecks(draft).ready, false)
assert.deepEqual(goLiveChecks(draft).missing, ['a signed-off pathway is switched on'])
assert.equal(goLiveChecks({ ...draft, testOrDemo: true }).ready, true)
assert.equal(goLiveChecks({ ...ready, testOrDemo: true, pathways: [] }).ready, false)

// No clinician, no escalation contact, not asked, no agreement: each blocks
assert.equal(goLiveChecks({ ...ready, activeClinicians: 0 }).ready, false)
assert.equal(goLiveChecks({ ...ready, escalation: null }).ready, false)
assert.equal(goLiveChecks({ ...ready, asked: false }).ready, false)
assert.equal(goLiveChecks({ ...ready, dpaAccepted: false }).ready, false)
assert.equal(goLiveChecks({ ...ready, asked: false, escalation: null }).missing.length, 2)

// The provider network is recommended, never required
const noProviders = goLiveChecks({ ...ready, providers: 0 })
assert.equal(noProviders.ready, true)
assert.equal(noProviders.items.find((i) => i.key === 'providers')?.done, false)

// One clinician passes, with a nudge for cover
assert.match(goLiveChecks({ ...ready, activeClinicians: 1 }).items.find((i) => i.key === 'clinicians')!.detail, /second/)

console.log('care HMO operations: all checks passed')
