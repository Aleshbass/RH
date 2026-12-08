'use client'

/**
 * /revise: questions the learner missed in lesson checks and exams come back on a schedule
 * (1, 3, 7, 16 and 35 days) until they get them right five times in a row. A few minutes a day,
 * points once a day, and the skills chart.
 */

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Brain, Loader2, Repeat } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { REVISION_DAYS } from '@/lib/learn/exams'
import { cn } from '@/lib/utils'
import { displayFont, pillLime } from '../shared'
import { JoinPrompt, Skeleton } from '../social/ui'
import { examApi, examPath, REVISE_PATH } from './examApi'
import { SkillsChart } from './SkillsChart'

function when(ms: number) {
  const days = Math.round((ms - Date.now()) / 86_400_000)
  if (days <= 0) return 'later today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}

export function RevisionHome() {
  const state = useQuery(examApi.revision, {})
  const skills = useQuery(examApi.skills, {})
  const start = useMutation(examApi.startRevision)
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  if (state === undefined) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pt-10 sm:px-6">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="mt-6 h-48 rounded-[2rem]" />
      </main>
    )
  }
  if (state === null) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <h1 className={cn('text-[36px] leading-tight tracking-tight text-rh-ink sm:text-[48px]', displayFont)}>Revision</h1>
        <div className="mt-6">
          <JoinPrompt signedIn={false} returnTo={REVISE_PATH} />
        </div>
      </main>
    )
  }

  const begin = async () => {
    setBusy(true)
    try {
      router.push(examPath(await start({})))
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t start your revision. Try again.'))
      setBusy(false)
    }
  }
  const total = state.boxes.reduce((s, n) => s + n, 0)

  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
      <h1 className={cn('text-[36px] leading-tight tracking-tight text-rh-ink sm:text-[48px]', displayFont)}>Revision</h1>
      <p className="mt-1 max-w-xl text-[15px] leading-6 text-rh-ink/60">
        Questions you miss come back after {REVISION_DAYS.slice(0, -1).join(', ')} and {REVISION_DAYS[REVISION_DAYS.length - 1]} days, until you
        know them. A few minutes a day beats a long session the night before.
      </p>

      <section className="mt-6 overflow-hidden rounded-[2rem] bg-rh-ink p-6 text-white sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm text-white/55">Due now</p>
            <p className="mt-1 text-[56px] font-semibold leading-none tabular-nums">{state.due}</p>
            <p className="mt-2 text-sm text-white/60">
              {state.due > 0
                ? `About ${Math.max(1, Math.round(Math.min(state.due, 10) * 0.4))} minutes${state.doneToday ? '' : ' · 10 points today'}`
                : state.nextDueAt
                  ? `Next question comes back ${when(state.nextDueAt)}.`
                  : 'Nothing to revise yet. Missed questions in checks and exams come back here.'}
            </p>
          </div>
          {state.due > 0 && (
            <button type="button" onClick={() => void begin()} disabled={busy} className={cn(pillLime, 'h-12 px-7')}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Repeat className="h-4 w-4" />} Start revision
            </button>
          )}
        </div>

        {total > 0 && (
          <div className="mt-7">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-white/45">Where your questions are</p>
            <ol className="mt-3 grid grid-cols-5 gap-2" aria-label="Questions in each revision step">
              {state.boxes.map((n, i) => (
                <li key={i} className="rounded-2xl bg-white/[0.07] px-2 py-3 text-center">
                  <p className="text-xl font-semibold tabular-nums">{n}</p>
                  <p className="mt-0.5 text-[11px] text-white/50">{REVISION_DAYS[i]}-day</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 flex items-center gap-1.5 text-sm text-white/60">
              <Brain className="h-3.5 w-3.5 text-rh-lime" /> {state.learnt} learnt for good
            </p>
          </div>
        )}
      </section>

      {skills && <SkillsChart rows={skills} className="mt-6" />}
    </main>
  )
}
