'use client'

/**
 * "Your school and city" on /progress (Dec 2026): picked from the schools list (or added), and the
 * city. Points you earn also count for both on the Schools and Cities leaderboards. School staff
 * get a link to their school dashboard here.
 */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowRight, BadgeCheck, Loader2, MapPin, School as SchoolIcon, X } from '@/components/icons'
import { cn } from '@/lib/utils'
import { useLearnerIdentity } from '../platform/identity'
import { fieldClass, pillInk } from '../shared'
import { errorText } from '../social/socialApi'
import { COUNTRIES, schoolApi, schoolPath, type SchoolHit } from './schoolApi'

function SchoolSearch({ onPick }: { onPick: (pick: { id?: SchoolHit['id']; name: string }) => void }) {
  const [q, setQ] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q.trim()), 250)
    return () => clearTimeout(t)
  }, [q])
  const hits = useQuery(schoolApi.search, debounced.length >= 2 ? { q: debounced } : 'skip')
  return (
    <div className="relative">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for your university or school" className={fieldClass} autoComplete="organization" />
      {debounced.length >= 2 && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-2xl border border-rh-ink/10 bg-white p-1 shadow-lift">
          {(hits ?? []).map((s) => (
            <li key={s.id}>
              <button type="button" onClick={() => onPick({ id: s.id, name: s.name })} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-rh-cream">
                <span className="min-w-0 flex-1 truncate text-rh-ink">
                  {s.name}
                  {s.shortName ? <span className="text-rh-ink/45"> ({s.shortName})</span> : null}
                </span>
                {s.verified && <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-rh-success-ink" />}
                <span className="shrink-0 text-xs text-rh-ink/40">{s.members}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" onClick={() => onPick({ name: q.trim() })} className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-rh-ink hover:bg-rh-cream">
              Add “{q.trim()}”
            </button>
          </li>
        </ul>
      )}
    </div>
  )
}

export function PlaceCard() {
  const place = useQuery(schoolApi.myPlace, {})
  const identity = useLearnerIdentity()
  const save = useMutation(schoolApi.setMyPlace)
  const [editing, setEditing] = useState(false)
  const [city, setCity] = useState('')
  const [country, setCountry] = useState('NG')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (place) {
      setCity(place.city ?? '')
      setCountry(place.country ?? 'NG')
    }
  }, [place])
  if (!place || !identity?.signedIn) return null
  // Someone who has finished school isn't asked for one (owner 2027-01-02); one they added stays theirs to remove
  const school = !identity.profile || identity.profile.kind === 'student' || Boolean(place.school)

  const run = async (args: Parameters<typeof save>[0], done: string) => {
    setBusy(true)
    try {
      await save(args)
      toast.success(done)
    } catch (err) {
      toast.error(errorText(err, 'That didn’t save. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="mt-8 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-rh-ink">{school ? 'Your school and city' : 'Your city'}</h2>
          <p className="mt-0.5 text-sm text-rh-ink/55">{school ? 'Your points also count for both on the Schools and Cities leaderboards.' : 'Your points also count for your city on the Cities leaderboard.'}</p>
        </div>
        {!editing && (
          <button type="button" onClick={() => setEditing(true)} className="shrink-0 text-sm font-semibold text-rh-ink underline-offset-4 hover:underline">
            Change
          </button>
        )}
      </div>
      {!editing ? (
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          {school && <span className="inline-flex items-center gap-1.5 rounded-full bg-rh-cream px-3 py-1.5 text-rh-ink">
            <SchoolIcon className="h-3.5 w-3.5" />
            {place.school ? place.school.name : (place.schoolText ?? 'No school yet')}
            {place.school?.verified && <BadgeCheck className="h-3.5 w-3.5 text-rh-success-ink" />}
          </span>}
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rh-cream px-3 py-1.5 text-rh-ink">
            <MapPin className="h-3.5 w-3.5" />
            {place.city ? `${place.city}, ${COUNTRIES.find((c) => c.code === place.country)?.name ?? place.country}` : 'No city yet'}
          </span>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {school && <div>
            <p className="text-sm font-semibold text-rh-ink">School</p>
            {place.school ? (
              <p className="mt-2 flex items-center gap-2 text-sm text-rh-ink">
                {place.school.name}
                <button type="button" onClick={() => void run({ clearSchool: true }, 'School removed')} aria-label="Remove school" className="rounded-full p-1 text-rh-ink/40 hover:text-rh-ink">
                  <X className="h-3.5 w-3.5" />
                </button>
              </p>
            ) : (
              <div className="mt-2">
                <SchoolSearch onPick={(p) => void run(p.id ? { schoolId: p.id } : { newSchool: p.name }, 'School saved')} />
              </div>
            )}
          </div>}
          <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
            <label className="block">
              <span className="text-sm font-semibold text-rh-ink">City</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Lagos" className={cn(fieldClass, 'mt-2')} autoComplete="address-level2" />
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-rh-ink">Country</span>
              <select value={country} onChange={(e) => setCountry(e.target.value)} className={cn(fieldClass, 'mt-2')}>
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                await run({ city, country }, 'Saved')
                setEditing(false)
              }}
              className={cn(pillInk, 'h-10 px-5 text-sm')}
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-full px-4 text-sm font-semibold text-rh-ink/60 hover:text-rh-ink">
              Done
            </button>
          </div>
        </div>
      )}
      {place.staffSchools.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-rh-ink/[0.06] pt-4">
          {place.staffSchools.map((s) => (
            <Link key={s.id} href={schoolPath(s.id)} className="flex items-center justify-between gap-3 rounded-2xl bg-rh-ink px-4 py-3 text-sm font-semibold text-white hover:bg-black">
              <span className="truncate">{s.name}: school dashboard</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
