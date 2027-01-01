'use client'

/**
 * A practice quiz with the answer straight away: tap an option, the right one turns green, a wrong
 * pick shakes, and the reason slides in under it without another tap.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Check, Flame, RotateCcw, X } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillOutline } from '../shared'
import { celebrate, tick } from './play'
import { StudyRing } from './ScoreRing'

export type QuizItem = { id: string; prompt: string; options: { at: number; text: string }[] }
type Marked = { choice: number; answer: number; why: string }

export function QuizRun({
  items,
  onAnswer,
  onFinish,
  onAgain,
  after,
}: {
  items: QuizItem[]
  onAnswer: (id: string, choice: number) => Promise<{ answer: number; why: string }>
  onFinish?: (right: number) => void
  onAgain?: () => void
  /** Under the score: what to do next */
  after?: ReactNode
}) {
  const reduce = useReducedMotion()
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [marked, setMarked] = useState<Marked | null>(null)
  const [marks, setMarks] = useState<{ item: QuizItem; right: boolean; marked: Marked }[]>([])
  const [run, setRun] = useState(0)
  const next = useRef<HTMLButtonElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const item = items[at]
  const right = marks.filter((m) => m.right).length

  const pick = async (choice: number) => {
    if (picked !== null || !item) return
    setPicked(choice)
    tick()
    try {
      const reply = await onAnswer(item.id, choice)
      const good = reply.answer === choice
      tick(good ? 'good' : 'miss')
      const done = { choice, ...reply }
      setMarked(done)
      setMarks((m) => [...m, { item, right: good, marked: done }])
      setRun((n) => (good ? n + 1 : 0))
    } catch (err) {
      setPicked(null)
      toast.error(errorMessage(err, 'That didn’t go through. Check your connection and tap again.'))
    }
  }
  useEffect(() => {
    if (marked) next.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [marked, reduce])

  const go = () => {
    setPicked(null)
    setMarked(null)
    setAt((n) => n + 1)
    top.current?.scrollIntoView({ block: 'nearest' })
    if (at + 1 === items.length) {
      onFinish?.(right)
      if (right / items.length >= 0.7) celebrate(right === items.length)
    }
  }

  if (!item) {
    const pct = Math.round((right / Math.max(1, items.length)) * 100)
    const wrong = marks.filter((m) => !m.right)
    return (
      <motion.div initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-xl text-center">
        <StudyRing pct={pct} className="mx-auto" />
        <h2 className={cn('mt-5 text-[30px] leading-tight tracking-tight text-rh-ink', displayFont)}>{pct === 100 ? 'Every one right' : pct >= 70 ? 'Strong work' : pct >= 40 ? 'Getting there' : 'Good place to start'}</h2>
        <p className="mt-2 text-[15px] leading-6 text-rh-ink/60">
          {right} of {items.length} right{wrong.length > 0 ? '. Here’s what to look at again.' : '.'}
        </p>
        {wrong.length > 0 && (
          <ul className="mt-6 space-y-3 text-left">
            {wrong.map((m) => (
              <li key={m.item.id} className="rounded-3xl learn-raise bg-white p-5 shadow-soft">
                <p className="text-sm leading-5 text-rh-ink/60">{m.item.prompt}</p>
                <p className="mt-2 flex items-start gap-2 text-base font-semibold leading-6 text-rh-ink">
                  <Check className="mt-1 h-4 w-4 shrink-0 text-[#009c0b]" /> {m.item.options.find((o) => o.at === m.marked.answer)?.text}
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-6 flex flex-col gap-2.5">
          {after}
          {onAgain && (
            <button type="button" onClick={onAgain} className={cn(after ? pillOutline : pillInk, 'h-12')}>
              <RotateCcw className="h-4 w-4" /> Go again
            </button>
          )}
        </div>
      </motion.div>
    )
  }

  return (
    <div ref={top} className="mx-auto w-full max-w-xl scroll-mt-24">
      <div className="flex items-center gap-3">
        <div className="flex h-2 flex-1 gap-[3px]" role="progressbar" aria-label="Questions done" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={marks.length}>
          {items.map((q, i) => (
            <span key={q.id} className="relative flex-1 overflow-hidden rounded-full bg-rh-ink/10">
              {marks[i] && <motion.span initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} className={cn('absolute inset-0 origin-left rounded-full', marks[i].right ? 'bg-rh-lime' : 'bg-amber-400')} />}
            </span>
          ))}
        </div>
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold tabular-nums text-rh-ink/60">
          {run >= 2 && (
            <motion.span key={run} initial={reduce ? false : { scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }} className="mr-1.5 flex items-center gap-1 text-rh-ink">
              <Flame className="h-3.5 w-3.5 text-amber-500" /> {run}
            </motion.span>
          )}
          {at + 1}/{items.length}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={item.id} initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: -40 }} transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}>
          <p className={cn('mt-6 text-[23px] leading-8 tracking-tight text-rh-ink sm:text-[28px] sm:leading-10', displayFont)}>{item.prompt}</p>
          <ul className="mt-6 space-y-2.5">
            {item.options.map((o, i) => {
              const good = marked?.answer === o.at
              const bad = marked !== null && picked === o.at && !good
              return (
                <motion.li key={o.at} initial={reduce ? false : { opacity: 0, y: 12 }} animate={bad && !reduce ? { opacity: 1, y: 0, x: [0, -9, 8, -5, 3, 0] } : { opacity: 1, y: 0, scale: good && !reduce ? [1, 1.025, 1] : 1 }} transition={marked ? { duration: 0.36 } : { delay: 0.05 * i, duration: 0.22 }}>
                  <button
                    type="button"
                    disabled={picked !== null}
                    onClick={() => void pick(o.at)}
                    className={cn(
                      'flex min-h-16 w-full items-center gap-3.5 rounded-3xl p-3.5 pr-5 text-left text-base leading-6 transition-colors duration-200',
                      good
                        ? 'bg-[#cff5cc] text-[rgb(11_19_18)]'
                        : bad
                          ? 'bg-[#fbd0c6] text-[rgb(11_19_18)]'
                          : cn('learn-raise bg-white text-rh-ink shadow-soft', marked ? 'opacity-45' : picked === o.at ? 'ring-2 ring-rh-ink' : 'hover:ring-2 hover:ring-rh-ink/20 active:scale-[0.985]')
                    )}
                  >
                    <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-sm font-bold', good ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : bad ? 'bg-[#e5492d] text-white' : 'bg-rh-ink/[0.07] text-rh-ink/70')}>
                      {good ? <Check className="h-4 w-4" /> : bad ? <X className="h-4 w-4" /> : 'ABCDEF'[i]}
                    </span>
                    <span className="min-w-0">{o.text}</span>
                  </button>
                </motion.li>
              )
            })}
          </ul>
          <div aria-live="polite">
            {marked && (
              <motion.div initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16, duration: 0.24 }}>
                <p className="mt-5 text-[15px] leading-6 text-rh-ink/75">
                  <span className="font-semibold text-rh-ink">{marked.answer === marked.choice ? 'Right. ' : 'Not quite. '}</span>
                  {marked.why}
                </p>
                <button ref={next} type="button" onClick={go} className={cn(pillInk, 'mt-5 h-14 w-full scroll-mb-6 text-[15px]')}>
                  {at + 1 === items.length ? 'See how you did' : 'Next question'} <ArrowRight className="h-4 w-4" />
                </button>
              </motion.div>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
