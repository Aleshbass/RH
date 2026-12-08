'use client'

/**
 * "Ask about this lesson": the AI tutor under the lesson video. It answers from the lesson's
 * transcript, and every answer links to the moments in the video it used (tap to jump there).
 * Shown only once the lesson has a transcript.
 */

import { useEffect, useRef, useState } from 'react'
import { useAction, useMutation, useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { Lightbulb, Loader2, Play, RotateCcw, Send } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { errorMessage } from '@/components/partners/portal/shared'
import { formatStamp } from '@/lib/learn/exams'
import { cn } from '@/lib/utils'
import { tutorApi } from './examApi'

const STARTERS = [
  'Sum up this lesson in 5 points',
  'What are the red flags to watch for here?',
  'Explain the part I just watched more simply',
  'Ask me 3 questions to check I understood',
]

export function TutorPanel({
  lessonId,
  onSeek,
  getTime,
}: {
  lessonId: Id<'learnVideoLessons'>
  onSeek: (sec: number) => void
  getTime: () => number
}) {
  const reduce = useReducedMotion()
  const chat = useQuery(tutorApi.chat, { lessonId })
  const ask = useAction(tutorApi.ask)
  const clear = useMutation(tutorApi.clear)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const count = chat?.messages.length ?? 0

  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  }, [count, reduce])

  if (!chat || !chat.ready) return null
  const thinking = sending || chat.thinking

  const send = async (question: string) => {
    const q = question.trim()
    if (!q || thinking) return
    setText('')
    setSending(true)
    try {
      await ask({ lessonId, question: q, atSec: Math.floor(getTime()) || undefined })
    } catch (err) {
      setText(q)
      toast.error(errorMessage(err, 'The tutor couldn’t answer just now. Try again.'))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="mt-6 rounded-[1.75rem] border border-rh-ink/[0.07] bg-white p-4 sm:p-5" aria-label="Ask about this lesson">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rh-ink text-rh-lime">
            <Lightbulb className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-rh-ink">Ask about this lesson</h2>
            <p className="truncate text-xs text-rh-ink/50">AI tutor · answers from this lesson, with links to the moment</p>
          </div>
        </div>
        {count > 0 && (
          <button
            type="button"
            onClick={() => void clear({ lessonId })}
            className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-rh-ink/50 hover:bg-rh-ink/[0.05] hover:text-rh-ink"
          >
            <RotateCcw className="h-3 w-3" /> New chat
          </button>
        )}
      </div>

      {count > 0 && (
        <div className="mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-1">
          <AnimatePresence initial={false}>
            {chat.messages.map((m, i) => (
              <motion.div
                key={`${m.at}-${i}`}
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn('flex', m.role === 'learner' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-[14px] leading-6',
                    m.role === 'learner' ? 'rounded-br-md bg-rh-ink text-white' : 'rounded-bl-md bg-rh-cream text-rh-ink'
                  )}
                >
                  {m.text}
                  {m.role === 'tutor' && m.cites.length > 0 && (
                    <span className="mt-2 flex flex-wrap gap-1.5">
                      {m.cites.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => onSeek(sec)}
                          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-semibold tabular-nums text-rh-ink shadow-sm hover:bg-rh-lime"
                        >
                          <Play className="h-2.5 w-2.5" /> {formatStamp(sec)}
                        </button>
                      ))}
                    </span>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {thinking && (
            <div className="flex justify-start">
              <span className="inline-flex items-center gap-1 rounded-2xl rounded-bl-md bg-rh-cream px-4 py-3" aria-label="The tutor is thinking">
                {[0, 1, 2].map((d) => (
                  <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-rh-ink/50" style={{ animationDelay: `${d * 120}ms` }} />
                ))}
              </span>
            </div>
          )}
          <div ref={end} />
        </div>
      )}

      {count === 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {STARTERS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => void send(s)}
              disabled={thinking}
              className="rounded-full border border-rh-ink/10 px-3 py-1.5 text-left text-xs font-medium text-rh-ink/75 transition hover:border-rh-ink/30 hover:text-rh-ink"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <form
        className="mt-4 flex items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void send(text)
        }}
      >
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void send(text)
            }
          }}
          rows={1}
          maxLength={600}
          placeholder="Ask a question about this lesson…"
          className="max-h-32 min-h-12 flex-1 resize-none rounded-2xl border border-rh-ink/10 bg-white px-4 py-3 text-base leading-6 text-rh-ink outline-none placeholder:text-rh-ink/35 focus:border-rh-ink/40"
        />
        <button
          type="submit"
          disabled={thinking || !text.trim()}
          aria-label="Ask"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-rh-ink text-white transition hover:bg-black disabled:opacity-40"
        >
          {thinking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </form>
      <p className="mt-2 text-[11px] leading-4 text-rh-ink/40">
        The tutor can be wrong. It helps with this lesson only and never gives advice about a real patient.
      </p>
    </section>
  )
}
