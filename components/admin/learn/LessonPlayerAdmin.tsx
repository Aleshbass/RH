'use client'

/**
 * Admin › Learn › a course: the lesson player's admin side (Dec 2026, convex/learnPlayer.ts).
 *  - Chapters for a lesson (in the lesson drawer): "2:15 Palpation" lines, or suggested by the AI
 *    from the timed transcript and edited before saving.
 *  - Ratings: Netflix-style counts per lesson, with the reasons and anonymous notes from thumbs-downs.
 */

import { useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { Loader2, ThumbsDown, ThumbsUp } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { softButtonClass } from '@/components/admin/ui'
import { errorMessage, textareaClass } from '@/components/admin/partners/shared'
import { Field } from '@/components/admin/learn/drawer'
import type { Id } from '@/convex/_generated/dataModel'
import { LoveIcon } from '@/components/learn/video/LessonRating'
import { playerApi, type LessonRatingStats } from '@/components/learn/video/playerApi'
import { RATING_REASONS, likedPct, parseChapters } from '@/lib/learn/player'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'

type LessonId = Id<'learnVideoLessons'>
type CourseId = Id<'learnVideoCourses'>

// ─────────────────────────────────────────────────────────────────────────────
// Chapters
// ─────────────────────────────────────────────────────────────────────────────

export function LessonChaptersField({ lessonId }: { lessonId: LessonId }) {
  const data = useQuery(playerApi.adminChapters, { lessonId })
  const saveChapters = useMutation(playerApi.adminSetChapters)
  const suggest = useAction(playerApi.adminSuggestChapters)
  // null: show the saved chapters as they are
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'ai' | null>(null)

  const value = text ?? data?.text ?? ''
  const { chapters, errors } = parseChapters(value, data?.durationSec ?? 0)
  const dirty = data ? value.trim() !== data.text.trim() : false

  const onSave = async () => {
    setBusy('save')
    try {
      const result = await saveChapters({ lessonId, text: value })
      toast.success(result.count ? `${result.count} ${result.count === 1 ? 'chapter' : 'chapters'} saved` : 'Chapters removed')
      playSound('success')
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t save the chapters.'))
      playSound('error')
    } finally {
      setBusy(null)
    }
  }

  const onSuggest = async () => {
    setBusy('ai')
    try {
      const result = await suggest({ lessonId })
      setText(result.text)
      toast.success(`${result.count} chapters suggested. Check the names and times, then save.`)
    } catch (err) {
      toast.error(errorMessage(err, 'The AI couldn’t suggest chapters just now.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Field
      label="Chapters (optional)"
      htmlFor="vl-chapters"
      hint={
        errors.length
          ? <span className="text-rose-600">{errors[0]}</span>
          : 'One per line, a time then a name, e.g. 2:15 Palpation. Learners see them on the timeline and under the video.'
      }
    >
      <textarea
        id="vl-chapters"
        value={value}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder={'0:00 Introduction\n2:15 Palpation\n6:40 Special tests'}
        className={cn(textareaClass, 'font-mono text-[13px]')}
        disabled={data === undefined}
      />
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button size="sm" className={cn(softButtonClass, 'h-8')} variant="ghost" onClick={onSave} disabled={!dirty || errors.length > 0 || busy !== null}>
          {busy === 'save' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          Save chapters
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className={cn(softButtonClass, 'h-8')}
          onClick={onSuggest}
          disabled={busy !== null || !data?.timedTranscript}
          title={data?.timedTranscript ? undefined : 'Add a transcript with times first (Exams › Transcripts)'}
        >
          {busy === 'ai' && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          Suggest with AI
        </Button>
        <span className="text-xs text-neutral-500">
          {chapters.length ? `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}` : 'No chapters'}
          {dirty ? ' · not saved' : ''}
        </span>
      </div>
    </Field>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Ratings
// ─────────────────────────────────────────────────────────────────────────────

/** Ratings per lesson for the course, as a map by lesson id (undefined while loading). */
export function useCourseRatings(courseId: CourseId) {
  const rows = useQuery(playerApi.adminRatings, { courseId })
  return rows ? new Map(rows.map((r) => [r.lessonId as string, r])) : undefined
}

export function RatingChip({ stats, onOpen }: { stats: LessonRatingStats | undefined; onOpen: () => void }) {
  const total = stats ? stats.down + stats.up + stats.love : 0
  if (!stats || total === 0) return <span className="text-[11px] text-neutral-400">No ratings yet</span>
  const pct = likedPct(stats)
  return (
    <button
      type="button"
      onClick={onOpen}
      className="inline-flex items-center gap-1.5 rounded-full bg-rh-canvas px-2 py-0.5 text-[11px] font-semibold text-rh-ink transition hover:bg-rh-lime dark:bg-white/[0.06] dark:text-white dark:hover:text-rh-ink"
      title="See ratings and feedback"
    >
      <ThumbsUp className="h-3 w-3" />
      {pct}% liked · {total}
      {stats.notes.length > 0 && <span className="text-neutral-500">· {stats.notes.length} {stats.notes.length === 1 ? 'note' : 'notes'}</span>}
    </button>
  )
}

export function LessonRatingsDialog({ title, stats, onClose }: { title: string | null; stats: LessonRatingStats | undefined; onClose: () => void }) {
  const total = stats ? stats.down + stats.up + stats.love : 0
  const rows = stats
    ? [
        { label: 'Love this', count: stats.love, icon: <LoveIcon className="text-[13px]" /> },
        { label: 'I like this', count: stats.up, icon: <ThumbsUp className="h-3.5 w-3.5" /> },
        { label: 'Not for me', count: stats.down, icon: <ThumbsDown className="h-3.5 w-3.5" /> },
      ]
    : []
  const reasons = stats
    ? RATING_REASONS.map((r) => ({ label: r.label, count: stats.reasons[r.id] ?? 0 }))
        .filter((r) => r.count > 0)
        .sort((a, b) => b.count - a.count)
    : []
  return (
    <Dialog open={title !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-2xl sm:max-w-lg dark:border-white/10 dark:bg-rh-ink-2">
        <DialogHeader>
          <DialogTitle className="dark:text-white">{title}</DialogTitle>
          <DialogDescription>
            {total} {total === 1 ? 'rating' : 'ratings'} from learners. Notes are anonymous; admins’ own preview ratings aren’t counted.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center gap-3 text-sm">
              <span className="flex w-28 shrink-0 items-center gap-2 text-rh-ink dark:text-white">
                <span className="flex w-5 justify-center">{r.icon}</span>
                {r.label}
              </span>
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/10">
                <span className="block h-full rounded-full bg-rh-ink dark:bg-rh-lime" style={{ width: `${total ? (r.count / total) * 100 : 0}%` }} />
              </span>
              <span className="w-8 shrink-0 text-right tabular-nums text-neutral-500">{r.count}</span>
            </div>
          ))}
        </div>
        {reasons.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">What didn’t work</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {reasons.map((r) => (
                <span key={r.label} className="rounded-full bg-rh-canvas px-2.5 py-1 text-xs font-medium text-rh-ink dark:bg-white/[0.06] dark:text-white">
                  {r.label} · {r.count}
                </span>
              ))}
            </div>
          </div>
        )}
        {stats && stats.notes.length > 0 && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-500">Notes</p>
            <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">
              {stats.notes.map((n, i) => (
                <li key={`${n.at}-${i}`} className="rounded-xl bg-rh-canvas px-3 py-2 text-sm text-rh-ink dark:bg-white/[0.04] dark:text-white">
                  {n.text}
                  <span className="mt-0.5 block text-[11px] text-neutral-500">{new Date(n.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
