/**
 * Learn flashcards, exam plan, recaps and 3D anatomy: Convex references (plain ones, because the
 * generated `api` type is at TypeScript's depth limit, TS2589). Backend: convex/learnStudy.ts.
 */

import { makeFunctionReference } from 'convex/server'
import type { get as getSet, mine as mySets } from '@/convex/learnSets'
import type { adminCourseStudy, anatomyState, lessonStudy, practiceQuiz, studyDeck, studyHome } from '@/convex/learnStudy'
import type { Id } from '@/convex/_generated/dataModel'
import type { QueryResult } from '@/lib/convexUntyped'
import type { Mastery } from '@/lib/learn/study'
import { learnPath } from '../platform/learnApi'

/** When this went live (the "New" tag shows for 72 hours). Set to the real go-live time on deploy. */
export const STUDY_SINCE = '2027-01-01T02:45:00Z'
/** Calls with Gama, the 3D body in study sets and the patients' exercises */
export const GAMA_SINCE = '2027-01-01T13:00:00Z'
/** Solve: patients on the 3D body */
export const CASES_SINCE = '2027-01-01T12:00:00Z'

type CourseId = Id<'learnVideoCourses'>
type LessonId = Id<'learnVideoLessons'>
type CardId = Id<'learnCards'>
type SetId = Id<'learnStudySets'>

export type LessonStudy = NonNullable<QueryResult<typeof lessonStudy>>
export type Recap = NonNullable<LessonStudy['recap']>
export type StudyDeck = QueryResult<typeof studyDeck>
export type DeckCard = Extract<StudyDeck, { state: 'ok' }>['cards'][number]
export type StudyHome = NonNullable<QueryResult<typeof studyHome>>
export type StudyPlan = NonNullable<StudyHome['plan']>
export type CourseStudy = QueryResult<typeof adminCourseStudy>
export type AdminCard = CourseStudy['cards'][number]
export type AdminRecap = NonNullable<CourseStudy['lessons'][number]['recap']>
export type AnatomyState = QueryResult<typeof anatomyState>
export type HandAnswer = { question: string; answer: string; who: 'a' | 'b'; audio: ArrayBuffer | null }

export const studyApi = {
  lesson: makeFunctionReference<'query', { lessonId: LessonId }, LessonStudy | null>('learnStudy:lessonStudy'),
  deck: makeFunctionReference<'query', { lessonId?: LessonId; courseId?: CourseId }, StudyDeck>('learnStudy:studyDeck'),
  mark: makeFunctionReference<'mutation', { cardId: CardId; knew: boolean }, { mastery: Mastery }>('learnStudy:markCard'),
  home: makeFunctionReference<'query', Record<string, never>, StudyHome | null>('learnStudy:studyHome'),
  practice: makeFunctionReference<'query', { lessonId?: LessonId; skill?: string; seed: number }, PracticeQuiz>('learnStudy:practiceQuiz'),
  answerPractice: makeFunctionReference<'mutation', { questionId: Id<'learnQuestions'>; choice: number }, { answer: number; why: string }>('learnStudy:answerPractice'),
  savePlan: makeFunctionReference<'mutation', { title: string; examDate: string; minutesPerDay: number; courseIds: CourseId[] }, string>('learnStudy:savePlan'),
  endPlan: makeFunctionReference<'mutation', Record<string, never>, null>('learnStudy:endPlan'),
  startMock: makeFunctionReference<'mutation', Record<string, never>, Id<'learnQuizAttempts'>>('learnStudy:startMock'),
  raiseHand: makeFunctionReference<'action', { lessonId: LessonId; turn: number; audio?: ArrayBuffer; text?: string }, HandAnswer | { question: '' }>('learnStudy:raiseHand'),
  anatomy: makeFunctionReference<'query', Record<string, never>, AnatomyState>('learnStudy:anatomyState'),
  markStructure: makeFunctionReference<'mutation', { structureId: string; knew: boolean }, null>('learnStudy:markStructure'),
  markCase: makeFunctionReference<'mutation', { caseId: string; solved: boolean }, null>('learnStudy:markCase'),
}

type Line = { role: 'learner' | 'tutor'; text: string }
export type PracticeQuiz = QueryResult<typeof practiceQuiz>
export type MySet = NonNullable<QueryResult<typeof mySets>>[number]
export type StudySet = NonNullable<QueryResult<typeof getSet>>
export type SetPart = 'cards' | 'quiz' | 'notes' | 'lesson' | 'gaps' | 'written'

/** One side of a card, in our ElevenLabs voice (convex/learnVoice.ts) */
export type ReadFrom = { cardId: CardId } | { setId: SetId; itemId: string } | { structureId: string }
export const readCardRef = makeFunctionReference<'action', { from: ReadFrom; side: 'front' | 'back' }, { url: string }>('learnVoice:readCard')

