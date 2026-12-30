import { cn } from '@/lib/utils'

/** One segment a session, completed ones filled (a plain bar past 24 sessions). */
export function SessionBar({ used, total, className }: { used: number; total: number; className?: string }) {
  if (total > 24) {
    return (
      <div className={cn('h-2 overflow-hidden rounded-full bg-pt-line', className)} aria-hidden>
        <div className="h-full rounded-full bg-pt-green-fg" style={{ width: `${Math.min(100, (used / total) * 100)}%` }} />
      </div>
    )
  }
  return (
    <div className={cn('flex gap-1', className)} aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('h-2 flex-1 rounded-full', i < used ? 'bg-pt-green-fg' : 'bg-pt-line')} />
      ))}
    </div>
  )
}
