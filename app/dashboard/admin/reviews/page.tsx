'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import { Star } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { AdminPage, EmptyState, PageHeader, Panel, StatusBadge } from '@/components/admin/ui'
import type { Id } from '@/convex/_generated/dataModel'

type Row = {
  _id: Id<'marketplaceReviews'>
  status: 'pending' | 'approved' | 'hidden' | 'rejected'
  overallRating: number
  reviewTitle: string | null
  reviewText: string
  patientName: string
  physioName: string
  physiotherapistId: Id<'users'>
  reports: { reason: string; at: number }[]
  createdAt: number
}

// Plain references: the generated `api` type is at TypeScript's depth limit (TS2589)
const listRef = makeFunctionReference<'query', Record<string, never>, Row[]>('marketplace/reviews:listReviewsForModeration')
const setRef = makeFunctionReference<
  'mutation',
  { reviewId: Id<'marketplaceReviews'>; status: 'approved' | 'hidden' | 'rejected'; note?: string },
  { success: boolean }
>('marketplace/reviews:setReviewStatus')

const WHY: Record<Row['status'], string> = {
  pending: 'Has a link or contact details',
  hidden: 'Hidden after 3 reports',
  approved: 'Reported',
  rejected: 'Removed',
}

/**
 * Public reviews patients wrote about physiotherapists (marketplace/reviews.ts) that need a look:
 * ones with links or contact details, and reported ones. Show, hide or remove; each choice is
 * logged and closes the reports.
 */
export default function AdminReviewsPage() {
  const rows = useQuery(listRef, {})
  const setStatus = useMutation(setRef)
  const [busy, setBusy] = useState<string | null>(null)

  const decide = async (row: Row, status: 'approved' | 'hidden' | 'rejected') => {
    setBusy(row._id)
    try {
      await setStatus({ reviewId: row._id, status })
      toast.success(status === 'approved' ? 'Review is shown' : status === 'hidden' ? 'Review hidden' : 'Review removed')
    } catch {
      toast.error('Couldn’t change that.')
    } finally {
      setBusy(null)
    }
  }

  return (
    <AdminPage>
      <PageHeader
        eyebrow="Patients & Care"
        title="Public reviews"
        description="Reviews waiting for a check (links, phone numbers or emails) and reviews people reported. Only patients who attended a visit can write one."
      />
      <Panel>
        {rows === undefined ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-20 rounded-2xl" />
            <Skeleton className="h-20 rounded-2xl" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Star />} title="Nothing to check" description="New reviews with links or contact details, and reported ones, appear here." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {rows.map((r) => (
              <li key={r._id} className="space-y-2 px-5 py-4 sm:px-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
                  <span className="inline-flex items-center gap-0.5 font-semibold text-rh-ink dark:text-white">
                    {r.overallRating}
                    <Star className="h-3 w-3" />
                  </span>
                  <span>
                    {r.patientName || 'A patient'} about{' '}
                    <Link href={`/find-a-physio/${r.physiotherapistId}`} className="font-medium underline underline-offset-2">
                      {r.physioName || 'a physio'}
                    </Link>
                  </span>
                  <span>{format(r.createdAt, 'd MMM yyyy')}</span>
                  <StatusBadge tone={r.status === 'pending' ? 'amber' : 'red'}>{WHY[r.status]}</StatusBadge>
                </div>
                {r.reviewTitle && <p className="text-sm font-semibold text-rh-ink dark:text-white">{r.reviewTitle}</p>}
                <p className="whitespace-pre-line text-[15px] leading-relaxed text-rh-ink dark:text-white">{r.reviewText}</p>
                {r.reports.length > 0 && (
                  <ul className="space-y-1 rounded-xl bg-neutral-50 px-3 py-2 text-xs text-neutral-600 dark:bg-white/[0.04] dark:text-neutral-300">
                    {r.reports.map((rep, i) => (
                      <li key={i}>
                        Reported {format(rep.at, 'd MMM')}: {rep.reason}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy === r._id} onClick={() => void decide(r, 'approved')}>
                    Show
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy === r._id} onClick={() => void decide(r, 'hidden')}>
                    Hide
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy === r._id} onClick={() => void decide(r, 'rejected')}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  )
}
