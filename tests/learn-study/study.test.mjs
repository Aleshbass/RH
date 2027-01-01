// Rehabify Learn study rules: lib/learn/study.ts. Run with `npm run test:study`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, daysBetween, formatRecap, isDay, masteryOf, mockDue, mp3Frames, parseRecap, planFits, planToday, recapSeconds, reviewCard, streakOf, turnAt } from '../../lib/learn/study.ts'

const none = { newCards: 0, reviews: 0, questions: 0, mocks: 0, cases: 0 }
const base = { today: '2027-01-10', examDate: '2027-01-30', startDay: '2027-01-10', minutesPerDay: 30, unseenCards: 60, dueCards: 0, dueQuestions: 0, mockReady: true, lastMockDay: null, caseReady: false, done: none }
const cards = (p) => planToday(p).tasks.find((t) => t.kind === 'cards')

test('dates', () => {
  assert.equal(daysBetween('2026-12-31', '2027-01-02'), 2)
  assert.equal(addDays('2027-02-28', 1), '2027-03-01')
  assert.ok(isDay('2028-02-29'))
  for (const bad of ['2027-02-30', '2027-1-1', 'soon', '']) assert.equal(isDay(bad), false, bad)
})

test('cards climb the boxes, and a miss starts again', () => {
  assert.equal(masteryOf(null), 'new')
  let box = null
  const seen = []
  for (let i = 0; i < 5; i++) { box = reviewCard(box, true, 0).box; seen.push(masteryOf(box)) }
  assert.deepEqual(seen, ['familiar', 'familiar', 'mastered', 'mastered', 'mastered'])
  assert.deepEqual(reviewCard(4, false, 0), { box: 1, dueAt: 86_400_000 })
  assert.equal(reviewCard(5, true, 0).dueAt, 35 * 86_400_000)
})

test('the target does not move as cards are done', () => {
  const start = cards(base)
  for (let n = 0; n <= start.target; n++) {
    const now = cards({ ...base, unseenCards: 60 - n, done: { ...none, newCards: n } })
    assert.equal(now.target, start.target)
    assert.equal(now.done, n)
  }
  assert.equal(planToday({ ...base, unseenCards: 60 - start.target, done: { ...none, newCards: start.target } }).complete, true)
})

test('following the plan meets every card before the revision-only days', () => {
  let unseen = 60
  for (let d = 0; d <= 20; d++) {
    const t = cards({ ...base, today: addDays(base.startDay, d), unseenCards: unseen, mockReady: false })
    const fresh = t?.fresh ?? 0
    if (d >= 17) assert.equal(fresh, 0, `day ${d}`)
    unseen -= fresh
  }
  assert.equal(unseen, 0)
})

test('a missed day spreads out instead of piling up', () => {
  const onTrack = cards(base).fresh
  const missedThree = cards({ ...base, today: addDays(base.today, 3), mockReady: false }).fresh
  assert.ok(missedThree >= onTrack && missedThree <= onTrack + 2)
})

test('the day stays near the time asked for', () => {
  for (const minutesPerDay of [15, 30, 60]) {
    const d = planToday({ ...base, minutesPerDay, dueCards: 400, dueQuestions: 100, unseenCards: 900, mockReady: false })
    assert.ok(d.minutes <= minutesPerDay + 5, `${minutesPerDay} → ${d.minutes}`)
  }
})

test('exam day is a light warm-up with nothing new and no mock; after it there is no plan', () => {
  const d = planToday({ ...base, today: base.examDate, dueCards: 8 })
  assert.equal(d.daysLeft, 0)
  assert.equal(d.tasks.some((t) => t.kind === 'mock'), false)
  assert.equal(d.tasks.find((t) => t.kind === 'cards').fresh, 0)
  assert.deepEqual(planToday({ ...base, today: '2027-01-31' }).tasks, [])
})

test('mock exams: from the third day, weekly, then every three days in the last week', () => {
  const m = (today, lastMockDay) => mockDue({ today, examDate: '2027-01-30', startDay: '2027-01-10', lastMockDay })
  assert.equal(m('2027-01-11', null), false)
  assert.equal(m('2027-01-12', null), true)
  assert.equal(m('2027-01-15', '2027-01-12'), false)
  assert.equal(m('2027-01-19', '2027-01-12'), true)
  assert.equal(m('2027-01-26', '2027-01-23'), true)
  assert.equal(m('2027-01-12', '2027-01-12'), true) // stays ticked on the day
})

test('says when there is too much for the time left', () => {
  assert.equal(planFits({ unseenCards: 60, daysLeft: 20, totalDays: 20, minutesPerDay: 30 }), true)
  assert.equal(planFits({ unseenCards: 600, daysLeft: 5, totalDays: 5, minutesPerDay: 15 }), false)
  assert.equal(planFits({ unseenCards: 5, daysLeft: 0, totalDays: 5, minutesPerDay: 15 }), false)
})

test('recap scripts round-trip, and time maps to a turn', () => {
  const turns = parseRecap('Ada: Hello there.\nTobi: Hi.\nstill Tobi\n\nada: Bye: now.')
  assert.deepEqual(turns, [{ who: 'a', text: 'Hello there.' }, { who: 'b', text: 'Hi. still Tobi' }, { who: 'a', text: 'Bye: now.' }])
  assert.deepEqual(parseRecap(formatRecap(turns)), turns)
  assert.equal(recapSeconds(8000), 1)
  assert.deepEqual([0, 4.9, 5, 99].map((s) => turnAt([0, 5, 9], s)), [0, 0, 1, 2])
})

test('joining clips drops each clip\u2019s tag and Info frame, and keeps the sound', () => {
  const frame = (fill) => { const f = new Uint8Array(208).fill(fill); f.set([0xff, 0xfb, 0x50, 0xc4]); return f } // 64 kbps, 44.1 kHz
  const info = frame(0); info.set([...'Info'].map((c) => c.charCodeAt(0)), 21)
  const id3 = new Uint8Array(15); id3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5])
  const sound = frame(7)
  assert.deepEqual(mp3Frames(new Uint8Array([...id3, ...info, ...sound])), sound)
  assert.deepEqual(mp3Frames(sound), sound)
  assert.equal(mp3Frames(new Uint8Array([1, 2, 3])).length, 0)
})

test('a streak counts back from today, or from yesterday until today is done', () => {
  const days = new Set(['2027-01-07', '2027-01-08', '2027-01-09'])
  assert.equal(streakOf(days, '2027-01-10'), 3)
  assert.equal(streakOf(new Set([...days, '2027-01-10']), '2027-01-10'), 4)
  assert.equal(streakOf(days, '2027-01-11'), 0)
})

test('the amounts shown for each plan fit its AI allowance', async () => {
  const { AI_CREDITS: c, FREE_CREDITS, FREE_MIX, FREE_EXAMPLE, LEARN_PLANS } = await import('../../lib/learn/plans.ts')
  const cost = (m) => m.sets * c.set + m.podcasts * c.podcast + m.questions * c.ask
  for (const p of Object.values(LEARN_PLANS)) assert.ok(cost(p.mix) <= p.credits, `${p.id}: ${cost(p.mix)} of ${p.credits}`)
  assert.ok(cost(FREE_MIX) <= FREE_CREDITS)
  assert.match(FREE_EXAMPLE, new RegExp(`${FREE_MIX.sets} study set, ${FREE_MIX.podcasts} podcast and ${FREE_MIX.questions} tutor`))
})
