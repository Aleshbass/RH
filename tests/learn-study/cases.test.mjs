// Solve: the patients on the 3D body (lib/learn/bodyCases.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ANATOMY_AREAS, areasOf, structureById } from '../../lib/learn/anatomy.ts'
import { BODY_CASES, caseText, casesIn, casesOf, findTarget, stepRight } from '../../lib/learn/bodyCases.ts'

test('every area has patients, and ids are unique', () => {
  for (const a of ANATOMY_AREAS) assert.ok(casesIn(a.id).length >= 2, a.id)
  assert.equal(new Set(BODY_CASES.map((c) => c.id)).size, BODY_CASES.length)
})

test('every patient can be worked out on their own model', () => {
  for (const c of BODY_CASES) {
    assert.deepEqual(c.steps.map((s) => s.kind), ['ask', 'find', 'test', 'decide', 'treat'], c.id)
    assert.ok(ANATOMY_AREAS.find((a) => a.id === c.area).regions.some((r) => r.id === c.region), `${c.id}: camera`)
    for (const id of [...c.parts, ...c.steps.flatMap((s) => (s.kind === 'find' ? s.accept : []))]) {
      const s = structureById(id)
      assert.ok(s && areasOf(s).includes(c.area), `${c.id}: ${id} isn't on the ${c.area} model`)
    }
    for (const s of c.steps) {
      assert.ok(s.prompt.length > 10 && s.prompt.length < 150, `${c.id}: ${s.prompt}`)
      if (s.kind === 'find') continue
      assert.equal(s.choices.filter((x) => x.right).length, 1, `${c.id}: one right answer`)
      assert.equal(new Set(s.choices.map((x) => x.text)).size, 3)
      for (const x of s.choices) assert.ok(x.back.length > 10, x.text)
    }
    assert.ok(c.learn.clues.length >= 3 && c.learn.rivals.length >= 2 && c.learn.care.length >= 4 && c.learn.refer.length > 30, c.id)
  }
})

test('the list never gives the answer away', () => {
  for (const c of BODY_CASES) {
    const shown = `${c.hint} ${c.who} ${c.says}`.toLowerCase()
    for (const word of ['sprain of', 'tendinopathy', 'fracture', 'dvt', 'thrombosis', 'sciatica', 'cauda', 'myelopathy', 'carpal', 'frozen', 'cuff', 'acl']) assert.ok(!shown.includes(word), `${c.id}: ${word}`)
  }
})

test('answers, parts and the tutor’s notes', () => {
  const sprain = BODY_CASES.find((c) => c.id === 'ankle-sprain')
  assert.ok(stepRight(sprain.steps[1], 'atfl') && !stepRight(sprain.steps[1], 'talus') && !stepRight(sprain.steps[1], ''))
  assert.equal(findTarget(sprain.steps[1], ['talus']), null)
  assert.deepEqual(casesOf('atfl', 'leg').map((c) => c.id), ['ankle-sprain'])
  assert.match(caseText(sprain), /RIGHT: Anterior drawer/)
})
