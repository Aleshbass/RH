'use client'

/**
 * The follow-up week after a talking case (Dec 2026): the patient's check-ins as a chat. Each
 * message arrives on its day (a real day apart, with a notification; "Read it now" skips the wait),
 * the learner decides what to do, the patient answers and a short note says why it was (or wasn't)
 * the best call. At the end: how the patient is doing two weeks on.
 * Server: convex/learnSimFollowup.ts.
 */

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { CalendarDays, Check, ChevronRight, Clock, Loader2, MessageCircle, X } from '@/components/icons'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillLime } from '../../shared'
import { errorText, followApi, type FollowUpView } from '../simApi'

/** A week that has started (the thread and today's check-in). */
type LiveView = Extract<FollowUpView, { thread: unknown }>

function when(ms: number) {
  const hours = Math.round((ms - Date.now()) / 3_600_000)
  if (hours <= 1) return 'within the hour'
  if (hours < 24) return `in about ${hours} hours`
  return 'tomorrow'
}

/** The card in the debrief: start the week, carry on, or the result. */
export function FollowUpCard({ attemptId, onOpen }: { attemptId: string; onOpen: () => void }) {
  const view = useQuery(followApi.view, { attemptId })
  const start = useMutation(followApi.start)
  const [busy, setBusy] = useState(false)
  if (!view || view.state === 'locked') return null
  const live = view.state === 'active' || view.state === 'done' ? (view as LiveView) : null
  const waiting = live?.state === 'active' && !live.current
  return (
    <section id="followup" className="scroll-mt-16 rounded-[24px] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-ink text-rh-lime">
          <CalendarDays className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-rh-ink/45">Follow-up week</p>
          <p className={cn('text-[19px] leading-tight tracking-tight text-rh-ink', displayFont)}>
            {view.state === 'ready'
              ? `See how ${view.patient} gets on`
              : view.state === 'done'
                ? (live?.result?.ending?.title ?? 'Follow-up done')
                : live?.current
                  ? `${view.patient} sent you a message`
                  : `Waiting for ${view.patient}’s next update`}
          </p>
          <p className="mt-1 text-[13px] leading-5 text-rh-ink/60">
            {view.state === 'ready'
              ? `${view.total} check-ins over two weeks. Decide what to do each time: how ${view.patient} does depends on your plan and your calls.`
              : view.state === 'done'
                ? `${live?.result?.passed ? 'Passed' : 'Not passed'} · ${live?.result?.pct ?? 0}% of your decisions were the best call.`
                : waiting && live?.nextAt
                  ? `Day ${live.nextDay} arrives ${when(live.nextAt)}. You’ll get a notification.`
                  : `Day ${live?.current?.day}: read it and decide what to do.`}
          </p>
        </div>
      </div>
      <div className="mt-4">
        {view.state === 'ready' ? (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await start({ attemptId })
                onOpen()
              } catch (err) {
                toast.error(errorText(err, 'Couldn’t start the follow-up. Try again.'))
              } finally {
                setBusy(false)
              }
            }}
            className={cn(pillLime, 'h-11 w-full px-5 sm:w-auto')}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-4 w-4" />} Start the follow-up week
          </button>
        ) : (
          <button type="button" onClick={onOpen} className={cn(pillInk, 'h-11 w-full px-5 sm:w-auto')}>
            {view.state === 'done' ? 'See the week' : live?.current ? 'Read and reply' : 'Open the chat'} <ChevronRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </section>
  )
}

function Bubble({ from, children, tone = 'patient' }: { from?: string; children: string; tone?: 'patient' | 'me' }) {
  return (
    <div className={cn('flex', tone === 'me' ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-6 shadow-sm',
          tone === 'me' ? 'rounded-br-md bg-rh-ink text-white' : 'rounded-bl-md bg-white text-rh-ink'
        )}
      >
        {from && <span className="mb-0.5 block text-[11px] font-bold text-rh-ink/45">{from}</span>}
        {children}
      </div>
    </div>
  )
}

function Feedback({ best, text }: { best: boolean; text: string }) {
  return (
    <div className={cn('mx-auto max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-5', best ? 'bg-rh-lime/25 text-rh-ink' : 'bg-amber-50 text-amber-950')}>
      <span className="font-semibold">{best ? 'Best call. ' : 'Not the best call. '}</span>
      {text}
    </div>
  )
}

