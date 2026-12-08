import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Home, Video } from '@/components/icons'
import { JsonLd, breadcrumbNode } from '@/components/seo/StructuredData'
import { LandingCtas, LandingLinks, LandingShell, PhysioList } from '@/components/seo/LandingParts'
import { SITE_CONFIG } from '@/lib/seo/config'
import { pageMetadata } from '@/lib/seo/utils'
import { cityPage } from '@/lib/seo/landingPages'
import { cityZoneIds, landingPhysios, publicClinics } from '@/lib/seo/landingData'

// The root layout reads request headers, so this renders on request (cached for an hour).
export const revalidate = 3600

type Props = { params: Promise<{ city: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const city = cityPage((await params).city)
  if (!city) return {}
  return pageMetadata({
    title: `Physiotherapy in ${city.name}: home visits and video sessions`,
    description: `Book a licensed physiotherapist in ${city.name}. Home visits where we cover your area, or a video session from anywhere in ${city.state}. Standard prices, paid when you book.`,
    path: `/physiotherapy-in/${city.slug}`,
  })
}

/** /physiotherapy-in/<city>: who covers home visits there, and video sessions from anywhere (lib/seo/landingPages.ts). */
export default async function CityPage({ params }: Props) {
  const city = cityPage((await params).city)
  if (!city) notFound()
  const zoneIds = await cityZoneIds(city.match)
  const covered = zoneIds !== null && zoneIds.length > 0
  const [home, clinics] = await Promise.all([
    covered ? landingPhysios({ zoneIds, limit: 6 }) : Promise.resolve(null),
    publicClinics(),
  ])
  const video = covered && home && home.total > 0 ? null : await landingPhysios({ limit: 6 })
  const cityClinics = clinics.filter((c) => (c.city ?? '').toLowerCase().includes(city.match))
  const url = `${SITE_CONFIG.url}/physiotherapy-in/${city.slug}`

  return (
    <LandingShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          ...breadcrumbNode([
            { name: 'Home', url: SITE_CONFIG.url },
            { name: `Physiotherapy in ${city.name}`, url },
          ]),
        }}
      />
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight md:text-6xl">Physiotherapy in {city.name}</h1>
      <p className="mt-4 max-w-2xl text-lg text-rh-ink/70">
        Licensed physiotherapists, checked by Rehabify. {covered ? `Book a home visit in ${city.name}, or` : 'Book'} a video session from anywhere in{' '}
        {city.state}. Every Rehabify physiotherapist charges the same standard price, shown before you pay.
      </p>
      <LandingCtas joyMessage={`Hi Joy, I'm looking for a physiotherapist in ${city.name}.`} />

      <div className="mt-12 grid gap-4 sm:grid-cols-2">
        <div className="rounded-3xl bg-white p-6">
          <Home className="h-5 w-5" />
          <h2 className="mt-3 font-semibold">Home visits</h2>
          <p className="mt-1 text-sm text-rh-ink/70">
            {covered
              ? `Physiotherapists come to you in the areas of ${city.name} we cover. Choose your area when you book to see the travel charge.`
              : `We don't cover home visits in ${city.name} yet. A video session works from anywhere, and Joy can tell you when we do.`}
          </p>
        </div>
        <div className="rounded-3xl bg-white p-6">
          <Video className="h-5 w-5" />
          <h2 className="mt-3 font-semibold">Video sessions</h2>
          <p className="mt-1 text-sm text-rh-ink/70">An assessment, advice and an exercise plan by video, from home or work. See the prices on our <Link href="/pricing" className="underline underline-offset-4">pricing page</Link>.</p>
        </div>
      </div>

      <section className="mt-14">
        <h2 className="text-2xl font-semibold tracking-tight">{covered && home && home.total > 0 ? `Physiotherapists visiting homes in ${city.name}` : 'Physiotherapists you can see by video'}</h2>
        <div className="mt-6">
          <PhysioList
            physios={(home && home.total > 0 ? home : video)?.results ?? null}
            emptyText="Joy can match you with a physiotherapist on WhatsApp."
          />
        </div>
        <Link href="/find-a-physio" className="mt-6 inline-flex text-sm font-semibold underline underline-offset-4">
          See every physiotherapist
        </Link>
      </section>

      {cityClinics.length > 0 && (
        <section className="mt-14">
          <h2 className="text-2xl font-semibold tracking-tight">Clinics in {city.name}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {cityClinics.slice(0, 12).map((c) => (
              <li key={c.slug}>
                <Link href={`/c/${c.slug}`} className="block rounded-2xl bg-white px-5 py-4 font-medium hover:bg-rh-ink hover:text-white">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <LandingLinks currentCity={city.slug} />
    </LandingShell>
  )
}
