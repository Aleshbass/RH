import assert from 'node:assert/strict'
import { makeFunctionReference } from 'convex/server'
import { test } from 'vitest'
import { newTest, seedUser } from './setup'
import { firstWeek, nextStep, packDraft, startSteps, studyTime, unpackDraft } from '../../lib/learn/start'

const today = '2027-01-10'
const student = { who: 'student', goal: 'exam', exam: '2027-02-10', minutes: 30, school: 'University of Ibadan', level: '300 level' }

test('each person only gets the questions meant for them', () => {
  assert.deepEqual(startSteps(student), ['who', 'goal', 'exam', 'minutes', 'school', 'proof', 'ready'])
  assert.deepEqual(startSteps({ who: 'physio', goal: 'certificate' }), ['who', 'goal', 'minutes', 'proof', 'ready'])
  assert.deepEqual(startSteps({ who: 'other' }), ['who', 'work', 'goal', 'minutes', 'proof', 'ready'])
})

test('it carries on from the first unanswered question', () => {
  assert.equal(nextStep({}), 'who')
  assert.equal(nextStep({ ...student, exam: undefined }), 'exam')
  assert.equal(nextStep({ ...student, level: undefined }), 'school')
  assert.equal(nextStep(student), 'ready')
})

test('kept answers come back, but not old, broken or past ones', () => {
  const now = 1_800_000_000_000
  assert.equal(nextStep(unpackDraft(packDraft(student, now), now + 1000, today)), 'ready')
  assert.deepEqual(unpackDraft(packDraft(student, now), now + 8 * 86_400_000, today), {})
  assert.deepEqual(unpackDraft('not json', now, today), {})
  assert.deepEqual(unpackDraft(null, now, today), {})
  assert.equal(unpackDraft(packDraft(student, now), now, '2027-02-10').exam, undefined)
  assert.equal(unpackDraft(packDraft({ ...student, minutes: 7, level: '900 level' }, now), now, today).minutes, undefined)
})

test('the first week never runs past the exam or offers patients that are not open', () => {
  const near = firstWeek({ ...student, exam: '2027-01-12' }, today, true)
  assert.deepEqual(near.map((r) => r.kind), ['add', 'cards', 'exam'])
  for (const goal of ['exam', 'lectures', 'patients', 'certificate']) {
    assert.ok(firstWeek({ ...student, goal }, today, false).every((r) => r.kind !== 'patient'))
    assert.ok(firstWeek({ ...student, goal }, today, true).some((r) => r.kind === 'patient'))
  }
  assert.equal(studyTime(31, 30), '16 hours')
  assert.equal(studyTime(1, 30), '30 minutes')
})

test('what they answered is saved, and editing details later keeps it', async () => {
  const t = newTest()
  const id = await seedUser(t, 'ada', { role: 'patient' })
  const ada = t.withIdentity({ subject: 'ada', email: 'ada@example.com', emailVerified: true })
  const save = makeFunctionReference<'mutation', any, any>('learn:saveLearnerProfile')
  const place = makeFunctionReference<'mutation', any, any>('learnSchools:setMyPlace')
  const details = { kind: 'student', school: 'University of Lagos (UNILAG)', studentLevel: '300 level' }
  await ada.mutation(save, { ...details, goal: 'exam', minutesPerDay: 45 })
  await ada.mutation(place, { newSchool: details.school })
  await ada.mutation(save, { ...details, studentLevel: '400 level' })
  const profile: any = await t.run((ctx) => ctx.db.query('learnProfiles').withIndex('by_user', (q: any) => q.eq('userId', id)).first())
  assert.equal(profile.goal, 'exam')
  assert.equal(profile.minutesPerDay, 45)
  assert.equal(profile.studentLevel, '400 level')
  const schools: any[] = await t.run((ctx) => ctx.db.query('learnSchools').collect())
  assert.deepEqual(schools.map((s) => [s.name, s.shortName]), [['University of Lagos', 'UNILAG']])
  const home = await ada.query(makeFunctionReference<'query', any, any>('learnStudy:studyHome'), {})
  assert.deepEqual([home.usualMinutes, home.goal], [45, 'exam'])
})
