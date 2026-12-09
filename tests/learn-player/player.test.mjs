// Rehabify Learn lesson player rules: lib/learn/player.ts. Run with `npm run test:player` (Node 24 imports .ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCues,
  captionChunks,
  chapterAt,
  cleanChapters,
  cleanReasons,
  cueAt,
  formatChapters,
  formatRate,
  keyAction,
  likedPct,
  nextRate,
  parseChapters,
  segmentAt,
  spokenTime,
} from '../../lib/learn/player.ts'

test('captions: long text is cut at sentence ends, never over the limit (unless one word is)', () => {
  const text =
    'The shoulder is a ball and socket joint. It trades stability for movement. ' +
    'Because of that the rotator cuff muscles do a great deal of work to keep the head of the humerus centred in the glenoid during every reach.'
  const chunks = captionChunks(text, 60)
  assert.ok(chunks.length >= 3)
  for (const c of chunks) assert.ok(c.length <= 60, c)
  assert.equal(chunks.join(' '), text)
  assert.deepEqual(captionChunks('   '), [])
})

test('captions: a segment shares its time between its lines, and stops when the next starts', () => {
  const cues = buildCues(
    [
      { s: 0, t: 'First sentence here. Second sentence follows it.' },
      { s: 4, t: 'Next part.' },
    ],
    60,
    30
  )
  assert.equal(cues[0].start, 0)
  assert.ok(cues.length === 3)
  // The first segment's lines end exactly where the next segment starts (read time is longer)
  assert.ok(Math.abs(cues[1].end - 4) < 1e-9)
  assert.equal(cues[2].start, 4)
  // "Next part." is short: it doesn't sit on screen until the end of the video
  assert.ok(cues[2].end < 10)
  assert.equal(cueAt(cues, 1)?.text, cues[0].text)
  assert.equal(cueAt(cues, 4.5)?.text, 'Next part.')
  assert.equal(cueAt(cues, 30), null)
  assert.equal(cueAt(cues, -1), null)
})

test('captions: untimed transcripts give none; segments are sorted', () => {
  assert.deepEqual(buildCues([{ s: -1, t: 'A pasted paragraph.' }]), [])
  const cues = buildCues([
    { s: 10, t: 'Later.' },
    { s: 2, t: 'Earlier.' },
  ])
  assert.equal(cues[0].text, 'Earlier.')
  assert.equal(segmentAt([{ s: 0, t: 'a' }, { s: 5, t: 'b' }, { s: 9, t: 'c' }], 6), 1)
  assert.equal(segmentAt([{ s: -1, t: 'a' }], 6), -1)
})

test('chapters: typed lines in any common style, sorted, with clear errors', () => {
  const { chapters, errors } = parseChapters(
    ['0:00 Introduction', '- 2:15 - Palpation', '[1:02:03] Special tests', 'no time here', '5:00', '1:00:00: Summary', '2:15 Again'].join('\n')
  )
  assert.deepEqual(
    chapters.map((c) => [c.at, c.title]),
    [
      [0, 'Introduction'],
      [135, 'Palpation'],
      [3600, 'Summary'],
      [3723, 'Special tests'],
    ]
  )
  assert.equal(errors.length, 3)
  assert.match(errors[0], /Line 4/)
  assert.match(errors[1], /Line 5/)
  assert.match(errors[2], /Two chapters start at 2:15/)
})

test('chapters: times past the end are refused; format round-trips', () => {
  const { chapters, errors } = parseChapters('0:00 Start\n9:59 Too late', 300)
  assert.equal(chapters.length, 1)
  assert.match(errors[0], /after the end/)
  const text = formatChapters([
    { at: 0, title: 'Start' },
    { at: 3723, title: 'Tests' },
  ])
  assert.equal(text, '0:00 Start\n1:02:03 Tests')
  assert.deepEqual(parseChapters(text).chapters, [
    { at: 0, title: 'Start' },
    { at: 3723, title: 'Tests' },
  ])
})

test('chapters: server clean-up drops junk and duplicates; chapterAt finds the current one', () => {
  const clean = cleanChapters([{ at: 30, title: ' B ' }, { at: 'x', title: 'bad' }, { at: 0, title: 'A' }, { at: 30, title: 'dup' }, { at: 900, title: 'late' }, { at: 5 }], 600)
  assert.deepEqual(clean, [
    { at: 0, title: 'A' },
    { at: 30, title: 'B' },
  ])
  assert.deepEqual(cleanChapters('nope'), [])
  assert.equal(chapterAt(clean, 10), 0)
  assert.equal(chapterAt(clean, 30), 1)
  assert.equal(chapterAt([{ at: 5, title: 'x' }], 2), -1)
})

test('ratings: reasons are filtered to known ones; liked share', () => {
  assert.deepEqual(cleanReasons(['av', 'nonsense', 'av', 'long']), ['av', 'long'])
  assert.deepEqual(cleanReasons(undefined), [])
  assert.equal(likedPct({ down: 1, up: 2, love: 1 }), 75)
  assert.equal(likedPct({ down: 0, up: 0, love: 0 }), null)
})

test('keys: YouTube-style shortcuts, nothing with modifier keys', () => {
  assert.deepEqual(keyAction({ key: ' ' }), { kind: 'toggle' })
  assert.deepEqual(keyAction({ key: 'K' }), { kind: 'toggle' })
  assert.deepEqual(keyAction({ key: 'ArrowLeft' }), { kind: 'skip', by: -5 })
  assert.deepEqual(keyAction({ key: 'l' }), { kind: 'skip', by: 10 })
  assert.deepEqual(keyAction({ key: '7' }), { kind: 'seekPct', pct: 70 })
  assert.deepEqual(keyAction({ key: '>', shiftKey: true }), { kind: 'rate', dir: 1 })
  assert.deepEqual(keyAction({ key: '?', shiftKey: true }), { kind: 'help' })
  assert.equal(keyAction({ key: 'k', ctrlKey: true }), null)
  assert.equal(keyAction({ key: 'f', shiftKey: true }), null)
  assert.equal(keyAction({ key: 'x' }), null)
})

test('speed steps and labels', () => {
  assert.equal(nextRate(1, 1), 1.25)
  assert.equal(nextRate(2, 1), 2)
  assert.equal(nextRate(0.75, -1), 0.75)
  assert.equal(nextRate(1.1, 1), 1)
  assert.equal(formatRate(1.5), '1.5×')
  assert.equal(formatRate(1), '1×')
  assert.equal(spokenTime(192), '3 minutes 12 seconds')
  assert.equal(spokenTime(3600), '1 hour')
  assert.equal(spokenTime(0), '0 seconds')
})
