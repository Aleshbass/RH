import type { ComponentType } from 'react'
import Link from 'next/link'
import { ArrowRight } from '@/components/icons'
import { cn } from '@/lib/utils'

/** One thing to open: an icon, what it is, and why. */
export function LinkRow({ href, onClick, icon: Icon, title, sub, className }: { href?: string; onClick?: () => void; icon: ComponentType<{ className?: string }>; title: string; sub: string; className?: string }) {
  const box = cn('flex min-h-16 w-full items-center gap-3 rounded-3xl learn-raise bg-white p-3 pr-5 text-left shadow-soft transition active:scale-[0.99]', className)
  const inside = (
    <>
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-cream text-rh-ink">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base font-semibold leading-6 text-rh-ink">{title}</span>
        <span className="block text-sm leading-5 text-rh-ink/55">{sub}</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-rh-ink/40" />
    </>
  )
  return href ? (
    <Link href={href} className={box}>
      {inside}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={box}>
      {inside}
    </button>
  )
}
