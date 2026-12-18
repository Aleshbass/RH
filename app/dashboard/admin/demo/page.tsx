'use client'

import { useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Copy, ExternalLink, Loader2, PlayCircle, RotateCcw } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { NewTag } from '@/components/common/NewTag'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'

type DemoAccount = { key: string; label: string; what: string; name: string; email: string; hasLogin: boolean }
type DemoStatus = {
  ready: boolean
  lastResetAt: number | null
  resetting: boolean
  clinicName: string | null
  accounts: DemoAccount[]
  counts: { patients: number; visits: number; notes: number; invoices: number }
  signups: { name: string; email: string; role: string }[]
  signupLink: { url: string; expiresAt: number } | null
  care: CareDemo | null
}
type CareDemo = {
  orgName: string
  portalUrl: string
  memberLinks: { name: string; ref: string; url: string; presenter: boolean }[]
  cohortUrl: string | null
  publicDemoUrl: string
  presenterPhone: string | null
}

/** When the Rehabify Care demo went live (the "New" tag shows for 72 hours) */
const CARE_DEMO_SINCE = '2026-12-18T12:00:00Z'

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const statusRef = makeFunctionReference<'query', Record<string, never>, DemoStatus>('demo:status')
const setUpRef = makeFunctionReference<'action', Record<string, never>, { accounts: number }>('demo:setUp')
const resetRef = makeFunctionReference<'action', Record<string, never>, { started: boolean }>('demo:reset')
const linkRef = makeFunctionReference<'action', { account: string }, { url: string; name: string; minutes: number }>('demo:loginLink')
const signupLinkRef = makeFunctionReference<'mutation', Record<string, never>, { url: string; expiresAt: number }>('demo:makeSignupLink')
const presenterPhoneRef = makeFunctionReference<'mutation', { phone: string }, { phone: string | null }>('demo:setCarePresenterPhone')

const copy = (text: string, done = 'Link copied') => void navigator.clipboard.writeText(text).then(() => toast.success(done))

