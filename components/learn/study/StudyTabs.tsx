'use client'

import { useEffect, useRef, type ComponentType } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Loader2 } from '@/components/icons'
import { cn } from '@/lib/utils'
import { PASTEL, tick, type Pastel } from './play'

export type StudyTab<T extends string> = { id: T; label: string; icon: ComponentType<{ className?: string }>; tone: Pastel; busy?: boolean }

/** One row you swipe along: every way to study the same thing. */
export function StudyTabs<T extends string>({ tabs, value, onChange, label, className }: { tabs: StudyTab<T>[]; value: T; onChange: (tab: T) => void; label: string; className?: string }) {
  const reduce = useReducedMotion()
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-selected=true]')
    if (row.current && on) row.current.scrollTo({ left: on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' })
  }, [value, reduce])
  return (
    <div
      ref={row}
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!step) return
        const next = tabs[(tabs.findIndex((t) => t.id === value) + step + tabs.length) % tabs.length]
        onChange(next.id)
        row.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus()
      }}
      className={cn('relative flex gap-1.5 overflow-x-auto [scrollbar-width:none]', className)}
    >
      {tabs.map(({ id, label: name, icon: Icon, tone, busy }) => {
        const on = id === value
        return (
          <button
            key={id}
            type="button"
            role="tab"
            data-tab={id}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              tick()
              onChange(id)
            }}
            className={cn('relative flex h-12 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-rh-lime', on ? 'text-[#ffffff]' : 'text-rh-ink/65 hover:text-rh-ink')}
          >
            {on && <motion.span layoutId={reduce ? undefined : `${label}-pill`} transition={{ type: 'spring', stiffness: 420, damping: 34 }} className="absolute inset-0 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] ring-1 ring-white/10" />}
            <motion.span animate={reduce ? undefined : { rotate: on ? [0, -10, 8, 0] : 0 }} transition={{ duration: 0.4 }} className={cn('relative flex h-9 w-9 items-center justify-center rounded-full', PASTEL[tone])}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
            </motion.span>
            <span className="relative">{name}</span>
          </button>
        )
      })}
    </div>
  )
}
