'use client'

import { useState } from 'react'
import Image from 'next/image'
import { useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Star } from '@/components/icons'
import { Panel, StatusBadge, initials } from '@/components/patient/ui'
import SubmitReviewModal from '@/components/marketplace/SubmitReviewModal'

type Reviewable = {
  physiotherapistId: Id<'users'>
  name: string
  imageUrl: string | null
  lastVisit: number
  review: { overallRating: number; reviewTitle: string | null; reviewText: string; status: string } | null
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const reviewableRef = makeFunctionReference<'query', Record<string, never>, Reviewable[]>('marketplace/reviews:getMyReviewable')

/**
 * Appointments › Past: review the physiotherapists you've seen (marketplace/reviews.ts). Reviews
 * help other patients choose; they show your first name and initial only.
 */
export function ReviewMyPhysios() {
  const rows = useQuery(reviewableRef, {})
  const [open, setOpen] = useState<Reviewable | null>(null)
  if (!rows || rows.length === 0) return null
  return (
    <Panel title="Review your physiotherapist" description="Helps other patients choose. Only your first name and initial are shown.">
      <ul className="divide-y divide-pt-line">
        {rows.map((row) => (
          <li key={row.physiotherapistId} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
            {row.imageUrl ? (
              <Image src={row.imageUrl} alt="" width={40} height={40} unoptimized className="h-10 w-10 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-pt-sunken text-sm font-semibold text-pt-ink">{initials(row.name)}</span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-pt-ink">{row.name}</p>
              {row.review ? (
                <p className="flex items-center gap-1 text-xs text-pt-muted">
                  {Array.from({ length: row.review.overallRating }, (_, i) => (
                    <Star key={i} className="h-3 w-3 text-pt-ink" />
                  ))}
                  {row.review.status === 'pending' && <StatusBadge>Being checked</StatusBadge>}
                </p>
              ) : (
                <p className="text-xs text-pt-muted">How was your care?</p>
              )}
            </div>
            <Button size="sm" variant={row.review ? 'outline' : 'default'} onClick={() => setOpen(row)}>
              {row.review ? 'Edit' : 'Write a review'}
            </Button>
          </li>
        ))}
      </ul>
      {open && (
        <SubmitReviewModal
          open
          onOpenChange={(next) => !next && setOpen(null)}
          physiotherapistId={open.physiotherapistId}
          physiotherapistName={open.name}
          initial={open.review}
        />
      )}
    </Panel>
  )
}
