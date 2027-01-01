'use client'

/**
 * Solve: work a patient out on the 3D body (lib/learn/bodyCases.ts). Ask, find the part on the
 * model, test, decide, plan; then the explanation, with the parts involved lit up.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import { useAction, useMutation } from 'convex/react'
import { toast } from 'sonner'
import { ArrowRight, Check, ChevronRight, Lock, MessageCircle, RotateCcw, X } from '@/components/icons'
import { NewTag } from '@/components/common/NewTag'
import { CHECKED_AREAS, CHECKING, structureById, type AnatomyArea, type Structure } from '@/lib/learn/anatomy'
import { caseKey, casesIn, findTarget, isFreeCase, STEP_LABEL, stepRight, type BodyCase, type CaseChoice, type CaseStep } from '@/lib/learn/bodyCases'
import { cn } from '@/lib/utils'
import { displayFont } from '../shared'
import { AskChat } from '../study/AskChat'
import { CASES_SINCE, setsApi, studyApi, type AnatomyState } from '../study/studyApi'

// The exercise library comes with it, so only once a patient is solved
const CaseExercises = dynamic(() => import('./CaseExercises').then((m) => m.CaseExercises), { ssr: false })

const mix = <T,>(list: T[]) => list.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map(([, x]) => x)

/** One patient being worked out. Explorer owns this, because taps on the model are answers too. */
export function useSolve(loaded: string[], signedIn: boolean) {
  const mark = useMutation(studyApi.markCase)
  const [now, setNow] = useState<BodyCase | null>(null)
  const [at, setAt] = useState(0)
  const [answers, setAnswers] = useState<string[]>([])
  const [run, setRun] = useState(0)
  // Without the part (a pack that didn't load) there's nothing to tap, so that step is left out
  const steps = useMemo(() => (now ? now.steps.filter((s) => s.kind !== 'find' || findTarget(s, loaded)) : []), [now, loaded])
  // A new order each time, so the right answer isn't learnt by its place
  const choices = useMemo(() => steps.map((s) => (s.kind === 'find' ? [] : mix(s.choices))), [steps, run]) // eslint-disable-line react-hooks/exhaustive-deps
  const step: CaseStep | null = steps[at] ?? null
  const right = steps.filter((s, i) => answers[i] !== undefined && stepRight(s, answers[i])).length
  return {
    signedIn,
    now,
    steps,
    step,
    at,
    answers,
    choices: choices[at] ?? [],
    right,
    done: now !== null && at >= steps.length,
    target: step?.kind === 'find' ? structureById(findTarget(step, loaded)) : null,
    start: (c: BodyCase | null) => {
      setNow(c)
      setAt(0)
      setAnswers([])
      setRun((n) => n + 1)
    },
    answer: (value: string) => setAnswers((a) => (a.length === at ? [...a, value] : a)),
    next: () => {
      if (now && at + 1 === steps.length && signedIn) mark({ caseId: now.id, solved: right >= steps.length - 1 }).catch(() => toast.error('Your result didn’t save. Check your connection.'))
      setAt((n) => n + 1)
    },
  }
}
export type Solve = ReturnType<typeof useSolve>

const pill = 'flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold transition active:scale-95'

