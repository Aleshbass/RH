'use client'

import { cn } from '@/lib/utils'

export type TimeChip = { key: string | number; label: string; active: boolean; onClick: () => void }

/**
 * Start times as tappable chips: the look of the patient and clinician slot pickers, shared so the
 * clinic's booking form shows exactly the same chips.
 */
export function TimeChipGrid({ chips, className }: { chips: TimeChip[]; className?: string }) {
  return (
    <div className={cn('grid grid-cols-3 gap-2 sm:grid-cols-4', className)}>
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          onClick={chip.onClick}
          aria-pressed={chip.active}
          className={cn(
            'h-11 rounded-xl border text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-accent/50',
            chip.active
              ? 'border-transparent bg-pt-primary text-pt-on-primary'
              : 'border-pt-line-strong bg-pt-surface text-pt-ink hover:bg-pt-hover'
          )}
        >
          {chip.label}
        </button>
      ))}
    </div>
  )
}
