'use client'

import { useEffect, useState } from 'react'
import { animate, motion, useReducedMotion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'

/** A ring that fills while the number counts up. */
export function StudyRing({ pct, size = 160, stroke = 12, label, onDark = false, className }: { pct: number; size?: number; stroke?: number; label?: string; onDark?: boolean; className?: string }) {
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(reduce ? pct : 0)
  useEffect(() => {
    if (reduce) {
      setShown(pct)
      return
    }
    const run = animate(0, pct, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: (n) => setShown(Math.round(n)) })
    return () => run.stop()
  }, [pct, reduce])
  const r = (size - stroke) / 2
  return (
    <span className={cn('relative inline-flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size }} role="img" aria-label={label ?? `${pct}%`}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={onDark ? 'stroke-white/10' : 'stroke-rh-ink/10'} />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          stroke="#00cd0f"
          initial={reduce ? false : { pathLength: 0 }}
          animate={{ pathLength: Math.max(0.001, pct / 100), opacity: pct > 0 ? 1 : 0 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span className={cn('absolute tabular-nums tracking-tight', displayFont, onDark ? 'text-white' : 'text-rh-ink')} style={{ fontSize: size * 0.26 }} aria-hidden>
        {label ?? `${shown}%`}
      </span>
    </span>
  )
}
