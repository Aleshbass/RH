'use client'

/**
 * Choosing outcome measures after the programme (Dec 2026; owner: "choose an outcome measure").
 * The learner picks the measures they'd use to track this patient, or decides today isn't the day
 * (an emergency referral). Measures marked "On Rehabify" are the ones physios send and score on the
 * platform. Marked by the case's rules on the server (learnSimConsult:submitOutcomes), without AI.
 */

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation } from 'convex/react'
import { toast } from 'sonner'
import { Check, Gauge, Loader2, Search, Send, X } from '@/components/icons'
import { OUTCOME_GROUPS, OUTCOME_MEASURES } from '@/lib/learn/simulation/outcomeMeasures'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../../shared'
import { consultApi, errorText, simPath, simTrack, type SimAttempt } from '../simApi'
import { PlayerFrame } from '../v2/parts'
import { VisitStepBar } from './ConsultUi'

export function ConsultOutcomes({ attempt }: { attempt: SimAttempt }) {
  const router = useRouter()
  const submit = useMutation(consultApi.submitOutcomes)
  const c = attempt.case
  const info = attempt.consult
  const first = info?.patientFirstName ?? c.patient.name.split(' ')[0]
  const max = info?.outcomesMax ?? 3
  const [picks, setPicks] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<null | 'send' | 'notNow'>(null)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? OUTCOME_MEASURES.filter((m) => `${m.name} ${m.short} ${m.what} ${m.group}`.toLowerCase().includes(q)) : OUTCOME_MEASURES
  }, [query])

  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))

  const send = async (notNow: boolean) => {
    if (busy) return
    setBusy(notNow ? 'notNow' : 'send')
    try {
      await submit({ attemptId: attempt.attemptId, picks: notNow ? [] : picks, notNow })
      simTrack('sim_consult_stage', { case: c.slug, from: 'outcomes', measures: notNow ? 0 : picks.length })
    } catch (err) {
      toast.error(errorText(err, 'That didn’t go through. Try again.'))
      setBusy(null)
    }
  }

  return (
    <PlayerFrame low>
      <div className="learn-fixed-dark flex h-14 shrink-0 items-center gap-1 bg-[rgb(8_16_15)] px-1.5 text-white">
        <button type="button" onClick={() => router.push(simPath(c.slug))} aria-label="Leave the case" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10">
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold leading-tight">Outcome measures</p>
          <p className="truncate text-[11px] leading-tight text-white/55">
            {c.patient.name}, {c.patient.age} · {c.patient.presentingComplaint}
          </p>
        </div>
      </div>
      <VisitStepBar stage="outcomes" hasProgramme={Boolean(info?.programme)} hasOutcomes />

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="rounded-2xl bg-rh-ink/[0.05] px-4 py-3 text-[13px] leading-5 text-rh-ink/70">
          <p className={cn('text-[17px] text-rh-ink', displayFont)}>How will you track {first}’s progress?</p>
          <p className="mt-1">
            Pick up to {max} measures you’d actually use: right for the body part, the goal and the stage. If measuring isn’t the job today, choose “Not
            now”.
          </p>
        </div>

        {picks.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {picks.map((id) => {
              const m = OUTCOME_MEASURES.find((x) => x.id === id)
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => toggle(id)}
                  className="inline-flex items-center gap-1 rounded-full bg-rh-ink px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {m?.short ?? id} <X className="h-3 w-3" />
                </button>
              )
            })}
            {picks.length > max && <span className="self-center text-xs font-semibold text-rose-600">More than {max}</span>}
          </div>
        )}

        <label className="mt-4 flex h-11 items-center gap-2 rounded-full border border-rh-ink/10 bg-white px-4">
          <Search className="h-4 w-4 text-rh-ink/40" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search measures"
            className="min-w-0 flex-1 bg-transparent text-base text-rh-ink outline-none placeholder:text-rh-ink/35"
          />
        </label>

        {OUTCOME_GROUPS.map((group) => {
          const list = shown.filter((m) => m.group === group)
          if (list.length === 0) return null
          return (
            <section key={group} className="mt-4">
              <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-rh-ink/50">{group}</p>
              <ul className="space-y-2">
                {list.map((m) => {
                  const on = picks.includes(m.id)
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        onClick={() => toggle(m.id)}
                        aria-pressed={on}
                        className={cn(
                          'flex w-full items-start gap-3 rounded-2xl border px-3.5 py-3 text-left transition',
                          on ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/[0.08] bg-white text-rh-ink hover:border-rh-ink/25'
                        )}
                      >
                        <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', on ? 'bg-rh-lime text-rh-ink' : 'bg-rh-ink/[0.06] text-rh-ink/50')}>
                          {on ? <Check className="h-3.5 w-3.5" /> : <Gauge className="h-3 w-3" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
                            {m.name} <span className={cn('font-normal', on ? 'text-white/60' : 'text-rh-ink/45')}>({m.short})</span>
                            {m.onRehabify && (
                              <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-bold', on ? 'bg-white/15 text-white' : 'bg-rh-lime/30 text-rh-ink')}>On Rehabify</span>
                            )}
                          </span>
                          <span className={cn('mt-0.5 block text-xs leading-4', on ? 'text-white/70' : 'text-rh-ink/55')}>{m.what}</span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>

      <div className="shrink-0 border-t border-rh-ink/[0.08] bg-white px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void send(true)} disabled={Boolean(busy)} className="h-11 rounded-full px-4 text-sm font-semibold text-rh-ink/70 ring-1 ring-inset ring-rh-ink/15 hover:text-rh-ink">
            {busy === 'notNow' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Not now'}
          </button>
          <button type="button" onClick={() => void send(false)} disabled={Boolean(busy) || picks.length === 0} className={cn(pillInk, 'ml-auto h-11 px-6 text-[15px]')}>
            {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Use {picks.length === 1 ? 'this measure' : 'these'}
          </button>
        </div>
      </div>
    </PlayerFrame>
  )
}
