'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQuery } from 'convex/react';
import { makeFunctionReference } from 'convex/server';
import { cn } from '@/lib/utils';
import { NewTag } from '@/components/common/NewTag';
import { PRIVATE_PRACTICE_LIVE_AT } from '@/lib/physioSpaces';
import type { SetupStatus } from '@/components/physio/SetupChecklist';

const BASE = '/dashboard/physiotherapist/settings';
// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const setupStatusRef = makeFunctionReference<'query', Record<string, never>, SetupStatus | null>('physioSetup:getMySetupStatus');

/**
 * `network`: only for Rehabify network physios. `own`: not for clinic members. `clinic`: also shown
 * to clinic members, whose clinic vets, bills and pays them (everything else is hidden for them).
 */
type SettingsLink = { label: string; href: string; setupItem?: string; network?: boolean; own?: boolean; clinic?: boolean; newSince?: string };

/** Grouped like Apple's Settings: who you are, how you practise, then the account itself. */
const GROUPS: { label: string; items: SettingsLink[] }[] = [
    {
        label: 'You',
        items: [
            { label: 'Profile', href: `${BASE}/profile`, setupItem: 'profile', clinic: true },
            { label: 'Documents', href: `${BASE}/documents`, setupItem: 'documents' },
        ],
    },
    {
        label: 'Practice',
        items: [
            { label: 'How you work', href: `${BASE}/practice`, own: true, clinic: true, newSince: PRIVATE_PRACTICE_LIVE_AT },
            { label: 'Working hours', href: `${BASE}/availability`, setupItem: 'availability', clinic: true },
            // The clinic tools for their own patients (clinic members use their clinic's)
            { label: 'Forms & letters', href: `${BASE}/forms`, own: true },
            { label: 'Missed visits & waitlist', href: `${BASE}/missed-visits`, own: true },
            { label: 'Booking page', href: `${BASE}/booking-page`, own: true },
            { label: 'Services & coverage', href: `${BASE}/marketplace`, setupItem: 'coverage', network: true },
            // Every physio sees it for the handbook; the network terms on it are for network physios only
            { label: 'Terms & handbook', href: `${BASE}/network-terms`, setupItem: 'network_terms' },
            { label: 'Agreements', href: `${BASE}/agreements`, setupItem: 'agreement', own: true },
            { label: 'Payout schedule', href: `${BASE}/fee-schedule`, network: true },
            { label: 'Payouts', href: `${BASE}/payout`, setupItem: 'payout' },
            { label: 'Calendar sync', href: `${BASE}/calendar`, clinic: true },
            { label: 'Report an incident', href: `${BASE}/incidents`, clinic: true },
        ],
    },
    {
        label: 'Account',
        items: [
            // Free or Individual Pro (owner spec 17 Nov 2026); clinic members are covered by their clinic
            { label: 'Plan & billing', href: `${BASE}/plan`, own: true },
            { label: 'Notifications', href: `${BASE}/alerts`, clinic: true },
            { label: 'Account & privacy', href: `${BASE}/privacy`, clinic: true },
        ],
    },
];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
    const pathname = usePathname() ?? '';
    const setup = useQuery(setupStatusRef, {});
    // Independent physios don't see network pages; clinic members don't choose how they work
    const independent = setup?.practiceMode === 'independent';
    const clinicMember = Boolean(setup?.isClinicMember);
    const groups = GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((link) => (clinicMember ? link.clinic : !(link.network && independent))),
    }));
    const ALL_LINKS = groups.flatMap((group) => group.items);
    // Small dot beside settings that still block bookings
    const pending = new Set(
        (setup?.items ?? []).filter((item) => item.required && !item.done).map((item) => item.id)
    );
    const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

    const dot = (link: SettingsLink) =>
        link.setupItem && pending.has(link.setupItem) ? (
            <span className="h-2 w-2 shrink-0 rounded-full bg-rh-amber" aria-label="Needs attention" />
        ) : null;

    return (
        <div className="mx-auto w-full max-w-5xl">
            {/* Phones and tablets: one scrollable row */}
            <nav
                aria-label="Settings"
                className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-black/[0.06] px-4 pb-px [scrollbar-width:none] dark:border-white/[0.07] sm:-mx-6 sm:px-6 lg:hidden [&::-webkit-scrollbar]:hidden"
            >
                {ALL_LINKS.map((link) => (
                    <Link
                        key={link.href}
                        href={link.href}
                        aria-current={isActive(link.href) ? 'page' : undefined}
                        className={cn(
                            'flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm transition-colors',
                            isActive(link.href)
                                ? 'border-rh-lime font-semibold text-rh-ink dark:border-rh-lime dark:text-white'
                                : 'border-transparent text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                        )}
                    >
                        {link.label}
                        {dot(link)}
                    </Link>
                ))}
            </nav>

            <div className="lg:grid lg:grid-cols-[13rem_1fr] lg:gap-10">
                <nav aria-label="Settings" className="hidden lg:block">
                    <div className="sticky top-24 space-y-5 rounded-2xl border border-black/[0.04] bg-white p-3 shadow-soft dark:border-white/[0.06] dark:bg-rh-ink-2 dark:shadow-none">
                        <p className="px-3 pt-1 text-lg font-semibold tracking-tight text-rh-ink dark:text-white">Settings</p>
                        {groups.map((group) => (
                            <div key={group.label} className="space-y-0.5">
                                <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
                                    {group.label}
                                </p>
                                {group.items.map((link) => (
                                    <Link
                                        key={link.href}
                                        href={link.href}
                                        aria-current={isActive(link.href) ? 'page' : undefined}
                                        className={cn(
                                            'flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm transition-colors',
                                            isActive(link.href)
                                                ? 'bg-rh-honeydew font-semibold text-rh-ink dark:bg-white/[0.06] dark:text-rh-lime'
                                                : 'text-neutral-600 hover:bg-rh-canvas hover:text-rh-ink dark:text-neutral-400 dark:hover:bg-white/[0.04] dark:hover:text-white'
                                        )}
                                    >
                                        <span className="truncate">{link.label}</span>
                                        {clinicMember && <NewTag since={link.newSince} />}
                                        {dot(link)}
                                    </Link>
                                ))}
                            </div>
                        ))}
                    </div>
                </nav>

                <div className="min-w-0 max-w-3xl">{children}</div>
            </div>
        </div>
    );
}
