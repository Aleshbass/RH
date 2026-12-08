import Link from 'next/link'
import { ArrowRight, WhatsApp } from '@/components/icons'
import PhysioCard from '@/components/marketplace/PhysioCard'
import { joyWhatsAppUrl } from '@/lib/joyWhatsApp'
import { CITY_PAGES, CONDITION_PAGES, CONDITION_PAGES_SIGNED_OFF } from '@/lib/seo/landingPages'
import type { LandingPhysio } from '@/lib/seo/landingData'

/** The frame for /physiotherapy-in/<city> and /conditions/<slug>, like the other public pages. */
export function LandingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink">
      <div className="mx-auto max-w-6xl px-4 pb-20 pt-28 sm:px-6 md:pt-36 lg:px-8">{children}</div>
    </div>
  )
}

export function LandingCtas({ joyMessage }: { joyMessage: string }) {
  return (
    <div className="mt-8 flex flex-wrap gap-3">
      <Link
        href="/get-care"
        className="inline-flex h-12 items-center gap-2 rounded-full bg-rh-lime px-6 text-sm font-semibold text-rh-ink transition-colors hover:bg-rh-lime-deep"
      >
        Book a physiotherapist <ArrowRight className="h-4 w-4" />
      </Link>
      <a
        href={joyWhatsAppUrl(joyMessage)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-12 items-center gap-2 rounded-full border border-rh-ink/15 bg-white px-6 text-sm font-semibold transition-colors hover:border-rh-ink/40"
      >
        <WhatsApp className="h-4 w-4" /> Ask Joy on WhatsApp
      </a>
    </div>
  )
}

export function PhysioList({ physios, emptyText }: { physios: LandingPhysio[] | null; emptyText: string }) {
  if (physios === null) return null
  if (physios.length === 0) return <p className="rounded-3xl bg-white p-6 text-rh-ink/70">{emptyText}</p>
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {physios.map((physio) => (
        <div key={physio.id} className="min-w-0">
          <PhysioCard physiotherapist={physio} />
        </div>
      ))}
    </div>
  )
}

/** Links between the pages, so each can be found from the others. */
export function LandingLinks({ currentCity, currentCondition }: { currentCity?: string; currentCondition?: string }) {
  return (
    <div className="mt-16 grid gap-8 border-t border-rh-ink/10 pt-10 sm:grid-cols-2">
      <div>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-rh-ink/50">Physiotherapy near you</h2>
        <ul className="mt-3 flex flex-wrap gap-2">
          {CITY_PAGES.filter((c) => c.slug !== currentCity).map((c) => (
            <li key={c.slug}>
              <Link href={`/physiotherapy-in/${c.slug}`} className="inline-flex rounded-full bg-white px-3.5 py-1.5 text-sm hover:bg-rh-ink hover:text-white">
                {c.name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {CONDITION_PAGES_SIGNED_OFF && (
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-rh-ink/50">What we help with</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {CONDITION_PAGES.filter((c) => c.slug !== currentCondition).map((c) => (
              <li key={c.slug}>
                <Link href={`/conditions/${c.slug}`} className="inline-flex rounded-full bg-white px-3.5 py-1.5 text-sm hover:bg-rh-ink hover:text-white">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
