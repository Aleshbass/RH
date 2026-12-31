'use client'

import { useState, type ReactNode } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { formatDistanceToNow } from 'date-fns'
import { toast } from 'sonner'
import { CalendarClock, FileText } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { ConfirmDialog, EmptyState, Panel, StatusBadge, listRowClass, softButtonClass } from '@/components/admin/ui'
import { AUDIENCE_LABEL } from '@/lib/email/marketing'
import { sendTimeText } from '@/lib/email/schedule'
import { marketingApi, type MarketingDraftRow } from '@/lib/marketingApi'
import type { Id } from '@/convex/_generated/dataModel'
import { cn } from '@/lib/utils'
import { ScheduleDialog, errorText, planText } from './ScheduleDialog'

/** A scheduled send this late didn't happen */
const LATE_MS = 15 * 60_000

export const draftAudienceText = (d: Pick<MarketingDraftRow, 'audience' | 'peopleCount'>) =>
  d.audience === 'individual' ? `${d.peopleCount} ${d.peopleCount === 1 ? 'person' : 'people'}` : AUDIENCE_LABEL[d.audience]

/** Emails waiting for their time, then unfinished ones. Every admin with this page sees the same list. */
export function DraftsPanel({ onOpen, onGone }: { onOpen: (id: Id<'marketingDrafts'>) => void; onGone: (id: Id<'marketingDrafts'>) => void }) {
  const lists = useQuery(marketingApi.drafts, {})
  const schedule = useMutation(marketingApi.scheduleDraft)
  const stop = useMutation(marketingApi.stopScheduled)
  const remove = useMutation(marketingApi.deleteDraft)
  const [timing, setTiming] = useState<MarketingDraftRow | null>(null)
  const [deleting, setDeleting] = useState<MarketingDraftRow | null>(null)
  const [stopping, setStopping] = useState<Id<'marketingDrafts'> | null>(null)

  const stopIt = async (d: MarketingDraftRow, edit: boolean) => {
    setStopping(d._id)
    try {
      await stop({ draftId: d._id })
      toast.success(edit ? "It won't go out until you schedule it again." : 'Stopped. It is back in your drafts.')
      if (edit) onOpen(d._id)
    } catch (error) {
      toast.error(errorText(error, 'Could not stop the email'))
    } finally {
      setStopping(null)
    }
  }

  if (lists === undefined) return <div className="h-48 animate-pulse rounded-2xl bg-black/[0.04] dark:bg-white/[0.04]" />

  const small = cn(softButtonClass, 'h-8 px-3 text-xs')
  const row = (d: MarketingDraftRow, detail: ReactNode, buttons: ReactNode) => (
    <li key={d._id} className={cn(listRowClass, 'flex-col items-stretch gap-3 py-4 sm:flex-row sm:items-center')}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold text-rh-ink dark:text-white">{d.subject || d.heading || 'No subject yet'}</p>
        {detail}
        {d.lastError && <p className="mt-1 text-xs text-rose-600">Didn&apos;t go out: {d.lastError}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {buttons}
        <Button variant="ghost" size="sm" onClick={() => setDeleting(d)} className="h-8 rounded-xl px-3 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700">
          Delete
        </Button>
      </div>
    </li>
  )
  const grey = 'mt-0.5 text-xs text-neutral-500 dark:text-neutral-400'

  return (
    <div className="space-y-6">
      <Panel>
        <h2 className="border-b border-black/[0.05] px-5 py-4 text-sm font-semibold text-rh-ink dark:border-white/[0.06] dark:text-white">Scheduled</h2>
        {lists.scheduled.length === 0 ? (
          <EmptyState icon={<CalendarClock />} title="Nothing scheduled" description="Write an email, then choose Schedule to pick when it goes out." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {lists.scheduled.map((d) =>
              row(
                d,
                <>
                  <p className="mt-0.5 text-sm text-rh-ink dark:text-white">{d.plan && d.sendAt ? planText(d.plan, d.sendAt) : ''}</p>
                  <p className={grey}>
                    To {draftAudienceText(d)} · by {d.updatedByName}
                    {d.sentTimes && d.lastSentAt && d.plan ? ` · sent ${d.sentTimes} ${d.sentTimes === 1 ? 'time' : 'times'}, last on ${sendTimeText(d.lastSentAt, d.plan.timeZone)}` : ''}
                  </p>
                  {d.sendAt && Date.now() - d.sendAt > LATE_MS ? <StatusBadge tone="red" className="mt-1">Didn&apos;t go out. Change its time to try again.</StatusBadge> : null}
                </>,
                <>
                  <Button variant="ghost" size="sm" onClick={() => setTiming(d)} className={small}>Change time</Button>
                  <Button variant="ghost" size="sm" disabled={stopping === d._id} onClick={() => stopIt(d, true)} className={small}>Stop and edit</Button>
                  <Button variant="ghost" size="sm" disabled={stopping === d._id} onClick={() => stopIt(d, false)} className={small}>Stop</Button>
                </>
              )
            )}
          </ul>
        )}
      </Panel>

      <Panel>
        <h2 className="border-b border-black/[0.05] px-5 py-4 text-sm font-semibold text-rh-ink dark:border-white/[0.06] dark:text-white">Drafts</h2>
        {lists.drafts.length === 0 ? (
          <EmptyState icon={<FileText />} title="No drafts" description="An email you start writing is saved here by itself until you send it." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {lists.drafts.map((d) =>
              row(
                d,
                <p className={grey}>
                  To {draftAudienceText(d)} · saved {formatDistanceToNow(d.updatedAt, { addSuffix: true })} by {d.updatedByName}
                </p>,
                <Button variant="ghost" size="sm" onClick={() => onOpen(d._id)} className={small}>Open</Button>
              )
            )}
          </ul>
        )}
      </Panel>

      <ScheduleDialog
        open={timing !== null}
        onOpenChange={(open) => !open && setTiming(null)}
        audienceText={timing ? draftAudienceText(timing) : ''}
        isGroup={timing?.audience !== 'individual'}
        plan={timing?.plan}
        onSchedule={async (plan) => {
          if (!timing) return
          const { sendAt } = await schedule({ draftId: timing._id, ...plan })
          toast.success(`Now goes out ${sendTimeText(sendAt, plan.timeZone)}.`)
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={deleting?.status === 'scheduled' ? 'Delete this scheduled email?' : 'Delete this draft?'}
        description={`"${deleting?.subject || deleting?.heading || 'No subject yet'}" ${deleting?.status === 'scheduled' ? "won't go out and " : ''}can't be brought back.`}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!deleting) return
          onGone(deleting._id)
          await remove({ draftId: deleting._id })
          toast.success('Deleted')
        }}
      />
    </div>
  )
}
