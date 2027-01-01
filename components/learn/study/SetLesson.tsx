'use client'

/**
 * A short lesson made from the learner's own notes: one idea at a time, read or listened to, then a
 * question before the next. Their place is kept, and questions they missed come back at the end.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useAction, useMutation } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, Check, GraduationCap, Loader2, RotateCcw, Volume2, VolumeX, X } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillOutline } from '../shared'
import { celebrate, PASTEL, playVoice, stopVoice, tick } from './play'
import { QuizRun } from './QuizRun'
import { Part } from './SetParts'
import { readCardRef, setsApi, type SetPart, type StudySet } from './studyApi'

/** Offers a part that's made on request. */
export function MakeIt({ set, part, title, sub, button, icon: Icon, tone }: { set: StudySet; part: SetPart; title: string; sub: string; button: string; icon: typeof GraduationCap; tone: keyof typeof PASTEL }) {
  const make = useMutation(setsApi.retry)
  const [busy, setBusy] = useState(false)
  return (
    <div className={cn('rounded-[2rem] p-7 sm:p-9', PASTEL[tone])}>
      <Icon className="h-8 w-8" />
      <p className={cn('mt-5 text-[30px] leading-9 tracking-tight', displayFont)}>{title}</p>
      <p className="mt-2 max-w-md text-[15px] leading-6 opacity-70">{sub}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          make({ setId: set.id, part })
            .catch((err) => toast.error(errorMessage(err, 'That didn’t start. Try again.')))
            .finally(() => setBusy(false))
        }}
        className="mt-6 inline-flex h-14 items-center gap-2 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-7 text-[15px] font-semibold text-white transition active:scale-95"
      >
        {busy && <Loader2 className="h-4 w-4 animate-spin" />} {button}
      </button>
    </div>
  )
}

export function SetLesson({ set, onCards }: { set: StudySet; onCards: () => void }) {
  if (!set.lesson.state) return <MakeIt set={set} part="lesson" tone="lilac" icon={GraduationCap} title="Learn it one step at a time" sub="Your notes as a short lesson. Read or listen to each step, then answer one question to move on." button="Make my lesson" />
  return (
    <Part state={set.lesson.state} part="lesson" set={set}>
      {() => <Lesson set={set} onCards={onCards} />}
    </Part>
  )
}

