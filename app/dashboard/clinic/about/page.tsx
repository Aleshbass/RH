'use client'

import Link from 'next/link'
import { ArrowRight } from '@/components/icons'
import { PageShell } from '@/components/clinic/ui'
import { useClinicAccess } from '@/components/clinic/ClinicAccessContext'
import { ABOUT_CLINIC_PAGES } from '@/components/clinic/AboutClinicTabs'

/** About my clinic (Mary, 8 Dec 2026): forms and letters, recall and reviews, and reports in one place. */
export default function AboutMyClinicPage() {
  const { canUse } = useClinicAccess()
  const pages = ABOUT_CLINIC_PAGES.filter((p) => canUse(p.area))
  return (
    <PageShell title="About my clinic" description="Your forms and letters, bringing patients back, and how the clinic is doing.">
      {pages.length === 0 ? (
        <p className="text-sm text-pt-muted">Your role doesn’t include these pages. Ask the clinic owner for access.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {pages.map((p) => (
            <Link key={p.href} href={p.href} className="group rounded-3xl border border-pt-line bg-pt-surface p-5 shadow-pt transition hover:border-pt-line-strong dark:shadow-none">
              <p className="flex items-center justify-between font-semibold text-pt-ink">
                {p.label} <ArrowRight className="h-4 w-4 text-pt-muted transition group-hover:translate-x-0.5" />
              </p>
              <p className="mt-1 text-sm text-pt-muted">{p.blurb}</p>
            </Link>
          ))}
        </div>
      )}
    </PageShell>
  )
}
