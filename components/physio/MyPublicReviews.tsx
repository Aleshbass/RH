'use client'

import { useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import { format } from 'date-fns'
import { toast } from 'sonner'
import type { Id } from '@/convex/_generated/dataModel'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Star } from '@/components/icons'
import { Panel, StatusBadge } from '@/components/physio/ui'

type MyReview = {
  _id: Id<'marketplaceReviews'>
  overallRating: number
  reviewTitle: string | null
  reviewText: string
  reviewer: string
  status: 'pending' | 'approved' | 'hidden' | 'rejected'
  response: { text: string; respondedAt: number } | null
  createdAt: number
}

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const mineRef = makeFunctionReference<'query', Record<string, never>, { average: number | null; count: number; reviews: MyReview[] } | null>(
  'marketplace/reviews:getMyReviewsAsPhysio'
)
const respondRef = makeFunctionReference<'mutation', { reviewId: Id<'marketplaceReviews'>; responseText: string }, { success: boolean }>(
  'marketplace/reviews:respondToReview'
)

const STATUS: Record<MyReview['status'], string> = {
  approved: 'Shown',
  pending: 'Being checked',
  hidden: 'Hidden after reports',
  rejected: 'Removed',
}

/**
 * Me › Feedback: the public reviews patients left on your profile (marketplace/reviews.ts), with
 * a public answer. Patients write them after a visit with you.
 */
export function MyPublicReviews() {
  const data = useQuery(mineRef, {})
  const respond = useMutation(respondRef)
  const [answering, setAnswering] = useState<Id<'marketplaceReviews'> | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  if (!data) return null

  const save = async (reviewId: Id<'marketplaceReviews'>) => {
    setBusy(true)
    try {
      await respond({ reviewId, responseText: text })
      toast.success('Your answer is on the review')
      setAnswering(null)
      setText('')
    } catch (err) {
      toast.error((err as { data?: string })?.data ?? 'Could not save your answer.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel
      title="Public reviews"
      description={
        data.count > 0
          ? `${data.average} out of 5 from ${data.count} review${data.count === 1 ? '' : 's'} on your profile.`
          : 'Patients you’ve seen can review you after a visit. Reviews show on your profile and booking page.'
      }
    >
      {data.reviews.length === 0 ? (
        <p className="text-sm text-pt-muted">No reviews yet.</p>
      ) : (
        <ul className="divide-y divide-pt-line">
          {data.reviews.map((r) => (
            <li key={r._id} className="space-y-2 py-4 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex items-center gap-0.5" aria-label={`${r.overallRating} out of 5`}>
                  {Array.from({ length: 5 }, (_, i) => (
                    <Star key={i} className={i < r.overallRating ? 'h-3.5 w-3.5 text-pt-ink' : 'h-3.5 w-3.5 text-pt-line-strong'} />
                  ))}
                </span>
                <span className="text-sm font-medium text-pt-ink">{r.reviewer}</span>
                <span className="text-xs text-pt-muted">{format(r.createdAt, 'd MMM yyyy')}</span>
                {r.status !== 'approved' && <StatusBadge>{STATUS[r.status]}</StatusBadge>}
              </div>
              {r.reviewTitle && <p className="text-sm font-semibold text-pt-ink">{r.reviewTitle}</p>}
              <p className="whitespace-pre-line text-sm text-pt-ink/80">{r.reviewText}</p>
              {r.response && answering !== r._id && (
                <p className="rounded-xl bg-pt-sunken px-3 py-2 text-sm text-pt-ink/80">
                  <span className="font-medium text-pt-ink">Your answer: </span>
                  {r.response.text}
                </p>
              )}
              {answering === r._id ? (
                <div className="space-y-2">
                  <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} placeholder="Thank them, or explain kindly. Everyone can read it." />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => void save(r._id)} disabled={busy || text.trim().length < 2}>
                      Post answer
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setAnswering(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                r.status === 'approved' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2"
                    onClick={() => {
                      setAnswering(r._id)
                      setText(r.response?.text ?? '')
                    }}
                  >
                    {r.response ? 'Change your answer' : 'Answer publicly'}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
