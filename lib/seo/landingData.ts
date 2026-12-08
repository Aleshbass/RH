import { makeFunctionReference } from 'convex/server'
import { getConvexClient } from '@/lib/convex-client'

/** One physio as Find a Physio lists them (marketplace/search.searchPhysiotherapists). */
export type LandingPhysio = {
  id: string
  fullName: string
  imageUrl?: string
  credentials: string[]
  bio?: string
  specializations: string[]
  yearsOfExperience: number
  location?: string
  averageRating: number
  reviewCount: number
  isVerified: boolean
  offersOnlineSessions: boolean
  offersInPersonSessions: boolean
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const searchRef = makeFunctionReference<
  'query',
  { searchQuery?: string; zoneIds?: string[]; limit: number },
  { results: LandingPhysio[]; total: number }
>('marketplace/search:searchPhysiotherapists')
const zonesRef = makeFunctionReference<'query', Record<string, never>, { id: string; city: string }[]>('travelZones:listZones')
const clinicsRef = makeFunctionReference<'query', { city?: string }, { slug: string; name: string; city: string | null }[]>(
  'clinicPublic:listPublicClinics'
)

const TIMEOUT_MS = 8000

/** Null when Convex is slow or unreachable, so the page still renders its own text. */
async function withTimeout<T>(work: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), TIMEOUT_MS)
    })
    return await Promise.race([work(), timeout])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function landingPhysios(args: { searchQuery?: string; zoneIds?: string[]; limit?: number }) {
  return withTimeout(() => getConvexClient().query(searchRef, { ...args, limit: args.limit ?? 6 }))
}

/** The travel zones in a city (by name match), or [] if home visits don't reach it yet. */
export async function cityZoneIds(match: string): Promise<string[] | null> {
  const zones = await withTimeout(() => getConvexClient().query(zonesRef, {}))
  return zones ? zones.filter((z) => z.city.toLowerCase().includes(match)).map((z) => z.id) : null
}

/** Clinics with a public page, for the sitemap and city pages. */
export async function publicClinics() {
  return (await withTimeout(() => getConvexClient().query(clinicsRef, {}))) ?? []
}
