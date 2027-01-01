import { LAST_WEEK_TAGGED_AT } from '@/lib/newFeature'
import {
  Activity,
  Video,
  School,
  ArrowLeftRight,
  Award,
  BarChart3,
  Banknote,
  CreditCard,
  BellRing,
  BookOpen,
  Box,
  Briefcase,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  Code2,
  Dumbbell,
  Factory,
  FileSignature,
  Flag,
  Gauge,
  Globe,
  GraduationCap,
  HandHeart,
  Handshake,
  HeartPulse,
  Home,
  Inbox,
  Landmark,
  RotateCcw,
  Layers,
  LineChart,
  Mail,
  MapPinned,
  Megaphone,
  MessageCircle,
  Newspaper,
  ImageIcon,
  Percent,
  Quote,
  PlayCircle,
  ReceiptText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Store,
  Sun,
  Tags,
  UserCheck,
  UserRound,
  UserX,
  Users,
  WalletCards,
  type IconComponent, BadgeCheck, Crown, LayoutDashboard, ListChecks, Star, TrendingUp, UserCog } from '@/components/icons'

export const ADMIN_HOME = '/dashboard/admin'

/** Live counts shown next to nav items. Resolved in AdminSidebar. */
export type AdminBadgeKey = 'approvals' | 'partnerApplications' | 'openReports' | 'bankTransfers' | 'accessApplications' | 'agreements' | 'refunds' | 'inquiries' | 'careQueue' | 'safety'

export type AdminNavItem = {
  title: string
  href: string
  icon: IconComponent
  badgeKey?: AdminBadgeKey
  /** Extra words the command palette matches on. */
  keywords?: string[]
  /** Hidden from blog writers and Learn instructors even when they see the rest of the section. */
  adminOnly?: boolean
  /** Courses and certificates: never for Learn super admins (owner 2026-11-17) */
  courseAdmin?: boolean
  /** Every admin has it, whatever pages are ticked for them (My page) */
  everyAdmin?: boolean
  /** Only admins with access to everything (Admin access) */
  fullOnly?: boolean
  /** When it went live (ISO, UTC): shows a "New" tag for 72 hours (lib/newFeature.ts) */
  newSince?: string
}

export type AdminNavSection = {
  id: string
  label: string
  icon: IconComponent
  items: AdminNavItem[]
  /** Only shown in development or when NEXT_PUBLIC_ADMIN_DEV_TOOLS=true. */
  devOnly?: boolean
  /** Other roles that see this section besides admins (e.g. blog writers see only the blog). */
  alsoFor?: ConsoleRole[]
}

/**
 * Who is using the console: administrators, blog writers (role blog_editor), Learn instructors
 * (role learn_instructor) or Learn super admins (a learnAdmins row, any role; Mary 2026-11-14).
 * Everyone but admins only ever sees their own area.
 */
export type ConsoleRole = 'admin' | 'blog_editor' | 'learn_instructor' | 'learn_admin'
export type LimitedRole = Exclude<ConsoleRole, 'admin'>

export const BLOG_HOME = '/dashboard/admin/blog'
export const LEARN_COURSES_HOME = '/dashboard/admin/learn/courses'

export const LEARN_SIMULATIONS_HOME = '/dashboard/admin/learn/simulations'
export const LEARN_GROUPS_HOME = '/dashboard/admin/learn/groups'
export const LEARN_LEADERBOARD_HOME = '/dashboard/admin/learn/leaderboard'
export const LEARN_MARKING_HOME = '/dashboard/admin/learn/marking'
export const LEARN_SCHOOLS_HOME = '/dashboard/admin/learn/schools'
export const LEARN_COMMUNITY_REVIEW_HOME = '/dashboard/admin/learn/community'
export const LEARN_HOME = '/dashboard/admin/learn'

/** Learn admin powers in shared pages: admins and Learn super admins (simulations, groups, leaderboard). */
export const hasLearnAdmin = (role: ConsoleRole | null | undefined) => role === 'admin' || role === 'learn_admin'

