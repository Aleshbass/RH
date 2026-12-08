/**
 * Schools, cities, the case of the week and school dashboards (convex/learnSchools.ts). Plain
 * references because the generated `api` type is at TypeScript's depth limit (TS2589).
 */

import { makeFunctionReference } from 'convex/server'
import type {
  adminCaseWeeks,
  adminSchools,
  areaStandings,
  caseOfTheWeek,
  myPacks,
  myPlace,
  packResults,
  schoolDashboard,
  searchSchools,
} from '@/convex/learnSchools'
import type { Id } from '@/convex/_generated/dataModel'
import type { QueryResult } from '@/lib/convexUntyped'
import { learnPath } from '../platform/learnApi'

type SchoolId = Id<'learnSchools'>
export type SchoolHit = QueryResult<typeof searchSchools>[number]
export type MyPlace = NonNullable<QueryResult<typeof myPlace>>
export type AreaBoard = QueryResult<typeof areaStandings>
export type CaseOfWeek = NonNullable<QueryResult<typeof caseOfTheWeek>>
export type MyPack = QueryResult<typeof myPacks>[number]
export type SchoolDashboardData = NonNullable<QueryResult<typeof schoolDashboard>>
export type SchoolStudent = SchoolDashboardData['students'][number]
export type SchoolPack = SchoolDashboardData['packs'][number]
export type PackResults = NonNullable<QueryResult<typeof packResults>>
export type AdminCaseWeeks = QueryResult<typeof adminCaseWeeks>
export type AdminSchool = QueryResult<typeof adminSchools>[number]

export type PackInput = {
  packId?: Id<'learnExamPacks'>
  schoolId: SchoolId
  title: string
  description?: string
  courseIds: Id<'learnVideoCourses'>[]
  skills?: string[]
  size: number
  writtenCount: number
  passMark: number
  timeLimitMin: number
  opensAt: number
  closesAt: number
  status: 'draft' | 'open' | 'archived'
}

export const schoolApi = {
  search: makeFunctionReference<'query', { q: string }, SchoolHit[]>('learnSchools:searchSchools'),
  myPlace: makeFunctionReference<'query', Record<string, never>, MyPlace | null>('learnSchools:myPlace'),
  setMyPlace: makeFunctionReference<
    'mutation',
    { schoolId?: SchoolId; newSchool?: string; clearSchool?: boolean; city?: string; country?: string },
    null
  >('learnSchools:setMyPlace'),
  standings: makeFunctionReference<'query', { kind: 'school' | 'city'; period: 'month' | 'all' }, AreaBoard>('learnSchools:areaStandings'),
  caseOfWeek: makeFunctionReference<'query', Record<string, never>, CaseOfWeek | null>('learnSchools:caseOfTheWeek'),
  myPacks: makeFunctionReference<'query', Record<string, never>, MyPack[]>('learnSchools:myPacks'),
  startPack: makeFunctionReference<'mutation', { packId: Id<'learnExamPacks'> }, Id<'learnQuizAttempts'>>('learnSchools:startPack'),
  dashboard: makeFunctionReference<'query', { schoolId: SchoolId }, SchoolDashboardData | null>('learnSchools:schoolDashboard'),
  savePack: makeFunctionReference<'mutation', PackInput, Id<'learnExamPacks'>>('learnSchools:savePack'),
  packResults: makeFunctionReference<'query', { packId: Id<'learnExamPacks'> }, PackResults | null>('learnSchools:packResults'),
}

export const schoolAdminApi = {
  weeks: makeFunctionReference<'query', Record<string, never>, AdminCaseWeeks>('learnSchools:adminCaseWeeks'),
  setWeek: makeFunctionReference<'mutation', { week: string; caseSlug: string; note?: string; discussAt?: number; withSpace: boolean }, null>(
    'learnSchools:adminSetCaseOfWeek'
  ),
  clearWeek: makeFunctionReference<'mutation', { week: string }, null>('learnSchools:adminClearCaseOfWeek'),
  schools: makeFunctionReference<'query', { q?: string }, AdminSchool[]>('learnSchools:adminSchools'),
  updateSchool: makeFunctionReference<'mutation', { schoolId: SchoolId; name?: string; shortName?: string; city?: string; verified?: boolean }, null>(
    'learnSchools:adminUpdateSchool'
  ),
  merge: makeFunctionReference<'mutation', { fromId: SchoolId; intoId: SchoolId }, { moved: number }>('learnSchools:adminMergeSchool'),
  addStaff: makeFunctionReference<'mutation', { schoolId: SchoolId; email: string }, null>('learnSchools:adminAddSchoolStaff'),
  removeStaff: makeFunctionReference<'mutation', { schoolId: SchoolId; userId: Id<'users'> }, null>('learnSchools:adminRemoveSchoolStaff'),
}

export const schoolPath = (id: string) => learnPath(`/schools/${id}`)

export const COUNTRIES: { code: string; name: string }[] = [
  { code: 'NG', name: 'Nigeria' },
  { code: 'GH', name: 'Ghana' },
  { code: 'KE', name: 'Kenya' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'UG', name: 'Uganda' },
  { code: 'RW', name: 'Rwanda' },
  { code: 'CM', name: 'Cameroon' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'IE', name: 'Ireland' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' },
]
