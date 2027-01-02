'use client'

/**
 * Three ways to test yourself on your own notes: pick the answer, type the missing words, or write it
 * out and have it marked. Written answers go to the AI for marking and aren't kept.
 */

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useAction, useMutation } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Check, Loader2, Pencil, RotateCcw, X } from '@/components/icons'
import { studyError as errorMessage } from '../plans/plansApi'
import { GAP, gapRight } from '@/lib/learn/study'
import { patientForNotes } from '@/lib/learn/next'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillOutline } from '../shared'
import { NextPatient } from './NextPatient'
import { celebrate, PASTEL, tick } from './play'
import { QuizRun } from './QuizRun'
import { StudyRing } from './ScoreRing'
import { MakeIt } from './SetLesson'
import { Part } from './SetParts'
import { setsApi, type StudySet } from './studyApi'

type Kind = 'quiz' | 'gaps' | 'written'
const KINDS: { id: Kind; label: string }[] = [
  { id: 'quiz', label: 'Pick' },
  { id: 'gaps', label: 'Fill the blank' },
  { id: 'written', label: 'Write' },
]

export function SetTests({ set }: { set: StudySet }) {
  const [kind, setKind] = useState<Kind>('quiz')
  const score = useMutation(setsApi.score)
  const [round, setRound] = useState(0)
  const keep = (test: Kind) => (right: number) => void score({ setId: set.id, right, test }).catch(() => undefined)
  const again = () => setRound((n) => n + 1)
  // The patient these notes are about, if it's clear from them
  const wanted = useMemo(() => patientForNotes(set.title, [set.notes.summary, ...set.cards.items.flatMap((c) => [c.front, c.back])].join('\n')), [set.title, set.notes.summary, set.cards.items])
  const next = <NextPatient wanted={wanted} />
  return (
    <div className="flex flex-1 flex-col pb-4">
      <div className="mx-auto mb-6 flex rounded-full bg-rh-ink/[0.06] p-1" role="group" aria-label="Kind of test">
        {KINDS.map((k) => (
          <button key={k.id} type="button" aria-pressed={kind === k.id} onClick={() => setKind(k.id)} className={cn(kind === k.id ? pillInk : 'rounded-full font-semibold text-rh-ink/60', 'h-10 px-4 text-sm')}>
            {k.label}
          </button>
        ))}
      </div>
      {kind === 'quiz' ? (
        <Part state={set.quiz.state} part="quiz" set={set}>
          {() => <Quiz key={round} set={set} onFinish={keep('quiz')} onAgain={again} onward={next} />}
        </Part>
      ) : kind === 'gaps' ? (
        !set.gaps.state ? (
          <MakeIt set={set} part="gaps" tone="sky" icon={Pencil} title="Type the missing words" sub="Harder than picking an answer, and it sticks better. A small spelling slip won’t cost you." button="Make my blanks" />
        ) : (
          <Part state={set.gaps.state} part="gaps" set={set}>
            {() => <Gaps key={round} items={set.gaps.items} onFinish={keep('gaps')} onAgain={again} onward={next} />}
          </Part>
        )
      ) : !set.written.state ? (
        <MakeIt set={set} part="written" tone="peach" icon={Pencil} title="Write it like the exam" sub="A few questions to answer in your own words. Each one is marked point by point, so you see what you left out." button="Make my written test" />
      ) : (
        <Part state={set.written.state} part="written" set={set}>
          {() => <Written key={round} set={set} onFinish={keep('written')} onAgain={again} onward={next} />}
        </Part>
      )}
    </div>
  )
}

function Quiz({ set, onFinish, onAgain, onward }: { set: StudySet; onFinish: (right: number) => void; onAgain: () => void; onward: ReactNode }) {
  const items = useMemo(() => set.quiz.items.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options.map((text, at) => ({ at, text })) })), [set.quiz.items])
  return (
    <QuizRun
      items={items}
      onAnswer={async (id) => {
        const q = set.quiz.items.find((x) => x.id === id)!
        return { answer: q.answer, why: q.why }
      }}
      onFinish={onFinish}
      onAgain={onAgain}
      after={onward}
    />
  )
}

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-rh-ink/10" role="progressbar" aria-label="Questions done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
        <div className="h-full origin-left rounded-full bg-rh-lime transition-transform duration-300" style={{ transform: `scaleX(${done / total})` }} />
      </div>
      <span className="text-sm font-semibold tabular-nums text-rh-ink/60">
        {Math.min(done + 1, total)}/{total}
      </span>
    </div>
  )
}

