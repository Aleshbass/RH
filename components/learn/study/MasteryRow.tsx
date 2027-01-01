import { MASTERY, type Mastery } from '@/lib/learn/study'
import { cn } from '@/lib/utils'

export const DOT: Record<Mastery, string> = { new: 'bg-rh-ink/20', learning: 'bg-amber-400', familiar: 'bg-sky-400', mastered: 'bg-rh-lime' }

/** The four counts on one line, with a bar above them. Fits a small phone without wrapping. */
export function MasteryRow({ counts, className }: { counts: Record<Mastery, number>; className?: string }) {
  const total = MASTERY.reduce((s, m) => s + counts[m.id], 0)
  if (total === 0) return null
  return (
    <div className={className}>
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {MASTERY.map((m) => counts[m.id] > 0 && <span key={m.id} className={cn('min-w-1', DOT[m.id])} style={{ flexGrow: counts[m.id], flexBasis: 0 }} />)}
      </div>
      <dl className="mt-2.5 grid grid-cols-4 gap-1 text-[11px] text-rh-ink/55">
        {MASTERY.map((m) => (
          <div key={m.id} className="min-w-0">
            <dd className="text-base font-semibold leading-5 tabular-nums text-rh-ink">{counts[m.id]}</dd>
            <dt className="flex items-center gap-1 whitespace-nowrap">
              <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT[m.id])} aria-hidden /> {m.label}
            </dt>
          </div>
        ))}
      </dl>
    </div>
  )
}
