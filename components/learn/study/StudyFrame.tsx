'use client'

import Link from 'next/link'
import { X } from '@/components/icons'

/** A full-screen study page: close on the left, one thing in the middle, nothing else. */
export function StudyFrame({ back, title, children, action, scroll = false }: { back: string; title: string; children: React.ReactNode; action?: React.ReactNode; scroll?: boolean }) {
  return (
    <main className="flex h-dvh flex-col overflow-x-clip bg-learn-page">
      <header className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))] sm:px-5">
        <Link href={back} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-rh-ink/70 transition hover:bg-rh-ink/[0.06] active:scale-90">
          <X className="h-5 w-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold text-rh-ink">{title}</h1>
        {action ?? <span className="w-11 shrink-0" aria-hidden />}
      </header>
      <div className={scroll ? 'min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(2rem+env(safe-area-inset-bottom))] pt-3' : 'flex min-h-0 flex-1 flex-col justify-center px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2'}>{children}</div>
    </main>
  )
}