/** Where each limited role starts, which (with `also`) is the only part of the console it may open. */
const ROLE_AREAS: Record<LimitedRole, { home: string; label: string; also?: string[] }> = {
  blog_editor: { home: BLOG_HOME, label: 'Blog' },
  // Learn instructors also sign off simulation cases (physio reviewers)
  learn_instructor: { home: LEARN_COURSES_HOME, label: 'Learn', also: [LEARN_SIMULATIONS_HOME, LEARN_MARKING_HOME] },
  // Learn super admins run the community side of Learn: groups, the leaderboard and simulations.
  // Courses, the MSK program and certificates stay with platform admins (owner 2026-11-17).
  learn_admin: {
    home: LEARN_GROUPS_HOME,
    label: 'Learn',
    also: [LEARN_LEADERBOARD_HOME, LEARN_SIMULATIONS_HOME, LEARN_SCHOOLS_HOME, LEARN_COMMUNITY_REVIEW_HOME],
  },
}

export const consoleHome = (role: ConsoleRole) => (role === 'admin' ? ADMIN_HOME : ROLE_AREAS[role].home)
export const consoleLabel = (role: ConsoleRole) => (role === 'admin' ? 'Admin' : ROLE_AREAS[role].label)

export function consoleAllows(role: ConsoleRole, pathname: string) {
  if (role === 'admin') return true
  const area = ROLE_AREAS[role]
  return [area.home, ...(area.also ?? [])].some((base) => pathname === base || pathname.startsWith(`${base}/`))
}

/** The console role of a users.role value, or null when they have no console. */
export function toConsoleRole(role: string | undefined | null): ConsoleRole | null {
  return role === 'admin' || role === 'blog_editor' || role === 'learn_instructor' ? role : null
}

const a = (path: string) => `${ADMIN_HOME}${path}`

/**
 * The admin console, grouped by who or what is being managed. This list drives the sidebar,
 * the breadcrumbs and the command palette, so a page only needs adding here once.
 */
