'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/admin/ui'

type Review = {
  technicalLogsBefore: number
  technical: { table: string; count: number; capped: boolean }[]
  accessApplications: number
  closedIncidents: number
  notHere: string[]
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const reviewRef = makeFunctionReference<'query', Record<string, never>, Review>('retention:getReview')
const purgeRef = makeFunctionReference<'mutation', Record<string, never>, { started: boolean }>('retention:purgeTechnicalLogs')

const TABLE_LABEL: Record<string, string> = {
  analytics_events: 'Analytics events',
  userActivity: 'Activity tracking',
  businessMetrics: 'Metrics',
  systemLogs: 'System logs (not audit records)',
}

/** Data requests › Retention: what's past the Privacy Policy's retention periods (convex/retention.ts). */
export function RetentionPanel() {
  const review = useQuery(reviewRef, {})
  const purge = useMutation(purgeRef)
  const [busy, setBusy] = useState(false)
  if (!review) return null
  const total = review.technical.reduce((s, t) => s + t.count, 0)
  return (
    <Panel title="Retention" description="What's past the retention periods in the Privacy Policy. Nothing is deleted without you.">
      <div className="space-y-4 px-5 pb-5 text-sm sm:px-6">
        <div>
          <p className="font-semibold">Technical logs older than 13 months (before {format(review.technicalLogsBefore, 'd MMM yyyy')})</p>
          <ul className="mt-1 text-neutral-600 dark:text-neutral-300">
            {review.technical.map((t) => (
              <li key={t.table}>
                {TABLE_LABEL[t.table] ?? t.table}: {t.count.toLocaleString()}
                {t.capped ? '+' : ''}
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            variant="outline"
            className="mt-2 h-8"
            disabled={busy || total === 0}
            onClick={async () => {
              if (!window.confirm('Delete technical logs older than 13 months? Audit records, clinical and money records are kept.')) return
              setBusy(true)
              try {
                await purge({})
                toast.success('Clearing them in the background')
              } catch (err) {
                toast.error((err as { data?: string })?.data ?? 'Couldn’t start that.')
              } finally {
                setBusy(false)
              }
            }}
          >
            Clear them
          </Button>
        </div>
        <p>
          Rehabify Access applications decided over 2 years ago: <strong>{review.accessApplications}</strong> (keep any that led to care; they go with the clinical record).
        </p>
        <p>
          Incidents closed over 6 years ago: <strong>{review.closedIncidents}</strong>
        </p>
        <div className="text-xs text-neutral-500">
          <p className="font-medium">Not cleared here:</p>
          <ul className="list-disc pl-5">
            {review.notHere.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  )
}
