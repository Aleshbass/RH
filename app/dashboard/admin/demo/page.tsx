'use client'

import { useState } from 'react'
import { useAction, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format, formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { Copy, ExternalLink, Loader2, PlayCircle, RotateCcw } from '@/components/icons'
import { Button } from '@/components/ui/button'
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
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const statusRef = makeFunctionReference<'query', Record<string, never>, DemoStatus>('demo:status')
const setUpRef = makeFunctionReference<'action', Record<string, never>, { accounts: number }>('demo:setUp')
const resetRef = makeFunctionReference<'action', Record<string, never>, { started: boolean }>('demo:reset')
const linkRef = makeFunctionReference<'action', { account: string }, { url: string; name: string; minutes: number }>('demo:loginLink')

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
        </>
      )}
    </AdminPage>
  )
}