/** Rehabify Care: the demo HMO, its member links and the presenter's number for the real phone check */
function CareDemoPanel({ care, onOpenHmo, opening }: { care: CareDemo | null; onOpenHmo: () => void; opening: boolean }) {
  const savePhone = useMutation(presenterPhoneRef)
  const [phone, setPhone] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const value = phone ?? care?.presenterPhone ?? ''

  if (!care) {
    return (
      <Panel title={<span className="inline-flex items-center gap-2">Rehabify Care (HMO) <NewTag since={CARE_DEMO_SINCE} /></span>}>
        <p className="px-5 pb-5 text-sm text-neutral-500 sm:px-6">Press Reset now (or Set up) to build the demo HMO.</p>
      </Panel>
    )
  }

  const save = async () => {
    setSaving(true)
    try {
      const res = await savePhone({ phone: value })
      setPhone(null)
      toast.success(res.phone ? 'Saved: member 1 now uses this number' : 'Number cleared')
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t save the number.')
    } finally {
      setSaving(false)
    }
  }

  const row = (label: string, url: string, note?: string) => (
    <li key={url} className="flex flex-wrap items-center gap-2 px-5 py-3 sm:px-6">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{label}</p>
        {note && <p className="text-xs text-neutral-500">{note}</p>}
      </div>
      <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={() => copy(url, 'Link copied: open it on a phone or in a private window')}>
        <Copy className="h-3.5 w-3.5" /> Copy
      </Button>
      <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => window.open(url, '_blank', 'noopener,noreferrer')}>
        <ExternalLink className="h-3.5 w-3.5" /> Open
      </Button>
    </li>
  )

  return (
    <Panel
      title={<span className="inline-flex items-center gap-2">Rehabify Care (HMO) <NewTag since={CARE_DEMO_SINCE} /></span>}
      description={`${care.orgName} is a made-up HMO, live and set up, with six members. Show the HMO portal as the HMO admin, then a member's check on a phone. Each member link works once: Reset now gives fresh ones. Members run the newest pathway even before clinical sign-off (demo only); real HMOs only ever get the signed-off version.`}
      actions={
        <Button size="sm" className="gap-1.5" disabled={opening} onClick={onOpenHmo}>
          {opening ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
          Open HMO portal
        </Button>
      }
    >
      <div className="space-y-2 px-5 pb-4 sm:px-6">
        <p className="text-xs font-medium text-neutral-500">Your WhatsApp number (for the real &ldquo;Verify with WhatsApp&rdquo; step)</p>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={value}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="0803 123 4567"
            inputMode="tel"
            className="h-9 max-w-[220px]"
            aria-label="Presenter WhatsApp number"
          />
          <Button size="sm" variant="outline" className="h-9" disabled={saving || phone === null} onClick={() => void save()}>
            {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save
          </Button>
        </div>
        <p className="text-xs text-neutral-500">
          It goes on member 1 ({care.memberLinks[0]?.name ?? 'the first member'}) only, and stays for later resets. The other members have made-up numbers, so use the link
          for member 1 when recording.
        </p>
      </div>
      <ul className="divide-y divide-black/[0.05] border-t border-black/[0.05] dark:divide-white/[0.06] dark:border-white/[0.06]">
        {care.memberLinks.map((m) =>
          row(`${m.name} · ${m.ref}`, m.url, m.presenter ? (care.presenterPhone ? 'Uses your number: record with this one' : 'Add your number above to verify for real') : 'Made-up number: the code can’t arrive')
        )}
        {care.cohortUrl && row('Cohort link · Ikeja office staff', care.cohortUrl, 'Anyone on the roster can use it (asks for the member ID)')}
        {row('Public demo (no HMO, no phone check)', care.publicDemoUrl, 'The same check for anyone, with a demo banner')}
      </ul>
    </Panel>
  )
}

const GUIDE: { title: string; points: string[] }[] = [
  {
    title: 'What it is',
    points: [
      'A made-up clinic, an independent physio and their patients inside the real Rehabify, so prospects see the real product without real patients or money.',
      'Funmilayo Adeyemi owns Harbour Physio & Sports Clinic; Tunde Bakare is a physio there; Grace Okafor is on the front desk; Kemi Lawal is an independent physio; Chidi Nwosu is her patient.',
      'Everyone has this week’s visits, signed notes, exercise programmes with 3D exercises, check-ins (one flagged for high pain), paid and unpaid invoices, packages, HMO claims, reviews and a chat.',
    ],
  },
  {
    title: 'Opening an account',
    points: [
      'Press Open next to the person. The link works once, for 30 minutes.',
      'Use a private (incognito) window or another browser, so you stay signed in here.',
      'A green “Demo account · made-up data” label shows on every page.',
    ],
  },
  {
    title: 'Showing sign-up and onboarding',
    points: [
      'Make a sign-up link (valid 3 hours) and open it in a private window.',
      'Sign up with your own email plus a tag, e.g. yourname+demo1@…: the code really is sent.',
      'New physios and clinics wait for approval like real ones: show the sign-up, then switch to the ready-made accounts for the dashboards.',
    ],
  },
  {
    title: 'Reset',
    points: [
      'Every night everything done in the demo is wiped and the made-up data comes back, with this week’s visits.',
      'After a demo press Reset now so the next person starts clean (about 20 seconds). Sign-up accounts are deleted too.',
    ],
  },
  {
    title: 'Rules while demoing',
    points: [
      'Adding a patient or team member: a made-up email ending @demo.physioaroundme.com (or none) and any made-up phone number. Nobody added in the demo is contacted.',
      'Payments are off: payment links, card set-up and plan upgrades say so. Use Record payment to show a payment.',
      'Demo accounts get no phone notifications or emails, and never appear in Find a Physio, Joy, the partner API or referrals.',
      'Joy on WhatsApp isn’t part of the demo: talk them through it.',
    ],
  },
  {
    title: 'Before each call',
    points: ['Open each account you’ll use once, to check it loads.', 'Press Reset now if someone demoed earlier that day.'],
  },
]

/** The admin's guide to the demo, folded away once read. */
function DemoGuide() {
  const [open, setOpen] = useState(true)
  return (
    <Panel
      title="How the demo works"
      actions={
        <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
          {open ? 'Hide' : 'Show'}
        </Button>
      }
    >
      {open && (
        <div className="grid gap-5 px-5 pb-5 text-sm sm:grid-cols-2 sm:px-6">
          {GUIDE.map((section) => (
            <div key={section.title}>
              <p className="font-semibold">{section.title}</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-neutral-600 dark:text-neutral-300">
                {section.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Panel>
  )
}

/**
 * Admin › Demo: the sales-demo world (convex/demo.ts). A demo clinic, an independent physio and a
 * patient with made-up records, kept out of search, Joy, money figures and messages. Reset puts
 * everything back, with visits moved to this week. "Open" makes a one-time sign-in link.
 */
export default function AdminDemoPage() {
  const status = useQuery(statusRef, {})
  const setUp = useAction(setUpRef)
  const reset = useAction(resetRef)
  const makeLink = useAction(linkRef)
  const makeSignupLink = useMutation(signupLinkRef)
  const [busy, setBusy] = useState<string | null>(null)
  const [links, setLinks] = useState<Record<string, string>>({})

  const run = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key)
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t do that. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const open = async (account: DemoAccount) => {
    setBusy(account.key)
    try {
      const { url } = await makeLink({ account: account.key })
      setLinks((current) => ({ ...current, [account.key]: url }))
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Couldn’t make the link.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Growth"
        title="Demo"
        description="Made-up accounts for sales calls. Nothing here reaches real patients, search, Joy, payments or the money figures."
      />

      <DemoGuide />

      {status === undefined ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : !status.ready ? (
        <Panel>
          <EmptyState
            icon={<PlayCircle />}
            title="Set up the demo"
            description="Creates the demo clinic, an independent physio and a patient, with a few weeks of visits, notes, invoices and programmes."
            action={
              <Button disabled={busy === 'setup'} onClick={() => void run('setup', () => setUp({}), 'Demo ready')}>
                {busy === 'setup' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Set up the demo
              </Button>
            }
          />
        </Panel>
      ) : (
        <>
          <Panel
            title="Open a demo account"
            description="Each link signs in once, for 30 minutes. Use a private (incognito) window or a separate browser so you stay signed in here. Anyone you add during a demo needs a made-up email ending @demo.physioaroundme.com (or none); nobody is contacted, and payments are switched off."
          >
            <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {status.accounts.map((a) => (
                <li key={a.key} className="flex flex-wrap items-center gap-3 px-5 py-4 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {a.label} <span className="font-normal text-neutral-500">· {a.name}</span>
                    </p>
                    <p className="text-xs text-neutral-500">{a.what}</p>
                  </div>
                  {!a.hasLogin && <StatusBadge tone="amber">No login yet: run Set up again</StatusBadge>}
                  {links[a.key] && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-9 gap-1.5"
                      onClick={() => void navigator.clipboard.writeText(links[a.key]).then(() => toast.success('Link copied'))}
                    >
                      <Copy className="h-3.5 w-3.5" /> Copy link
                    </Button>
                  )}
                  <Button size="sm" className="h-9 gap-1.5" disabled={!a.hasLogin || busy === a.key} onClick={() => void open(a)}>
                    {busy === a.key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    Open
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel
            title="Show sign-up and onboarding"
            description="A link to the normal sign-up. The account made through it is a demo account (no phone pushes, never found by patients) and is deleted, sign-in and all, at the next reset. Sign up with your own email, e.g. you+demo1@…, because the code really is sent."
            actions={
              <Button size="sm" variant="outline" className="gap-1.5" disabled={busy === 'signup'} onClick={() => void run('signup', () => makeSignupLink({}), 'Sign-up link ready: valid for 3 hours')}>
                {busy === 'signup' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {status.signupLink ? 'New link' : 'Make a sign-up link'}
              </Button>
            }
          >
            <div className="space-y-3 px-5 pb-5 text-sm sm:px-6">
              {status.signupLink ? (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-neutral-50 px-3 py-2 dark:bg-white/[0.04]">
                  <code className="min-w-0 flex-1 truncate text-xs">{status.signupLink.url}</code>
                  <span className="text-xs text-neutral-500">until {format(status.signupLink.expiresAt, 'HH:mm')}</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 gap-1.5"
                    onClick={() => void navigator.clipboard.writeText(status.signupLink!.url).then(() => toast.success('Link copied: open it in a private window'))}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                </div>
              ) : (
                <p className="text-neutral-500">No link yet.</p>
              )}
              {status.signups.length > 0 && (
                <div>
                  <p className="text-xs font-medium text-neutral-500">Made through sign-up links (deleted at the next reset)</p>
                  <ul className="mt-1 space-y-0.5">
                    {status.signups.map((s, i) => (
                      <li key={i}>
                        {s.name} <span className="text-xs text-neutral-500">· {s.email} · {s.role.replace('_', ' ')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title="Demo data"
            description={
              status.lastResetAt
                ? `Last reset ${formatDistanceToNow(status.lastResetAt, { addSuffix: true })} (${format(status.lastResetAt, 'd MMM, HH:mm')}). It also resets every night.`
                : 'It resets every night.'
            }
            actions={
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                disabled={busy === 'reset' || status.resetting}
                onClick={() => {
                  if (!window.confirm('Reset the demo? Everything done in the demo accounts is wiped and the made-up records are put back.')) return
                  void run('reset', () => reset({}), 'Resetting: it takes a few seconds')
                }}
              >
                {busy === 'reset' || status.resetting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                Reset now
              </Button>
            }
          >
            <dl className="grid grid-cols-2 gap-4 px-5 pb-5 text-sm sm:grid-cols-4 sm:px-6">
              {(
                [
                  ['Clinic', status.clinicName ?? '—'],
                  ['Patients', status.counts.patients],
                  ['Visits', status.counts.visits],
                  ['Notes', status.counts.notes],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-neutral-500">{label}</dt>
                  <dd className="mt-0.5 font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <CareDemoPanel care={status.care} opening={busy === 'hmo'} onOpenHmo={() => {
            const hmo = status.accounts.find((a) => a.key === 'hmo')
            if (hmo) void open(hmo)
          }} />
        </>
      )}
    </AdminPage>
  )
}