/** A learner's own study sets (convex/learnSets.ts) */
export const setsApi = {
  mine: makeFunctionReference<'query', Record<string, never>, MySet[] | null>('learnSets:mine'),
  get: makeFunctionReference<'query', { setId: string }, StudySet | null>('learnSets:get'),
  create: makeFunctionReference<'mutation', { text: string; from: 'paste' | 'file' | 'voice' }, SetId>('learnSets:create'),
  readFile: makeFunctionReference<'action', { bytes: ArrayBuffer; type: string; name: string }, { text: string }>('learnSets:readFile'),
  hear: makeFunctionReference<'action', { audio: ArrayBuffer; before?: string }, { text: string }>('learnSets:hear'),
  retry: makeFunctionReference<'mutation', { setId: SetId; part: SetPart }, null>('learnSets:retryPart'),
  mark: makeFunctionReference<'mutation', { setId: SetId; cardId: string; knew: boolean }, { mastery: Mastery }>('learnSets:markCard'),
  score: makeFunctionReference<'mutation', { setId: SetId; right: number; test?: 'quiz' | 'gaps' | 'written' }, null>('learnSets:saveQuizScore'),
  lessonStep: makeFunctionReference<'mutation', { setId: SetId; reached: number }, null>('learnSets:saveLessonStep'),
  markWritten: makeFunctionReference<'action', { setId: SetId; itemId: string; answer: string }, { points: { text: string; got: boolean }[]; feedback: string }>('learnSets:markWritten'),
  rename: makeFunctionReference<'mutation', { setId: SetId; title: string }, null>('learnSets:rename'),
  remove: makeFunctionReference<'mutation', { setId: SetId }, null>('learnSets:remove'),
  startRecap: makeFunctionReference<'mutation', { setId: SetId }, null>('learnSets:startRecap'),
  ask: makeFunctionReference<'action', { setId: SetId; question: string; history?: Line[] }, { answer: string }>('learnSets:ask'),
  raiseHand: makeFunctionReference<'action', { setId: SetId; turn: number; audio?: ArrayBuffer; text?: string }, HandAnswer | { question: '' }>('learnSets:raiseHand'),
  askStructure: makeFunctionReference<'action', { structureId: string; caseId?: string; question: string; history?: Line[] }, { answer: string }>('learnSets:askStructure'),
}

export const studyAdminApi = {
  course: makeFunctionReference<'query', { courseId: CourseId }, CourseStudy>('learnStudy:adminCourseStudy'),
  saveCard: makeFunctionReference<
    'mutation',
    { cardId?: CardId; lessonId: LessonId; scenario?: string; front: string; back: string; skill: string; approve?: boolean },
    CardId
  >('learnStudy:adminSaveCard'),
  setCards: makeFunctionReference<'mutation', { courseId: CourseId; cardIds: CardId[]; status: 'draft' | 'approved' | 'retired' }, number>('learnStudy:adminSetCards'),
  deleteCard: makeFunctionReference<'mutation', { cardId: CardId }, null>('learnStudy:adminDeleteCard'),
  draftCards: makeFunctionReference<'action', { lessonId: LessonId; count: number }, number>('learnStudy:adminDraftCards'),
  draftRecap: makeFunctionReference<'action', { lessonId: LessonId }, null>('learnStudy:adminDraftRecap'),
  saveRecap: makeFunctionReference<'mutation', { lessonId: LessonId; text: string }, null>('learnStudy:adminSaveRecap'),
  recordRecap: makeFunctionReference<'mutation', { lessonId: LessonId }, null>('learnStudy:adminRecordRecap'),
  setRecapLive: makeFunctionReference<'mutation', { lessonId: LessonId; live: boolean }, null>('learnStudy:adminSetRecapLive'),
  setAnatomyLive: makeFunctionReference<'mutation', { live: boolean; area: string }, null>('learnStudy:adminSetAnatomyLive'),
  setCasesLive: makeFunctionReference<'mutation', { live: boolean; area: string }, null>('learnStudy:adminSetCasesLive'),
}

export const STUDY_PATH = learnPath('/study')
export const ANATOMY_PATH = learnPath('/anatomy')
export const cardsPath = (scope?: { lessonId?: string; courseId?: string; area?: string }) =>
  `${learnPath('/study/cards')}${scope?.lessonId ? `?lesson=${scope.lessonId}` : scope?.courseId ? `?course=${scope.courseId}` : scope?.area ? `?area=${scope.area}` : ''}`
export const practicePath = (skill: string) => `${learnPath('/study/practice')}?skill=${encodeURIComponent(skill)}`
export const newSetPath = (by: 'upload' | 'paste' | 'record') => `${learnPath('/study/new')}?by=${by}`
export const SET_TABS = ['cards', 'talk', 'learn', 'test', 'listen', 'notes', 'ask'] as const
export type SetTab = (typeof SET_TABS)[number]
export const setPath = (id: string, open?: string | null) => `${learnPath('/study/set')}?id=${id}${open ? `&open=${encodeURIComponent(open)}` : ''}`