export const ADMIN_NAV: AdminNavSection[] = [
  {
    id: 'overview',
    label: 'Overview',
    icon: Home,
    items: [
      { title: 'Home', href: ADMIN_HOME, icon: Home, keywords: ['dashboard', 'start'] },
      { title: 'My page', href: a('/me'), icon: LayoutDashboard, everyAdmin: true, keywords: ['my day', 'widgets', 'today', 'focus', 'personal', 'contacts'] },
      { title: 'Live now', href: a('/live'), icon: Activity, keywords: ['online', 'active', 'users', 'presence', 'realtime', 'concurrent', 'dau', 'right now'] },
      { title: 'Analytics', href: a('/analytics'), icon: BarChart3, keywords: ['stats', 'growth', 'revenue'] },
      { title: 'Growth & retention', href: a('/growth'), newSince: LAST_WEEK_TAGGED_AT, icon: TrendingUp, keywords: ['funnel', 'cohort', 'retention', 'repeat', 'take rate', 'supply', 'demand', 'city'] },
      { title: 'AI usage', href: a('/ai-usage'), icon: Gauge, newSince: '2026-12-25T10:00:00Z', keywords: ['ai', 'tokens', 'openai', 'elevenlabs', 'heygen', 'yarngpt', 'gemini', 'credit', 'top up', 'balance', 'heavy users', 'cost', 'joy', 'scribe'] },
      { title: 'Demo', href: a('/demo'), newSince: LAST_WEEK_TAGGED_AT, icon: PlayCircle, fullOnly: true, keywords: ['demo', 'sales', 'sales call', 'demo account', 'reset', 'sandbox', 'try it'] },
      { title: 'Website analytics', href: a('/web-analytics'), icon: LineChart, keywords: ['umami', 'posthog', 'visitors', 'traffic', 'tracking'] },
    ],
  },
  {
    id: 'physios',
    label: 'Rehabify Physios',
    icon: Stethoscope,
    items: [
      { title: 'All physiotherapists', href: a('/physiotherapists'), icon: Stethoscope, keywords: ['physio', 'clinicians'] },
      { title: 'Approvals', href: a('/approvals'), icon: UserCheck, badgeKey: 'approvals', keywords: ['pending', 'review', 'verify'] },
      { title: 'Licences', href: a('/licences'), newSince: LAST_WEEK_TAGGED_AT, icon: BadgeCheck, keywords: ['licence', 'license', 'mrtb', 'expiry', 'expired', 'renewal'] },
      { title: 'Visit safety', href: a('/safety'), icon: ShieldAlert, badgeKey: 'safety', keywords: ['home visit', 'panic', 'help button', 'sos', 'overdue', 'check-in', 'door code', 'location'] },
      { title: 'Declined', href: a('/declined-physios'), icon: UserX, keywords: ['rejected'] },
      { title: 'Marketplace listing', href: a('/marketplace-listing'), icon: Store, keywords: ['find a physio', 'live', 'hidden', 'setup'] },
      { title: 'Public registry', href: a('/physio-registry'), icon: ShieldCheck, keywords: ['directory', 'listing'] },
      { title: 'Community', href: a('/community'), icon: MessageCircle, keywords: ['case of the week', 'forum', 'questions', 'reports', 'moderation', 'case lead', 'templates'] },
      { title: 'Rewards & points', href: a('/rewards'), icon: Award, keywords: ['points', 'tiers', 'masterclass', 'featured', 'boost', 'cpd', 'gamification'] },
      { title: 'Nudges', href: a('/nudges'), icon: BellRing, keywords: ['push', 'notifications', 'engagement', 'reminders', 'tips', 'ai copy', 'habit'] },
      { title: 'Physio handbook', href: a('/handbook'), icon: BookOpen, keywords: ['sop', 'standard of practice', 'manual', 'clinical', 'pdf'] },
      { title: 'Payouts', href: a('/payouts'), icon: Banknote, keywords: ['earnings', 'paystack', 'transfers'] },
    ],
  },
  {
    id: 'patients',
    label: 'Patients & Care',
    icon: HeartPulse,
    items: [
      { title: 'Support desk', href: a('/desk'), newSince: LAST_WEEK_TAGGED_AT, icon: Inbox, keywords: ['inbox', 'tickets', 'queue', 'assigned', 'overdue', 'complaints', 'problems', 'disputes'] },
      { title: 'All patients', href: a('/users?role=patient'), icon: UserRound, keywords: ['clients'] },
      { title: 'Patient journeys', href: a('/journeys'), icon: ListChecks, keywords: ['booked', 'started', 'finished', 'treatment', 'paid', 'payout', 'sessions', 'progress', 'tracking'] },
      { title: 'Inbound referrals', href: a('/referrals'), icon: Inbox, keywords: ['intake', 'routing'] },
      { title: 'Patient feedback', href: a('/patient-feedback'), icon: Quote, keywords: ['testimonials', 'reviews', 'feedback cards', 'home page', 'consent'] },
      { title: 'Public reviews', href: a('/reviews'), newSince: LAST_WEEK_TAGGED_AT, icon: Star, keywords: ['reviews', 'ratings', 'reported', 'moderation', 'stars'] },
      { title: 'Care follow-ups', href: a('/care-follow-ups'), icon: HeartPulse, keywords: ['check-ins', 'discharge'] },
      { title: 'Family & caregivers', href: a('/caregivers'), icon: Users, keywords: ['care circle', 'family', 'carer', 'relative', 'guardian'] },
      { title: 'Patient plans', href: a('/patient-plans'), icon: Layers, keywords: ['flex', 'flex max', 'basic', 'launch', 'recovery', 'subscription', 'free activation'] },
      { title: 'Self-guided programmes', href: a('/self-guided'), newSince: LAST_WEEK_TAGGED_AT, icon: Dumbbell, keywords: ['self guided', 'home programme', 'digital msk', 'back pain', 'knee pain', 'neck pain', 'sign off', 'check-in'] },
      // Rehabify Care: rules-based pathways, versions and clinical sign-off (convex/carePathways.ts)
      { title: 'Care pathways', href: a('/care-pathways'), icon: Stethoscope, newSince: '2026-12-17T12:00:00Z', keywords: ['rehabify care', 'pathway', 'rules engine', 'triage', 'clinical sign off', 'publish', 'hmo members'] },
      // Rehabify Care: Joy's video for each question (convex/careClips.ts)
      { title: 'Clip Studio', href: a('/care-clips'), icon: Video, newSince: '2026-12-18T01:40:00Z', keywords: ['rehabify care', 'joy', 'avatar', 'video', 'heygen', 'elevenlabs', 'clips', 'approve', 'script'] },
      // Rehabify Care: cases members' checks open (urgent, clinician outcomes, talk to a person) (convex/careCasesAdmin.ts)
      { title: 'Care cases', href: a('/care-cases'), icon: ShieldAlert, newSince: '2026-12-18T00:03:00Z', keywords: ['rehabify care', 'cases', 'rh-case', 'urgent', 'escalation', 'talk to a clinician', 'hmo members'] },
      { title: 'Joy Wellbeing', href: a('/wellbeing'), icon: Sun, newSince: '2026-12-16T07:55:00Z', keywords: ['wellbeing', 'wellness', 'preventive', 'tips', 'weather', 'heat', 'campaigns', 'segments', 'content', 'programmes', 'challenges', 'screening', 'whatsapp'] },
      { title: 'MediLoan', href: a('/loans'), icon: WalletCards, keywords: ['myitura', 'finance', 'credit'] },
    ],
  },
  {
    id: 'clinics',
    label: 'Clinics',
    icon: Building2,
    items: [
      { title: 'All clinics', href: a('/clinics'), icon: Building2, keywords: ['practices', 'clinic owners', 'staff', 'subscriptions', 'clinic plans', 'past due'] },
      { title: 'Clinic plans', href: a('/clinic-plans'), icon: Tags, keywords: ['subscription', 'prices', 'starter', 'growth', 'clinic pricing'] },
      { title: 'Clinic fees', href: a('/clinic-fees'), icon: Percent, keywords: ['split', 'commission', 'stamp duty'] },
      { title: 'Clinic outreach', href: a('/outreach'), icon: MapPinned, keywords: ['cold email', 'leads', 'find clinics', 'prospects', 'crawler', 'sales'] },
    ],
  },
  {
    id: 'marketplace',
    label: 'Marketplace',
    icon: Store,
    items: [
      { title: 'Patients looking for care', href: a('/care-queue'), icon: HeartPulse, badgeKey: 'careQueue', keywords: ['waiting', 'unpaid', 'joy', 'nudge', 'match', 'help'] },
      { title: 'Bookings', href: a('/marketplace-bookings'), icon: CalendarCheck, keywords: ['appointments', 'joy', 'reassign'] },
      { title: 'Pricing & payouts', href: a('/service-tariffs'), icon: Tags, keywords: ['tariffs', 'prices', 'services', 'network terms', 'margin'] },
      { title: 'Promo codes', href: a('/promo-codes'), newSince: LAST_WEEK_TAGGED_AT, icon: Tags, keywords: ['promo', 'discount', 'coupon', 'voucher', 'invite', 'referral', 'refer a friend'] },
      { title: 'Physio plans', href: a('/physio-plans'), icon: Crown, keywords: ['individual pro', 'free plan', 'founding', 'subscription', 'scribe', 'limits', 'grant'] },
      { title: 'Travel zones', href: a('/travel-zones'), icon: MapPinned, keywords: ['home visits', 'areas', 'surcharge', 'travel charge'] },
      { title: 'Rehabify Access', href: a('/rehabify-access'), icon: HandHeart, badgeKey: 'accessApplications', keywords: ['assisted care', 'reduced fee', 'applications', 'subsidy'] },
      { title: 'Reports', href: a('/marketplace-reports'), icon: Flag, badgeKey: 'openReports', keywords: ['moderation', 'complaints'] },
    ],
  },
  {
    id: 'partners',
    label: 'Partners',
    icon: Handshake,
    items: [
      { title: 'Partners & applications', href: a('/partnerships'), icon: Handshake, badgeKey: 'partnerApplications', keywords: ['go-live', 'inquiries', 'api'] },
      { title: 'Demo requests & inquiries', href: a('/partnerships?tab=inquiries'), icon: Inbox, badgeKey: 'inquiries', keywords: ['demo', 'book a demo', 'clinic demo', 'contact', 'leads'] },
      // Rehabify Care: HMO applications, approval into organisations, invites (convex/careAdmin.ts)
      { title: 'HMO partners', href: a('/hmo-partners'), icon: Landmark, newSince: '2026-12-17T12:05:00Z', keywords: ['hmo', 'rehabify care', 'insurer', 'nhia', 'organisations', 'applications', 'rh-app', 'rh-o'] },
      { title: 'Employer billing', href: a('/employer-billing'), newSince: LAST_WEEK_TAGGED_AT, icon: Briefcase, keywords: ['company code', 'employer pays', 'corporate', 'balance', 'top up', 'statement', 'rehabify for work'] },
      { title: 'Employer outreach', href: a('/employer-outreach'), icon: Factory, keywords: ['rehabify for work', 'employers', 'companies', 'hr', 'hse', 'leads', 'pipeline', 'corporate', 'sales'] },
      { title: 'HMO outreach', href: a('/hmo-outreach'), icon: Landmark, newSince: '2026-12-25T09:00:00Z', keywords: ['hmo', 'health insurance', 'insurer', 'nhia', 'rehabify care', 'leads', 'pipeline', 'campaign', 'cold email', 'sales'] },
      { title: 'Contracts', href: a('/partner-contracts'), icon: FileSignature, keywords: ['commercial terms', 'pricing'] },
      { title: 'Partner payouts', href: a('/partnerships?tab=bulk_payouts'), icon: Banknote, keywords: ['settlements', 'monthly'] },
      { title: 'AwaDoc', href: a('/awadoc'), icon: Globe, keywords: ['integration', 'webhooks'] },
      { title: 'Status page', href: a('/status'), icon: Activity, keywords: ['uptime', 'incident', 'outage', 'maintenance', 'status.physioaroundme.com', 'downtime'] },
    ],
  },
  {
    // Every money screen lives here except payouts (Rehabify Physios, Partners) and clinic fees (Clinics).
    // Finance identifies patients by Rehabify ID, not by name.
    id: 'finance',
    label: 'Finance',
    icon: ReceiptText,
    items: [
      { title: 'Transactions', href: a('/transactions'), icon: ReceiptText, keywords: ['payments', 'invoices', 'patient id'] },
      { title: 'Patient invoices', href: a('/invoices'), icon: ReceiptText, newSince: '2026-12-21T12:00:00Z', keywords: ['invoice', 'bill', 'family', 'owed', 'overdue', 'bank details', 'prepaid', 'rh-inv'] },
      { title: 'Bank transfers', href: a('/bank-transfers'), icon: Landmark, badgeKey: 'bankTransfers', keywords: ['confirm', 'manual payment'] },
      { title: 'Refunds', href: a('/refunds'), icon: RotateCcw, badgeKey: 'refunds', keywords: ['refund', 'cancellation', 'paystack', 'money back'] },
      { title: 'Marketplace revenue', href: a('/marketplace-analytics'), icon: LineChart, keywords: ['earnings', 'packages', 'analytics'] },
      { title: 'Accounting', href: a('/accounting'), newSince: LAST_WEEK_TAGGED_AT, icon: ReceiptText, keywords: ['vat', 'tax', 'journal', 'ledger', 'settlement', 'reconcile', 'export', 'accountant', 'firs'] },
      { title: 'HMO billing', href: a('/hmo-billing'), icon: Landmark, newSince: '2026-12-18T15:00:00Z', keywords: ['rehabify care', 'hmo', 'usage', 'invoice draft', 'pilot cap', 'billable', 'members activated'] },
      { title: 'Revenue settings', href: a('/partnerships?tab=revenue'), icon: Percent, keywords: ['split', 'commission'] },
      // Decides which bank account Rehabify's revenue is paid to: full admins only
      { title: 'Money routing', href: a('/money-routing'), icon: ArrowLeftRight, fullOnly: true, keywords: ['paystack', 'subaccount', 'settlement', 'balance', 'bank account', 'split', 'payouts'] },
    ],
  },
  {
    id: 'library',
    label: 'Exercise Library',
    icon: BookOpen,
    items: [
      { title: 'Exercises', href: a('/exercises'), icon: BookOpen, keywords: ['programmes', 'videos'] },
      { title: '3D library & licences', href: a('/exercise-library'), icon: Box, keywords: ['animations', 'sign-off', 'licence'] },
    ],
  },
  {
    id: 'learn',
    label: 'Rehabify Learn',
    icon: GraduationCap,
    alsoFor: ['learn_instructor', 'learn_admin'],
    items: [
      { title: 'MSK Specialist Program', href: a('/learn'), icon: GraduationCap, adminOnly: true, courseAdmin: true, keywords: ['cohort', 'course', 'training', 'certificate', 'registrations', 'cpd'] },
      { title: 'Video courses', href: a('/learn/courses'), icon: PlayCircle, courseAdmin: true, keywords: ['upload', 'lessons', 'videos', 'imagekit', 'on demand'] },
      { title: 'Simulations', href: a('/learn/simulations'), icon: HeartPulse, keywords: ['cases', 'clinical', 'triage', 'sign-off', 'review', 'game'] },
      { title: 'Groups', href: a('/learn/groups'), icon: Users, adminOnly: true, keywords: ['small groups', 'cohort', 'class', 'members', 'leads', 'leaders', 'champion', 'activities', 'team'] },
      { title: 'Super admins', href: a('/learn/super-admins'), icon: ShieldCheck, adminOnly: true, keywords: ['learn admin', 'super admin', 'group leader', 'champion', 'access'] },
      { title: 'Leaderboard', href: a('/learn/leaderboard'), icon: Crown, adminOnly: true, keywords: ['points', 'badges', 'top learners', 'monthly', 'prize', 'ranking'] },
      { title: 'Marking', href: a('/learn/marking'), newSince: LAST_WEEK_TAGGED_AT, icon: ClipboardCheck, courseAdmin: true, keywords: ['exam', 'written answers', 're-mark', 'appeal', 'quiz', 'ai marking'] },
      { title: 'Learn plans', href: a('/learn/plans'), newSince: '2027-01-01T20:00:00Z', icon: CreditCard, adminOnly: true, keywords: ['pro', 'starter', 'exam pass', 'subscription', 'payments', 'parent', 'revenue'] },
      { title: 'Schools & case of the week', href: a('/learn/schools'), newSince: LAST_WEEK_TAGGED_AT, icon: School, adminOnly: true, keywords: ['university', 'school', 'city', 'lecturer', 'exam pack', 'case of the week', 'friday'] },
      { title: 'Community review', href: a('/learn/community'), newSince: LAST_WEEK_TAGGED_AT, icon: MessageCircle, adminOnly: true, keywords: ['teaching posts', 'peer learning', 'reviewed', 'verified', 'quality', 'reports'] },
    ],
  },
  {
    id: 'blog',
    label: 'Blog',
    icon: Newspaper,
    alsoFor: ['blog_editor'],
    items: [
      { title: 'Posts', href: a('/blog'), icon: Newspaper, keywords: ['articles', 'write', 'publish', 'seo', 'content', 'review'] },
      { title: 'Media library', href: a('/blog/media'), icon: ImageIcon, keywords: ['images', 'photos', 'uploads', 'alt text'] },
      { title: 'Authors', href: a('/blog/authors'), icon: Users, keywords: ['bylines', 'writers', 'reviewers', 'profile', 'bio'] },
      { title: 'Categories', href: a('/blog/categories'), icon: Tags, keywords: ['topics', 'sections'] },
    ],
  },
  {
    id: 'platform',
    label: 'Platform',
    icon: Settings,
    items: [
      { title: 'Users & roles', href: a('/users'), icon: Users, keywords: ['accounts', 'permissions', 'admins'] },
      { title: 'Admin access', href: a('/access'), icon: UserCog, fullOnly: true, keywords: ['permissions', 'admins', 'restrict', 'pages', 'checklist', 'roles', 'team'] },
      { title: 'Blog & Learn access', href: a('/team-access'), icon: UserCheck, keywords: ['blog writer', 'learn instructor', 'invite', 'email', 'teach', 'write', 'access'] },
      { title: 'Agreements', href: a('/agreements'), icon: FileSignature, badgeKey: 'agreements', keywords: ['contracts', 'sign', 'countersign', 'contractor', 'clinic saas', 'independent', 'e-signature'] },
      { title: 'Announcements', href: a('/announcements'), icon: Megaphone, keywords: ['broadcast', 'notify'] },
      { title: 'Email campaigns', href: a('/emails'), icon: Mail, keywords: ['marketing', 'newsletter', 'broadcast', 'resend', 'contacts'] },
      { title: 'Push notifications', href: a('/push'), icon: BellRing, keywords: ['app', 'pwa', 'phone', 'notify', 'broadcast', 'alerts'] },
      { title: 'Careers', href: a('/careers'), icon: Briefcase, keywords: ['jobs', 'hiring', 'roles', 'applications', 'cv'] },
      { title: 'Activity & audit log', href: a('/activity'), icon: Activity, keywords: ['security', 'events', 'logs'] },
      { title: 'Background jobs', href: a('/jobs'), newSince: LAST_WEEK_TAGGED_AT, icon: Activity, keywords: ['cron', 'jobs', 'failed', 'scheduled', 'errors', 'sentry', 'health', 'monitoring'] },
      { title: 'Fraud & abuse', href: a('/fraud'), newSince: LAST_WEEK_TAGGED_AT, icon: ShieldCheck, keywords: ['fraud', 'abuse', 'duplicate', 'off-platform', 'pay direct', 'failed payments', 'scam'] },
      { title: 'Data requests', href: a('/data-requests'), newSince: LAST_WEEK_TAGGED_AT, icon: ShieldCheck, fullOnly: true, keywords: ['ndpa', 'gdpr', 'privacy', 'delete my data', 'access request', 'erase', 'subject access', 'retention', 'old logs'] },
      { title: 'Incidents', href: a('/incidents'), newSince: LAST_WEEK_TAGGED_AT, icon: ShieldCheck, keywords: ['breach', 'data breach', 'ndpc', '72 hours', 'clinical incident', 'fall', 'near miss', 'security incident'] },
      { title: 'Settings', href: a('/system'), icon: Settings, keywords: ['maintenance', 'registrations'] },
    ],
  },
  {
    id: 'developer',
    label: 'Developer',
    icon: Code2,
    devOnly: true,
    items: [
      { title: 'Reminder tests', href: a('/test-reminders'), icon: ClipboardCheck },
      { title: 'Approvals debug', href: a('/approvals/debug'), icon: UserCheck },
      { title: 'Marketplace migration', href: a('/marketplace-migration'), icon: Store },
    ],
  },
]

