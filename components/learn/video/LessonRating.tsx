'use client'

/**
 * Netflix-style lesson rating: Not for me / I like this / Love this (two thumbs). After a
 * thumbs-down the learner can say what didn't work (optional). Shown in the player's bar, under the
 * lesson title and on the end screen; all three read the same rating (convex/learnPlayer.ts).
 */

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { toast } from 'sonner'
import { ThumbsDown, ThumbsUp } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import type { Id } from '@/convex/_generated/dataModel'
import { LESSON_RATINGS, RATING_LABELS, RATING_NOTE_MAX, RATING_REASONS, type LessonRating as Rating } from '@/lib/learn/player'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { playerApi } from './playerApi'

type LessonId = Id<'learnVideoLessons'>

/** Netflix's "love": two thumbs, the front one offset. */
export function LoveIcon({ className }: { className?: string }) {
  return (
    <span className={cn('relative inline-flex items-center', className)} aria-hidden>
      <ThumbsUp className="h-[1em] w-[1em] opacity-60" />
      <ThumbsUp className="-ml-[0.45em] h-[1em] w-[1em]" />
    </span>
  )
}

function RatingIcon({ rating, className }: { rating: Rating; className?: string }) {
  if (rating === 'down') return <ThumbsDown className={cn('h-[1em] w-[1em]', className)} />
  if (rating === 'up') return <ThumbsUp className={cn('h-[1em] w-[1em]', className)} />
  return <LoveIcon className={className} />
}

function useLessonRating(lessonId: LessonId) {
  const mine = useQuery(playerApi.myRating, { lessonId })
  const rate = useMutation(playerApi.rate)
  // Shown straight away; the live query catches up
  const [local, setLocal] = useState<Rating | null | undefined>(undefined)
  useEffect(() => setLocal(undefined), [mine?.rating])
  const current = local !== undefined ? local : (mine?.rating ?? null)

  const choose = async (rating: Rating) => {
    const next = current === rating ? null : rating
    setLocal(next)
    if (next === 'up' || next === 'love') playSound('vote')
    try {
      await rate({ lessonId, rating: next })
    } catch (err) {
      setLocal(undefined)
      toast.error(errorMessage(err, 'Couldn’t save your rating. Try again.'))
    }
    return next
  }
  const sendReasons = async (reasons: string[], note: string) => {
    try {
      await rate({ lessonId, rating: 'down', reasons, note: note || undefined })
      toast.success('Thanks. The course team will see this.')
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t send that. Try again.'))
    }
  }
  return { current, choose, sendReasons, loaded: mine !== undefined }
}

function ReasonsForm({ tone, onSend, onClose }: { tone: 'dark' | 'light'; onSend: (reasons: string[], note: string) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<string[]>([])
  const [note, setNote] = useState('')
  const dark = tone === 'dark'
  return (
    <div className={cn('rounded-2xl p-3.5 text-left', dark ? 'bg-rh-ink text-white' : 'border border-rh-ink/[0.08] bg-white text-rh-ink')}>
      <p className="text-sm font-semibold">What didn’t work?</p>
      <p className={cn('text-xs', dark ? 'text-white/55' : 'text-rh-ink/55')}>Optional. Only the course team sees it, without your name.</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {RATING_REASONS.map((r) => {
          const on = picked.includes(r.id)
          return (
            <button
              key={r.id}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked((cur) => (on ? cur.filter((x) => x !== r.id) : [...cur, r.id]))}
              className={cn(
                'rounded-full px-3 py-1.5 text-xs font-semibold transition',
                on
                  ? 'bg-rh-lime text-rh-ink'
                  : dark
                    ? 'bg-white/10 text-white/85 hover:bg-white/15'
                    : 'bg-rh-ink/[0.05] text-rh-ink/75 hover:bg-rh-ink/[0.09]'
              )}
            >
              {r.label}
            </button>
          )
        })}
      </div>
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={RATING_NOTE_MAX}
        rows={2}
        placeholder="Anything else? (optional)"
        aria-label="Anything else"
        className={cn(
          'mt-2.5 w-full resize-none rounded-xl px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
          dark ? 'bg-white/10 text-white placeholder:text-white/40' : 'bg-rh-ink/[0.04] text-rh-ink placeholder:text-rh-ink/40'
        )}
      />
      <div className="mt-2 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onClose}
          className={cn('h-9 rounded-full px-3.5 text-xs font-semibold', dark ? 'text-white/70 hover:text-white' : 'text-rh-ink/60 hover:text-rh-ink')}
        >
          Not now
        </button>
        <button
          type="button"
          disabled={picked.length === 0 && !note.trim()}
          onClick={() => {
            onSend(picked, note.trim())
            onClose()
          }}
          className="h-9 rounded-full bg-rh-lime px-4 text-xs font-semibold text-rh-ink transition disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </div>
  )
}

/**
 * bar: one thumbs button in the player; it opens the three choices (Netflix-style).
 * inline: under the lesson title. end: on the end screen, with labels.
 */
