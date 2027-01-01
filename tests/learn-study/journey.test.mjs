// Journeys: one patient from the injury to their recovery (lib/learn/journey.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { areasOf, structureById } from '../../lib/learn/anatomy.ts'
import { caseById } from '../../lib/learn/bodyCases.ts'
import { JOURNEYS, journeyForSim, journeySteps, SKILL_WORDS, strongAndWeak } from '../../lib/learn/journey.ts'

test('a journey is the same patient all the way through', () => {
  for (const j of JOURNEYS) {
    const solve = caseById(j.id)
    const sim = JSON.parse(readFileSync(new URL(`../../content/sim-cases/${j.sim}.json`, import.meta.url)))
    assert.equal(solve.area, j.area)
    assert.ok(solve.who.startsWith(`${j.first}, ${sim.patient.age}`) && sim.patient.name.startsWith(j.first), j.id)
    // The visit has every step the journey promises
    assert.ok(sim.consult.explain && sim.consult.programme && sim.consult.followUp, j.sim)
    assert.ok(existsSync(new URL(`../../public${j.cover}`, import.meta.url)), j.cover)
    for (const id of j.tour.flatMap((t) => t.parts)) assert.ok(areasOf(structureById(id)).includes(j.area), id)
  }
  assert.equal(journeyForSim('shoulder-pain-cardiac'), null)
})

test('the next step is always the first one left', () => {
  const at = (d) => journeySteps({ toured: false, solved: false, stage: null, followed: false, ...d }).map((s) => (s.done ? 'x' : s.next ? '>' : '.')).join('')
  assert.equal(at({}), '>....')
  assert.equal(at({ toured: true }), 'x>...')
  assert.equal(at({ toured: true, solved: true, stage: 'explain' }), 'xx>..')
  assert.equal(at({ toured: true, solved: true, stage: 'programme' }), 'xxx>.')
  assert.equal(at({ toured: true, solved: true, stage: 'note' }), 'xxx>.')
  assert.equal(at({ stage: 'done' }), '>.xx.')
  assert.equal(at({ toured: true, solved: true, stage: 'done', followed: true }), 'xxxxx')
})

test('strengths and what to practise', () => {
  const r = strongAndWeak({ history: 90, safety: 100, reasoning: 72, communication: 40, documentation: 55, exercise: undefined })
  assert.deepEqual([r.strong.map(([k]) => k), r.weak.map(([k]) => k)], [['safety', 'history'], ['communication', 'documentation']])
  assert.ok(Object.values(SKILL_WORDS).every((s) => s.name && s.practise))
})
