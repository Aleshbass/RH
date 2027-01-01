// Fill in the blanks: what counts as right (lib/learn/study.ts gapRight).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gapRight } from '../../lib/learn/study.ts'

test('small slips are fine, other answers and wrong numbers are not', () => {
  const item = { answer: 'calcaneofibular ligament', also: ['CFL'] }
  for (const ok of ['Calcaneofibular ligament', 'the calcaneofibular  ligament.', 'cfl', 'calcaneofibluar ligament', 'calcaneofibula ligament']) assert.ok(gapRight(ok, item), ok)
  for (const no of ['', '  ', 'ATFL', 'CFI', 'ligament', 'calcaneal ligament']) assert.ok(!gapRight(no, item), no)
  const number = { answer: '12 weeks', also: [] }
  assert.ok(gapRight('12 Weeks', number))
  assert.ok(!gapRight('11 weeks', number) && !gapRight('1.2 weeks', number))
  assert.ok(!gapRight('abduction', { answer: 'adduction', also: [] }))
  assert.ok(!gapRight('efferent', { answer: 'afferent', also: [] }) && !gapRight('peroneal', { answer: 'perineal', also: [] }))
  assert.ok(!gapRight('hypertonic', { answer: 'hypotonic', also: [] }))
})
