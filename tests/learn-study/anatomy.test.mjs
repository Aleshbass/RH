// Rehabify Learn 3D anatomy: lib/learn/anatomy.ts, and that the model file matches it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ANATOMY_AREAS, ANATOMY_IDS, areasOf, STRUCTURES, makeRound, searchStructures, shownAt, structureCard } from '../../lib/learn/anatomy.ts'

test('every structure is complete and ids are unique', () => {
  assert.equal(ANATOMY_IDS.size, STRUCTURES.length)
  for (const s of STRUCTURES) {
    assert.match(s.id, /^[a-z0-9-]+$/)
    assert.ok(s.clinic.length > 20 && s.facts.length > 0, s.id)
    for (const [k, v] of s.facts) assert.ok(k && v, `${s.id}: ${k}`)
  }
})

test('search finds everyday names', () => {
  const first = (q) => searchStructures(STRUCTURES, q).map((s) => s.id)
  assert.deepEqual(first('atfl'), ['atfl'])
  assert.deepEqual(first('hamstring'), ['biceps-femoris', 'semitendinosus', 'semimembranosus'])
  assert.ok(first('calf').includes('soleus'))
  assert.equal(first('zzz').length, 0)
  assert.equal(first('').length, STRUCTURES.length)
})

test('peeling takes muscles off from the outside in, and leaves the bones', () => {
  const on = (peel) => STRUCTURES.filter((s) => shownAt(s, peel))
  assert.equal(on(0).length, STRUCTURES.length)
  for (const p of [1, 2, 3]) assert.ok(on(p).length < on(p - 1).length)
  assert.ok(on(3).every((s) => s.kind === 'bone' || s.kind === 'cartilage'))
})

test('a round has four different names, one of them right, and avoids what was just asked', () => {
  let n = 7
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 300; i++) {
    const r = makeRound(STRUCTURES, { atfl: 'learning' }, ['femur', 'tibia'], random)
    assert.equal(new Set(r.choices.map((c) => c.id)).size, 4)
    assert.ok(r.choices.includes(r.target))
    assert.ok(!['femur', 'tibia'].includes(r.target.id))
  }
  assert.equal(makeRound(STRUCTURES.slice(0, 3), {}, [], random), null)
})

for (const pack of ['base', 'extra']) for (const { id: area } of ANATOMY_AREAS) test(`the ${area} ${pack} model has exactly its structures`, () => {
  const file = readFileSync(new URL(`../../public/models/anatomy/${area}-${pack}.v1.glb`, import.meta.url))
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString())
  const names = json.nodes.filter((x) => x.mesh !== undefined).map((x) => x.name).sort()
  assert.deepEqual(names, STRUCTURES.filter((s) => s.pack === pack && areasOf(s).includes(area)).map((s) => s.id).sort())
  assert.ok(file.length < 1.6 * 1024 * 1024, `${file.length} bytes`)
})

test('every structure makes a card whose answer comes from its own facts', () => {
  for (const s of STRUCTURES) {
    const c = structureCard(s)
    assert.ok(c.front.endsWith('?') && c.back.includes(s.clinic), s.id)
  }
  const front = (id) => structureCard(STRUCTURES.find((s) => s.id === id)).front
  assert.equal(front('ribs-true'), 'Why do ribs 2 to 7 matter in clinic?')
  assert.equal(front('vertebra-c7'), 'Why does the C7 vertebra matter in clinic?')
  assert.equal(front('biceps-brachii'), 'What does the biceps brachii do?')
})
