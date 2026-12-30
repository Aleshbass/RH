'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

/**
 * The Billing pages: invoices, HMO claims, packages and vouchers, and staff pay with expenses.
 * Same pill tabs as the patient record's, as links so each page has its own address.
 */
const CLINIC_TABS = [
  { href: '/dashboard/clinic/billing', label: 'Invoices' },
  { href: '/dashboard/clinic/billing/hmo', label: 'HMO claims' },
  { href: '/dashboard/clinic/billing/packages', label: 'Packages & vouchers' },
  { href: '/dashboard/clinic/billing/referrals', label: 'Referral routes' },
  { href: '/dashboard/clinic/billing/money', label: 'Staff pay & expenses' },
] as const

/** An independent physio's billing (the clinic tools for their own patients). */
const PHYSIO_TABS = [
  { href: '/dashboard/physiotherapist/billing', label: 'Invoices' },
  { href: '/dashboard/physiotherapist/billing/hmo', label: 'HMO claims' },
  { href: '/dashboard/physiotherapist/billing/packages', label: 'Packages & vouchers' },
  { href: '/dashboard/physiotherapist/billing/referrals', label: 'Referral routes' },
] as const

function PillLinks({ tabs, className }: { tabs: readonly { href: string; label: string }[]; className?: string }) {
  const pathname = usePathname() ?? ''
  const root = tabs[0].href
  return (
    <div className={cn('-mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden', className)}>
      <nav className="inline-flex items-center gap-1 rounded-2xl bg-pt-sunken p-1" aria-label="Billing">
        {tabs.map((tab) => {
          const active = tab.href === root ? pathname === tab.href : pathname.startsWith(tab.href)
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

export function BillingTabs({ className }: { className?: string }) {
  return <PillLinks tabs={CLINIC_TABS} className={className} />
}

export function PhysioBillingTabs({ className }: { className?: string }) {
  return <PillLinks tabs={PHYSIO_TABS} className={className} />
}
