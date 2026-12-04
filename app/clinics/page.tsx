'use client'

import { useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { MapPin, Search } from '@/components/icons'
import { RehabifyLoader } from '@/components/brand/RehabifyLoader'

type ClinicCard = {
  slug: string
  name: string
  headline: string | null
  logoUrl: string | null
  city: string | null
  state: string | null
  specializations: string[]
  bookingOn: boolean
}

const listRef = makeFunctionReference<'query', { city?: string }, ClinicCard[]>('clinicPublic:listPublicClinics')

/** Clinics with their public page on (Clinic settings › Public page). */
export default function ClinicsDirectoryPage() {
  const [city, setCity] = useState('')
  const clinics = useQuery(listRef, {})
  const term = city.trim().toLowerCase()
  const shown = (clinics ?? []).filter(
    (c) => !term || `${c.name} ${c.city ?? ''} ${c.state ?? ''} ${c.specializations.join(' ')}`.toLowerCase().includes(term)
  )

  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink">
      <div className="mx-auto max-w-5xl px-4 pb-16 pt-28 sm:px-6 md:pt-32">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Physiotherapy clinics</h1>
        <p className="mt-2 max-w-2xl text-rh-ink/70">Clinics on Rehabify. See their services and hours, and request a visit online. No account needed.</p>
        <label className="relative mt-6 block max-w-md">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-rh-ink/40" />
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Search by name, city or speciality"
            className="h-12 w-full rounded-full border border-rh-ink/15 bg-white pl-11 pr-4 text-[15px] outline-none focus:border-rh-ink/40"
          />
        </label>

        {clinics === undefined ? (
          <div className="flex justify-center py-16">
            <RehabifyLoader />
          </div>
        ) : shown.length === 0 ? (
          <p className="mt-10 text-rh-ink/60">{clinics.length === 0 ? 'No clinic pages yet.' : 'No clinic matches that search.'}</p>
        ) : (
          <ul className="mt-8 grid gap-4 sm:grid-cols-2">
            {shown.map((clinic) => (
              <li key={clinic.slug}>
                <Link href={`/c/${clinic.slug}`} className="flex h-full gap-4 rounded-2xl border border-rh-ink/10 bg-white p-5 transition-colors hover:border-rh-ink/25">
                  {clinic.logoUrl ? (
                    <Image src={clinic.logoUrl} alt="" width={56} height={56} unoptimized className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-rh-ink text-xl font-semibold text-white">{clinic.name.charAt(0)}</div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{clinic.name}</p>
                    {clinic.headline && <p className="line-clamp-2 text-sm text-rh-ink/70">{clinic.headline}</p>}
                    {(clinic.city || clinic.state) && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-rh-ink/60">
                        <MapPin className="h-3 w-3" />
                        {[clinic.city, clinic.state].filter(Boolean).join(', ')}
                      </p>
                    )}
                    {clinic.bookingOn && <p className="mt-2 text-xs font-medium text-rh-ink">Book online</p>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
