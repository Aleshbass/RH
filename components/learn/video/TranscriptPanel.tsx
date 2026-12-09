'use client'

/**
 * Under the lesson video: the lesson's chapters and its transcript. The line being spoken is
 * highlighted and kept in view (unless the learner is scrolling or searching); tap a line or a
 * chapter to jump there. Untimed transcripts (pasted text) show as plain paragraphs.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlignLeft, ChevronDown, List, Search } from '@/components/icons'
import { chapterAt, formatStamp, segmentAt } from '@/lib/learn/player'
import { cn } from '@/lib/utils'
import type { LessonExtras } from './playerApi'

type Tab = 'chapters' | 'transcript'

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>
  const lower = text.toLowerCase()
  const q = query.toLowerCase()
  const parts: ReactNode[] = []
  let from = 0
  let i = lower.indexOf(q)
  while (i >= 0) {
    if (i > from) parts.push(text.slice(from, i))
    parts.push(
      <mark key={i} className="rounded bg-rh-lime/70 px-0.5 text-rh-ink">
        {text.slice(i, i + q.length)}
      </mark>
    )
    from = i + q.length
    i = lower.indexOf(q, from)
  }
  parts.push(text.slice(from))
  return <>{parts}</>
}

export function TranscriptPanel({
  extras,
  getTime,
  onSeek,
}: {
  extras: LessonExtras | null | undefined
  getTime: () => number
  onSeek: (sec: number) => void
}) {
  const chapters = extras?.chapters ?? []
  const transcript = extras?.transcript ?? null
  const [tab, setTab] = useState<Tab | null>(null)
  const [open, setOpen] = useState(true)
  const [query, setQuery] = useState('')
  const [now, setNow] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const userScrolledAt = useRef(0)
  const activeTab: Tab = tab ?? (transcript ? 'transcript' : 'chapters')

  // Where the video is, twice a second while the panel is open
  useEffect(() => {
    if (!open) return
    const timer = window.setInterval(() => setNow(getTime()), 500)
    return () => window.clearInterval(timer)
  }, [open, getTime])

  const segments = useMemo(() => transcript?.segments ?? [], [transcript])
  const activeLine = transcript?.timed ? segmentAt(segments, now) : -1
  const activeChapter = chapterAt(chapters, now)
  const q = query.trim()
  const shown = useMemo(
    () => segments.map((s, i) => ({ ...s, i })).filter((s) => !q || s.t.toLowerCase().includes(q.toLowerCase())),
    [segments, q]
  )

  // Keep the spoken line in view (not while the learner scrolls or searches)
  useEffect(() => {
    if (!open || activeTab !== 'transcript' || q || activeLine < 0) return
    if (Date.now() - userScrolledAt.current < 4000) return
    const list = listRef.current
    const el = list?.querySelector<HTMLElement>(`[data-line="${activeLine}"]`)
    if (!list || !el) return
    list.scrollTo({ top: Math.max(0, el.offsetTop - list.clientHeight / 3), behavior: 'smooth' })
  }, [activeLine, activeTab, open, q])

  if (!extras || (!transcript && chapters.length === 0)) return null

  const tabs: { id: Tab; label: string; icon: typeof List }[] = [
    ...(chapters.length ? [{ id: 'chapters' as const, label: `Chapters (${chapters.length})`, icon: List }] : []),
    ...(transcript ? [{ id: 'transcript' as const, label: 'Transcript', icon: AlignLeft }] : []),
  ]

  return (
    <section className="mt-6 rounded-[1.75rem] border border-rh-ink/[0.07] bg-white p-4 sm:p-5" aria-label="Chapters and transcript">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap gap-1.5" role="tablist" aria-label="Lesson text">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => {
                setTab(t.id)
                setOpen(true)
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition',
                activeTab === t.id && open ? 'bg-rh-ink text-white' : 'bg-rh-ink/[0.05] text-rh-ink/70 hover:bg-rh-ink/[0.09] hover:text-rh-ink'
              )}
            >
              <t.icon className="h-3 w-3" /> {t.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? 'Hide' : 'Show'}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-rh-ink/50 hover:bg-rh-ink/[0.05] hover:text-rh-ink"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>

      {open && activeTab === 'chapters' && (
        <ol className="mt-3 max-h-80 space-y-0.5 overflow-y-auto">
          {chapters.map((c, i) => (
            <li key={c.at}>
              <button
                type="button"
                onClick={() => onSeek(c.at)}
                aria-current={i === activeChapter ? 'true' : undefined}
                className={cn(
                  'flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition',
                  i === activeChapter ? 'bg-rh-cream' : 'hover:bg-rh-ink/[0.04]'
                )}
              >
                <span
                  className={cn(
                    'w-14 shrink-0 rounded-full py-1 text-center text-xs font-semibold tabular-nums',
                    i === activeChapter ? 'bg-rh-ink text-rh-lime' : 'bg-rh-ink/[0.06] text-rh-ink/70'
                  )}
                >
                  {formatStamp(c.at)}
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium text-rh-ink">{c.title}</span>
              </button>
            </li>
          ))}
        </ol>
      )}

      {open && activeTab === 'transcript' && transcript && (
        <>
          <label className="mt-3 flex h-10 items-center gap-2 rounded-full bg-rh-ink/[0.04] px-3.5 focus-within:ring-2 focus-within:ring-rh-lime">
            <Search className="h-3.5 w-3.5 shrink-0 text-rh-ink/40" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search the transcript"
              aria-label="Search the transcript"
              className="min-w-0 flex-1 bg-transparent text-sm text-rh-ink outline-none placeholder:text-rh-ink/40"
            />
            {q && <span className="shrink-0 text-xs tabular-nums text-rh-ink/45">{shown.length} found</span>}
          </label>
          <div
            ref={listRef}
            className="relative mt-2 max-h-80 overflow-y-auto pr-1"
            onWheel={() => (userScrolledAt.current = Date.now())}
            onTouchMove={() => (userScrolledAt.current = Date.now())}
          >
            {shown.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-rh-ink/50">No lines match “{q}”.</p>
            ) : (
              shown.map((s) =>
                transcript.timed && s.s >= 0 ? (
                  <button
                    key={s.i}
                    type="button"
                    data-line={s.i}
                    onClick={() => onSeek(s.s)}
                    className={cn(
                      'flex w-full gap-3 rounded-xl px-3 py-2 text-left transition',
                      s.i === activeLine ? 'bg-rh-cream' : 'hover:bg-rh-ink/[0.04]'
                    )}
                  >
                    <span className={cn('w-12 shrink-0 pt-0.5 text-xs font-semibold tabular-nums', s.i === activeLine ? 'text-rh-ink' : 'text-rh-ink/40')}>
                      {formatStamp(s.s)}
                    </span>
                    <span className={cn('min-w-0 flex-1 text-[14px] leading-6', s.i === activeLine ? 'text-rh-ink' : 'text-rh-ink/75')}>
                      <Highlight text={s.t} query={q} />
                    </span>
                  </button>
                ) : (
                  <p key={s.i} className="px-3 py-2 text-[14px] leading-6 text-rh-ink/75">
                    <Highlight text={s.t} query={q} />
                  </p>
                )
              )
            )}
          </div>
        </>
      )}
    </section>
  )
}
