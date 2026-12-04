'use client'

import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { formatDistanceToNowStrict } from 'date-fns'
import { Activity, ExternalLink } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatTile, StatusBadge } from '@/components/admin/ui'

type Health = {
  rows: { name: string; ran: number; failed: number; waiting: number; lastFailedAt: number | null; lastError: string | null; lastRunAt: number | null }[]
  totals: { ran: number; failed: number; waiting: number }
  capped: boolean
}

// Plain reference: the generated `api` type is at TypeScript's depth limit (TS2589)
const healthRef = makeFunctionReference<'query', Record<string, never>, Health>('jobHealth:getJobHealth')

// Set NEXT_PUBLIC_SENTRY_URL to the Sentry project's issues page to link it here
const SENTRY_URL = process.env.NEXT_PUBLIC_SENTRY_URL

/**
 * Background jobs: work run later (emails, WhatsApp events, receipts, payouts, reminders) in the
 * last 24 hours, failures first (convex/jobHealth.ts), and a link to the website's error tracker.
 */
export default function AdminJobsPage() {
  const data = useQuery(healthRef, {})
  return (
    <AdminPage>
      <PageHeader
        eyebrow="Platform"
        title="Background jobs"
        description="Work the platform runs in the background, from the last 24 hours. Failures first."
        actions={
          SENTRY_URL ? (
            <Button asChild size="sm" variant="outline" className="h-9">
              <a href={SENTRY_URL} target="_blank" rel="noreferrer">
                Website errors (Sentry) <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
              </a>
            </Button>
          ) : undefined
        }
      />
      {data === undefined ? (
        <Skeleton className="h-64 rounded-2xl" />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 sm:gap-4">
            <StatTile label="Ran" value={data.totals.ran.toLocaleString()} hint="last 24 hours" />
            <StatTile label="Failed" value={data.totals.failed.toLocaleString()} hint="last 24 hours" tone={data.totals.failed > 0 ? 'attention' : 'teal'} />
            <StatTile label="Waiting" value={data.totals.waiting.toLocaleString()} hint="scheduled or running" />
          </div>
          <Panel>
            {data.rows.length === 0 ? (
              <EmptyState icon={<Activity />} title="Nothing ran in the last 24 hours" description="Scheduled work shows here as it runs." />
            ) : (
              <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                {data.rows.map((r) => (
                  <li key={r.name} className="space-y-1 px-5 py-3 text-sm sm:px-6">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs">{r.name}</span>
                      {r.failed > 0 && <StatusBadge tone="red">{r.failed} failed</StatusBadge>}
                      {r.waiting > 0 && <StatusBadge tone="amber">{r.waiting} waiting</StatusBadge>}
                      <span className="ml-auto text-xs text-neutral-500">
                        {r.ran} ran{r.lastRunAt ? ` · last ${formatDistanceToNowStrict(r.lastRunAt, { addSuffix: true })}` : ''}
                      </span>
                    </div>
                    {r.lastError && (
                      <p className="break-words rounded-lg bg-neutral-50 px-3 py-1.5 font-mono text-xs text-[#be123c] dark:bg-white/[0.04]">
                        {r.lastFailedAt ? `${formatDistanceToNowStrict(r.lastFailedAt, { addSuffix: true })}: ` : ''}
                        {r.lastError}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {data.capped && <p className="text-xs text-neutral-500">Showing the newest 5,000 runs.</p>}
        </>
      )}
    </AdminPage>
  )
}
