'use client'

/** Gama's board: handwriting that writes itself, in coloured groups, and questions to tap. */

import { useEffect, useMemo, useRef } from 'react'
import localFont from 'next/font/local'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, X } from '@/components/icons'
import { cn } from '@/lib/utils'
import { tick } from '../study/play'
import type { BoardItem } from './useTalk'

// Caveat (SIL Open Font License, public/fonts/caveat/OFL.txt). Loaded only when a call opens.
const hand = localFont({ src: '../../../public/fonts/caveat/Caveat-Variable.woff2', weight: '400 700', display: 'swap', preload: false })

const LETTER = 0.022
/** Point colours by group: dark enough on paper, light enough on the dark board */
const INKS = ['text-[#1d5fb8] dark-ink-blue', 'text-[#087a2c] dark-ink-green', 'text-[#7a3fc0] dark-ink-lilac', 'text-[#b4481a] dark-ink-peach']

/** One line, written letter by letter from `from` seconds. */
function Ink({ text, from }: { text: string; from: number }) {
  const reduce = useReducedMotion()
  if (reduce) return <>{text}</>
  let n = 0
  return (
    <span>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.split(' ').map((word, w) => (
          // Words stay whole when the line wraps
          <span key={w} className="inline-block whitespace-pre">
            {[...word].map((c, i) => (
              <span key={i} className="learn-ink" style={{ animationDelay: `${(from + n++ * LETTER).toFixed(3)}s` }}>
                {c}
              </span>
            ))}
            {' '}
          </span>
        ))}
      </span>
    </span>
  )
}

function Underline({ from }: { from: number }) {
  const reduce = useReducedMotion()
  return (
    <svg viewBox="0 0 300 12" preserveAspectRatio="none" aria-hidden className="-mt-1 block h-2.5 w-full overflow-visible">
      <motion.path d="M2 7 C 70 2, 150 9, 298 4" fill="none" stroke="#00cd0f" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" initial={reduce ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: from, duration: 0.4 }} />
    </svg>
  )
}

function Notes({ item, tone }: { item: Extract<BoardItem, { kind: 'notes' }>; tone: number }) {
  const starts = useMemo(() => {
    let t = item.heading.length * LETTER + 0.3
    return item.points.map((p) => {
      const from = t
      t += p.length * LETTER + 0.15
      return from
    })
  }, [item])
  return (
    <div>
      <div className="inline-block max-w-full">
        <p role="heading" aria-level={3} className="text-[32px] font-bold leading-[1.15] text-rh-ink sm:text-[38px]">
          <Ink text={item.heading} from={0} />
        </p>
        <Underline from={item.heading.length * LETTER} />
      </div>
      <ul className={cn('mt-3 space-y-1.5 text-[24px] font-medium leading-[1.25] sm:text-[28px]', INKS[tone % INKS.length])}>
        {item.points.map((p, i) => (
          <li key={i} className="flex gap-3">
            <span aria-hidden className="learn-ink mt-[0.5em] h-1.5 w-1.5 shrink-0 rounded-full bg-current" style={{ animationDelay: `${starts[i]}s` }} />
            <span className="min-w-0">
              <Ink text={p} from={starts[i]} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Choice({ item, onPick }: { item: Extract<BoardItem, { kind: 'choice' }>; onPick: (at: number) => void }) {
  const done = item.picked !== null
  return (
    <div>
      <p role="heading" aria-level={3} className="text-[28px] font-bold leading-[1.2] text-rh-ink sm:text-[34px]">
        <Ink text={item.question} from={0} />
      </p>
      <div className="mt-3 grid gap-2">
        {item.options.map((o, i) => {
          const right = done && i === item.answer
          const wrong = done && i === item.picked && !right
          return (
            <motion.button
              key={i}
              type="button"
              disabled={done}
              onClick={() => {
                tick(i === item.answer ? 'good' : 'miss')
                onPick(i)
              }}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.25 + i * 0.07 }}
              className={cn(
                'flex min-h-12 items-center justify-between gap-3 rounded-2xl px-4 py-2 text-left font-sans text-[16px] font-semibold leading-5 transition active:scale-[0.98]',
                right ? 'bg-[#00cd0f] text-[rgb(11_19_18)]' : wrong ? 'bg-[#fbd9c6] text-[rgb(11_19_18)]' : 'bg-rh-ink/[0.06] text-rh-ink',
                done && !right && !wrong && 'opacity-50'
              )}
            >
              {o}
              {right && <Check className="h-4 w-4 shrink-0" />}
              {wrong && <X className="h-4 w-4 shrink-0" />}
            </motion.button>
          )
        })}
      </div>
    </div>
  )
}

export function Board({ items, onPick, className }: { items: BoardItem[]; onPick: (id: number, at: number) => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const last = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  useEffect(() => {
    // The newest writing comes to the top of the board; what came before is a scroll away
    const el = box.current
    const to = last.current
    if (el && to) el.scrollTo({ top: to.offsetTop - 20, behavior: reduce ? 'auto' : 'smooth' })
  }, [items.length, reduce])
  return (
    <div ref={box} aria-live="polite" className={cn(hand.className, 'learn-board scrollbar-hide relative overflow-y-auto rounded-[1.75rem] bg-white px-5 py-5 sm:px-8', className)}>
      <div className="space-y-8">
        {items.map((item, i) => (
          <div key={item.id} ref={i === items.length - 1 ? last : undefined}>
            {item.kind === 'notes' ? <Notes item={item} tone={i} /> : <Choice item={item} onPick={(at) => onPick(item.id, at)} />}
          </div>
        ))}
      </div>
      {/* Room for the newest item to reach the top */}
      {items.length > 1 && <div aria-hidden className="h-[45%]" />}
    </div>
  )
}
