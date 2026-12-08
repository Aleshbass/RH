'use client'

/**
 * Admin › Learn › Marking: written exam answers a person needs to mark. Two kinds: the AI marker
 * couldn't (no key, an outage), or a learner asked for a re-mark. The reviewer ticks the guide
 * points the answer makes and writes feedback; the score is worked out from the ticks.
 */

import { useEffect, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Check, ClipboardCheck, Loader2 } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { AdminPage, textareaFieldClass } from '@/components/admin/ui'
import { EmptyState, PageHeader, Panel, primaryButtonClass, StatusBadge } from '@/components/admin/kit'
import { errorMessage } from '@/components/partners/portal/shared'
import { AdminDrawer } from '@/components/admin/learn/drawer'
import { examAdminApi, type AttemptId, type MarkingRow } from '@/components/learn/exams/examApi'
import { cn } from '@/lib/utils'

function Review({ attemptId, onClose }: { attemptId: AttemptId | null; onClose: () => void }) {
  const data = useQuery(examAdminApi.review, attemptId ? { attemptId } : 'skip')
  const remark = useMutation(examAdminApi.remark)
  const [hits, setHits] = useState<Record<number, string[]>>({})
  const [feedback, setFeedback] = useState<Record<number, string>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!data) return
    setHits(Object.fromEntries(data.items.map((i) => [i.index, i.rubric.filter((r) => r.hit).map((r) => r.id)])))
    setFeedback(Object.fromEntries(data.items.map((i) => [i.index, i.feedback ?? ''])))
    setNote('')
  }, [data])

  return (
    <AdminDrawer
      open={attemptId !== null}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={data ? `Mark: ${data.learner}` : 'Mark'}
      description={data ? `Pass mark ${data.passMark}%${data.scorePct !== null ? ` · now ${data.scorePct}%` : ''}` : undefined}
      footer={
        <Button
          className={primaryButtonClass}
          disabled={busy || !data}
          onClick={async () => {
            if (!attemptId || !data) return
            setBusy(true)
            try {
              await remark({
                attemptId,
                items: data.items.map((i) => ({ index: i.index, hits: hits[i.index] ?? [], feedback: feedback[i.index] ?? '' })),
                note: note || undefined,
              })
              toast.success('Marked. The learner has been told.')
              onClose()
            } catch (err) {
              toast.error(errorMessage(err, 'Couldn’t save the marks.'))
            } finally {
              setBusy(false)
            }
          }}
        >
          {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="mr-2 h-4 w-4" />} Save marks
        </Button>
      }
    >
      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-neutral-400" />
      ) : (
        <div className="space-y-6">
          {data.appeal && (
            <p className="rounded-xl bg-rh-peach px-3 py-2 text-sm text-[#b4690e] dark:bg-white/[0.05] dark:text-amber-300">
              <span className="font-semibold">The learner says: </span>
              {data.appeal.reason}
            </p>
          )}
          {data.items.map((item, n) => {
            const mine = hits[item.index] ?? []
            const marks = item.rubric.filter((r) => mine.includes(r.id)).reduce((s, r) => s + r.marks, 0)
            return (
              <section key={item.index} className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Written answer {n + 1}</p>
                {item.scenario && <p className="whitespace-pre-line rounded-xl bg-rh-cream px-3 py-2 text-sm text-rh-ink/80 dark:bg-white/[0.04] dark:text-neutral-300">{item.scenario}</p>}
                <p className="text-sm font-semibold text-rh-ink dark:text-white">{item.prompt}</p>
                <p className="whitespace-pre-line rounded-xl border border-black/[0.06] px-3 py-2 text-sm leading-6 text-rh-ink dark:border-white/[0.08] dark:text-neutral-200">
                  {item.answer || '(no answer)'}
                </p>
                <div>
                  <p className="text-xs font-medium text-neutral-500">
                    Points made: {marks} of {item.maxMarks}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {item.rubric.map((r) => (
                      <li key={r.id}>
                        <label className="flex cursor-pointer items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={mine.includes(r.id)}
                            onChange={(e) =>
                              setHits((h) => ({
                                ...h,
                                [item.index]: e.target.checked ? [...mine, r.id] : mine.filter((x) => x !== r.id),
                              }))
                            }
                            className="mt-1 h-4 w-4 accent-rh-lime"
                          />
                          <span className="text-rh-ink dark:text-neutral-200">
                            {r.point} <span className="text-neutral-400">({r.marks})</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
                {item.modelAnswer && (
                  <details className="text-sm">
                    <summary className="cursor-pointer font-medium text-neutral-600 dark:text-neutral-300">Model answer</summary>
                    <p className="mt-1 whitespace-pre-line text-neutral-600 dark:text-neutral-400">{item.modelAnswer}</p>
                  </details>
                )}
                <textarea
                  rows={3}
                  value={feedback[item.index] ?? ''}
                  onChange={(e) => setFeedback((f) => ({ ...f, [item.index]: e.target.value }))}
                  placeholder="Feedback for the learner"
                  className={textareaFieldClass}
                />
              </section>
            )
          })}
          {data.appeal && (
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note on the re-mark (optional)" className={textareaFieldClass} />
          )}
        </div>
      )}
    </AdminDrawer>
  )
}

export function MarkingQueue() {
  const rows = useQuery(examAdminApi.markingQueue, {}) as MarkingRow[] | undefined
  const [open, setOpen] = useState<AttemptId | null>(null)
  return (
    <AdminPage>
      <PageHeader title="Marking" description="Written exam answers waiting for a person: the AI couldn’t mark them, or the learner asked for a re-mark." />
      <Panel title="Waiting" description={rows ? `${rows.length} to mark` : undefined}>
        {rows === undefined ? (
          <div className="flex items-center gap-2 px-5 pb-5 text-sm text-neutral-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={<ClipboardCheck />} title="Nothing to mark" description="Written answers are marked by AI against the marking guide. Re-mark requests show up here." />
        ) : (
          <ul className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r.id)} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-rh-canvas dark:hover:bg-white/[0.03]">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-rh-ink dark:text-white">
                      {r.learner} · {r.courseTitle}
                    </span>
                    <span className={cn('block truncate text-xs', r.reason === 'appeal' ? 'text-[#b4690e]' : 'text-neutral-500')}>
                      {r.reason === 'appeal' ? `Re-mark asked: ${r.appealReason ?? ''}` : (r.error ?? 'The AI marker didn’t finish')}
                    </span>
                  </span>
                  <StatusBadge tone={r.reason === 'appeal' ? 'amber' : 'red'}>{r.reason === 'appeal' ? 'Re-mark' : 'Needs marking'}</StatusBadge>
                  <span className="hidden text-xs text-neutral-500 sm:block">{new Date(r.submittedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Review attemptId={open} onClose={() => setOpen(null)} />
    </AdminPage>
  )
}