export function devToolsEnabled() {
  return process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_ADMIN_DEV_TOOLS === 'true'
}

/** What an admin may open: everything, or the ticked pages (nav hrefs). */
export type AdminAccess = { full: boolean; pages: string[] }
export const FULL_ACCESS: AdminAccess = { full: true, pages: [] }

/** The nav items a URL belongs to: the longest matching path (Home only matches itself). */
export function navHrefsForPath(pathname: string): string[] {
  let best: string[] = []
  let bestLen = -1
  for (const section of ADMIN_NAV) {
    for (const item of section.items) {
      const p = item.href.split('?')[0]
      const match = p === ADMIN_HOME ? pathname === ADMIN_HOME : pathname === p || pathname.startsWith(`${p}/`)
      if (!match) continue
      if (p.length > bestLen) {
        best = [item.href]
        bestLen = p.length
      } else if (p.length === bestLen) best.push(item.href)
    }
  }
  return best
}

const EVERY_ADMIN = new Set(ADMIN_NAV.flatMap((s) => s.items.filter((i) => i.everyAdmin).map((i) => i.href)))
const FULL_ONLY = new Set(ADMIN_NAV.flatMap((s) => s.items.filter((i) => i.fullOnly).map((i) => i.href)))

/** May this admin open this nav item? */
export function adminItemAllowed(access: AdminAccess, href: string) {
  if (EVERY_ADMIN.has(href)) return true
  if (FULL_ONLY.has(href)) return access.full
  return access.full || access.pages.includes(href)
}

