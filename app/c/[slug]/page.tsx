'use client'

import { useMemo, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { ConvexError } from 'convex/values'
import { Check, CheckCircle2, Clock, Globe, Loader2, MapPin, Phone, WhatsApp } from '@/components/icons'
import { RehabifyLoader } from '@/components/brand/RehabifyLoader'
import { cn } from '@/lib/utils'
import type { Id } from '@/convex/_generated/dataModel'
import ReviewsList from '@/components/marketplace/ReviewsList'
import { LearnCertificates } from '@/components/marketplace/LearnCertificates'

type PublicClinic = {
  /** A clinic, or an independent physio's own page (/p/<slug>) */
  kind?: 'clinic' | 'solo'
  physioId?: Id<'users'>
  languages?: string[]
  yearsOfExperience?: number | null
  slug: string
  name: string
  headline: string | null
  about: string | null
  logoUrl: string | null
  photos: string[]
  address: string | null
  city: string | null
  state: string | null
  phone: string | null
  email: string | null
  website: string | null
  specializations: string[]
  facilities: string[]
  services: { name: string; priceNaira: number | null; durationMinutes: number | null }[]
  hours: { day: string; open: string | null; close: string | null }[]
  team: { name: string; imageUrl: string | null; specializations: string[] }[]
  bookingOn: boolean
}

const clinicRef = makeFunctionReference<'query', { slug: string }, PublicClinic | null>('clinicPublic:getPublicClinic')
const freeTimesRef = makeFunctionReference<'query', { slug: string; date: string; lengthMinutes?: number }, string[]>('clinicPublic:getPublicFreeTimes')
const requestRef = makeFunctionReference<
  'mutation',
  {
    slug: string
    name: string
    phone: string
    email?: string
    service?: string
    date?: string
    time?: string
    lengthMinutes?: number
    message?: string
    website?: string
  },
  { ok: boolean; clinicName?: string; phone?: string | null }
>('clinicPublic:requestPublicBooking')

const cardClass = 'rounded-2xl border border-rh-ink/10 bg-white p-5 sm:p-6'
const inputClass =
  'h-11 w-full rounded-xl border border-rh-ink/15 bg-white px-3 text-[15px] text-rh-ink outline-none placeholder:text-rh-ink/40 focus:border-rh-ink/40'
const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-NG')}`
const lagosDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(d)
const dayLabel = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}
const clock12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const whatsapp = (phone: string) => {
  const digits = phone.replace(/\D/g, '')
  return `https://wa.me/${digits.startsWith('0') ? `234${digits.slice(1)}` : digits}`
}

/**
 * A clinic's public page (/c/<slug>), turned on in Clinic settings › Public page, or an
 * independent physio's (/p/<slug>, Settings › Booking page). Anyone can see the practice and ask
 * to book a free time; the practice confirms by phone or WhatsApp.
 */
