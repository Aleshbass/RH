'use client'

/** What today's plan wants next: one button on the page, and at the end of every task. */

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowRight, ClipboardCheck, Layers, Loader2, Repeat, Stethoscope } from '@/components/icons'
import { studyError as errorMessage } from '../plans/plansApi'
import { MOCK_SIZE, type PlanTask } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { examApi, examPath } from '../exams/examApi'
import { pillLime } from '../shared'
import { SIMULATIONS_PATH } from '../sims/simApi'
import { learnPath } from '../platform/learnApi'
import { NextPatient } from './NextPatient'
import type { Pastel } from './play'
import { cardsPath, setPath, studyApi } from './studyApi'

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
export const TASK: Record<PlanTask['kind'], { icon: typeof Layers; tone: Pastel; title: (t: PlanTask) => string; sub: (t: PlanTask) => string }> = {
  cards: { icon: Layers, tone: 'mint', title: (t) => plural(t.target, 'flashcard'), sub: (t) => (t.kind === 'cards' && t.fresh > 0 ? (t.fresh === t.target ? 'All new' : `${t.fresh} new, the rest due today`) : 'Due today') },
  questions: { icon: Repeat, tone: 'sky', title: (t) => plural(t.target, 'question'), sub: () => 'Ones you’ve missed before' },
  mock: { icon: ClipboardCheck, tone: 'butter', title: () => 'Mock exam', sub: () => `${MOCK_SIZE} timed questions` },
  case: { icon: Stethoscope, tone: 'lilac', title: () => 'One clinical case', sub: () => 'Assess a simulated patient' },
}

/** Opens a task wherever it lives. */
export function useOpenTask(setId?: string | null) {
  const router = useRouter()
  const startRevision = useMutation(examApi.startRevision)
  const startMock = useMutation(studyApi.startMock)
  const [busy, setBusy] = useState<PlanTask['kind'] | null>(null)
  const open = async (task: PlanTask) => {
    if (task.kind === 'cards') return router.push(setId ? setPath(setId, 'cards') : cardsPath())
    if (task.kind === 'case') return router.push(SIMULATIONS_PATH)
    setBusy(task.kind)
    try {
      router.push(examPath(await (task.kind === 'mock' ? startMock({}) : startRevision({}))))
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t open. Try again.'))
      setBusy(null)
    }
  }
  return { open, busy }
}

export const nextTask = (tasks: readonly PlanTask[]) => tasks.find((t) => t.done < t.target) ?? null

/** After finishing something: straight on to the next task, or the day is done. With no exam plan, a patient. */
export function NextUp() {
  const home = useQuery(studyApi.home, {})
  const plan = home?.plan
  const { open, busy } = useOpenTask(plan?.setId)
  if (!home) return null
  if (!plan || plan.daysLeft < 0 || plan.tasks.length === 0) return <NextPatient />
  const next = nextTask(plan.tasks)
  if (!next) {
    return (
      <Link href={learnPath()} className={cn(pillLime, 'h-14 text-[15px]')}>
        That’s today done <ArrowRight className="h-4 w-4" />
      </Link>
    )
  }
  return (
    <button type="button" disabled={busy !== null} onClick={() => void open(next)} className={cn(pillLime, 'h-14 text-[15px]')}>
      Next: {TASK[next.kind].title(next).toLowerCase()} {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
    </button>
  )
}
