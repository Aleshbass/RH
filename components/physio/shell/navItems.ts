import {
  CalendarDays,
  Dumbbell,
  Home,
  MessageCircle,
  MessageSquare,
  Settings,
  Stethoscope,
  UserRound,
  Users,
  Wallet,
  type IconComponent,
} from '@/components/icons'

export const PHYSIO_HOME = '/dashboard/physiotherapist'

export type PhysioNavItem = {
  title: string
  href: string
  icon: IconComponent
  /** One plain sentence on what's there, shown in the phone menu. */
  hint: string
  /** Other pages that belong to this section (it stays highlighted on them). */
  also?: string[]
  /** A "New" tag for 72 hours from this time (lib/newFeature.ts) */
  newSince?: string
  /** Only for Rehabify Care clinicians (careClinician.amCareClinician) */
  careClinicianOnly?: boolean
}

export type PhysioNavGroup = { label?: string; items: PhysioNavItem[] }

const path = (p: string) => (p ? `${PHYSIO_HOME}/${p}` : PHYSIO_HOME)

export const NAV = {
  today: { title: 'Today', href: path(''), icon: Home, hint: 'Your sessions, check-ins and what needs you' },
  schedule: {
    title: 'Schedule',
    href: path('calendar'),
    icon: CalendarDays,
    hint: 'Calendar, booking requests and video sessions',
    also: [path('appointments'), path('video-calls')],
  },
  patients: { title: 'Patients', href: path('patients'), icon: Users, hint: 'Everyone in your care and their records' },
  messages: { title: 'Messages', href: path('messages'), icon: MessageSquare, hint: 'Chat with your patients' },
  community: {
    title: 'Community',
    href: path('community'),
    icon: MessageCircle,
    hint: 'Case of the Week, questions and CPD with other physios',
  },
  careCases: {
    title: 'Care cases',
    href: path('care-cases'),
    icon: Stethoscope,
    hint: 'Rehabify Care: HMO members who need a physiotherapist',
    newSince: '2026-12-18T15:00:00Z',
    careClinicianOnly: true,
  },
  library: {
    title: 'Library',
    href: path('exercise-library'),
    icon: Dumbbell,
    hint: '3D exercises to preview and send',
  },
  me: {
    title: 'About me',
    href: path('me'),
    icon: UserRound,
    hint: 'Your outcomes, reward points and CPD',
  },
  money: {
    title: 'Money',
    href: path('billing'),
    icon: Wallet,
    hint: 'Invoices, payments and what you’ve earned',
    also: [path('insights')],
  },
  settings: {
    title: 'Settings',
    href: path('settings/profile'),
    icon: Settings,
    hint: 'Profile, availability, services and payouts',
    also: [path('settings'), path('marketplace')],
  },
} satisfies Record<string, PhysioNavItem>

/** Sidebar order: the day's work, the practice, learning and standing, then settings. */
export const PHYSIO_NAV: PhysioNavGroup[] = [
  { items: [NAV.today, NAV.schedule, NAV.patients, NAV.messages] },
  { label: 'Practice', items: [NAV.careCases, NAV.library, NAV.money] },
  { label: 'Learn', items: [NAV.community, NAV.me] },
  { items: [NAV.settings] },
]

/** While an application is under review only these are open. */
export const LIMITED_NAV: PhysioNavGroup[] = [{ items: [NAV.today, NAV.settings] }]

/** Bottom bar on phones and tablets; Messages is in the top bar, everything else under "More". */
export const MOBILE_TABS: PhysioNavItem[] = [NAV.today, NAV.schedule, NAV.patients, NAV.community]

function under(pathname: string, href: string) {
  if (href === PHYSIO_HOME) return pathname === href
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function isActiveItem(pathname: string, item: PhysioNavItem) {
  return under(pathname, item.href) || (item.also ?? []).some((href) => under(pathname, href))
}

/**
 * Sections made of several pages get a row of tabs at the top, so the menu stays short while
 * every page is one tap away.
 */
export const SECTION_TABS: { section: PhysioNavItem; tabs: { title: string; href: string }[] }[] = [
  {
    section: NAV.schedule,
    tabs: [
      { title: 'Calendar', href: path('calendar') },
      { title: 'Requests & list', href: path('appointments') },
      { title: 'Video sessions', href: path('video-calls') },
    ],
  },
  {
    section: NAV.money,
    tabs: [
      { title: 'Invoices', href: path('billing') },
      { title: 'Earnings', href: path('insights') },
    ],
  },
]

export function sectionTabsFor(pathname: string) {
  return SECTION_TABS.find((s) => s.tabs.some((tab) => under(pathname, tab.href))) ?? null
}

export function isActiveTab(pathname: string, href: string) {
  return under(pathname, href)
}
