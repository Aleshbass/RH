'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { useClinicAccess, type ClinicArea } from '@/components/clinic/ClinicAccessContext'

/**
 * "About my clinic" (Mary, 8 Dec 2026: like the physio's About me): forms and letters, recall and
 * reviews, and reports, as tabs across the three pages. Same pill tabs as Billing.
 */
export const ABOUT_CLINIC_PAGES: { href: string; label: string; area: ClinicArea; blurb: string }[] = [
  {
    href: '/dashboard/clinic/forms',
    label: 'Forms & letters',
    area: 'patients',
    blurb: 'Intake and consent forms patients fill in and sign, and letters (sick notes, referral letters) from your templates.',
  },
  { href: '/dashboard/clinic/recall', label: 'Recall & reviews', area: 'patients', blurb: 'Bring patients back for a check-up, and ask happy patients for a review.' },
  { href: '/dashboard/clinic/analytics', label: 'Reports', area: 'reports', blurb: 'How the clinic is doing: visits, money, patients and each clinician.' },
  { href: '/dashboard/clinic/activity', label: 'Activity', area: 'settings', blurb: 'Who changed or opened what in the clinic’s records, and when.' },
]

export function AboutClinicTabs({ className }: { className?: string }) {
  const pathname = usePathname() ?? ''
  const { canUse } = useClinicAccess()
  const tabs = ABOUT_CLINIC_PAGES.filter((t) => canUse(t.area))
  if (tabs.length < 2) return null
  return (
    <div className={cn('-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden', className)}>
      <nav className="inline-flex items-center gap-1 rounded-2xl bg-pt-sunken p-1" aria-label="About my clinic">
        {tabs.map((tab) => {
          const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-medium transition',
                active ? 'bg-pt-surface text-pt-ink shadow-pt dark:shadow-none' : 'text-pt-muted hover:text-pt-ink'
              )}
            >
              {tab.label}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