/** May this admin open this URL? (Pages outside the menu are for full admins.) */
export function adminPathAllowed(access: AdminAccess, pathname: string) {
  if (access.full) return true
  return navHrefsForPath(pathname).some((href) => adminItemAllowed(access, href))
}

/** Where an admin starts: Home, or My page when Home isn't one of their pages. */
export const adminHomeFor = (access: AdminAccess) => (adminItemAllowed(access, ADMIN_HOME) ? ADMIN_HOME : `${ADMIN_HOME}/me`)

/** The pages a full admin can tick for someone (everything except My page and Admin access). */
export function tickableAdminSections(): AdminNavSection[] {
  return ADMIN_NAV.filter((s) => !s.devOnly)
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.everyAdmin && !i.fullOnly) }))
    .filter((s) => s.items.length > 0)
}

export function visibleAdminNav(role: ConsoleRole = 'admin', access: AdminAccess = FULL_ACCESS): AdminNavSection[] {
  const showDev = devToolsEnabled()
  return ADMIN_NAV.filter((section) => (!section.devOnly || showDev) && (role === 'admin' || section.alsoFor?.includes(role)))
    .map(
      // Learn super admins keep the admin-only community items, but never courses or certificates
      (section) =>
        role === 'admin'
          ? { ...section, items: section.items.filter((item) => adminItemAllowed(access, item.href)) }
          : role === 'learn_admin'
            ? { ...section, items: section.items.filter((item) => !item.courseAdmin && !item.everyAdmin && !item.fullOnly) }
            : { ...section, items: section.items.filter((item) => !item.adminOnly && !item.everyAdmin && !item.fullOnly) }
    )
    .filter((section) => section.items.length > 0)
}

