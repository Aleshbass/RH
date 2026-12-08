// Rehabify Learn exams: rules in lib/learn/exams.ts. Run with `npm run test:exams` (Node 24 imports .ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_EXAM,
  drawQuestions,
  examSettings,
  formatStamp,
  mergeSegments,
  nextReview,
  optionOrder,
  parseStamp,
  parseTranscript,
  questionMax,
  rubricMarks,
  scorePct,
  seedFrom,
  seededRandom,
  transcriptForPrompt,
} from '../../lib/learn/exams.ts'

test('settings: defaults fill gaps and values are clamped', () => {
  assert.deepEqual(examSettings(undefined), DEFAULT_EXAM)
  const s = examSettings({ passMark: 250, finalSize: 0, timeLimitMin: -5, maxAttempts: 3.6, lessonChecks: false })
  assert.equal(s.passMark, 100)
  assert.equal(s.finalSize, 1)
  assert.equal(s.timeLimitMin, 0)
  assert.equal(s.maxAttempts, 4)
  assert.equal(s.lessonChecks, false)
})

test('seeded random is repeatable', () => {
  const a = seededRandom(seedFrom('x'))
  const b = seededRandom(seedFrom('x'))
  for (let i = 0; i < 5; i++) assert.equal(a(), b())
})

test('option order is a permutation', () => {
  const order = optionOrder(4, seededRandom(7))
  assert.deepEqual([...order].sort(), [0, 1, 2, 3])
})

test('draw: right count, no repeats, spread across lessons, fresh before seen', () => {
  const pool = []
  for (let l = 0; l < 3; l++) for (let i = 0; i < 6; i++) pool.push({ id: `L${l}Q${i}`, skill: i % 2 ? 'safety' : 'reasoning', group: `L${l}` })
  const ids = drawQuestions(pool, 9, seededRandom(1))
  assert.equal(ids.length, 9)
  assert.equal(new Set(ids).size, 9)
  const perLesson = [0, 1, 2].map((l) => ids.filter((id) => id.startsWith(`L${l}`)).length)
  assert.deepEqual(perLesson, [3, 3, 3])
  const seen = new Set(pool.slice(0, 15).map((q) => q.id))
  const fresh = drawQuestions(pool, 3, seededRandom(2), seen)
  assert.ok(fresh.every((id) => !seen.has(id)), 'unseen questions come first')
  assert.equal(drawQuestions(pool, 50, seededRandom(3)).length, pool.length, 'never more than the pool')
  assert.deepEqual(drawQuestions([], 5, seededRandom(4)), [])
})

test('marking: score, rubric marks, maxima', () => {
  assert.equal(scorePct([{ marks: 1, maxMarks: 1 }, { marks: 0, maxMarks: 1 }, { marks: 3, maxMarks: 4 }]), 67)
  assert.equal(scorePct([]), 0)
  assert.equal(scorePct([{ marks: 9, maxMarks: 2 }]), 100, 'marks are capped at the maximum')
  const rubric = [
    { id: 'p1', marks: 2 },
    { id: 'p2', marks: 1 },
  ]
  assert.equal(rubricMarks(rubric, ['p1', 'zzz']), 2)
  assert.equal(questionMax({ kind: 'written', rubric }), 3)
  assert.equal(questionMax({ kind: 'mcq' }), 1)
})

test('revision: right moves up a box, wrong goes back to the first, the last box retires', () => {
  const now = 0
  const day = 86_400_000
  assert.deepEqual(nextReview(1, false, now), { box: 1, dueAt: 1 * day, retired: false })
  assert.deepEqual(nextReview(1, true, now), { box: 2, dueAt: 3 * day, retired: false })
  assert.deepEqual(nextReview(4, true, now), { box: 5, dueAt: 35 * day, retired: false })
  assert.equal(nextReview(5, true, now).retired, true)
  assert.equal(nextReview(5, false, now).box, 1)
})

test('transcripts: WebVTT, SRT, timed lines and plain text', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:04.000\nHello and welcome.\n\n00:00:05.000 --> 00:00:09.000\n<v Mary>Today: ankle sprains.\n\n00:00:45.000 --> 00:00:50.000\nOttawa rules next.'
  const a = parseTranscript(vtt)
  assert.equal(a[0].s, 1)
  assert.ok(a[0].t.includes('Hello and welcome. Today: ankle sprains.'), 'close cues merge, tags removed')
  assert.equal(a[a.length - 1].s, 45)

  const srt = '1\n00:00:02,500 --> 00:00:04,000\nFirst line\n\n2\n00:01:10,000 --> 00:01:12,000\nSecond line'
  const b = parseTranscript(srt)
  assert.equal(b.length, 2)
  assert.equal(b[1].s, 70)

  const timed = '[0:05] Start here\n[1:02:03] Much later\nand more words'
  const c = parseTranscript(timed)
  assert.deepEqual(c.map((x) => x.s), [5, 3723])
  assert.equal(c[1].t, 'Much later and more words')

  const plain = parseTranscript('Para one.\n\nPara two.')
  assert.deepEqual(plain, [
    { s: -1, t: 'Para one.' },
    { s: -1, t: 'Para two.' },
  ])
  assert.deepEqual(parseTranscript('   '), [])
})

test('transcripts: stamps and prompt text', () => {
  assert.equal(formatStamp(65), '1:05')
  assert.equal(formatStamp(3723), '1:02:03')
  assert.equal(parseStamp('1:05'), 65)
  assert.equal(parseStamp('nope'), null)
  const text = transcriptForPrompt([{ s: 5, t: 'a' }, { s: -1, t: 'b' }])
  assert.equal(text, '[0:05] a\nb\n')
  assert.equal(transcriptForPrompt([{ s: 0, t: 'x'.repeat(50) }], 10), '', 'stops at the limit')
  assert.equal(mergeSegments([{ s: 0, t: 'a' }, { s: 40, t: 'b' }]).length, 2)
})