export function LessonRating({
  lessonId,
  variant,
  onInteract,
  onOpenChange,
}: {
  lessonId: LessonId
  variant: 'bar' | 'inline' | 'end'
  /** The learner touched it (the end screen stops its countdown) */
  onInteract?: () => void
  /** The bar's choices or reasons are open (keeps the player's controls showing) */
  onOpenChange?: (open: boolean) => void
}) {
  const { current, choose, sendReasons } = useLessonRating(lessonId)
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [hovered, setHovered] = useState<Rating | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    onOpenChange?.(open || asking)
  }, [open, asking, onOpenChange])

  // Bar: a tap elsewhere closes the choices
  useEffect(() => {
    if (variant !== 'bar' || (!open && !asking)) return
    const close = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) {
        setOpen(false)
        setAsking(false)
      }
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [variant, open, asking])

  const pick = async (rating: Rating) => {
    onInteract?.()
    setOpen(false)
    const next = await choose(rating)
    setAsking(next === 'down')
  }

  const choices = (size: 'sm' | 'lg', dark: boolean) =>
    LESSON_RATINGS.map((r) => {
      const on = current === r
      return (
        <button
          key={r}
          type="button"
          onClick={() => void pick(r)}
          onMouseEnter={() => setHovered(r)}
          onMouseLeave={() => setHovered(null)}
          onFocus={() => setHovered(r)}
          onBlur={() => setHovered(null)}
          aria-label={RATING_LABELS[r]}
          aria-pressed={on}
          title={RATING_LABELS[r]}
          className={cn(
            'flex shrink-0 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
            size === 'lg' ? 'h-12 w-12 text-[19px]' : 'h-10 w-10 text-[17px]',
            on
              ? 'bg-rh-lime text-rh-ink'
              : dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'border border-rh-ink/10 bg-white text-rh-ink/75 hover:border-rh-ink/30 hover:text-rh-ink'
          )}
        >
          <RatingIcon rating={r} />
        </button>
      )
    })

  if (variant === 'bar') {
    return (
      <div
        ref={wrapRef}
        className="relative"
        // Hover opens the choices for a real mouse only (a tap's fake mouse events would open and
        // then the tap itself would close them)
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return
          window.clearTimeout(closeTimer.current)
          if (!asking) setOpen(true)
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return
          closeTimer.current = window.setTimeout(() => setOpen(false), 250)
        }}
      >
        <button
          type="button"
          onClick={() => (asking ? setAsking(false) : setOpen((o) => !o))}
          aria-label={current ? `Your rating: ${RATING_LABELS[current]}` : 'Rate this lesson'}
          title={current ? RATING_LABELS[current] : 'Rate this lesson'}
          aria-expanded={open}
          className={cn(
            'flex h-9 w-9 items-center justify-center rounded-full text-[17px] transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
            current ? 'text-rh-lime' : 'text-white/90'
          )}
        >
          <RatingIcon rating={current ?? 'up'} />
        </button>
        {open && (
          <div className="absolute bottom-[calc(100%+0.5rem)] left-1/2 z-30 -translate-x-1/2">
            <p className="mb-1.5 whitespace-nowrap text-center text-xs font-semibold text-white">{RATING_LABELS[hovered ?? current ?? 'up']}</p>
            <div className="flex gap-1 rounded-full bg-rh-ink/95 p-1.5 shadow-lg backdrop-blur">{choices('sm', true)}</div>
          </div>
        )}
        {asking && (
          <div className="absolute bottom-[calc(100%+0.5rem)] right-0 z-30 w-[min(20rem,calc(100vw-2rem))] shadow-lg">
            <ReasonsForm tone="dark" onSend={(r, n) => void sendReasons(r, n)} onClose={() => setAsking(false)} />
          </div>
        )}
      </div>
    )
  }

  if (variant === 'end') {
    return (
      <div className="flex flex-col items-center">
        <p className="text-sm text-white/65">How was this lesson?</p>
        <div className="mt-2 flex items-start gap-3">
          {LESSON_RATINGS.map((r, i) => (
            <div key={r} className="flex w-16 flex-col items-center gap-1">
              {choices('lg', true)[i]}
              <span className="text-[11px] leading-tight text-white/60">{RATING_LABELS[r]}</span>
            </div>
          ))}
        </div>
        {asking && (
          <div className="mt-3 w-full max-w-sm">
            <ReasonsForm tone="dark" onSend={(r, n) => void sendReasons(r, n)} onClose={() => setAsking(false)} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-rh-ink/55">{current ? RATING_LABELS[current] : 'Rate this lesson'}</span>
        {choices('sm', false)}
      </div>
      {asking && (
        <div className="mt-3 max-w-md">
          <ReasonsForm tone="light" onSend={(r, n) => void sendReasons(r, n)} onClose={() => setAsking(false)} />
        </div>
      )}
    </div>
  )
}