export default function PublicClinicPage() {
  const { slug } = useParams<{ slug: string }>()
  const clinic = useQuery(clinicRef, { slug })

  if (clinic === undefined) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-rh-canvas">
        <RehabifyLoader />
      </div>
    )
  }
  if (clinic === null) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-rh-canvas px-6 text-center text-rh-ink">
        <h1 className="text-2xl font-semibold">This page isn&apos;t available</h1>
        <p className="max-w-sm text-rh-ink/60">The link may be wrong, or the page has been switched off.</p>
        <Link href="/clinics" className="mt-2 rounded-full bg-rh-ink px-5 py-2.5 text-sm font-medium text-white">
          See clinics on Rehabify
        </Link>
      </div>
    )
  }

  const place = [clinic.city, clinic.state].filter(Boolean).join(', ')
  const mapLink = clinic.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${clinic.name} ${clinic.address}`)}` : null

  return (
    <div className="min-h-screen bg-rh-canvas text-rh-ink">
      <div className="mx-auto max-w-6xl px-4 pb-10 pt-8 sm:px-6 md:pt-12 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-5">
            {/* The clinic */}
            <div className={cn(cardClass, 'flex flex-col gap-5 sm:flex-row sm:items-center')}>
              {clinic.logoUrl ? (
                <Image src={clinic.logoUrl} alt="" width={96} height={96} unoptimized className="h-20 w-20 shrink-0 rounded-2xl object-cover sm:h-24 sm:w-24" />
              ) : (
                <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-rh-ink text-3xl font-semibold text-white sm:h-24 sm:w-24">
                  {clinic.name.charAt(0)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{clinic.name}</h1>
                {clinic.kind === 'solo' && (
                  <p className="mt-1 text-sm font-medium text-rh-ink/70">
                    Physiotherapist
                    {clinic.yearsOfExperience ? ` · ${clinic.yearsOfExperience} year${clinic.yearsOfExperience === 1 ? '' : 's'} of experience` : ''}
                    {clinic.languages && clinic.languages.length > 0 ? ` · Speaks ${clinic.languages.join(', ')}` : ''}
                  </p>
                )}
                {clinic.headline && <p className="mt-1 text-rh-ink/70">{clinic.headline}</p>}
                {place && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-rh-ink/60">
                    <MapPin className="h-3.5 w-3.5" />
                    {place}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  {clinic.phone && (
                    <>
                      <a href={`tel:${clinic.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rh-ink/15 bg-white px-4 text-sm font-medium hover:bg-rh-canvas">
                        <Phone className="h-3.5 w-3.5" />
                        Call
                      </a>
                      <a href={whatsapp(clinic.phone)} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rh-ink/15 bg-white px-4 text-sm font-medium hover:bg-rh-canvas">
                        <WhatsApp className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                    </>
                  )}
                  {clinic.website && (
                    <a
                      href={/^https?:\/\//.test(clinic.website) ? clinic.website : `https://${clinic.website}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rh-ink/15 bg-white px-4 text-sm font-medium hover:bg-rh-canvas"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      Website
                    </a>
                  )}
                </div>
              </div>
            </div>

            {clinic.photos.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {clinic.photos.map((url) => (
                  <Image key={url} src={url} alt={`${clinic.name}`} width={600} height={400} unoptimized className="aspect-[3/2] w-full rounded-2xl object-cover" />
                ))}
              </div>
            )}

            {(clinic.about || clinic.specializations.length > 0) && (
              <div className={cardClass}>
                <h2 className="text-lg font-semibold">About</h2>
                {clinic.about && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-rh-ink/75">{clinic.about}</p>}
                {clinic.specializations.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {clinic.specializations.map((s) => (
                      <span key={s} className="rounded-full bg-rh-canvas px-3 py-1 text-xs font-medium text-rh-ink/80">
                        {s}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {clinic.services.length > 0 && (
              <div className={cardClass}>
                <h2 className="text-lg font-semibold">Services</h2>
                <ul className="mt-3 divide-y divide-rh-ink/10">
                  {clinic.services.map((s) => (
                    <li key={s.name} className="flex items-center justify-between gap-4 py-3 first:pt-1 last:pb-0">
                      <div>
                        <p className="font-medium">{s.name}</p>
                        {s.durationMinutes && <p className="text-sm text-rh-ink/60">{s.durationMinutes} min</p>}
                      </div>
                      {s.priceNaira !== null && <p className="shrink-0 font-semibold tabular-nums">{naira(s.priceNaira)}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {clinic.kind === 'solo' && clinic.physioId && <LearnCertificates physiotherapistId={clinic.physioId} />}

            {clinic.kind === 'solo' && clinic.physioId && (
              <div className={cardClass}>
                <h2 className="mb-3 text-lg font-semibold">Reviews</h2>
                <ReviewsList physiotherapistId={clinic.physioId} />
              </div>
            )}

            {clinic.team.length > 0 && (
              <div className={cardClass}>
                <h2 className="text-lg font-semibold">Our physiotherapists</h2>
                <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                  {clinic.team.map((member) => (
                    <li key={member.name} className="flex items-center gap-3">
                      {member.imageUrl ? (
                        <Image src={member.imageUrl} alt="" width={44} height={44} unoptimized className="h-11 w-11 rounded-full object-cover" />
                      ) : (
                        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rh-canvas text-sm font-semibold">
                          {member.name
                            .split(' ')
                            .map((p) => p[0])
                            .slice(0, 2)
                            .join('')}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium">{member.name}</p>
                        {member.specializations.length > 0 && <p className="truncate text-xs text-rh-ink/60">{member.specializations.join(' · ')}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <div className={cardClass}>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Clock className="h-4 w-4" />
                  {clinic.kind === 'solo' ? 'Working hours' : 'Opening hours'}
                </h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {clinic.hours.map((h) => (
                    <li key={h.day} className="flex justify-between gap-3">
                      <span className="text-rh-ink/70">{capital(h.day)}</span>
                      <span className="tabular-nums">{h.open && h.close ? `${clock12(h.open)} – ${clock12(h.close)}` : 'Closed'}</span>
                    </li>
                  ))}
                </ul>
              </div>
              {clinic.address && (
                <div className={cardClass}>
                  <h2 className="flex items-center gap-2 text-lg font-semibold">
                    <MapPin className="h-4 w-4" />
                    {clinic.kind === 'solo' ? 'Where I see patients' : 'Find us'}
                  </h2>
                  <p className="mt-3 text-sm text-rh-ink/75">{clinic.address}</p>
                  {mapLink && (
                    <a href={mapLink} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium underline underline-offset-2">
                      Open in Google Maps
                    </a>
                  )}
                  {clinic.facilities.length > 0 && <p className="mt-3 text-xs text-rh-ink/60">{clinic.facilities.join(' · ')}</p>}
                </div>
              )}
            </div>
          </div>

          <div>
            <div className="space-y-4 lg:sticky lg:top-6">
              {clinic.bookingOn ? (
                <BookingCard clinic={clinic} />
              ) : (
                <div className={cardClass}>
                  <h2 className="text-lg font-semibold">Book a visit</h2>
                  <p className="mt-2 text-sm text-rh-ink/70">
                    {clinic.phone ? `Call or WhatsApp ${clinic.name} to book.` : `${clinic.name} isn’t taking online requests right now.`}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <p className="mt-10 text-center text-xs text-rh-ink/50">
          Booking and records by{' '}
          <a href="https://physioaroundme.com" target="_blank" rel="noreferrer" className="font-medium text-rh-ink/70 hover:text-rh-ink">
            Rehabify Health
          </a>
          {' · '}
          <Link href="/privacy-policy" className="hover:text-rh-ink">
            Privacy
          </Link>
        </p>
      </div>
    </div>
  )
}

/** Pick a service, a day and a free time, then leave a name and number. */
function BookingCard({ clinic }: { clinic: PublicClinic }) {
  const request = useMutation(requestRef)
  const days = useMemo(() => {
    const open = new Set(clinic.hours.filter((h) => h.open).map((h) => h.day))
    const list: string[] = []
    for (let i = 0; list.length < 14 && i < 60; i++) {
      const date = new Date(Date.now() + i * 86400000)
      const key = lagosDate(date)
      const weekday = new Date(`${key}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }).toLowerCase()
      if (open.has(weekday)) list.push(key)
    }
    return list
  }, [clinic.hours])
  const [service, setService] = useState(clinic.services[0]?.name ?? '')
  const [date, setDate] = useState(days[0] ?? '')
  const [time, setTime] = useState('')
  const [form, setForm] = useState({ name: '', phone: '', email: '', message: '', website: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const length = clinic.services.find((s) => s.name === service)?.durationMinutes ?? 60
  const times = useQuery(freeTimesRef, date ? { slug: clinic.slug, date, lengthMinutes: length } : 'skip')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await request({
        slug: clinic.slug,
        name: form.name,
        phone: form.phone,
        email: form.email || undefined,
        service: service || undefined,
        date: time ? date : undefined,
        time: time || undefined,
        lengthMinutes: length,
        message: form.message || undefined,
        website: form.website || undefined,
      })
      setSent(true)
    } catch (err) {
      setError(err instanceof ConvexError ? String(err.data) : 'Could not send your request. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (sent) {
    return (
      <div className={cardClass}>
        <CheckCircle2 className="h-8 w-8 text-rh-ink" />
        <h2 className="mt-3 text-lg font-semibold">Request sent</h2>
        <p className="mt-2 text-sm text-rh-ink/70">
          {clinic.name} will call or WhatsApp you on {form.phone} to confirm
          {time ? ` your visit on ${dayLabel(date)} at ${clock12(time)}` : ' a time'}.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className={cn(cardClass, 'space-y-4')}>
      <h2 className="text-lg font-semibold">Book a visit</h2>
      {clinic.services.length > 0 && (
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">Service</span>
          <select value={service} onChange={(e) => { setService(e.target.value); setTime('') }} className={inputClass}>
            {clinic.services.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
                {s.priceNaira !== null ? ` · ${naira(s.priceNaira)}` : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="space-y-1.5">
        <span className="text-sm font-medium">Day</span>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
          {days.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => { setDate(key); setTime('') }}
              className={cn(
                'shrink-0 rounded-xl border px-3 py-2 text-sm',
                date === key ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/15 bg-white hover:bg-rh-canvas'
              )}
            >
              {dayLabel(key)}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-sm font-medium">Time</span>
        {times === undefined ? (
          <p className="flex items-center gap-2 text-sm text-rh-ink/60">
            <Loader2 className="h-4 w-4 animate-spin" />
            Finding free times…
          </p>
        ) : times.length === 0 ? (
          <p className="text-sm text-rh-ink/60">No free times that day. Try another day, or send your request and they'll offer a time.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {times.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTime(time === t ? '' : t)}
                className={cn(
                  'h-10 rounded-xl border text-sm tabular-nums',
                  time === t ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/15 bg-white hover:bg-rh-canvas'
                )}
              >
                {clock12(t)}
              </button>
            ))}
          </div>
        )}
      </div>

      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Your name</span>
        <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoComplete="name" required className={inputClass} placeholder="First and last name" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Phone (WhatsApp)</span>
        <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" inputMode="tel" required className={inputClass} placeholder="0803 123 4567" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Email (optional)</span>
        <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" autoComplete="email" className={inputClass} />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">What&apos;s it about? (optional)</span>
        <textarea
          value={form.message}
          onChange={(e) => setForm({ ...form, message: e.target.value })}
          rows={3}
          className="w-full rounded-xl border border-rh-ink/15 bg-white px-3 py-2 text-[15px] outline-none placeholder:text-rh-ink/40 focus:border-rh-ink/40"
          placeholder="e.g. Lower back pain for 3 weeks"
        />
      </label>
      {/* Hidden from people; bots fill it in */}
      <input
        tabIndex={-1}
        autoComplete="off"
        aria-hidden
        value={form.website}
        onChange={(e) => setForm({ ...form, website: e.target.value })}
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
        name="website"
      />
      {error && <p className="text-sm text-[#b42318]">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-rh-ink text-[15px] font-semibold text-white disabled:opacity-60"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        {time ? `Request ${dayLabel(date)}, ${clock12(time)}` : 'Send request'}
      </button>
      <ul className="space-y-1.5 text-xs text-rh-ink/60">
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-3 w-3 shrink-0" />
          No account needed. The clinic confirms with you directly.
        </li>
        <li className="flex items-start gap-2">
          <Check className="mt-0.5 h-3 w-3 shrink-0" />
          Your details go only to {clinic.name}.
        </li>
      </ul>
    </form>
  )
}