/** The chat itself, full screen. */
export function FollowUpWeek({ attemptId, onClose }: { attemptId: string; onClose: () => void }) {
  const reduce = useReducedMotion()
  const view = useQuery(followApi.view, { attemptId })
  const answer = useMutation(followApi.answer)
  const skip = useMutation(followApi.skipWait)
  const start = useMutation(followApi.start)
  const [busy, setBusy] = useState<string | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const live = view && (view.state === 'active' || view.state === 'done') ? (view as LiveView) : null
  const count = live?.thread.length ?? 0
  const hasCurrent = Boolean(live?.current)

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: reduce ? 'auto' : 'smooth' })
  }, [count, hasCurrent, reduce])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = before
    }
  }, [onClose])

  const active = live

  const pick = async (choiceId: string) => {
    if (!active?.followupId || busy) return
    setBusy(choiceId)
    try {
      const r = await answer({ followupId: active.followupId, choiceId })
      playSound(r.best ? 'helpful' : 'receive')
      if (r.done) playSound('certified')
    } catch (err) {
      toast.error(errorText(err, 'That didn’t send. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[rgb(236_239_232)]" role="dialog" aria-modal="true" aria-label="Follow-up week">
      <div className="learn-fixed-dark flex h-14 shrink-0 items-center gap-2 bg-[rgb(8_16_15)] px-2 text-white">
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10">
          <X className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold leading-tight">{view && 'patient' in view ? view.patient : 'Follow-up'}</p>
          <p className="truncate text-[11px] leading-tight text-white/55">Follow-up week · check-ins on days {view && 'days' in view ? view.days.join(', ') : ''}</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
        <div className="mx-auto max-w-xl space-y-3">
          {view && 'intro' in view && <p className="mx-auto max-w-md rounded-2xl bg-white/70 px-4 py-3 text-center text-[13px] leading-5 text-rh-ink/70">{view.intro}</p>}
          {!active && view === undefined && <Loader2 className="mx-auto h-5 w-5 animate-spin text-rh-ink/40" />}
          {active?.thread.map((t, i) => (
            <div key={i} className="space-y-2">
              <p className="pt-2 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-rh-ink/40">Day {t.day}</p>
              <Bubble from={active.patient}>{t.message}</Bubble>
              <Bubble tone="me">{t.choice}</Bubble>
              <Bubble from={active.patient}>{t.reply}</Bubble>
              <Feedback best={t.best} text={t.feedback} />
            </div>
          ))}

          <AnimatePresence>
            {active?.current && (
              <motion.div key={active.current.id} initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-2">
                <p className="pt-2 text-center text-[11px] font-bold uppercase tracking-[0.14em] text-rh-ink/40">Day {active.current.day}</p>
                <Bubble from={active.patient}>{active.current.message}</Bubble>
              </motion.div>
            )}
          </AnimatePresence>

          {active?.state === 'active' && !active.current && active.nextAt && (
            <div className="mx-auto max-w-sm rounded-2xl bg-white px-4 py-3 text-center text-[13px] leading-5 text-rh-ink/65">
              <Clock className="mx-auto mb-1 h-4 w-4 text-rh-ink/40" />
              Day {active.nextDay} arrives {when(active.nextAt)}. We’ll let you know.
              <button
                type="button"
                onClick={() => active.followupId && void skip({ followupId: active.followupId })}
                className="mt-2 block w-full rounded-full bg-rh-ink/[0.06] py-2 text-xs font-semibold text-rh-ink hover:bg-rh-ink/10"
              >
                Read it now
              </button>
            </div>
          )}

          {active?.state === 'done' && active.result && (
            <section className="rounded-[24px] bg-rh-ink p-5 text-white">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/50">Two weeks on</p>
              <p className={cn('mt-1 text-[22px] leading-tight tracking-tight', displayFont)}>{active.result.ending?.title}</p>
              <p className="mt-2 text-[14px] leading-6 text-white/75">{active.result.ending?.summary}</p>
              <p className="mt-3 flex items-center gap-2 text-sm font-semibold">
                <span className={cn('flex h-6 w-6 items-center justify-center rounded-full', active.result.passed ? 'bg-rh-lime text-rh-ink' : 'bg-white/15')}>
                  {active.result.passed ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                </span>
                {active.result.passed ? 'Passed' : 'Not passed'} · {active.result.pct}% best calls
              </p>
            </section>
          )}
          <div ref={end} />
        </div>
      </div>

      {view?.state === 'ready' && (
        <div className="shrink-0 border-t border-rh-ink/[0.08] bg-white px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={async () => {
              setBusy('start')
              try {
                await start({ attemptId })
              } catch (err) {
                toast.error(errorText(err, 'Couldn’t start the follow-up. Try again.'))
              } finally {
                setBusy(null)
              }
            }}
            className={cn(pillLime, 'mx-auto flex h-12 w-full max-w-xl')}
          >
            {busy === 'start' ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Start the follow-up week
          </button>
        </div>
      )}

      {active?.current && (
        <div className="shrink-0 border-t border-rh-ink/[0.08] bg-white px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          <p className="mx-auto mb-2 max-w-xl text-xs font-bold uppercase tracking-[0.12em] text-rh-ink/45">What do you tell {active.patient}?</p>
          <div className="mx-auto max-h-[45vh] max-w-xl space-y-2 overflow-y-auto">
            {active.current.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void pick(c.id)}
                className="flex w-full items-center gap-3 rounded-2xl border border-rh-ink/10 px-3.5 py-3 text-left text-[14px] leading-5 text-rh-ink transition hover:border-rh-ink/30 disabled:opacity-60"
              >
                <span className="min-w-0 flex-1">{c.label}</span>
                {busy === c.id ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <ChevronRight className="h-4 w-4 shrink-0 text-rh-ink/35" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