function Score({ right, total, unit, onAgain, onward }: { right: number; total: number; unit: string; onAgain: () => void; onward: ReactNode }) {
  const reduce = useReducedMotion()
  const pct = Math.round((right / Math.max(1, total)) * 100)
  return (
    <motion.div initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-xl text-center">
      <StudyRing pct={pct} className="mx-auto" />
      <h2 className={cn('mt-5 text-[30px] leading-tight tracking-tight text-rh-ink', displayFont)}>{pct === 100 ? 'Every one right' : pct >= 70 ? 'Strong work' : pct >= 40 ? 'Getting there' : 'Good place to start'}</h2>
      <p className="mt-2 text-[15px] leading-6 text-rh-ink/60">
        {right} of {total} {unit}
      </p>
      <div className="mt-6">{onward}</div>
      <button type="button" onClick={onAgain} className={cn(pillOutline, 'mt-2.5 h-12 w-full')}>
        <RotateCcw className="h-4 w-4" /> Go again
      </button>
    </motion.div>
  )
}

function Gaps({ items, onFinish, onAgain, onward }: { items: StudySet['gaps']['items']; onFinish: (right: number) => void; onAgain: () => void; onward: ReactNode }) {
  const reduce = useReducedMotion()
  const [at, setAt] = useState(0)
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<boolean | null>(null)
  const [right, setRight] = useState(0)
  const field = useRef<HTMLInputElement>(null)
  const item = items[at]
  if (!item) return <Score right={right} total={items.length} unit="right" onAgain={onAgain} onward={onward} />
  const [before, after] = item.text.split(GAP)
  const check = (ok: boolean) => {
    setResult(ok)
    tick(ok ? 'good' : 'miss')
  }
  const next = () => {
    const total = right + (result ? 1 : 0)
    setRight(total)
    setTyped('')
    setResult(null)
    setAt(at + 1)
    if (at + 1 === items.length) {
      onFinish(total)
      if (total / items.length >= 0.7) celebrate(total === items.length)
    } else field.current?.focus()
  }
  return (
    <form
      className="mx-auto w-full max-w-xl"
      onSubmit={(e) => {
        e.preventDefault()
        if (result !== null) next()
        else if (typed.trim()) check(gapRight(typed, item))
      }}
    >
      <Progress done={at} total={items.length} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.p key={item.id} initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: -40 }} transition={{ duration: 0.2 }} className={cn('mt-7 text-[25px] leading-10 tracking-tight text-rh-ink sm:text-[30px] sm:leading-[2.9rem]', displayFont)}>
          {before}
          <span className={cn('mx-0.5 rounded-xl px-2.5 py-0.5', result === null ? 'bg-rh-ink/10' : result ? PASTEL.mint : 'bg-[#fbd0c6] text-[rgb(11_19_18)]')}>{result === null ? typed || <span className="inline-block w-20 align-middle">&nbsp;</span> : item.answer}</span>
          {after}
        </motion.p>
      </AnimatePresence>
      <input
        ref={field}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        readOnly={result !== null}
        maxLength={80}
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint={result === null ? 'done' : 'next'}
        aria-label="The missing words"
        placeholder="Type what’s missing"
        className="mt-7 h-14 w-full rounded-full learn-raise bg-white px-6 text-lg text-rh-ink shadow-soft outline-none placeholder:text-rh-ink/40 focus-visible:ring-2 focus-visible:ring-rh-lime"
      />
      <div aria-live="polite">
        {result !== null && (
          <p className="mt-4 flex items-center gap-2 px-2 text-[15px] leading-6 text-rh-ink">
            {result ? <Check className="h-4 w-4 shrink-0 text-[#009c0b]" /> : <X className="h-4 w-4 shrink-0 text-[#e5492d]" />}
            <span className="min-w-0 flex-1">{result ? 'Right.' : <>It’s <b>{item.answer}</b>.</>}</span>
            {!result && typed.trim() !== '' && (
              <button type="button" onClick={() => check(true)} className="h-11 shrink-0 text-sm font-semibold text-rh-ink/60 underline underline-offset-4">
                Mine means the same
              </button>
            )}
          </p>
        )}
      </div>
      <button type="submit" disabled={result === null && !typed.trim()} className={cn(pillInk, 'mt-5 h-14 w-full text-[15px]')}>
        {result === null ? 'Check' : at + 1 === items.length ? 'See how you did' : 'Next'} {result !== null && <ArrowRight className="h-4 w-4" />}
      </button>
      {result === null && (
        <button type="button" onClick={() => check(false)} className="mt-2 h-11 w-full text-sm font-semibold text-rh-ink/60">
          I don’t know
        </button>
      )}
    </form>
  )
}

