/**
 * Learn exams, revision, skills and the lesson tutor: Convex references (plain ones, because the
 * generated `api` type is at TypeScript's depth limit, TS2589) and their result types.
 * Backend: convex/learnExams.ts and convex/learnExamAi.ts.
 */

import { makeFunctionReference } from 'convex/server'
import type {
  adminAttemptReview,
  adminCourseQuestions,
  adminMarkingQueue,
  attemptView,
  courseExamState,
  myAttempts,
  myCertificates,
  mySkills,
  revisionState,
} from '@/convex/learnExams'
import type { adminTranscript, lessonTutor } from '@/convex/learnExamAi'
import type { Id } from '@/convex/_generated/dataModel'
import type { QueryResult } from '@/lib/convexUntyped'
import type { ExamSettings } from '@/lib/learn/exams'
import { learnPath } from '../platform/learnApi'

type CourseId = Id<'learnVideoCourses'>
type LessonId = Id<'learnVideoLessons'>
export type AttemptId = Id<'learnQuizAttempts'>
export type QuestionId = Id<'learnQuestions'>

export type CourseExamState = NonNullable<QueryResult<typeof courseExamState>>
export type AttemptView = NonNullable<QueryResult<typeof attemptView>>
export type AttemptItem = AttemptView['items'][number]
export type RevisionState = NonNullable<QueryResult<typeof revisionState>>
export type SkillRow = NonNullable<QueryResult<typeof mySkills>>[number]
export type MyAttempt = QueryResult<typeof myAttempts>[number]
export type MyCertificate = QueryResult<typeof myCertificates>[number]
export type LessonTutor = NonNullable<QueryResult<typeof lessonTutor>>
export type AdminCourseQuestions = QueryResult<typeof adminCourseQuestions>
export type AdminQuestion = AdminCourseQuestions['questions'][number]
export type AdminLessonRow = AdminCourseQuestions['lessons'][number]
export type AdminTranscript = NonNullable<QueryResult<typeof adminTranscript>>
export type MarkingRow = QueryResult<typeof adminMarkingQueue>[number]
export type AttemptReview = NonNullable<QueryResult<typeof adminAttemptReview>>

export type QuestionInput = {
  questionId?: QuestionId
  courseId: CourseId
  lessonId?: LessonId
  kind: 'mcq' | 'written'
  scenario?: string
  prompt: string
  options: string[]
  answer: number
  explanation?: string
  rubric?: { id?: string; point: string; marks: number }[]
  modelAnswer?: string
  skill: string
  approve?: boolean
}

export const examApi = {
  courseState: makeFunctionReference<'query', { courseId: CourseId }, CourseExamState | null>('learnExams:courseExamState'),
  startLessonCheck: makeFunctionReference<'mutation', { lessonId: LessonId }, AttemptId>('learnExams:startLessonCheck'),
  startFinal: makeFunctionReference<'mutation', { courseId: CourseId }, AttemptId>('learnExams:startFinalExam'),
  attempt: makeFunctionReference<'query', { attemptId: AttemptId }, AttemptView | null>('learnExams:attemptView'),
  saveAnswer: makeFunctionReference<'mutation', { attemptId: AttemptId; index: number; choice?: number; text?: string }, null>(
    'learnExams:saveAnswer'
  ),
  submit: makeFunctionReference<
    'mutation',
    { attemptId: AttemptId },
    { status: 'open' | 'marking' | 'marked'; scorePct?: number; passed?: boolean }
  >('learnExams:submitAttempt'),
  appeal: makeFunctionReference<'mutation', { attemptId: AttemptId; reason: string }, null>('learnExams:appealAttempt'),
  claimCertificate: makeFunctionReference<'mutation', { courseId: CourseId; name: string }, string>('learnExams:claimCourseCertificate'),
  myCertificates: makeFunctionReference<'query', Record<string, never>, MyCertificate[]>('learnExams:myCertificates'),
  myAttempts: makeFunctionReference<'query', Record<string, never>, MyAttempt[]>('learnExams:myAttempts'),
  revision: makeFunctionReference<'query', Record<string, never>, RevisionState | null>('learnExams:revisionState'),
  startRevision: makeFunctionReference<'mutation', Record<string, never>, AttemptId>('learnExams:startRevision'),
  skills: makeFunctionReference<'query', Record<string, never>, SkillRow[] | null>('learnExams:mySkills'),
}

export const tutorApi = {
  chat: makeFunctionReference<'query', { lessonId: LessonId }, LessonTutor | null>('learnExamAi:lessonTutor'),
  ask: makeFunctionReference<'action', { lessonId: LessonId; question: string; atSec?: number }, null>('learnExamAi:askTutor'),
  clear: makeFunctionReference<'mutation', { lessonId: LessonId }, null>('learnExamAi:clearTutor'),
}

export const examAdminApi = {
  course: makeFunctionReference<'query', { courseId: CourseId }, AdminCourseQuestions>('learnExams:adminCourseQuestions'),
  saveQuestion: makeFunctionReference<'mutation', QuestionInput, QuestionId>('learnExams:adminSaveQuestion'),
  setStatus: makeFunctionReference<'mutation', { questionId: QuestionId; status: 'draft' | 'approved' | 'retired' }, null>(
    'learnExams:adminSetQuestionStatus'
  ),
  approveDrafts: makeFunctionReference<'mutation', { courseId: CourseId; lessonId?: LessonId; questionIds: QuestionId[] }, number>(
    'learnExams:adminApproveDrafts'
  ),
  deleteQuestion: makeFunctionReference<'mutation', { questionId: QuestionId }, null>('learnExams:adminDeleteQuestion'),
  saveSettings: makeFunctionReference<'mutation', { courseId: CourseId; exam: ExamSettings }, null>('learnExams:adminSaveExamSettings'),
  draft: makeFunctionReference<
    'action',
    { courseId: CourseId; lessonId?: LessonId; mcq: number; written: number },
    { saved: number; asked: number }
  >('learnExamAi:adminDraftQuestions'),
  transcript: makeFunctionReference<'query', { lessonId: LessonId }, AdminTranscript | null>('learnExamAi:adminTranscript'),
  saveTranscript: makeFunctionReference<'mutation', { lessonId: LessonId; text: string }, { segments: number; timed: boolean }>(
    'learnExamAi:adminSaveTranscript'
  ),
  transcribe: makeFunctionReference<'action', { lessonId: LessonId }, 'ready' | 'waiting' | 'skipped' | 'failed'>(
    'learnExamAi:adminTranscribeLesson'
  ),
  markingQueue: makeFunctionReference<'query', Record<string, never>, MarkingRow[]>('learnExams:adminMarkingQueue'),
  review: makeFunctionReference<'query', { attemptId: AttemptId }, AttemptReview | null>('learnExams:adminAttemptReview'),
  remark: makeFunctionReference<
    'mutation',
    { attemptId: AttemptId; items: { index: number; hits: string[]; feedback: string }[]; note?: string },
    null
  >('learnExams:adminRemark'),
}

export const examPath = (attemptId: string) => learnPath(`/exams/${attemptId}`)
export const REVISE_PATH = learnPath('/revise')
/** A lesson in the course player (My learning), optionally at a time (seconds). */
export const lessonPath = (courseId: string, lessonId: string, atSec?: number | null) =>
  `${learnPath('/courses/my')}#courses/${courseId}/${lessonId}${atSec && atSec > 0 ? `@${Math.floor(atSec)}` : ''}`