/** The patients waiting in this area. */
export function Patients({ area, known, everyPatient, onStart }: { area: AnatomyArea; known: AnatomyState['known']; everyPatient: boolean; onStart: (c: BodyCase) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3">
      <h2 className={cn('flex items-center gap-2 px-2 text-[26px] leading-8 tracking-tight', displayFont)}>
        Who will you see first? <NewTag since={CASES_SINCE} />
      </h2>
      <p className="px-2 pt-1 text-[15px] leading-6 text-white/65">Find out what’s wrong, then plan the care.</p>
      <ul className="mt-4 space-y-2">
        {casesIn(area).map((c) => {
          const seen = known[caseKey(c.id)]
          const solved = seen === 'familiar' || seen === 'mastered'
          return (
            <li key={c.id}>
              <button type="button" onClick={() => onStart(c)} className="flex min-h-[4.5rem] w-full items-center gap-3 rounded-3xl bg-white/[0.08] px-4 py-3 text-left transition hover:bg-white/[0.14] active:scale-[0.99]">
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold leading-6">{seen ? c.name : c.hint}</span>
                  <span className="mt-0.5 block text-sm leading-5 text-white/60">{c.who}</span>
                </span>
                {!everyPatient && !isFreeCase(c.id) ? <Lock className="h-4 w-4 shrink-0 text-white/50" aria-label="Comes with a plan" /> : solved ? <Check className="h-4 w-4 shrink-0 text-rh-lime" aria-label="Solved" /> : seen ? <span className="shrink-0 text-sm text-white/60">Try again</span> : <ChevronRight className="h-4 w-4 shrink-0 text-white/40" />}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Steps({ solve }: { solve: Solve }) {
  return (
    <ol className="flex shrink-0 gap-1.5 px-5" aria-label="Steps">
      {solve.steps.map((s, i) => {
        const told = solve.answers[i] !== undefined
        return (
          <li key={s.kind} className="min-w-0 flex-1" aria-current={i === solve.at ? 'step' : undefined}>
            <span className={cn('block h-1.5 rounded-full transition-colors', !told ? (i === solve.at ? 'bg-white' : 'bg-white/15') : stepRight(s, solve.answers[i]) ? 'bg-rh-lime' : 'bg-[#ff9b82]')} />
            <span className={cn('mt-1 block text-xs', i === solve.at ? 'font-semibold text-white' : 'text-white/50')}>{STEP_LABEL[s.kind]}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Told({ c, right }: { c: CaseChoice; right: boolean }) {
  return (
    <div className={cn('rounded-3xl px-4 py-3.5', right ? 'bg-[#cff5cc] text-[rgb(11_19_18)]' : 'bg-white/10')}>
      <p className="flex gap-2.5 text-[15px] font-semibold leading-6">
        {right ? <Check className="mt-1.5 h-3.5 w-3.5 shrink-0" /> : <X className="mt-1.5 h-3.5 w-3.5 shrink-0 text-[#ff9b82]" />}
        {c.text}
      </p>
      <p className={cn('mt-1 pl-6 text-[15px] leading-6', right ? 'text-[rgb(11_19_18)]/75' : 'text-white/75')}>{c.back}</p>
    </div>
  )
}

/** The next step of a journey */
type Onward = { href: string; label: string } | null

export function CasePanel({ solve, tapped, canAsk, onLeave, onNextPatient, onward }: { solve: Solve; tapped: Structure | null; canAsk: boolean; onLeave: () => void; onNextPatient: (() => void) | null; onward: Onward }) {
  const scroll = useRef<HTMLDivElement>(null)
  const c = solve.now!
  const step = solve.step
  const answer = solve.answers[solve.at]
  const told = answer !== undefined
  useEffect(() => {
    scroll.current?.scrollTo({ top: 0 })
  }, [solve.at, told])
  if (!step) return <Learned solve={solve} canAsk={canAsk} onLeave={onLeave} onNextPatient={onNextPatient} onward={onward} />
  const ok = told && stepRight(step, answer)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Steps solve={solve} />
      <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto px-5 pt-4" aria-live="polite">
        {solve.at === 0 && !told && (
          <div className="mb-5">
            <p className="text-sm text-white/60">{c.who}</p>
            <p className={cn('mt-1 text-[22px] leading-[1.9rem] tracking-tight', displayFont)}>“{c.says}”</p>
          </div>
        )}
        <h2 className="text-[17px] font-semibold leading-6">{step.prompt}</h2>
        {step.kind === 'find' ? (
          told ? (
            <div className="mt-3">
              {(ok || tapped) && (
                <p className={cn('flex items-center gap-2 text-[15px] font-semibold', ok ? 'text-rh-lime' : 'text-[#ff9b82]')}>
                  {ok ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  {ok ? 'That’s it' : `You tapped: ${tapped?.name}`}
                </p>
              )}
              <p className="mt-1 text-lg font-semibold">{solve.target?.name}</p>
              <p className="mt-1 text-[15px] leading-6 text-white/80">{step.back}</p>
            </div>
          ) : (
            <p className="mt-1 text-[15px] leading-6 text-white/65">Turn the body, pinch to get closer, then tap.</p>
          )
        ) : told ? (
          <div className="mt-3 space-y-2">
            {!ok && <Told c={solve.choices.find((x) => x.text === answer)!} right={false} />}
            <Told c={solve.choices.find((x) => x.right)!} right />
          </div>
        ) : (
          <div className="mt-3 grid gap-2">
            {solve.choices.map((x) => (
              <button key={x.text} type="button" onClick={() => solve.answer(x.text)} className="min-h-14 rounded-3xl bg-white/10 px-4 py-3 text-left text-[15px] font-semibold leading-[1.4rem] transition hover:bg-white/15 active:scale-[0.99]">
                {x.text}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-3 flex shrink-0 items-center justify-between gap-3 px-5">
        <button type="button" onClick={onLeave} className="h-12 text-sm font-semibold text-white/60 hover:text-white">
          Leave
        </button>
        {told ? (
          <button type="button" onClick={solve.next} className={cn(pill, 'bg-rh-lime text-[rgb(11_19_18)]')}>
            {solve.at + 1 === solve.steps.length ? 'See what it was' : 'Next'} <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          step.kind === 'find' && (
            <button type="button" onClick={() => solve.answer('')} className={cn(pill, 'bg-white/10 text-white/80')}>
              Show me
            </button>
          )
        )}
      </div>
    </div>
  )
}

function Learned({ solve, canAsk, onLeave, onNextPatient, onward }: { solve: Solve; canAsk: boolean; onLeave: () => void; onNextPatient: (() => void) | null; onward: Onward }) {
  const ask = useAction(setsApi.askStructure)
  const [asking, setAsking] = useState(false)
  const c = solve.now!
  const head = 'text-[15px] font-semibold'
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-start gap-3 px-5">
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-[26px] leading-8 tracking-tight', displayFont)}>{c.name}</h2>
          <p className="mt-0.5 text-sm text-white/60">
            You got {solve.right} of {solve.steps.length}
          </p>
        </div>
        <button type="button" onClick={onLeave} aria-label="Back to the patients" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
          <X className="h-4 w-4" />
        </button>
      </div>
      {asking ? (
        <AskChat
          dark
          className="flex-1 px-5 pt-4"
          starters={['How do I tell it from the others?', 'How do I do that test, step by step?', 'What would I write in my notes?']}
          placeholder="Ask about this patient"
          note="The tutor can be wrong. For studying only, never for a real patient."
          onAsk={(question, history) => ask({ structureId: c.parts[0], caseId: c.id, question, history })}
        />
      ) : (
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 pt-4 text-[15px] leading-6 text-white/85">
          <p className="text-base">{c.learn.what}</p>
          <section>
            <h3 className={cn(head, 'text-white')}>How you know</h3>
            <ul className="mt-2 space-y-1.5">
              {c.learn.clues.map((x) => (
                <li key={x} className="flex gap-2.5">
                  <Check className="mt-1.5 h-3.5 w-3.5 shrink-0 text-rh-lime" /> {x}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3 className={cn(head, 'text-white')}>What else it could be</h3>
            <dl className="mt-2 space-y-3">
              {c.learn.rivals.map(([name, tell]) => (
                <div key={name}>
                  <dt className="font-semibold text-white">{name}</dt>
                  <dd className="text-white/70">{tell}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-3xl bg-[#fbd9c8] p-4 text-[rgb(11_19_18)]">
            <h3 className={head}>When to refer</h3>
            <p className="mt-1">{c.learn.refer}</p>
          </section>
          <section>
            <h3 className={cn(head, 'text-white')}>{c.urgent ? 'What you do' : 'How you treat it'}</h3>
            <ol className="mt-2 space-y-2">
              {c.learn.care.map((x, i) => (
                <li key={x} className="flex gap-3">
                  <span className="w-3 shrink-0 tabular-nums text-white/50">{i + 1}</span> {x}
                </li>
              ))}
            </ol>
          </section>
          <CaseExercises caseId={c.id} signedIn={solve.signedIn} />
          <p className="pb-2 text-sm leading-5 text-white/55">A made-up patient, for learning. Follow your own supervisor and local guidelines with real ones.{!CHECKED_AREAS.includes(c.area) && ` ${CHECKING}`}</p>
        </div>
      )}
      <div className="mt-3 grid shrink-0 grid-cols-2 gap-2 px-5">
        <button type="button" disabled={!canAsk} onClick={() => setAsking((a) => !a)} className={cn(pill, 'bg-[#e2dafb] px-3 text-[rgb(11_19_18)] disabled:opacity-40')}>
          <MessageCircle className="h-4 w-4" /> {asking ? 'Back to the answer' : 'Ask the tutor'}
        </button>
        {onward ? (
          <Link href={onward.href} className={cn(pill, 'bg-rh-lime px-3 text-[rgb(11_19_18)]')}>
            {onward.label} <ArrowRight className="h-4 w-4" />
          </Link>
        ) : onNextPatient ? (
          <button type="button" onClick={onNextPatient} className={cn(pill, 'bg-rh-lime px-3 text-[rgb(11_19_18)]')}>
            Next patient <ArrowRight className="h-4 w-4" />
          </button>
        ) : (
          <button type="button" onClick={() => solve.start(c)} className={cn(pill, 'bg-white/10 px-3')}>
            <RotateCcw className="h-4 w-4" /> Try again
          </button>
        )}
      </div>
    </div>
  )
}

