'use client'

/**
 * Admin › Learn › Community review (Dec 2026): teaching posts for the Rehabify team to check
 * ("we'll need to keep an eye on quality"). Marking one "Reviewed by Rehabify" shows a badge on it,
 * puts it first in the teaching feed and gives the author points. Reports stay in the community's
 * own reports panel.
 */

import { useState } from 'react'
import Image from 'next/image'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ArrowUpRight, BadgeCheck, Loader2, Presentation } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { AdminPage, FilterChips } from '@/components/admin/ui'
import { EmptyState, PageHeader, Panel, primaryButtonClass, softButtonClass, StatusBadge } from '@/components/admin/kit'
import { errorMessage } from '@/components/partners/portal/shared'
import { peerApi, type TeachingQueueRow } from '@/components/learn/social/socialApi'
import { learnUrl } from '@/lib/site-hosts'

function Row({ row, waiting }: { row: TeachingQueueRow; waiting: boolean }) {
  const setReviewed = useMutation(peerApi.setReviewed)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const href = learnUrl(`/community/post/${row.id}`)
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row">
      {row.cover && (
        <span className="relative h-24 w-full shrink-0 overflow-hidden rounded-xl bg-rh-cream sm:w-36">
          <Image src={row.cover} alt="" fill sizes="144px" unoptimized className="object-cover" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {row.skillLabel && <StatusBadge>{row.skillLabel}</StatusBadge>}
          {row.video && <StatusBadge tone="teal">Video</StatusBadge>}
          {row.reportCount > 0 && <StatusBadge tone="red">{row.reportCount} reports</StatusBadge>}
          <span className="text-xs text-neutral-500">
            By {row.author} · {row.room.title}
          </span>
        </div>
        <p className="mt-1 text-sm font-semibold text-rh-ink dark:text-white">{row.title}</p>
        <p className="mt-1 line-clamp-4 whitespace-pre-line text-sm leading-6 text-neutral-600 dark:text-neutral-300">{row.body}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {waiting && (
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="A short note for the author (optional)"
              maxLength={300}
              className="h-9 min-w-0 flex-1 rounded-xl border border-black/10 bg-white px-3 text-sm dark:border-white/10 dark:bg-rh-ink-3 dark:text-white"
            />
          )}
          <Button
            size="sm"
            className={waiting ? primaryButtonClass : softButtonClass}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await setReviewed({ postId: row.id, reviewed: waiting, note: note || undefined })
                toast.success(waiting ? 'Marked as reviewed. The author earns points.' : 'Review mark removed')
              } catch (err) {
                toast.error(errorMessage(err, 'That didn’t save.'))
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <BadgeCheck className="mr-1.5 h-3.5 w-3.5" />}
            {waiting ? 'Mark as reviewed' : 'Remove the mark'}
          </Button>
          <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-neutral-500 hover:text-rh-ink dark:hover:text-white">
            Open <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </li>
  )
}

export function CommunityReview() {
  const [show, setShow] = useState<'waiting' | 'reviewed'>('waiting')
  const rows = useQuery(peerApi.adminQueue, { show }) as TeachingQueueRow[] | undefined
  return (
    <AdminPage>
      <PageHeader
        title="Community review"
        description="Teaching posts from Learn members. Mark the good ones “Reviewed by Rehabify”: they go first in the teaching feed and the author earns points."
      />
      <FilterChips
        value={show}
        onChange={setShow}
        options={[
          { value: 'waiting', label: 'To review' },
          { value: 'reviewed', label: 'Reviewed' },
        ]}
      />
      <Panel title={show === 'waiting' ? 'Teaching posts to review' : 'Reviewed teaching posts'}>
        {rows === undefined ? (
          <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<Presentation />} title={show === 'waiting' ? 'Nothing to review' : 'None reviewed yet'} />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {rows.map((row) => (
              <Row key={row.id} row={row} waiting={show === 'waiting'} />
            ))}
          </ul>
        )}
      </Panel>
    </AdminPage>
  )
}