type Marked = { points: { text: string; got: boolean }[]; feedback: string }

function Written({ set, onFinish, onAgain, onward }: { set: StudySet; onFinish: (right: number) => void; onAgain: () => void; onward: ReactNode }) {
  const mark = useAction(setsApi.markWritten)
  const reduce = useReducedMotion()
  const { items } = set.written
  const [at, setAt] = useState(0)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [marked, setMarked] = useState<Marked | null>(null)
  const [score, setScore] = useState(0)
  const total = items.reduce((n, w) => n + w.marks, 0)
  const item = items[at]
  if (!item) return <Score right={score} total={total} unit="marks" onAgain={onAgain} onward={onward} />
  const got = marked?.points.filter((p) => p.got).length ?? 0
  const send = async () => {
    setBusy(true)
    try {
      setMarked(await mark({ setId: set.id, itemId: item.id, answer: text }))
      tick('good')
    } catch (err) {
      toast.error(errorMessage(err, 'We couldn’t mark that. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  const next = () => {
    const sum = score + got
    setScore(sum)
    setText('')
    setMarked(null)
    setAt(at + 1)
    if (at + 1 === items.length) {
      onFinish(sum)
      if (sum / total >= 0.7) celebrate(sum === total)
    }
  }
  return (
    <div className="mx-auto w-full max-w-xl">
      <Progress done={at} total={items.length} />
      <p className={cn('mt-6 text-[23px] leading-8 tracking-tight text-rh-ink sm:text-[28px] sm:leading-10', displayFont)}>{item.prompt}</p>
      <p className="mt-2 text-sm font-semibold text-rh-ink/55">{item.marks} marks</p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        readOnly={busy || marked !== null}
        maxLength={3000}
        rows={marked ? 3 : 6}
        aria-label="Your answer"
        placeholder="Answer in your own words"
        className="mt-5 w-full resize-none rounded-3xl learn-raise bg-white p-5 text-base leading-7 text-rh-ink shadow-soft outline-none placeholder:text-rh-ink/40 focus-visible:ring-2 focus-visible:ring-rh-lime"
      />
      <div aria-live="polite">
        {marked && (
          <motion.section ref={(el) => el?.scrollIntoView({ block: 'nearest' })} initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className={cn('mt-4 rounded-[2rem] p-6', got === marked.points.length ? PASTEL.mint : PASTEL.butter)}>
            <p className={cn('text-[32px] leading-9 tracking-tight', displayFont)}>
              {got} of {marked.points.length}
            </p>
            <p className="mt-2 text-[15px] leading-6">{marked.feedback}</p>
            <ul className="mt-4 space-y-2.5 border-t border-[rgb(11_19_18)]/10 pt-4">
              {marked.points.map((p) => (
                <li key={p.text} className="flex gap-3 text-[15px] leading-6">
                  {p.got ? <Check className="mt-1 h-4 w-4 shrink-0" /> : <X className="mt-1 h-4 w-4 shrink-0 opacity-50" />}
                  <span className={p.got ? '' : 'font-semibold'}>
                    <span className="sr-only">{p.got ? 'You said: ' : 'You left out: '}</span>
                    {p.text}
                  </span>
                </li>
              ))}
            </ul>
          </motion.section>
        )}
      </div>
      {marked ? (
        <button type="button" onClick={next} className={cn(pillInk, 'mt-5 h-14 w-full text-[15px]')}>
          {at + 1 === items.length ? 'See how you did' : 'Next question'} <ArrowRight className="h-4 w-4" />
        </button>
      ) : (
        <>
          <button type="button" disabled={busy || text.trim().length < 10} onClick={() => void send()} className={cn(pillInk, 'mt-4 h-14 w-full text-[15px]')}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {busy ? 'Marking' : 'Mark my answer'}
          </button>
          <p className="mt-3 text-center text-xs leading-4 text-rh-ink/50">Marked by AI, so it can be wrong. Leave out real patients’ details. Your answer isn’t kept.</p>
        </>
      )}
    </div>
  )
}
