/**
 * Checks for booking start times (no Convex, no network):
 *   npx tsx scripts/slot-steps.test.ts
 * - convex/helpers/slotSteps.ts: open times for clinicians on the clock (every 30 min), and the
 *   unchanged back-to-back times patients see
 * - lib/freeTimes.ts: the clinic form's "Free" times and its clash check
 */
import assert from 'node:assert/strict'
import { clampStepMinutes, splitIntoBookableSlots } from '../convex/helpers/slotSteps'
import { clockToMinutes, freeStartsForDay, minutesToClock, overlapping } from '../lib/freeTimes'
import { lagosTime, zonedDateTimeToUtc } from '../convex/helpers/lagosTime'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}

const LAGOS = 'Africa/Lagos'
const DAY = '2026-12-07'
const at = (clock: string, date = DAY) => zonedDateTimeToUtc(date, clock, LAGOS)
const clocks = (slots: Array<{ start: number }>) => slots.map((s) => lagosTime(s.start, LAGOS))

// ── Clinician open times ────────────────────────────────────────────────────────

test('30-minute steps: 09:00–17:00 with a 1 h visit gives 9:00 … 4:00 PM', () => {
  const slots = splitIntoBookableSlots([{ start: at('09:00'), end: at('17:00') }], 60, 30, LAGOS)
  assert.equal(slots.length, 15)
  assert.equal(clocks(slots)[0], lagosTime(at('09:00'), LAGOS))
  assert.equal(clocks(slots)[1], lagosTime(at('09:30'), LAGOS))
  assert.equal(slots[slots.length - 1].start, at('16:00'))
  assert.ok(slots.every((s) => s.end - s.start === 60 * 60_000 && s.duration === 60))
})

test('a 45-minute follow-up still starts on the half hour (11:00 is offered)', () => {
  const slots = splitIntoBookableSlots([{ start: at('09:00'), end: at('17:00') }], 45, 30, LAGOS)
  assert.ok(slots.some((s) => s.start === at('11:00')))
  assert.ok(!slots.some((s) => s.start === at('09:45')))
})

test('a booked 10:00–11:00 hides every start that would overlap it', () => {
  // Free time either side of the booking (what subtractBusyBlocks leaves)
  const windows = [
    { start: at('09:00'), end: at('10:00') },
    { start: at('11:00'), end: at('17:00') },
  ]
  const starts = splitIntoBookableSlots(windows, 60, 30, LAGOS).map((s) => s.start)
  assert.ok(starts.includes(at('09:00')))
  assert.ok(!starts.includes(at('09:30')))
  assert.ok(!starts.includes(at('10:00')))
  assert.ok(!starts.includes(at('10:30')))
  assert.ok(starts.includes(at('11:00')))
})

test('a window opening at 09:10 starts at 09:30', () => {
  const slots = splitIntoBookableSlots([{ start: at('09:10'), end: at('12:00') }], 60, 30, LAGOS)
  assert.equal(slots[0].start, at('09:30'))
  assert.equal(slots[slots.length - 1].start, at('11:00'))
})

test('a visit that cannot fit gives nothing', () => {
  assert.deepEqual(splitIntoBookableSlots([{ start: at('09:00'), end: at('09:45') }], 60, 30, LAGOS), [])
})

test('without a step, times stay back to back (patients and the marketplace)', () => {
  const slots = splitIntoBookableSlots([{ start: at('09:00'), end: at('12:00') }], 45)
  assert.deepEqual(
    slots.map((s) => s.start),
    [at('09:00'), at('09:45'), at('10:30'), at('11:15')]
  )
  // Same as before even from an odd start
  const odd = splitIntoBookableSlots([{ start: at('09:10'), end: at('11:00') }], 45)
  assert.deepEqual(odd.map((s) => s.start), [at('09:10'), at('09:55')])
})

test('steps are kept between 5 and 120 minutes', () => {
  assert.equal(clampStepMinutes(undefined), null)
  assert.equal(clampStepMinutes(Number.NaN), null)
  assert.equal(clampStepMinutes(1), 5)
  assert.equal(clampStepMinutes(500), 120)
  assert.equal(clampStepMinutes(30), 30)
})

// ── Clinic form: free times and clashes ─────────────────────────────────────────

const toMs = (clock: string) => at(clock)

test('clock helpers read and write "HH:mm"', () => {
  assert.equal(clockToMinutes('09:30'), 570)
  assert.equal(clockToMinutes('9:05'), 545)
  assert.equal(clockToMinutes('nope'), null)
  assert.equal(minutesToClock(570), '09:30')
})

test('clinic open 08:00–17:00, 1 h visits: 08:00 … 16:00 every 30 minutes', () => {
  const free = freeStartsForDay({ open: '08:00', close: '17:00', lengthMinutes: 60, busy: [], toMs })
  assert.equal(free[0], '08:00')
  assert.equal(free[1], '08:30')
  assert.equal(free[free.length - 1], '16:00')
  assert.equal(free.length, 17)
})

test('a visit at 10:00–11:00 removes 09:30, 10:00 and 10:30', () => {
  const busy = [{ start: at('10:00'), end: at('11:00') }]
  const free = freeStartsForDay({ open: '08:00', close: '17:00', lengthMinutes: 60, busy, toMs })
  for (const gone of ['09:30', '10:00', '10:30']) assert.ok(!free.includes(gone), gone)
  for (const kept of ['09:00', '11:00']) assert.ok(free.includes(kept), kept)
})

test('opening at 08:15 starts at 08:30; past times today are left out', () => {
  const free = freeStartsForDay({ open: '08:15', close: '12:00', lengthMinutes: 60, busy: [], toMs })
  assert.equal(free[0], '08:30')
  const later = freeStartsForDay({ open: '08:00', close: '12:00', lengthMinutes: 60, busy: [], toMs, notBefore: at('09:10') })
  assert.equal(later[0], '09:30')
})

test('clashes: overlaps count, touching edges do not', () => {
  const busy = [{ start: at('10:00'), end: at('11:00') }]
  assert.ok(overlapping(at('10:30'), at('11:30'), busy))
  assert.ok(overlapping(at('09:30'), at('10:30'), busy))
  assert.equal(overlapping(at('11:00'), at('12:00'), busy), null)
  assert.equal(overlapping(at('09:00'), at('10:00'), busy), null)
})

console.log(`\n${passed} checks passed`)
