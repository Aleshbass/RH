/**
 * Checks for campaign titles, sign-offs and send times (no network):
 *   npx tsx scripts/email-campaigns.test.ts
 */
import assert from 'node:assert/strict'
import { greetAs, renderMarketingEmail, splitTitle } from '../lib/email/marketing'
import { lateInLagos, nextSendAt, nthDate, planProblem, quickTimes, sendTimeText, type SendPlan } from '../lib/email/schedule'

let passed = 0
function test(name: string, fn: () => void) {
  fn()
  passed++
  console.log(`ok - ${name}`)
}
const c = { subject: 's', heading: 'H', body: 'Words here' }
const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

test('titles come off a full name; ordinary names are left alone', () => {
  assert.deepEqual(splitTitle('Dr. Ada Obi'), { title: 'Dr', name: 'Ada Obi' })
  assert.deepEqual(splitTitle('pt tunde'), { title: 'PT', name: 'tunde' })
  assert.deepEqual(splitTitle('Drew Ade'), { name: 'Drew Ade' })
  assert.deepEqual(splitTitle('Dr'), { name: 'Dr' })
  assert.deepEqual(splitTitle(undefined), { name: '' })
})

test('one title per person: theirs first, then the email’s choice', () => {
  assert.deepEqual(greetAs({}, { name: 'Ada', autoTitle: 'PT' }), { name: 'Ada' })
  assert.deepEqual(greetAs({}, { name: 'Dr Ada' }), { name: 'Dr Ada' })
  assert.deepEqual(greetAs({ titleMode: 'auto' }, { name: 'Ada', autoTitle: 'PT' }), { name: 'Ada', title: 'PT' })
  assert.deepEqual(greetAs({ titleMode: 'auto' }, { name: 'Dr Ada', autoTitle: 'PT' }), { name: 'Ada', title: 'Dr' })
  assert.deepEqual(greetAs({ titleMode: 'custom', titleText: 'PT' }, { name: 'Dr. Ada' }), { name: 'Ada', title: 'PT' })
  assert.deepEqual(greetAs({ titleMode: 'custom', titleText: 'PT' }, { name: 'Ada', title: 'Prof' }), { name: 'Ada', title: 'Prof' })
  assert.deepEqual(greetAs({ titleMode: 'auto' }, { autoTitle: 'PT' }), {})
})

test('the title is in the greeting only, and never in a clinic or missing greeting', () => {
  const merge = { firstName: 'Ada', title: 'Dr', clinicName: 'Care Clinic' }
  const html = renderMarketingEmail({ ...c, body: 'Hi {first_name}!' }, { greetingName: 'Ada', merge })
  assert.ok(html.includes('>Dr Ada</strong>') && html.includes('Hi Ada!'))
  assert.ok(!renderMarketingEmail({ ...c, greetBy: 'clinic_name' }, { greetingName: 'Ada', merge }).includes('Dr '))
  assert.ok(!renderMarketingEmail({ ...c, greetBy: 'none' }, { greetingName: 'Ada', merge }).includes('Hello'))
})

test('sign-off: the team by default, a person, or none; escaped', () => {
  assert.ok(renderMarketingEmail(c).includes('The Rehabify Team'))
  const own = renderMarketingEmail({ ...c, signOffMode: 'custom', signOffClosing: 'Best wishes,', signOffName: 'Mary <b>', signOffRole: 'Clinical Lead' })
  assert.ok(own.includes('Best wishes,<br>') && own.includes('Mary &lt;b&gt;') && own.includes('Clinical Lead') && !own.includes('The Rehabify Team'))
  const none = renderMarketingEmail({ ...c, signOffMode: 'none' })
  assert.ok(!none.includes('The Rehabify Team') && !none.includes('Warmly'))
})

test('send times keep their clock time, across daylight saving too', () => {
  assert.equal(iso(nextSendAt({ date: '2027-01-04', time: '09:00', timeZone: 'Africa/Lagos' }, 0)), '2027-01-04T08:00:00.000Z')
  const london: SendPlan = { date: '2027-03-22', time: '09:00', timeZone: 'Europe/London', repeat: 'weekly' }
  const first = nextSendAt(london, 0)!
  assert.equal(iso(first), '2027-03-22T09:00:00.000Z')
  assert.equal(iso(nextSendAt(london, first)), '2027-03-29T08:00:00.000Z')
})

test('repeats: month ends, last day, missed dates skipped', () => {
  assert.deepEqual([0, 1, 2, 12].map((n) => nthDate('2027-01-31', 'monthly', n)), ['2027-01-31', '2027-02-28', '2027-03-31', '2028-01-31'])
  assert.equal(nthDate('2026-12-31', 'two_weeks', 1), '2027-01-14')
  const plan: SendPlan = { date: '2027-01-04', time: '09:00', timeZone: 'Africa/Lagos', repeat: 'weekly', until: '2027-01-18' }
  assert.equal(iso(nextSendAt(plan, Date.UTC(2027, 0, 12))), '2027-01-18T08:00:00.000Z')
  assert.equal(nextSendAt(plan, Date.UTC(2027, 0, 18, 8)), null)
  assert.equal(nextSendAt({ ...plan, repeat: undefined }, Date.UTC(2027, 0, 5)), null)
})

test('plans that can’t work are refused in words', () => {
  const now = Date.UTC(2026, 11, 31, 12)
  const ok: SendPlan = { date: '2027-01-04', time: '09:00', timeZone: 'Africa/Lagos' }
  assert.equal(planProblem(ok, now), null)
  for (const bad of [{ date: '' }, { date: '2027-02-30' }, { time: '25:00' }, { timeZone: 'Mars/Base' }, { date: '2026-12-31' }, { date: '2029-01-01' }]) assert.ok(planProblem({ ...ok, ...bad }, now), JSON.stringify(bad))
  assert.ok(planProblem({ ...ok, repeat: 'weekly', until: '2027-01-01' }, now))
})

test('one-tap times are ahead, and Monday is never tomorrow twice', () => {
  const thursday = Date.UTC(2026, 11, 31, 12)
  assert.deepEqual(quickTimes(thursday, 'Africa/Lagos').map((q) => q.date), ['2026-12-31', '2027-01-01', '2027-01-01', '2027-01-04'])
  const sundayNight = Date.UTC(2027, 0, 3, 20)
  assert.deepEqual(quickTimes(sundayNight, 'Africa/Lagos').map((q) => q.label), ['Tomorrow, 9 AM', 'Tomorrow, 1 PM'])
  assert.equal(sendTimeText(Date.UTC(2027, 0, 4, 8), 'Africa/Lagos'), 'Mon, 4 Jan 2027 at 9:00 AM')
  assert.ok(lateInLagos(Date.UTC(2027, 0, 4, 1)) && !lateInLagos(Date.UTC(2027, 0, 4, 8)))
})

console.log(`\n${passed} passed`)
