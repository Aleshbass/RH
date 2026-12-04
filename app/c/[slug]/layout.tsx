import type { Metadata } from 'next'
import { cache } from 'react'
import { makeFunctionReference } from 'convex/server'
import { getConvexClient } from '@/lib/convex-client'
import { pageMetadata, truncateDescription } from '@/lib/seo/utils'

/**
 * Head tags for a clinic's public page (/c/<slug>). The page is a client component that loads
 * the clinic with useQuery; this layout only adds the title, description and link preview.
 */

type Props = { children: React.ReactNode; params: Promise<{ slug: string }> }

type ClinicHead = {
  kind?: 'clinic' | 'solo'
  name: string
  headline: string | null
  about: string | null
  logoUrl: string | null
  city: string | null
  state: string | null
  specializations: string[]
}

const clinicRef = makeFunctionReference<'query', { slug: string }, ClinicHead | null>('clinicPublic:getPublicClinic')
const CONVEX_TIMEOUT_MS = 5000

const loadClinic = cache(async (slug: string): Promise<ClinicHead | null | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const query = getConvexClient().query(clinicRef, { slug })
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), CONVEX_TIMEOUT_MS)
    })
    return await Promise.race([query, timeout])
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
  }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const clinic = await loadClinic(slug)
  // An independent physio's page lives at /p/<slug>
  const path = clinic?.kind === 'solo' ? `/p/${slug}` : `/c/${slug}`
  if (clinic === null) {
    return { title: 'Page not found', alternates: { canonical: path }, robots: { index: false, follow: true } }
  }
  if (!clinic) return pageMetadata({ title: 'Physiotherapy clinic', description: 'Book a visit with this clinic.', path })
  const place = [clinic.city, clinic.state].filter(Boolean).join(', ')
  const description = truncateDescription(
    [
      clinic.headline ??
        (clinic.kind === 'solo' ? `${clinic.name} is a physiotherapist on Rehabify.` : `${clinic.name} is a physiotherapy clinic${place ? ` in ${place}` : ''}.`),
      clinic.specializations.length > 0 ? `${clinic.specializations.slice(0, 3).join(', ')}.` : null,
      'See services, hours and free times, and request a visit online.',
    ]
      .filter(Boolean)
      .join(' '),
    160
  )
  return pageMetadata({
    title: place ? `${clinic.name}, ${place}` : clinic.name,
    description,
    path,
    ogImage: clinic.logoUrl ?? undefined,
  })
}

export default function ClinicPublicLayout({ children }: Props) {
  return children
}
