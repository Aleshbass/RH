'use client'

/** What a part of a study set shows before it's there: being made, or didn't work. */

import { useEffect, useState, type ReactNode } from 'react'
import { useMutation } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { RotateCcw } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../shared'
import { PASTEL, type Pastel } from './play'
import { setsApi, type SetPart, type StudySet } from './studyApi'

const STEPS = { cards: ['Reading your notes', 'Picking out what matters', 'Writing your cards'], quiz: ['Reading your notes', 'Writing questions', 'Checking every answer'], notes: ['Reading your notes', 'Finding the main ideas', 'Writing it up'], listen: ['Reading your notes', 'Writing the conversation', 'Recording Ada and Tobi'], lesson: ['Reading your notes', 'Putting it in order', 'Writing each step'], gaps: ['Reading your notes', 'Picking the words that matter', 'Checking every blank'], written: ['Reading your notes', 'Writing exam questions', 'Deciding what earns a mark'] }
const NAME: Record<SetPart, string> = { cards: 'cards', quiz: 'quiz', notes: 'notes', lesson: 'lesson', gaps: 'blanks', written: 'written test' }

/** Cards shuffling while the AI works, with what it's doing. */
export function Making({ kind }: { kind: keyof typeof STEPS }) {
  const reduce = useReducedMotion()
  const [step, setStep] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setStep((s) => Math.min(STEPS[kind].length - 1, s + 1)), kind === 'listen' ? 14_000 : 4500)
    return () => window.clearInterval(t)
  }, [kind])
  const tones: Pastel[] = ['sky', 'butter', 'mint']
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-10 text-center" role="status">
      <div className="relative h-40 w-32" aria-hidden>
        {tones.map((tone, i) => (
          <motion.span
            key={tone}
            className={cn('absolute inset-0 rounded-3xl shadow-lift', PASTEL[tone])}
            style={{ zIndex: i }}
            animate={reduce ? { rotate: (i - 1) * 9 } : { x: [0, i % 2 ? 74 : -74, 0], rotate: [(i - 1) * 7, i % 2 ? 14 : -14, (i - 1) * 7], zIndex: [i, 3, (i + 2) % 3] }}
            transition={reduce ? undefined : { duration: 1.8, repeat: Infinity, delay: i * 0.6, ease: [0.45, 0, 0.2, 1] }}
          />
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.p key={step} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className={cn('mt-9 text-[26px] leading-8 tracking-tight text-rh-ink', displayFont)}>
          {STEPS[kind][step]}
        </motion.p>
      </AnimatePresence>
      <p className="mt-2 text-sm text-rh-ink/55">{kind === 'listen' ? 'This takes a minute or two. Carry on with the cards.' : 'Try another tab. Each one opens as soon as it’s ready.'}</p>
    </div>
  )
}

export function Part({ state, part, set, children }: { state: 'making' | 'ready' | 'failed'; part: SetPart; set: StudySet; children: () => ReactNode }) {
  const retry = useMutation(setsApi.retry)
  if (state === 'making') return <Making kind={part} />
  if (state === 'failed') {
    return (
      <Problem
        text={`We couldn’t make the ${NAME[part]} from these notes.`}
        onRetry={() => retry({ setId: set.id, part })}
      />
    )
  }
  return <>{children()}</>
}

function Problem({ text, onRetry }: { text: string; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="m-auto max-w-sm text-center">
      <p className="text-base leading-6 text-rh-ink/70">{text}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          onRetry()
            .catch((err) => toast.error(errorMessage(err, 'That didn’t work. Try again.')))
            .finally(() => setBusy(false))
        }}
        className={cn(pillInk, 'mt-5 h-12 px-6')}
      >
        <RotateCcw className="h-4 w-4" /> Try again
      </button>
    </div>
  )
}
