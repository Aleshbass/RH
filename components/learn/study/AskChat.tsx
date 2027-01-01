'use client'

/** A short tutor chat that lives on the screen only: their own notes, or one part of the 3D body. */

import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Send } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { cn } from '@/lib/utils'
import { tick } from './play'

export type ChatLine = { role: 'learner' | 'tutor'; text: string }

export function AskChat({ starters, placeholder, note, onAsk, dark = false, className }: { starters: string[]; placeholder: string; note: string; onAsk: (question: string, history: ChatLine[]) => Promise<{ answer: string }>; dark?: boolean; className?: string }) {
  const reduce = useReducedMotion()
  const [lines, setLines] = useState<ChatLine[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const alive = useRef(true)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const follow = () => end.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
  useEffect(() => {
    if (lines.length || busy) follow()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines.length, busy])

  const send = async (question: string) => {
    const q = question.trim()
    if (q.length < 3 || busy) return
    const before = lines
    setText('')
    setProblem(null)
    setLines([...before, { role: 'learner', text: q }])
    setBusy(true)
    tick()
    try {
      const { answer } = await onAsk(q, before.slice(-6))
      if (alive.current) setLines((l) => [...l, { role: 'tutor', text: answer }])
    } catch (err) {
      if (!alive.current) return
      setLines(before)
      setText(q)
      setProblem(errorMessage(err, 'The tutor couldn’t answer just now. Try again.'))
    } finally {
      if (alive.current) setBusy(false)
    }
  }

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {lines.length === 0 ? (
          <div className="flex flex-col items-start gap-2 py-1">
            {starters.map((s, i) => (
              <motion.button
                key={s}
                type="button"
                initial={reduce ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.06 * i }}
                onClick={() => void send(s)}
                className={cn('min-h-11 rounded-3xl rounded-bl-lg px-4 py-2.5 text-left text-[15px] font-medium leading-5 transition active:scale-[0.98]', dark ? 'bg-white/10 text-white hover:bg-white/15' : 'learn-raise bg-white text-rh-ink shadow-soft hover:-translate-y-0.5')}
              >
                {s}
              </motion.button>
            ))}
          </div>
        ) : (
          <div className="space-y-3 py-1" aria-live="polite">
            {lines.map((m, i) => (
              <motion.div key={i} initial={reduce ? false : { opacity: 0, y: 12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} className={cn('flex', m.role === 'learner' ? 'justify-end' : 'justify-start')}>
                <p className={cn('max-w-[88%] whitespace-pre-line rounded-3xl px-4 py-3 text-[15px] leading-6', m.role === 'learner' ? 'rounded-br-lg bg-[#00cd0f] text-[rgb(11_19_18)]' : dark ? 'rounded-bl-lg bg-white/10 text-white' : 'rounded-bl-lg learn-raise bg-white text-rh-ink shadow-soft')}>
                  {m.role === 'tutor' && i === lines.length - 1 && !reduce ? <Typed text={m.text} onGrow={follow} /> : m.text}
                </p>
              </motion.div>
            ))}
            {busy && (
              <span className={cn('inline-flex items-center gap-1.5 rounded-3xl rounded-bl-lg px-5 py-4', dark ? 'bg-white/10 text-white' : 'learn-raise bg-white text-rh-ink shadow-soft')} aria-label="The tutor is thinking">
                {[0, 1, 2].map((d) => (
                  <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-current opacity-60" style={{ animationDelay: `${d * 120}ms` }} />
                ))}
              </span>
            )}
          </div>
        )}
        <div ref={end} />
      </div>
      {problem && (
        <p role="alert" className={cn('mt-2 text-sm', dark ? 'text-amber-200' : 'text-red-600')}>
          {problem}
        </p>
      )}
      <form
        className="mt-3 flex shrink-0 items-end gap-2"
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
          aria-label={placeholder}
          placeholder={placeholder}
          className={cn('max-h-32 min-h-12 min-w-0 flex-1 resize-none rounded-3xl px-4 py-3 text-base leading-6 outline-none focus:ring-2 focus:ring-rh-lime', dark ? 'bg-white/10 text-white placeholder:text-white/45' : 'learn-raise bg-white text-rh-ink shadow-soft placeholder:text-rh-ink/40')}
        />
        <button type="submit" disabled={busy || text.trim().length < 3} aria-label="Ask" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#00cd0f] text-[rgb(11_19_18)] transition active:scale-90 disabled:opacity-40">
          <Send className="h-4 w-4" />
        </button>
      </form>
      <p className={cn('mt-2 shrink-0 text-xs leading-4', dark ? 'text-white/45' : 'text-rh-ink/45')}>{note}</p>
    </div>
  )
}

/** The answer arrives a few words at a time. */
function Typed({ text, onGrow }: { text: string; onGrow: () => void }) {
  const words = useRef(text.split(/(\s+)/))
  const [n, setN] = useState(0)
  useEffect(() => {
    if (n >= words.current.length) return
    const t = window.setTimeout(() => {
      setN((x) => x + 4)
      onGrow()
    }, 28)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n])
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>{words.current.slice(0, n).join('')}</span>
    </>
  )
}
