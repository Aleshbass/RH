'use client'

/**
 * Pick a school from the list. Learners used to type any name, which made the same university show
 * up twice. Adding one is still possible, but only after the list has been searched.
 */

import { useDeferredValue, useId, useState } from 'react'
import { useQuery } from 'convex/react'
import { Check, Loader2, Plus, Search } from '@/components/icons'
import { PHYSIO_SCHOOLS } from '@/lib/learn/catalog'
import { cn } from '@/lib/utils'
import { schoolApi } from '../schools/schoolApi'
import { fieldClass } from '../shared'

const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export type PickedSchool = { id?: string; name: string }

export function SchoolPicker({ value, onPick }: { value: PickedSchool | null; onPick: (school: PickedSchool | null) => void }) {
  const id = useId()
  const [typed, setTyped] = useState('')
  const q = useDeferredValue(typed.trim())
  const found = useQuery(schoolApi.search, value ? 'skip' : { q })

  if (value) {
    return (
      <div className="flex min-h-14 items-center gap-3 rounded-2xl bg-[#00cd0f] py-2 pl-4 pr-2 text-[rgb(11_19_18)]">
        <Check className="h-4 w-4 shrink-0" />
        <span className="min-w-0 flex-1 text-[15px] font-semibold leading-5">{value.name}</span>
        <button type="button" onClick={() => onPick(null)} className="h-10 shrink-0 rounded-full px-4 text-sm font-semibold hover:bg-[#fff]/25">
          Change
        </button>
      </div>
    )
  }

  const listed = new Set(found?.map((s) => plain(s.name)))
  const words = plain(q).split(' ').filter(Boolean)
  const known = found ? PHYSIO_SCHOOLS.filter((name) => !listed.has(plain(name.replace(/\s*\(.*$/, ''))) && words.every((w) => plain(name).includes(w))) : []
  const exact = listed.has(plain(q))
  const row = 'flex min-h-12 w-full items-center justify-between gap-3 learn-raise rounded-2xl bg-white px-4 py-2.5 text-left text-[15px] font-medium leading-5 text-rh-ink transition hover:bg-rh-cream active:scale-[0.99]'
  return (
    <div>
      <label htmlFor={id} className="sr-only">
        Search for your school
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-rh-ink/40" />
        <input
          id={id}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
          maxLength={120}
          autoComplete="off"
          placeholder="Search for your school"
          className={cn(fieldClass, 'h-14 pl-11 text-base')}
        />
      </div>
      <ul className="mt-2 max-h-44 sm:max-h-64 space-y-1.5 overflow-y-auto overscroll-contain">
        {found === undefined && (
          <li className="flex h-12 items-center px-4 text-rh-ink/40">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="sr-only">Searching</span>
          </li>
        )}
        {found?.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => onPick({ id: s.id, name: s.name })}
              className={row}
            >
              {s.name}
              {(s.shortName || s.city) && <span className="shrink-0 text-sm font-normal text-rh-ink/50">{s.shortName || s.city}</span>}
            </button>
          </li>
        ))}
        {known.map((name) => (
          <li key={name}>
            <button type="button" onClick={() => onPick({ name })} className={row}>
              {name}
            </button>
          </li>
        ))}
        {found && q.length >= 4 && !exact && (
          <li>
            <button
              type="button"
              onClick={() => onPick({ name: q })}
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-dashed border-rh-ink/25 px-4 py-2.5 text-left text-[15px] leading-5 text-rh-ink hover:border-rh-ink/50"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">{found.length + known.length ? 'None of these. ' : ''}Add “{q}”</span>
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}
