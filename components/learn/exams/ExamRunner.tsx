'use client'

/**
 * /exams/<attemptId>: one sitting of a lesson check, final exam, revision round or exam pack.
 * One question at a time (thumb-sized answers on phones), answers saved as the learner goes, a
 * clock for timed exams, then the result: score, skills, every question with feedback, the
 * marking guide for written answers, and a link back to the moment in the lesson that teaches it.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRight, Check, Clock, Loader2, Play, RotateCcw, X } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { playSound } from '@/lib/sounds'
import { formatStamp } from '@/lib/learn/exams'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillLime, pillOutline } from '../shared'
import { Sheet, Skeleton } from '../social/ui'
import { learnPath, MY_LEARNING_PATH } from '../platform/learnApi'
import { STUDY_PATH } from '@/components/learn/study/studyApi'
import { examApi, examPath, lessonPath, REVISE_PATH, type AttemptId, type AttemptItem, type AttemptView } from './examApi'

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

function Clock2({ deadlineAt, onTimeUp }: { deadlineAt: number; onTimeUp: () => void }) {
  const now = useNow(true)
  const left = Math.max(0, Math.round((deadlineAt - now) / 1000))
  const fired = useRef(false)
  useEffect(() => {
    if (left === 0 && !fired.current) {
      fired.current = true
      onTimeUp()
    }
  }, [left, onTimeUp])
  return (
    <span
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold tabular-nums',
        left <= 120 ? 'bg-rose-600 text-white' : 'bg-rh-ink/[0.06] text-rh-ink'
      )}
      aria-live={left <= 60 ? 'polite' : 'off'}
    >
      <Clock className="h-3.5 w-3.5" />
      {formatStamp(left)}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Taking the exam
// ─────────────────────────────────────────────────────────────────────────────

function Runner({ view }: { view: AttemptView }) {
  const reduce = useReducedMotion()
  const save = useMutation(examApi.saveAnswer)
  const submit = useMutation(examApi.submit)
  const [index, setIndex] = useState(() => Math.max(0, view.items.findIndex((i) => i.choice === null && !i.text)))
  const [choices, setChoices] = useState<Record<number, number>>(() =>
    Object.fromEntries(view.items.filter((i) => i.choice !== null).map((i) => [i.index, i.choice as number]))
  )
  const [texts, setTexts] = useState<Record<number, string>>(() =>
    Object.fromEntries(view.items.filter((i) => i.text).map((i) => [i.index, i.text as string]))
  )
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef<Record<number, ReturnType<typeof setTimeout>>>({})

  const items = view.items
  const item = items[Math.min(index, items.length - 1)]
  const answered = items.filter((i) => (i.kind === 'mcq' ? choices[i.index] !== undefined : Boolean(texts[i.index]?.trim()))).length

  const flushText = useCallback(
    async (i: number) => {
      clearTimeout(pending.current[i])
      delete pending.current[i]
      const text = texts[i]
      if (text === undefined) return
      await save({ attemptId: view.id, index: i, text }).catch(() => {})
    },
    [save, texts, view.id]
  )

  const pick = (i: number, choice: number) => {
    setChoices((c) => ({ ...c, [i]: choice }))
    playSound('vote')
    save({ attemptId: view.id, index: i, choice }).catch((err) => toast.error(errorMessage(err, 'That answer didn’t save. Try again.')))
  }

  const write = (i: number, text: string) => {
    setTexts((t) => ({ ...t, [i]: text }))
    clearTimeout(pending.current[i])
    pending.current[i] = setTimeout(() => {
      delete pending.current[i]
      save({ attemptId: view.id, index: i, text }).catch(() => {})
    }, 900)
  }

  const handIn = useCallback(async () => {
    setBusy(true)
    try {
      await Promise.all(Object.keys(pending.current).map((k) => flushText(Number(k))))
      const result = await submit({ attemptId: view.id })
      if (result.status === 'marked' && result.passed) playSound('certified')
      window.scrollTo({ top: 0 })
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t hand in. Try again.'))
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }, [flushText, submit, view.id])

  const go = (next: number) => {
    if (item.kind === 'written') void flushText(item.index)
    setIndex(Math.max(0, Math.min(items.length - 1, next)))
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' })
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-32 pt-6 sm:px-6 sm:pt-10">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold text-rh-ink/60">{view.title}</p>
        {view.deadlineAt && <Clock2 deadlineAt={view.deadlineAt} onTimeUp={() => void handIn()} />}
      </div>

      {/* Question dots: tap to jump; filled = answered */}
      <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Questions">
        {items.map((it, i) => {
          const done = it.kind === 'mcq' ? choices[it.index] !== undefined : Boolean(texts[it.index]?.trim())
          return (
            <button
              key={it.index}
              type="button"
              onClick={() => go(i)}
              aria-label={`Question ${i + 1}${done ? ', answered' : ''}`}
              aria-current={i === index ? 'step' : undefined}
              className={cn(
                'h-2.5 rounded-full transition-all',
                i === index ? 'w-7 bg-rh-ink' : done ? 'w-2.5 bg-rh-lime' : 'w-2.5 bg-rh-ink/15 hover:bg-rh-ink/30'
              )}
            />
          )
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.section
          key={item.index}
          initial={reduce ? false : { opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? undefined : { opacity: 0, x: -24 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="mt-6"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-rh-ink/45">
            Question {index + 1} of {items.length}
            {item.kind === 'written' ? ` · written · ${item.maxMarks} marks` : ''}
          </p>
          {item.scenario && (
            <div className="mt-3 rounded-3xl bg-rh-cream p-4 text-[15px] leading-7 text-rh-ink/85 sm:p-5">
              <p className="mb-1 text-xs font-semibold uppercase tracking-[0.1em] text-rh-ink/50">The case</p>
              <p className="whitespace-pre-line">{item.scenario}</p>
            </div>
          )}
          <h1 className={cn('mt-4 whitespace-pre-line text-[22px] leading-snug tracking-tight text-rh-ink sm:text-[26px]', displayFont)}>{item.prompt}</h1>

          {item.kind === 'mcq' ? (
            <ul className="mt-5 space-y-2.5">
              {item.options.map((option, o) => {
                const chosen = choices[item.index] === o
                return (
                  <li key={o}>
                    <button
                      type="button"
                      onClick={() => pick(item.index, o)}
                      aria-pressed={chosen}
                      className={cn(
                        'flex min-h-14 w-full items-start gap-3 rounded-2xl border px-4 py-3.5 text-left text-[15px] leading-6 transition',
                        chosen ? 'border-rh-ink bg-rh-ink text-white' : 'border-rh-ink/10 bg-white text-rh-ink hover:border-rh-ink/30'
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                          chosen ? 'bg-rh-lime text-rh-ink' : 'bg-rh-ink/[0.06] text-rh-ink/70'
                        )}
                      >
                        {LETTERS[o]}
                      </span>
                      <span className="min-w-0 flex-1 pt-0.5">{option}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="mt-5">
              <textarea
                value={texts[item.index] ?? ''}
                onChange={(e) => write(item.index, e.target.value)}
                onBlur={() => void flushText(item.index)}
                rows={9}
                maxLength={3000}
                placeholder="Write what you would do and why, as you would explain it to a senior colleague."
                className="w-full rounded-2xl border border-rh-ink/10 bg-white p-4 text-base leading-7 text-rh-ink outline-none placeholder:text-rh-ink/35 focus:border-rh-ink/40"
              />
              <p className="mt-1.5 flex justify-between text-xs text-rh-ink/45">
                <span>Saved as you type. Marked against a physio’s marking guide.</span>
                <span className="tabular-nums">{(texts[item.index] ?? '').length} / 3000</span>
              </p>
            </div>
          )}
        </motion.section>
      </AnimatePresence>

      {/* Thumb bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rh-ink/[0.07] bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0} className={cn(pillOutline, 'h-12 px-4 disabled:opacity-40')}>
            <ArrowLeft className="h-4 w-4" />
            <span className="sr-only sm:not-sr-only">Back</span>
          </button>
          <span className="flex-1 text-center text-xs text-rh-ink/50 tabular-nums">
            {answered} of {items.length} answered
          </span>
          {index < items.length - 1 ? (
            <button type="button" onClick={() => go(index + 1)} className={cn(pillInk, 'h-12 px-6')}>
              Next <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} disabled={busy} className={cn(pillLime, 'h-12 px-6')}>
              Hand in
            </button>
          )}
        </div>
      </div>

      <Sheet
        open={confirm}
        onClose={() => !busy && setConfirm(false)}
        title="Hand in?"
        footer={
          <div className="flex w-full gap-2">
            <button type="button" onClick={() => setConfirm(false)} disabled={busy} className={cn(pillOutline, 'h-12 flex-1')}>
              Keep going
            </button>
            <button type="button" onClick={() => void handIn()} disabled={busy} className={cn(pillLime, 'h-12 flex-1')}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Hand in'}
            </button>
          </div>
        }
      >
        <p className="text-[15px] leading-6 text-rh-ink/75">
          {answered === items.length
            ? 'You’ve answered every question.'
            : `You’ve answered ${answered} of ${items.length}. Questions left blank get no marks.`}{' '}
          You can’t change your answers after this.
        </p>
      </Sheet>
    </main>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// The result
// ─────────────────────────────────────────────────────────────────────────────

function ScoreRing({ pct, passed }: { pct: number; passed: boolean }) {
  const reduce = useReducedMotion()
  const r = 52
  const c = 2 * Math.PI * r
  return (
    <div className="relative h-36 w-36 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" stroke="currentColor" strokeWidth="10" className="text-rh-ink/[0.08]" />
        <motion.circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          stroke={passed ? '#00cd0f' : '#0b1312'}
          strokeDasharray={c}
          initial={reduce ? false : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct / 100) }}
          transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[34px] font-semibold leading-none tabular-nums text-rh-ink">{pct}%</span>
      </span>
    </div>
  )
}

function ReviewItem({ item, view }: { item: AttemptItem; view: AttemptView }) {
  const right = item.correct
  return (
    <li className="rounded-3xl border border-rh-ink/[0.07] bg-white p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
            right ? 'bg-rh-lime text-rh-ink' : 'bg-rose-100 text-rose-700'
          )}
          aria-label={right ? 'Right' : 'Not right'}
        >
          {right ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
        </span>
        <div className="min-w-0 flex-1">
          {item.scenario && <p className="mb-2 whitespace-pre-line rounded-2xl bg-rh-cream px-3 py-2 text-sm leading-6 text-rh-ink/75">{item.scenario}</p>}
          <p className="whitespace-pre-line text-[15px] font-semibold leading-6 text-rh-ink">{item.prompt}</p>

          {item.kind === 'mcq' ? (
            <ul className="mt-3 space-y-1.5">
              {item.options.map((option, o) => {
                const mine = item.choice === o
                const answer = item.answer === o
                return (
                  <li
                    key={o}
                    className={cn(
                      'flex items-start gap-2 rounded-xl px-3 py-2 text-sm leading-6',
                      answer ? 'bg-rh-lime/25 text-rh-ink' : mine ? 'bg-rose-50 text-rose-800' : 'text-rh-ink/60'
                    )}
                  >
                    <span className="w-4 shrink-0 font-semibold">{LETTERS[o]}</span>
                    <span className="min-w-0 flex-1">{option}</span>
                    {mine && <span className="shrink-0 text-xs font-semibold">Your answer</span>}
                  </li>
                )
              })}
            </ul>
          ) : (
            <>
              <p className="mt-3 whitespace-pre-line rounded-2xl border border-rh-ink/[0.07] px-3 py-2 text-sm leading-6 text-rh-ink/80">
                {item.text || <span className="text-rh-ink/40">No answer</span>}
              </p>
              <p className="mt-2 text-sm font-semibold tabular-nums text-rh-ink">
                {item.marks} of {item.maxMarks} marks
              </p>
              {item.rubric && item.rubric.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {item.rubric.map((r, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm leading-6">
                      <span className={cn('mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full', r.hit ? 'bg-rh-lime text-rh-ink' : 'bg-rh-ink/10')}>
                        {r.hit && <Check className="h-2.5 w-2.5" />}
                      </span>
                      <span className={r.hit ? 'text-rh-ink' : 'text-rh-ink/55'}>
                        {r.point ?? (r.hit ? 'A point you made' : 'A point you missed')} <span className="text-rh-ink/40">({r.marks})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {item.feedback && <p className="mt-3 text-sm leading-6 text-rh-ink/75">{item.feedback}</p>}
          {item.explanation && (
            <p className="mt-3 rounded-2xl bg-rh-cream px-3 py-2 text-sm leading-6 text-rh-ink/80">
              <span className="font-semibold text-rh-ink">Why: </span>
              {item.explanation}
            </p>
          )}
          {item.modelAnswer && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-semibold text-rh-ink">A model answer</summary>
              <p className="mt-2 whitespace-pre-line leading-6 text-rh-ink/75">{item.modelAnswer}</p>
            </details>
          )}
          {!right && item.lessonId && view.courseId && (
            <Link
              href={lessonPath(view.courseId, item.lessonId, item.sourceSec)}
              className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-rh-ink underline-offset-4 hover:underline"
            >
              <Play className="h-3 w-3" /> Watch this part again{item.sourceSec ? ` (${formatStamp(item.sourceSec)})` : ''}
            </Link>
          )}
        </div>
      </div>
    </li>
  )
}

function Result({ view }: { view: AttemptView }) {
  const router = useRouter()
  const startLessonCheck = useMutation(examApi.startLessonCheck)
  const appeal = useMutation(examApi.appeal)
  const [appealOpen, setAppealOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const pct = view.scorePct ?? 0
  const passed = Boolean(view.passed)
  const revision = view.kind === 'revision'
  const mock = view.kind === 'mock'
  const wrong = view.items.filter((i) => !i.correct).length

  const retake = async () => {
    if (!view.lessonId) return
    setBusy(true)
    try {
      const id = await startLessonCheck({ lessonId: view.lessonId as never })
      router.push(examPath(id))
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t start the check. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  const sendAppeal = async () => {
    setBusy(true)
    try {
      await appeal({ attemptId: view.id, reason })
      toast.success('Sent. A physio will re-mark your written answer.')
      setAppealOpen(false)
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t send. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-20 pt-6 sm:px-6 sm:pt-10">
      <p className="text-sm font-semibold text-rh-ink/60">{view.title}</p>
      <section className="mt-4 flex flex-col items-center gap-6 rounded-[2rem] bg-white p-6 text-center shadow-soft sm:flex-row sm:p-8 sm:text-left">
        <ScoreRing pct={pct} passed={passed || revision} />
        <div className="min-w-0 flex-1">
          <h1 className={cn('text-[30px] leading-tight tracking-tight text-rh-ink sm:text-[36px]', displayFont)}>
            {revision ? 'Revision done' : mock ? 'Mock exam done' : passed ? 'You passed' : 'Not this time'}
          </h1>
          <p className="mt-2 text-[15px] leading-6 text-rh-ink/65">
            {revision
              ? wrong
                ? `${wrong} to see again soon. The rest move further out.`
                : 'All right. These come back less often now.'
              : mock
                ? `${passed ? `Above the ${view.passMark}% mark.` : `Below the ${view.passMark}% mark for now.`}${wrong ? ' What you missed comes back in your revision.' : ''}`
              : passed
                ? view.kind === 'final'
                  ? 'Well done. Claim your certificate on the course page.'
                  : `The pass mark is ${view.passMark}%.`
                : `The pass mark is ${view.passMark}%. Questions you missed come back in your revision.`}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
            {view.kind === 'lesson' && (
              <button type="button" onClick={() => void retake()} disabled={busy} className={cn(pillOutline, 'h-11 px-5')}>
                <RotateCcw className="h-4 w-4" /> Try again
              </button>
            )}
            {view.courseId && (
              <Link
                href={view.lessonId ? lessonPath(view.courseId, view.lessonId) : `${MY_LEARNING_PATH}#courses/${view.courseId}`}
                className={cn(passed ? pillLime : pillInk, 'h-11 px-5')}
              >
                {view.kind === 'lesson' ? 'Back to the lesson' : 'Back to the course'}
              </Link>
            )}
            {mock && (
              <Link href={STUDY_PATH} className={cn(pillInk, 'h-11 px-5')}>
                Back to my plan
              </Link>
            )}
            {revision && (
              <Link href={REVISE_PATH} className={cn(pillInk, 'h-11 px-5')}>
                Revision
              </Link>
            )}
          </div>
        </div>
      </section>

      {view.skills.length > 0 && (
        <section className="mt-6 rounded-3xl border border-rh-ink/[0.07] bg-white p-5">
          <h2 className="text-lg font-semibold text-rh-ink">By skill</h2>
          <ul className="mt-4 space-y-3">
            {view.skills.map((s) => {
              const p = s.max ? Math.round((s.got / s.max) * 100) : 0
              return (
                <li key={s.skill}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-rh-ink">{s.label}</span>
                    <span className="tabular-nums text-rh-ink/55">
                      {s.got} / {s.max}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-rh-ink/[0.08]">
                    <div className={cn('h-full rounded-full', p >= view.passMark ? 'bg-rh-lime' : 'bg-rh-ink/45')} style={{ width: `${p}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {view.appeal ? (
        <p className="mt-6 rounded-3xl bg-rh-cream p-4 text-sm leading-6 text-rh-ink/75">
          {view.appeal.status === 'open'
            ? 'You asked for a re-mark. A physio will look at your written answer and you’ll get a notification.'
            : view.appeal.status === 'changed'
              ? `Re-marked: your score was changed.${view.appeal.note ? ` “${view.appeal.note}”` : ''}`
              : `Re-marked: the mark stays the same.${view.appeal.note ? ` “${view.appeal.note}”` : ''}`}
        </p>
      ) : view.canAppeal ? (
        <button type="button" onClick={() => setAppealOpen(true)} className="mt-6 text-sm font-semibold text-rh-ink/60 underline-offset-4 hover:text-rh-ink hover:underline">
          Think your written answer deserved more? Ask for a re-mark
        </button>
      ) : null}

      <section className="mt-8">
        <h2 className="text-lg font-semibold text-rh-ink">Your answers</h2>
        {!view.reveal && !revision && (
          <p className="mt-1 text-sm leading-6 text-rh-ink/55">
            The right answers show once you pass or use all your tries. Revise the lessons you missed first.
          </p>
        )}
        <ol className="mt-4 space-y-3">
          {view.items.map((item) => (
            <ReviewItem key={item.index} item={item} view={view} />
          ))}
        </ol>
      </section>

      <Sheet
        open={appealOpen}
        onClose={() => !busy && setAppealOpen(false)}
        title="Ask for a re-mark"
        footer={
          <button type="button" onClick={() => void sendAppeal()} disabled={busy || reason.trim().length < 10} className={cn(pillInk, 'h-12 w-full')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send to a physio'}
          </button>
        }
      >
        <p className="text-sm leading-6 text-rh-ink/65">A physio reads your answer against the marking guide. You can ask once, within 14 days.</p>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          maxLength={1000}
          placeholder="Which point did you make that wasn’t counted?"
          className="mt-3 w-full rounded-2xl border border-rh-ink/10 bg-white p-3 text-base leading-6 text-rh-ink outline-none focus:border-rh-ink/40"
        />
      </Sheet>
    </main>
  )
}

export function ExamRunner({ attemptId }: { attemptId: string }) {
  const view = useQuery(examApi.attempt, { attemptId: attemptId as AttemptId })
  const status = view?.status
  // A small cheer when the result lands after marking
  const previous = useRef(status)
  useEffect(() => {
    if (previous.current === 'marking' && status === 'marked' && view?.passed) playSound('certified')
    previous.current = status
  }, [status, view?.passed])

  const body = useMemo(() => {
    if (view === undefined) {
      return (
        <main className="mx-auto w-full max-w-2xl px-4 pt-10 sm:px-6">
          <Skeleton className="h-6 w-1/2" />
          <Skeleton className="mt-6 h-40 rounded-3xl" />
          <Skeleton className="mt-4 h-14 rounded-2xl" />
          <Skeleton className="mt-2 h-14 rounded-2xl" />
        </main>
      )
    }
    if (view === null) {
      return (
        <main className="mx-auto w-full max-w-xl px-4 pt-16 text-center sm:px-6">
          <h1 className={cn('text-[28px] tracking-tight text-rh-ink', displayFont)}>We can’t find this exam</h1>
          <p className="mt-2 text-rh-ink/60">It may belong to another account. Sign in with the one you used.</p>
          <Link href={learnPath('/courses/my')} className={cn(pillInk, 'mt-6 h-11 px-5')}>
            My learning
          </Link>
        </main>
      )
    }
    if (view.status === 'open') return <Runner view={view} />
    if (view.status === 'marking') {
      return (
        <main className="mx-auto w-full max-w-xl px-4 pt-16 text-center sm:px-6">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-rh-ink" />
          <h1 className={cn('mt-5 text-[28px] tracking-tight text-rh-ink', displayFont)}>Marking your written answer</h1>
          <p className="mx-auto mt-2 max-w-sm text-[15px] leading-6 text-rh-ink/60">
            {view.markingError
              ? 'A physio will mark it by hand. You’ll get a notification when your result is ready.'
              : 'It’s read against a physio’s marking guide. This usually takes under a minute; you can leave this page.'}
          </p>
        </main>
      )
    }
    return <Result view={view} />
  }, [view])

  return body
}