/** How well a nav href matches the current URL: higher is better, 0 means no match. */
export function matchScore(href: string, pathname: string, search: URLSearchParams): number {
  const [path, query] = href.split('?')
  if (path === ADMIN_HOME) return pathname === ADMIN_HOME ? 1 : 0
  if (pathname !== path && !pathname.startsWith(`${path}/`)) return 0
  if (!query) return path.length
  // Items that pin a query (e.g. ?role=patient) only win when every pinned value matches
  const wanted = new URLSearchParams(query)
  for (const [key, value] of wanted) {
    if (search.get(key) !== value) return 0
  }
  return path.length + 1
}

/** The single nav item that best represents the current page. */
export function findActiveItem(pathname: string, search: URLSearchParams) {
  let best: { section: AdminNavSection; item: AdminNavItem; score: number } | null = null
  for (const section of ADMIN_NAV) {
    for (const item of section.items) {
      const score = matchScore(item.href, pathname, search)
      if (score > 0 && (!best || score > best.score)) best = { section, item, score }
    }
  }
  return best
}

const EXTRA_LABELS: Record<string, string> = {
  new: 'New',
  edit: 'Edit',
  test: 'Test',
  debug: 'Debug',
}

/** Breadcrumbs: section › page › detail. */
export function adminBreadcrumbs(pathname: string, search: URLSearchParams) {
  const crumbs: { label: string; href?: string }[] = [{ label: 'Admin', href: ADMIN_HOME }]
  if (pathname === ADMIN_HOME) return [{ label: 'Admin' }, { label: 'Home' }]
  const active = findActiveItem(pathname, search)
  if (!active) return crumbs
  crumbs.push({ label: active.section.label })
  const itemPath = active.item.href.split('?')[0]
  const rest = pathname.slice(itemPath.length).split('/').filter(Boolean)
  crumbs.push({ label: active.item.title, href: rest.length ? active.item.href : undefined })
  const last = rest[rest.length - 1]
  if (last) crumbs.push({ label: EXTRA_LABELS[last] ?? 'Details' })
  return crumbs
}
