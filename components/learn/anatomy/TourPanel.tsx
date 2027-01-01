'use client'

/** A journey's first step: the injury shown part by part on the 3D body. */

import { ArrowLeft, ArrowRight } from '@/components/icons'
import type { Journey } from '@/lib/learn/journey'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'

export function TourPanel({ journey, at, onGo, onDone }: { journey: Journey; at: number; onGo: (at: number) => void; onDone: () => void }) {
  const stop = journey.tour[at]
  const last = at === journey.tour.length - 1
  return (
    <div className="flex min-h-0 flex-1 flex-col px-5">
      <div className="flex shrink-0 gap-1.5" role="img" aria-label={`Part ${at + 1} of ${journey.tour.length}`}>
        {journey.tour.map((s, i) => (
          <span key={s.title} className={cn('h-1.5 flex-1 rounded-full transition-colors', i <= at ? 'bg-rh-lime' : 'bg-white/15')} />
        ))}
      </div>
      <div className="min-h-[9.5rem] flex-1 overflow-y-auto pt-4" aria-live="polite">
        <h2 className={cn('text-[26px] leading-8 tracking-tight', displayFont)}>{stop.title}</h2>
        <p className="mt-2 text-base leading-6 text-white/85">{stop.text}</p>
      </div>
      <div className="mt-3 flex shrink-0 items-center justify-between gap-3">
        <button type="button" disabled={at === 0} onClick={() => onGo(at - 1)} aria-label="Back" className="flex h-12 w-12 items-center justify-center rounded-full bg-white/10 disabled:opacity-30">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => (last ? onDone() : onGo(at + 1))} className="flex h-12 items-center gap-2 rounded-full bg-rh-lime px-6 text-sm font-semibold text-[rgb(11_19_18)] transition active:scale-95">
          {last ? 'Now work out what’s wrong' : 'Next'} <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