function Lesson({ set, onCards }: { set: StudySet; onCards: () => void }) {
  const reduce = useReducedMotion()
  const { steps } = set.lesson
  const keep = useMutation(setsApi.lessonStep)
  const findVoice = useAction(readCardRef)
  const [at, setAt] = useState(() => (set.lesson.reached >= steps.length ? 0 : set.lesson.reached))
  const [asking, setAsking] = useState(false)
  const [picked, setPicked] = useState<number | null>(null)
  const [missed, setMissed] = useState<string[]>([])
  const [again, setAgain] = useState(false)
  const [voice, setVoice] = useState<'off' | 'loading' | 'on'>('off')
  const top = useRef<HTMLDivElement>(null)
  const step = steps[at]
  useEffect(() => () => stopVoice(), [])

  const read = () => {
    if (voice !== 'off') {
      stopVoice()
      return setVoice('off')
    }
    setVoice('loading')
    playVoice(() => findVoice({ from: { setId: set.id, itemId: step.id }, side: 'front' }).then((r) => r.url), () => setVoice('on'))
      .catch((err) => toast.error(errorMessage(err, 'The voice didn’t come through. Try again.')))
      .finally(() => setVoice('off'))
  }
  const answer = (i: number) => {
    if (picked !== null) return
    setPicked(i)
    const right = i === step.answer
    tick(right ? 'good' : 'miss')
    if (!right) setMissed((m) => [...m, step.id])
  }
  const next = () => {
    const reached = at + 1
    setPicked(null)
    setAsking(false)
    setAt(reached)
    top.current?.scrollIntoView({ block: 'nearest' })
    void keep({ setId: set.id, reached }).catch(() => undefined)
    if (reached === steps.length) celebrate(missed.length === 0)
  }
  const redo = useMemo(() => steps.filter((s) => missed.includes(s.id)).map((s) => ({ id: s.id, prompt: s.prompt, options: s.options.map((text, i) => ({ at: i, text })) })), [missed, steps])

  if (again) {
    return (
      <div className="pb-4">
        <QuizRun
          items={redo}
          onAnswer={async (id) => {
            const s = steps.find((x) => x.id === id)!
            return { answer: s.answer, why: s.why }
          }}
          after={<CardsNext onCards={onCards} />}
        />
      </div>
    )
  }
  if (!step) {
    return (
      <motion.div initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-xl pb-4">
        <h2 className={cn('text-center text-[32px] leading-10 tracking-tight text-rh-ink', displayFont)}>Lesson done</h2>
        <p className="mt-1 text-center text-[15px] leading-6 text-rh-ink/60">If you remember only this:</p>
        <ol className="mt-5 space-y-2.5">
          {steps.map((s, i) => (
            <li key={s.id} className="flex gap-4 rounded-3xl learn-raise bg-white p-5 text-base leading-6 text-rh-ink shadow-soft">
              <span className={cn('text-xl tabular-nums leading-6 text-rh-ink/40', displayFont)}>{i + 1}</span> {s.key || s.heading}
            </li>
          ))}
        </ol>
        <div className="mt-6 flex flex-col gap-2.5">
          {redo.length > 0 ? (
            <button type="button" onClick={() => setAgain(true)} className="flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
              Try {redo.length === 1 ? 'the one' : `the ${redo.length}`} you missed <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <CardsNext onCards={onCards} />
          )}
          <button
            type="button"
            onClick={() => {
              setMissed([])
              setAt(0)
            }}
            className={cn(pillOutline, 'h-12')}
          >
            <RotateCcw className="h-4 w-4" /> Start again
          </button>
        </div>
      </motion.div>
    )
  }
  return (
    <div ref={top} className="mx-auto w-full max-w-xl pb-4">
      <div className="flex items-center gap-3">
        <div className="flex h-2 flex-1 gap-[3px]" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={at}>
          {steps.map((s, i) => (
            <span key={s.id} className="relative flex-1 overflow-hidden rounded-full bg-rh-ink/10">
              {i < at && <motion.span initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} className="absolute inset-0 origin-left rounded-full bg-rh-lime" />}
            </span>
          ))}
        </div>
        <span className="text-sm font-semibold tabular-nums text-rh-ink/60">
          {at + 1}/{steps.length}
        </span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={`${step.id}${asking}`} initial={reduce ? { opacity: 0 } : { opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, x: -40 }} transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}>
          {!asking ? (
            <>
              <div className="mt-6 flex items-start gap-3">
                <h2 className={cn('min-w-0 flex-1 text-balance text-[30px] leading-9 tracking-tight text-rh-ink', displayFont)}>{step.heading}</h2>
                <button type="button" onClick={read} aria-label={voice === 'off' ? 'Read this step to me' : 'Stop reading'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full learn-raise bg-white text-rh-ink shadow-soft">
                  {voice === 'loading' ? <Loader2 className="h-4 w-4 animate-spin" /> : voice === 'on' ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-4 whitespace-pre-line text-[17px] leading-7 text-rh-ink/85">{step.say}</p>
              {step.key && <p className={cn('mt-5 rounded-3xl p-5 text-base font-semibold leading-6', PASTEL.butter)}>{step.key}</p>}
              <button
                type="button"
                onClick={() => {
                  stopVoice()
                  setAsking(true)
                }}
                className={cn(pillInk, 'mt-6 h-14 w-full text-[15px]')}
              >
                Check I’ve got it <ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : (
            <>
              <p className={cn('mt-6 text-[23px] leading-8 tracking-tight text-rh-ink', displayFont)}>{step.prompt}</p>
              <ul className="mt-6 space-y-2.5">
                {step.options.map((o, i) => {
                  const good = picked !== null && i === step.answer
                  const bad = picked === i && !good
                  return (
                    <li key={o}>
                      <button
                        type="button"
                        disabled={picked !== null}
                        onClick={() => answer(i)}
                        className={cn('flex min-h-16 w-full items-center gap-3 rounded-3xl px-5 py-3.5 text-left text-base leading-6 transition-colors', good ? 'bg-[#cff5cc] text-[rgb(11_19_18)]' : bad ? 'bg-[#fbd0c6] text-[rgb(11_19_18)]' : cn('learn-raise bg-white text-rh-ink shadow-soft', picked !== null ? 'opacity-45' : 'active:scale-[0.985]'))}
                      >
                        <span className="min-w-0 flex-1">{o}</span>
                        {good ? <Check className="h-4 w-4 shrink-0" /> : bad ? <X className="h-4 w-4 shrink-0" /> : null}
                      </button>
                    </li>
                  )
                })}
              </ul>
              <div aria-live="polite">
                {picked !== null && (
                  <motion.div initial={reduce ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
                    <p className="mt-5 text-[15px] leading-6 text-rh-ink/75">
                      <span className="font-semibold text-rh-ink">{picked === step.answer ? 'Right. ' : 'Not quite. '}</span>
                      {step.why}
                    </p>
                    <button type="button" onClick={next} className={cn(pillInk, 'mt-5 h-14 w-full text-[15px]')}>
                      {at + 1 === steps.length ? 'Finish' : 'Next step'} <ArrowRight className="h-4 w-4" />
                    </button>
                  </motion.div>
                )}
              </div>
              {picked === null && (
                <button type="button" onClick={() => setAsking(false)} className="mt-4 h-11 w-full text-sm font-semibold text-rh-ink/60">
                  Read it again
                </button>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  )
}

const CardsNext = ({ onCards }: { onCards: () => void }) => (
  <button type="button" onClick={onCards} className="flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
    Now the cards <ArrowRight className="h-4 w-4" />
  </button>
)
