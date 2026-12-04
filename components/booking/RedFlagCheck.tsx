'use client'

import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Phone } from '@/components/icons'
import { cn } from '@/lib/utils'
import { RED_FLAGS, REHABIFY_PHONE } from '@/lib/redFlags'

/** Answered "none of these" (or cleared by a doctor) in this browser in the last 24 hours */
const KEY = 'rh_red_flag_check'
const VALID_MS = 24 * 60 * 60 * 1000

export function redFlagCheckDone(): boolean {
  try {
    const at = Number(window.sessionStorage.getItem(KEY) ?? 0)
    return at > 0 && Date.now() - at < VALID_MS
  } catch {
    return false
  }
}

function markDone() {
  try {
    window.sessionStorage.setItem(KEY, String(Date.now()))
  } catch {
    // Private browsing: they'll be asked again next time
  }
}

/**
 * /get-care: the same red-flag check Joy and "Help me choose" ask (lib/redFlags.ts), before a
 * patient picks a physio. Any red flag: urgent care first (hospital, or call Rehabify), and they
 * go on only once a doctor has said physiotherapy is safe.
 */
export function RedFlagCheck({ onDone, cardClass, primaryButton }: { onDone: () => void; cardClass: string; primaryButton: string }) {
  const [flags, setFlags] = useState<string[]>([])
  const [none, setNone] = useState(false)
  const [urgent, setUrgent] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const toggle = (id: string) => {
    setError(null)
    setNone(false)
    setFlags((current) => (current.includes(id) ? current.filter((f) => f !== id) : [...current, id]))
  }

  const next = () => {
    if (!none && flags.length === 0) return setError('Tick any that apply, or None of these.')
    if (flags.length > 0) return setUrgent(true)
    markDone()
    onDone()
  }

  if (urgent) {
    return (
      <section className={cn(cardClass, 'space-y-4')} role="alert" aria-label="Get urgent care first">
        <div className="flex gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#be123c]" />
          <div>
            <h2 className="text-lg font-semibold">Please get urgent medical care first</h2>
            <p className="mt-1 text-sm text-rh-night/75">
              Some of these symptoms can need urgent assessment. Go to the nearest hospital emergency department now, or call Rehabify and we&apos;ll
              help you get seen.
            </p>
          </div>
        </div>
        <a href={`tel:${REHABIFY_PHONE.replace(/\s/g, '')}`} className={cn(primaryButton, 'w-full sm:w-auto')}>
          <Phone className="h-4 w-4" /> Call Rehabify on {REHABIFY_PHONE}
        </a>
        <div className="border-t border-rh-night/10 pt-4 text-sm text-rh-night/70">
          <p>Already seen by a doctor about this, and told physiotherapy is safe?</p>
          <button
            type="button"
            onClick={() => {
              markDone()
              onDone()
            }}
            className="mt-2 font-semibold text-rh-night underline underline-offset-4 hover:no-underline"
          >
            Yes, a doctor has cleared me: continue booking
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className={cn(cardClass, 'space-y-4')} aria-label="Before you book">
      <div>
        <h2 className="text-lg font-semibold">Before you book: do you have any of these right now?</h2>
        <p className="mt-1 text-sm text-rh-night/65">The same safety questions our physiotherapists ask. Booking for someone else? Answer for them.</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {RED_FLAGS.map((flag) => {
          const on = flags.includes(flag.id)
          return (
            <button
              key={flag.id}
              type="button"
              role="checkbox"
              aria-checked={on}
              onClick={() => toggle(flag.id)}
              className={cn(
                'flex min-h-12 items-center gap-3 rounded-2xl border px-4 py-2.5 text-left text-sm transition-colors',
                on ? 'border-[#be123c] bg-rh-blush' : 'border-rh-night/15 bg-white hover:border-rh-night/40'
              )}
            >
              <span aria-hidden className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md border', on ? 'border-[#be123c] bg-[#be123c]' : 'border-rh-night/25')}>
                {on && <CheckCircle2 className="h-3 w-3 text-white" />}
              </span>
              {flag.label}
            </button>
          )
        })}
        <button
          type="button"
          role="checkbox"
          aria-checked={none}
          onClick={() => {
            setError(null)
            setNone(!none)
            if (!none) setFlags([])
          }}
          className={cn(
            'flex min-h-12 items-center gap-3 rounded-2xl border px-4 py-2.5 text-left text-sm font-semibold transition-colors sm:col-span-2',
            none ? 'border-rh-night bg-rh-night text-white' : 'border-rh-night/15 bg-white hover:border-rh-night/40'
          )}
        >
          None of these
        </button>
      </div>
      {error && (
        <p className="text-sm font-medium text-[#be123c]" role="alert">
          {error}
        </p>
      )}
      <button type="button" onClick={next} className={cn(primaryButton, 'w-full sm:w-auto')}>
        Continue
      </button>
    </section>
  )
}
