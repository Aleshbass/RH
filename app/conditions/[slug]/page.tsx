import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AlertTriangle, CheckCircle2 } from '@/components/icons'
import { JsonLd, breadcrumbNode } from '@/components/seo/StructuredData'
import { LandingCtas, LandingLinks, LandingShell, PhysioList } from '@/components/seo/LandingParts'
import { SITE_CONFIG } from '@/lib/seo/config'
import { pageMetadata } from '@/lib/seo/utils'
import { CONDITION_PAGES_SIGNED_OFF, conditionPage } from '@/lib/seo/landingPages'
import { landingPhysios } from '@/lib/seo/landingData'
import { REHABIFY_PHONE } from '@/lib/redFlags'

export const revalidate = 3600

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = conditionPage((await params).slug)
  if (!c) return {}
  return pageMetadata({
    title: `Physiotherapy for ${c.phrase}`,
    description: `${c.intro.split('. ')[0]}. Book a licensed physiotherapist for ${c.phrase}: a home visit or a video session.`,
    path: `/conditions/${c.slug}`,
    // Health wording: out of search until a clinician signs it off (lib/seo/landingPages.ts)
    noIndex: !CONDITION_PAGES_SIGNED_OFF,
  })
}

/** /conditions/<slug>: what physiotherapy offers for it, when to get urgent care, and physios who treat it. */
export default async function ConditionPage({ params }: Props) {
  const c = conditionPage((await params).slug)
  if (!c) notFound()
  const matching = await landingPhysios({ searchQuery: c.search, limit: 6 })
  const physios = matching && matching.total > 0 ? matching : await landingPhysios({ limit: 6 })
  const url = `${SITE_CONFIG.url}/conditions/${c.slug}`

  return (
    <LandingShell>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          ...breadcrumbNode([
            { name: 'Home', url: SITE_CONFIG.url },
            { name: `Physiotherapy for ${c.phrase}`, url },
          ]),
        }}
      />
      <h1 className="max-w-3xl text-4xl font-semibold tracking-tight md:text-6xl">Physiotherapy for {c.phrase}</h1>
      <p className="mt-4 max-w-2xl text-lg text-rh-ink/70">{c.intro}</p>
      <LandingCtas joyMessage={`Hi Joy, I'd like to see a physiotherapist about ${c.phrase}.`} />

      <div className="mt-12 grid gap-4 lg:grid-cols-2">
        <section className="rounded-3xl bg-white p-6 sm:p-8">
          <h2 className="text-xl font-semibold">How a physiotherapist can help</h2>
          <ul className="mt-4 space-y-3">
            {c.helps.map((h) => (
              <li key={h} className="flex gap-3 text-rh-ink/80">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> {h}
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-3xl border border-[#be123c]/25 bg-rh-blush p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <AlertTriangle className="h-5 w-5 text-[#be123c]" /> Get urgent medical care first if you have
          </h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-rh-ink/80">
            {c.urgent.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
          <p className="mt-4 text-sm text-rh-ink/70">
            Go to the nearest hospital emergency department, or call Rehabify on{' '}
            <a href={`tel:${REHABIFY_PHONE.replace(/\s/g, '')}`} className="font-semibold underline">
              {REHABIFY_PHONE}
            </a>
            .
          </p>
        </section>
      </div>

      <section className="mt-14">
        <h2 className="text-2xl font-semibold tracking-tight">
          {matching && matching.total > 0 ? `Physiotherapists who treat ${c.phrase}` : 'Physiotherapists you can book'}
        </h2>
        <div className="mt-6">
          <PhysioList physios={physios?.results ?? null} emptyText="Joy can match you with a physiotherapist on WhatsApp." />
        </div>
        <Link href="/find-a-physio" className="mt-6 inline-flex text-sm font-semibold underline underline-offset-4">
          See every physiotherapist
        </Link>
      </section>

      <p className="mt-10 max-w-2xl text-xs text-rh-ink/50">
        General information, not a diagnosis. Your physiotherapist assesses you and agrees a plan with you.
      </p>

      <LandingLinks currentCondition={c.slug} />
    </LandingShell>
  )
}
