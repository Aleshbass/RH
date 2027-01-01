'use client'

/**
 * A deck of flashcards you can feel: tap and the card turns over in 3D, drag and it tilts, tints and
 * says which way it's going, let go and it flies off while the next one steps up. Missed cards come
 * back once at the end. Used by the full-screen page, the lesson tabs and a learner's own sets.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useAction } from 'convex/react'
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion, useTransform } from 'framer-motion'
import { toast } from 'sonner'
import { Check, Flame, Loader2, Pause, RotateCcw, Volume2 } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import type { Mastery } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { playVoice, stopVoice, tick } from './play'
import { readCardRef, type ReadFrom } from './studyApi'

export type PlayCard = { id: string; front: string; back: string; scenario?: string | null; tag?: string | null; mastery: Mastery }
type Seen = 'knew' | 'missed'

export function FlipDeck<C extends PlayCard>({
  cards,
  badge,
  below,
  voice,
  onMark,
  onFinish,
  keys = true,
}: {
  /** Fixed for the sitting: marking a card must not reshuffle the rest */
  cards: C[]
  badge?: ReactNode
  /** Under the answer: a link back to the lesson, say */
  below?: (card: C) => ReactNode
  /** Which card to read out (left out: no speaker button) */
  voice?: (card: C) => ReadFrom
  onMark: (card: C, knew: boolean) => Promise<{ mastery: Mastery }>
  onFinish: (results: Map<string, Mastery>) => void
  /** Space and arrow keys (off when the deck is one part of a page) */
  keys?: boolean
}) {
  const [queue, setQueue] = useState<C[]>(cards)
  const [at, setAt] = useState(0)
  const [turned, setTurned] = useState(false)
  const [seen, setSeen] = useState<Seen[]>([])
  const [run, setRun] = useState(0)
  const missed = useRef(new Set<string>())
  const results = useRef(new Map<string, Mastery>())
  const moving = useRef(false)
  const dragged = useRef(false)
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  const tilt = useTransform(x, [-260, 260], [-9, 9])
  const knew = useTransform(x, [24, 120], [0, 1])
  const learning = useTransform(x, [-120, -24], [1, 0])
  const step = useTransform(x, [-260, 0, 260], [1, 0, 1])
  const nextScale = useTransform(step, [0, 1], [0.94, 1])
  const nextY = useTransform(step, [0, 1], [14, 0])
  const card = queue[at]
  const finish = useRef(onFinish)
  finish.current = onFinish
  const findVoice = useAction(readCardRef)
  const [reading, setReading] = useState<{ side: 'front' | 'back'; on: boolean } | null>(null)
  const quiet = useCallback(() => {
    stopVoice()
    setReading(null)
  }, [])
  useEffect(() => stopVoice, [])

  const answer = useCallback(
    async (right: boolean) => {
      if (!card || moving.current) return
      moving.current = true
      quiet()
      tick(right ? 'good' : 'miss')
      const again = missed.current.has(card.id)
      const back = !right && !again
      if (back) {
        missed.current.add(card.id)
        setQueue((q) => [...q, card])
      }
      if (!again) {
        // A second look in the same sitting is practice only
        results.current.set(card.id, right ? (card.mastery === 'new' ? 'familiar' : card.mastery) : 'learning')
        onMark(card, right)
          .then((r) => results.current.set(card.id, r.mastery))
          .catch((err) => toast.error(errorMessage(err, 'That answer didn’t save. Check your connection.')))
      }
      setRun((n) => (right ? n + 1 : 0))
      if (!reduce) await animate(x, right ? 560 : -560, { duration: 0.26, ease: [0.4, 0, 0.9, 0.6] })
      setSeen((s) => [...s, right ? 'knew' : 'missed'])
      setTurned(false)
      setAt((n) => n + 1)
      x.set(0)
      moving.current = false
      if (at + 1 >= queue.length + (back ? 1 : 0)) finish.current(results.current)
    },
    [at, card, onMark, queue.length, quiet, reduce, x]
  )
  const turn = useCallback(() => {
    tick()
    quiet()
    setTurned((t) => !t)
  }, [quiet])

  useEffect(() => {
    if (!keys) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('a, button, input, textarea')) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        turn()
      } else if (turned && e.key === 'ArrowRight') void answer(true)
      else if (turned && e.key === 'ArrowLeft') void answer(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [answer, keys, turn, turned])

  if (!card) return null
  const second = missed.current.has(card.id)
  const face = 'absolute inset-0 flex flex-col rounded-[2rem] p-6 shadow-lift [backface-visibility:hidden] [-webkit-backface-visibility:hidden] sm:p-8'
  const extra = below?.(card)
  const readOut = (side: 'front' | 'back') => {
    if (reading?.side === side) return quiet()
    const mine = { side, on: false }
    setReading(mine)
    playVoice(
      () => findVoice({ from: voice!(card), side }).then((r) => r.url),
      () => setReading((r) => (r === mine ? { ...mine, on: true } : r))
    )
      .catch((err) => toast.error(errorMessage(err, 'The voice didn’t come through. Try again.')))
      .finally(() => setReading((r) => (r?.side === side ? null : r)))
  }
  const read = (side: 'front' | 'back') => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        readOut(side)
      }}
      aria-label={reading?.side === side ? 'Stop reading' : 'Read it out'}
      className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full opacity-60 transition hover:opacity-100 active:scale-90"
    >
      {reading?.side !== side ? <Volume2 className="h-4 w-4" /> : reading.on ? <Pause className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
    </button>
  )

  return (
    <div className="mx-auto flex h-full w-full max-w-xl flex-col">
      <div className="flex shrink-0 items-center gap-3">
        <div className="flex h-2 flex-1 gap-[3px]" role="progressbar" aria-label="Cards done" aria-valuemin={0} aria-valuemax={queue.length} aria-valuenow={at}>
          {queue.map((_, i) => (
            <span key={i} className="relative flex-1 overflow-hidden rounded-full bg-rh-ink/10">
              {seen[i] && (
                <motion.span
                  initial={reduce ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                  className={cn('absolute inset-0 origin-left rounded-full', seen[i] === 'knew' ? 'bg-rh-lime' : 'bg-amber-400')}
                />
              )}
            </span>
          ))}
        </div>
        <span className="shrink-0 text-sm font-semibold tabular-nums text-rh-ink/60" aria-live="polite">
          {at + 1}/{queue.length}
        </span>
      </div>

      <div className="relative mt-4 min-h-0 flex-1">
        <AnimatePresence>
          {run >= 3 && (
            <motion.p
              key={run}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.7 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              transition={{ type: 'spring', stiffness: 500, damping: 18 }}
              className="pointer-events-none absolute -top-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-3.5 py-1.5 text-sm font-semibold text-white shadow-lift"
            >
              <Flame className="h-3.5 w-3.5 text-amber-400" /> {run} in a row
            </motion.p>
          )}
        </AnimatePresence>

        {/* The next cards, waiting underneath */}
        {queue[at + 2] && <div aria-hidden className="absolute inset-0 origin-bottom translate-y-7 scale-[0.88] rounded-[2rem] bg-[#fbe7b2]" />}
        {queue[at + 1] && <motion.div aria-hidden style={reduce ? { y: 14, scale: 0.94, originY: 1 } : { scale: nextScale, y: nextY, originY: 1 }} className="absolute inset-0 rounded-[2rem] bg-[#cfe6fa]" />}

        <motion.div
          key={at}
          style={{ x, rotate: reduce ? 0 : tilt, perspective: 1600 }}
          drag={turned ? 'x' : false}
          dragSnapToOrigin
          dragElastic={0.9}
          dragConstraints={{ left: 0, right: 0 }}
          onDragStart={() => {
            dragged.current = true
          }}
          onDragEnd={(_, info) => {
            window.setTimeout(() => (dragged.current = false), 60)
            if (Math.abs(info.offset.x) > 100 || Math.abs(info.velocity.x) > 650) void answer(info.offset.x > 0)
          }}
          className="absolute inset-0 z-10 touch-pan-y"
        >
          <motion.div
            role="button"
            tabIndex={0}
            aria-label={turned ? `Answer: ${card.back}. Turn back` : `${card.scenario ?? ''} ${card.front}. Turn over`}
            onClick={() => !dragged.current && turn()}
            initial={false}
            animate={{ rotateY: turned ? 180 : 0 }}
            transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 210, damping: 24 }}
            className="absolute inset-0 cursor-pointer select-none rounded-[2rem] outline-none [transform-style:preserve-3d] focus-visible:ring-2 focus-visible:ring-rh-ink"
          >
            <div className={cn(face, 'learn-raise bg-white text-rh-ink', turned && 'pointer-events-none')} aria-hidden={turned}>
              <div className="flex shrink-0 items-start justify-between gap-3">
                <span className="rounded-full bg-rh-ink/[0.06] px-3 py-1.5 text-xs font-semibold text-rh-ink/65">{second ? 'One more look' : card.scenario ? 'Case' : (card.tag ?? 'Question')}</span>
                {voice && read('front')}
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-3">
                <div className="my-auto">
                  {card.scenario && <p className="mb-4 text-base leading-6 text-rh-ink/65">{card.scenario}</p>}
                  <p className={cn('text-[27px] leading-9 tracking-tight sm:text-[34px] sm:leading-[2.75rem]', displayFont)}>{card.front}</p>
                </div>
              </div>
              <p className="flex shrink-0 items-center justify-between gap-3 text-xs text-rh-ink/45">
                <span>Tap to turn over</span>
                {badge}
              </p>
            </div>
            <div className={cn(face, 'bg-[#cff5cc] text-[rgb(11_19_18)] [transform:rotateY(180deg)]', !turned && 'pointer-events-none')} aria-hidden={!turned}>
              <div className="flex shrink-0 items-start justify-between gap-3">
                <p className="line-clamp-2 text-sm leading-5 opacity-60">{card.front}</p>
                {voice && read('back')}
              </div>
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-3">
                <p className="my-auto whitespace-pre-line text-[22px] font-medium leading-8 sm:text-[26px] sm:leading-10">{card.back}</p>
              </div>
              <div className="flex min-h-9 shrink-0 items-center text-xs" onClick={(e) => extra && e.stopPropagation()}>
                {extra ?? <span className="opacity-55">Swipe right if you knew it, left if not</span>}
              </div>
            </div>
          </motion.div>
          <motion.span style={{ opacity: knew }} aria-hidden className="pointer-events-none absolute left-5 top-5 z-10 -rotate-6 rounded-2xl learn-fixed-dark bg-[rgb(11_19_18)] px-4 py-2 text-lg font-bold text-[#00cd0f]">
            Knew it
          </motion.span>
          <motion.span style={{ opacity: learning }} aria-hidden className="pointer-events-none absolute right-5 top-5 z-10 rotate-6 rounded-2xl learn-fixed-dark bg-[rgb(11_19_18)] px-4 py-2 text-lg font-bold text-amber-300">
            Still learning
          </motion.span>
        </motion.div>
      </div>

      <div className={cn('relative shrink-0', queue[at + 2] ? 'mt-12' : queue[at + 1] ? 'mt-8' : 'mt-5')}>
        {turned ? (
          <motion.div initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }} className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => void answer(false)} className="flex h-14 items-center justify-center gap-2 rounded-full bg-[#fbe7b2] text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
              <RotateCcw className="h-4 w-4" /> Still learning
            </button>
            <button type="button" onClick={() => void answer(true)} className="flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
              <Check className="h-4 w-4" /> Knew it
            </button>
          </motion.div>
        ) : (
          <button type="button" onClick={turn} className="flex h-14 w-full items-center justify-center rounded-full bg-rh-ink text-[15px] font-semibold text-white transition active:scale-[0.98]">
            Show the answer
          </button>
        )}
      </div>
    </div>
  )
}
