import assert from 'node:assert/strict'
import { makeFunctionReference } from 'convex/server'
import { test } from 'vitest'
import { newTest, seedUser } from './setup'
import { isNewYearSeason } from '../../lib/holiday'
import { GOALS_FOR, homeFor } from '../../lib/learn/home'
import { firstWeek, nextStep, packDraft, startSteps, studyTime, unpackDraft } from '../../lib/learn/start'

const today = '2027-01-10'
const student = { who: 'student', goal: 'exam', exam: '2027-02-10', minutes: 30, school: 'University of Ibadan', level: '300 level' }

test('each person only gets the questions meant for them', () => {
  assert.deepEqual(startSteps(student), ['who', 'goal', 'exam', 'minutes', 'school', 'proof', 'ready'])
  // Time each day only shapes an exam plan; the tutor chart is only for studying notes
  for (const goal of ['patients', 'course', 'msk'] as const) assert.deepEqual(startSteps({ who: 'physio', goal }), ['who', 'goal', 'ready'])
  assert.deepEqual(startSteps({ who: 'student', goal: 'lectures' }), ['who', 'goal', 'school', 'proof', 'ready'])
  assert.deepEqual(startSteps({ ...student, exam: 'none' }), ['who', 'goal', 'exam', 'school', 'proof', 'ready'])
  assert.deepEqual(startSteps({ who: 'other' }), ['who', 'work', 'goal', 'proof', 'ready'])
})

test('a clinician is never asked about school or lectures', () => {
  for (const goal of GOALS_FOR.physio) assert.ok(!startSteps({ who: 'physio', goal }).includes('school'))
  assert.ok(!GOALS_FOR.physio.includes('lectures'))
  for (const goal of ['patients', 'course', 'msk'] as const) assert.ok(firstWeek({ who: 'physio', goal }, today, true).every((r) => !/lecture on|Add a lecture/.test(r.text)))
  for (const kind of ['student', 'physio', 'other'] as const) for (const g of GOALS_FOR[kind]) assert.ok(g !== 'certificate')
})

test('Home puts first what they chose, and keeps everything else', () => {
  assert.deepEqual([homeFor('student', 'exam').lead, homeFor('student', 'exam').order[0]], ['notes', 'notes'])
  assert.deepEqual([homeFor('student', 'patients').lead, homeFor('student', 'patients').order[0]], ['patients', 'patients'])
  assert.equal(homeFor('physio', 'msk').lead, 'msk')
  // Chose "Earn a certificate" before it became "Take a course"
  assert.equal(homeFor('student', 'certificate').lead, 'course')
  // Never said: a clinician starts with patients, a student with notes
  assert.equal(homeFor('physio', null).lead, 'patients')
  assert.equal(homeFor('student', null).lead, 'notes')
  for (const kind of ['student', 'physio', 'other'] as const)
    for (const g of [...GOALS_FOR[kind], null]) assert.deepEqual([...homeFor(kind, g).order].sort(), ['community', 'courses', 'notes', 'patients'])
})

test('New Year confetti runs from 1 to 15 January in Lagos', () => {
  assert.equal(isNewYearSeason(Date.UTC(2026, 11, 31, 22, 59)), false)
  assert.equal(isNewYearSeason(Date.UTC(2026, 11, 31, 23, 0)), true)
  assert.equal(isNewYearSeason(Date.UTC(2027, 0, 15, 22, 59)), true)
  assert.equal(isNewYearSeason(Date.UTC(2027, 0, 15, 23, 0)), false)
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
  for (const goal of ['exam', 'lectures', 'patients', 'course', 'msk']) {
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
