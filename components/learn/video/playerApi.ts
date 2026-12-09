/**
 * Lesson player (convex/learnPlayer.ts): chapters, transcript, ratings. Plain references: the
 * generated `api` type is at TypeScript's depth limit (TS2589).
 */
import { makeFunctionReference } from 'convex/server'
import type { adminCourseRatings, adminLessonChapters, lessonExtras, myLessonRating } from '@/convex/learnPlayer'
import type { Id } from '@/convex/_generated/dataModel'
import type { QueryResult } from '@/lib/convexUntyped'
import type { LessonRating } from '@/lib/learn/player'

type LessonId = Id<'learnVideoLessons'>
type CourseId = Id<'learnVideoCourses'>

export type LessonExtras = NonNullable<QueryResult<typeof lessonExtras>>
export type MyLessonRating = QueryResult<typeof myLessonRating>
export type CourseRatings = QueryResult<typeof adminCourseRatings>
export type LessonRatingStats = CourseRatings[number]
export type LessonChaptersAdmin = NonNullable<QueryResult<typeof adminLessonChapters>>

export const playerApi = {
  extras: makeFunctionReference<'query', { lessonId: LessonId }, LessonExtras | null>('learnPlayer:lessonExtras'),
  myRating: makeFunctionReference<'query', { lessonId: LessonId }, MyLessonRating>('learnPlayer:myLessonRating'),
  rate: makeFunctionReference<'mutation', { lessonId: LessonId; rating: LessonRating | null; reasons?: string[]; note?: string }, null>(
    'learnPlayer:rateLesson'
  ),
  adminRatings: makeFunctionReference<'query', { courseId: CourseId }, CourseRatings>('learnPlayer:adminCourseRatings'),
  adminChapters: makeFunctionReference<'query', { lessonId: LessonId }, LessonChaptersAdmin | null>('learnPlayer:adminLessonChapters'),
  adminSetChapters: makeFunctionReference<'mutation', { lessonId: LessonId; text: string }, { count: number }>('learnPlayer:adminSetLessonChapters'),
  adminSuggestChapters: makeFunctionReference<'action', { lessonId: LessonId }, { text: string; count: number }>('learnPlayer:adminSuggestChapters'),
}
