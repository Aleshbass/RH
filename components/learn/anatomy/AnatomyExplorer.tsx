'use client'

/**
 * /anatomy: pick an area on the body (BodyMap.tsx), then see it full screen. Tap a structure to light it up with
 * everything else faded, read why it matters in clinic, peel the muscles off, spread the parts, or
 * play "Find it" and "Name it", or work out a patient in Solve (SolveCase.tsx). Controls live in a sheet that pulls up over the model.
 * Each area is hidden from students until an administrator turns it on, after the clinical check.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useAction, useMutation, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowLeft, Check, ChevronRight, Eye, EyeOff, Info, Layers, MessageCircle, RotateCcw, Search, X } from '@/components/icons'
import { offerPlans, studyError as errorMessage } from '../plans/plansApi'
import { ANATOMY_AREAS, ANATOMY_CREDIT, areasOf, CHECKED_AREAS, EXTRA_ON, inRegion, isArea, makeRound, searchStructures, shownAt, structureById, STRUCTURES, type AnatomyArea, type AnatomyRegion, type Round, type Structure } from '@/lib/learn/anatomy'
import { caseById, caseKey, casesIn, casesOf, isFreeCase, type BodyCase } from '@/lib/learn/bodyCases'
import { journeyById, type Journey } from '@/lib/learn/journey'
import { MASTERY } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { journeyApi, journeyPath } from '../journey/journeyApi'
import { displayFont, pillInk } from '../shared'
import { simPath } from '../sims/simApi'
import { JoinPrompt, Sheet, Skeleton } from '../social/ui'
import { AskChat } from '../study/AskChat'
import { ANATOMY_PATH, cardsPath, setsApi, STUDY_PATH, studyAdminApi, studyApi, type AnatomyState } from '../study/studyApi'
import type { AnatomyView, Tone } from './AnatomyStage'
import { BodyMap } from './BodyMap'
import { CasePanel, Patients, useSolve } from './SolveCase'
import { TourPanel } from './TourPanel'

const AnatomyStage = dynamic(() => import('./AnatomyStage'), { ssr: false })

type Mode = 'explore' | 'find' | 'name' | 'solve' | 'tour'
const MODES: [Mode, string][] = [['explore', 'Explore'], ['find', 'Find'], ['name', 'Name'], ['solve', 'Solve']]
type View = { id: AnatomyView; label: string }
const FRONT_BACK: View[] = [{ id: 'front', label: 'Front' }, { id: 'back', label: 'Back' }]
const LIMB: View[] = [...FRONT_BACK, { id: 'outer', label: 'Outer' }, { id: 'inner', label: 'Inner' }]
const TRUNK: View[] = [...FRONT_BACK, { id: 'outer', label: 'Right' }, { id: 'left', label: 'Left' }]
const VIEWS: Record<AnatomyArea, View[]> = { leg: [...LIMB, { id: 'sole', label: 'Sole' }], shoulder: LIMB, arm: LIMB, spine: TRUNK, head: TRUNK }
const PEEL = ['All on', 'Outer muscles off', 'More muscles off', 'Bones only']

export function AnatomyExplorer() {
  const params = useSearchParams()
  const [about, setAbout] = useState(false)
  const state = useQuery(studyApi.anatomy, {})
  if (state === undefined) {
    return (
      <main className="mx-auto w-full max-w-3xl px-4 pt-10">
        <Skeleton className="h-[60dvh] rounded-[2rem]" />
      </main>
    )
  }
  if (!state.open) {
    return (
      <main className="mx-auto w-full max-w-xl px-4 pb-20 pt-14 text-center">
        <h1 className={cn('text-[34px] leading-tight tracking-tight text-rh-ink', displayFont)}>3D anatomy is on its way</h1>
        <p className="mt-2 text-[15px] leading-6 text-rh-ink/60">Our clinical lead is checking every structure before it opens.</p>
        {state.signedIn ? (
          <Link href={STUDY_PATH} className={cn(pillInk, 'mt-6 h-12 px-6')}>
            Go to my notes
          </Link>
        ) : (
          <div className="mt-6">
            <JoinPrompt signedIn={false} returnTo={ANATOMY_PATH}>
              Join Learn for free and study with flashcards while you wait.
            </JoinPrompt>
          </div>
        )}
      </main>
    )
  }
  // A link from a card (?show=talus) opens the first area it's in that this person can see
  const can = (a: AnatomyArea) => state.team || state.areas.includes(a)
  const wanted = params.get('area')
  const shown = structureById(params.get('show'))
  const patient = caseById(params.get('case'))
  const area = isArea(wanted) ? wanted : patient ? patient.area : shown ? areasOf(shown).find(can) : undefined
  if (area && can(area)) return <Explorer key={area} area={area} show={shown?.id ?? null} patient={patient?.area === area ? patient : null} tour={journeyById(params.get('tour'))} state={state} />
  return (
    <>
      <BodyMap state={state} onAbout={() => setAbout(true)} />
      <About open={about} onClose={() => setAbout(false)} state={state} area={null} hasExtra={EXTRA_ON} />
    </>
  )
}

const chip = (on: boolean) => cn('h-11 shrink-0 rounded-full px-4 text-sm font-semibold transition', on ? 'bg-white text-[rgb(11_19_18)]' : 'bg-white/10 text-white/80 hover:bg-white/15')

function Explorer({ area, show: first, patient, tour: wantedTour, state }: { area: AnatomyArea; show: string | null; patient: BodyCase | null; tour: Journey | null; state: AnatomyState }) {
  const place = ANATOMY_AREAS.find((a) => a.id === area)!
  const live = state.areas.includes(area)
  const [mode, setMode] = useState<Mode>('explore')
  const [region, setRegion] = useState<AnatomyRegion | 'all'>('all')
  const [view, setView] = useState<AnatomyView>('front')
  const [nudge, setNudge] = useState(0)
  const [peel, setPeel] = useState(0)
  const [spread, setSpread] = useState(0)
  const [picked, setPicked] = useState<string | null>(null)
  // Chosen from the list: the camera goes to it (a tap on the model leaves the camera alone)
  const [near, setNear] = useState<string | null>(null)
  const [away, setAway] = useState<string[]>([])
  const [loaded, setLoaded] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [about, setAbout] = useState(false)
  const mark = useMutation(studyApi.markStructure)
  const canSolve = state.team || Boolean(state.cases?.includes(area))
  const solve = useSolve(loaded, state.signedIn)
  // A journey's tour, when this person can do the whole journey
  const journeyId = wantedTour?.area === area ? wantedTour.id : journeyById(solve.now?.id)?.id
  const journeyView = useQuery(journeyApi.get, canSolve && journeyId ? { id: journeyId } : 'skip')
  const tour = wantedTour?.area === area && canSolve ? wantedTour : null
  const [stop, setStop] = useState(0)
  const markToured = useMutation(journeyApi.toured)

  const all = useMemo(() => STRUCTURES.filter((s) => loaded.includes(s.id)), [loaded])
  const here = useMemo(() => (region === 'all' ? all : all.filter((s) => inRegion(s, region))), [all, region])
  const chosen = structureById(picked)
  useEffect(() => {
    if (!first || !loaded.includes(first)) return
    setPicked(first)
    setNear(first)
  }, [first, loaded])
  const chooseRegion = (r: AnatomyRegion | 'all') => {
    setNear(null)
    setRegion(r)
  }

  // ── Games ──
  const [round, setRound] = useState<Round | null>(null)
  const [guess, setGuess] = useState<string | null>(null)
  const [score, setScore] = useState({ right: 0, asked: 0 })
  const last = useRef<string[]>([])
  const known = useRef(state.known)
  known.current = state.known

  const next = useCallback(
    (game: Mode) => {
      const r = makeRound(here, known.current, last.current, Math.random)
      setGuess(null)
      setRound(r)
      if (!r) return
      setNear(null)
      last.current = [...last.current, r.target.id].slice(-Math.min(8, Math.max(0, here.length - 4)))
      // Take off what's covering it, and turn the model to the side it's on
      setPeel(r.target.layer === 0 ? 3 : r.target.kind === 'muscle' ? r.target.layer - 1 : 2)
      if (game === 'name') setNudge((n) => n + 1)
    },
    [here]
  )
  const start = (m: Mode) => {
    setMode(m)
    setPicked(null)
    setNear(null)
    setAway([])
    setSpread(0)
    setOpen(false)
    setScore({ right: 0, asked: 0 })
    setRound(null)
    if (m === 'explore' || m === 'solve') setPeel(0)
    setRegion('all')
    solve.start(null)
    if (m === 'solve') setOpen(true)
  }

  // ── Solve ──
  const see = (c: BodyCase) => {
    if (!state.everyPatient && !isFreeCase(c.id)) return offerPlans('This patient comes with a plan. The first one in each area is free.')
    if (mode !== 'solve') start('solve')
    solve.start(c)
    setRegion(c.region)
    setNear(null)
    setView(c.view ?? 'front')
    setNudge((n) => n + 1)
    setPeel(0)
    setOpen(true)
  }
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !patient || !canSolve || loaded.length === 0) return
    opened.current = true
    see(patient)
  }) // once, when the model is in
  // ── A journey's tour ──
  const show3d = (i: number) => {
    if (!tour) return
    const parts = tour.tour[i].parts
    const lead = structureById(parts[0])
    setStop(i)
    setPeel(lead?.kind === 'muscle' ? lead.layer - 1 : 2)
    setNear(lead?.kind === 'ligament' ? lead.id : null)
  }
  useEffect(() => {
    if (opened.current || !tour || loaded.length === 0) return
    opened.current = true
    start('tour')
    const c = caseById(tour.id)
    if (c) setRegion(c.region)
    setView(c?.view ?? 'front')
    setNudge((n) => n + 1)
    show3d(0)
  }) // once, when the model is in
  const { step, target, done, at } = solve
  const told = solve.answers[at] !== undefined
  useEffect(() => {
    if (mode !== 'solve' || !solve.now) return
    // A nerve or vessel runs the whole limb: stay on the sore part instead of backing away to fit it
    const go = (s: Structure | null) => setNear(s && s.kind !== 'nerve' && s.kind !== 'vessel' ? s.id : null)
    if (done) {
      setPeel(2)
      go(structureById(solve.now.parts[0]))
      setOpen(true)
    } else if (step?.kind === 'find' && target) {
      // Out of the way while they look for it, with whatever covers it taken off
      if (!told) {
        setOpen(false)
        setPeel(target.layer === 0 ? 3 : target.kind === 'muscle' ? target.layer - 1 : 2)
      } else go(target)
    } else setOpen(true)
  }, [mode, solve.now, step, target, done, told])
  useEffect(() => {
    if ((mode === 'find' || mode === 'name') && loaded.length > 0) next(mode)
    // A new game, or a new part of the body: a fresh question
  }, [mode, next, loaded.length])

  const answer = (id: string) => {
    if (!round || guess) return
    const right = id === round.target.id
    setGuess(id)
    setScore((s) => ({ right: s.right + (right ? 1 : 0), asked: s.asked + 1 }))
    if (state.signedIn) mark({ structureId: round.target.id, knew: right }).catch(() => toast.error('That answer didn’t save. Check your connection.'))
  }

  const pick = (id: string | null) => {
    if (mode === 'find') {
      if (id) answer(id)
      return
    }
    if (mode === 'solve') {
      if (id && step?.kind === 'find') solve.answer(id)
      return
    }
    if (mode === 'name' || mode === 'tour') return
    setPicked(id)
    setOpen(false)
  }

  /** From the list: make sure it can be seen. */
  const show = (s: Structure) => {
    setPicked(s.id)
    setAway((a) => a.filter((x) => x !== s.id))
    if (!shownAt(s, peel)) setPeel(0)
    setNear(s.id)
    setOpen(false)
  }

  const tones = useMemo(() => {
    const out: Record<string, Tone> = {}
    const target = mode === 'explore' ? picked : mode === 'solve' || mode === 'tour' ? null : round?.target.id
    const tapped = solve.answers[at]
    for (const s of all) {
      // From below, the thigh and hip would sit right behind the foot
      if (view === 'sole' && s.id !== target && ['hip', 'thigh', 'knee'].includes(s.region)) out[s.id] = 'hidden'
      else if (away.includes(s.id) || (!shownAt(s, peel) && s.id !== picked)) out[s.id] = 'hidden'
      else if (mode === 'tour') out[s.id] = tour?.tour[stop].parts.includes(s.id) ? 'on' : 'faded'
      else if (mode === 'solve') {
        if (done && solve.now) out[s.id] = solve.now.parts.includes(s.id) ? 'on' : 'faded'
        else if (step?.kind === 'find' && told) out[s.id] = s.id === (step.accept.includes(tapped) ? tapped : solve.target?.id) ? 'right' : s.id === tapped ? 'wrong' : 'faded'
        else out[s.id] = 'normal'
      } else if (mode === 'explore') out[s.id] = !picked ? 'normal' : s.id === picked ? 'on' : 'faded'
      else if (mode === 'name') out[s.id] = round?.target.id === s.id ? 'on' : 'faded'
      else if (guess) out[s.id] = s.id === round?.target.id ? 'right' : s.id === guess ? 'wrong' : 'faded'
      else out[s.id] = 'normal'
    }
    return out
  }, [all, away, peel, picked, mode, round, guess, view, solve.answers, solve.now, solve.target, at, step, told, done, tour, stop])

  const focusId = mode === 'explore' ? picked : mode === 'tour' ? (tour?.tour[stop].parts[0] ?? null) : mode === 'solve' ? (done ? (solve.now?.parts[0] ?? null) : step?.kind === 'find' && told ? (solve.target?.id ?? null) : null) : guess ? (round?.target.id ?? null) : null
  // The next one they haven't worked out yet
  const waiting = casesIn(area)
  const from = waiting.findIndex((c) => c.id === solve.now?.id)
  const nextPatient = [...waiting.slice(from + 1), ...waiting.slice(0, Math.max(0, from))].find((c) => !state.known[caseKey(c.id)] && (state.everyPatient || isFreeCase(c.id))) ?? null
  // In a journey, working it out leads to meeting the patient
  const j = journeyView ? journeyById(solve.now?.id) : null
  const onward = j ? { href: simPath(j.sim), label: `Talk to ${j.first}` } : null
  const learnt = here.filter((s) => state.known[s.id] === 'mastered' || state.known[s.id] === 'familiar').length

  return (
    <main className="fixed inset-0 z-40 flex flex-col overflow-hidden learn-fixed-dark bg-[rgb(11_19_18)] text-white lg:flex-row">
      <h1 className="sr-only">3D anatomy: {place.label}</h1>
      <div className="relative min-h-0 flex-1">
        <AnatomyStage area={area} tones={tones} region={region} view={view} spread={spread} nudge={nudge} nearId={mode === 'name' ? (round?.target.id ?? null) : near} focusId={focusId} focusLabel={structureById(focusId)?.name ?? null} onPick={pick} onReady={setLoaded} />

        <div className="pointer-events-none absolute inset-x-0 top-0 px-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <div className="flex items-center gap-2">
            <Link href={mode === 'tour' && tour ? journeyPath(tour.id) : ANATOMY_PATH} aria-label={mode === 'tour' ? 'Back to the steps' : 'Back to the whole body'} className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[rgb(38_46_45)] hover:bg-[rgb(52_60_59)]">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="pointer-events-auto mx-auto flex rounded-full bg-[rgb(38_46_45)] p-1" role="tablist" aria-label="What to do">
              {MODES.filter(([m]) => m !== 'solve' || canSolve).map(([m, label]) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => start(m)} className={cn('h-9 rounded-full px-3 text-sm font-semibold sm:px-4', mode === m ? 'bg-white text-[rgb(11_19_18)]' : 'text-white/75')}>
                  {label}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setAbout(true)} aria-label="About this model" className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[rgb(38_46_45)] hover:bg-[rgb(52_60_59)]">
              <Info className="h-4 w-4" />
            </button>
          </div>
          {!live && <p className="mx-auto mt-2 w-fit rounded-full bg-[rgb(11_19_18)]/85 px-3 py-1 text-center text-xs text-amber-200">Team preview. Students can’t see this until it’s checked.</p>}
          {live && !CHECKED_AREAS.includes(area) && <p className="mx-auto mt-2 w-fit rounded-full bg-[rgb(11_19_18)]/85 px-3 py-1 text-center text-xs text-[#fff]/75">A physio is still checking this</p>}
          {live && mode === 'solve' && !state.cases?.includes(area) && <p className="mx-auto mt-2 w-fit rounded-full bg-[rgb(11_19_18)]/85 px-3 py-1 text-center text-xs text-amber-200">Team preview. Students can’t see these patients until they’re checked.</p>}
        </div>

        <div className="absolute inset-x-0 bottom-3 flex justify-center gap-1.5 px-3" role="group" aria-label="Turn the model">
          {VIEWS[area].map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => {
                setView(v.id)
                setNudge((n) => n + 1)
              }}
              className={cn('h-9 rounded-full px-3 text-xs font-semibold', view === v.id ? 'bg-white text-[rgb(11_19_18)]' : 'bg-[rgb(38_46_45)] text-white/85')}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>

      <Panel open={open} onOpen={setOpen}>
        {mode === 'tour' ? (
          tour && <TourPanel
            journey={tour}
            at={stop}
            onGo={show3d}
            onDone={() => {
              if (state.signedIn) markToured({ id: tour.id }).catch(() => toast.error('That didn’t save. Check your connection.'))
              const c = caseById(tour.id)
              if (c) see(c)
            }}
          />
        ) : mode === 'solve' ? (
          solve.now ? (
            <CasePanel
              key={solve.now.id}
              solve={solve}
              tapped={structureById(solve.answers[at])}
              canAsk={state.signedIn}
              onLeave={() => start('solve')}
              onNextPatient={nextPatient ? () => see(nextPatient) : null}
              onward={onward}
            />
          ) : (
            <Patients area={area} known={state.known} everyPatient={state.everyPatient} onStart={see} />
          )
        ) : mode === 'explore' ? (
          chosen ? (
            <Details
              s={chosen}
              key={chosen.id}
              open={open}
              canAsk={state.signedIn}
              mastery={state.known[chosen.id]}
              patients={canSolve ? casesOf(chosen.id, area) : []}
              known={state.known}
              onSolve={see}
              onOpen={() => setOpen(true)}
              onClose={() => {
                setPicked(null)
                setNear(null)
              }}
              onHide={() => {
                setNear(null)
                setAway((a) => [...a, chosen.id])
                setPicked(null)
              }}
            />
          ) : (
            <Browse
              area={area}
              list={here}
              open={open}
              region={region}
              onRegion={chooseRegion}
              peel={peel}
              onPeel={setPeel}
              spread={spread}
              onSpread={setSpread}
              hidden={away.length}
              onShowAll={() => setAway([])}
              onShow={show}
              onSearch={() => setOpen(true)}
              known={state.known}
            />
          )
        ) : (
          <Game
            area={area}
            mode={mode}
            round={round}
            guess={guess}
            score={score}
            learnt={learnt}
            total={here.length}
            region={region}
            onRegion={chooseRegion}
            onAnswer={answer}
            onNext={() => next(mode)}
          />
        )}
      </Panel>
      <About open={about} onClose={() => setAbout(false)} state={state} area={area} hasExtra={all.some((s) => s.pack === 'extra')} />
    </main>
  )
}

/** Pulls up over the model on a phone; a side panel on a wide screen. */
function Panel({ open, onOpen, children }: { open: boolean; onOpen: (open: boolean) => void; children: ReactNode }) {
  const reduce = useReducedMotion()
  return (
    <motion.section
      layout={reduce ? false : 'size'}
      transition={{ type: 'tween', duration: 0.24, ease: [0.32, 0.72, 0, 1] }}
      className={cn(
        'relative z-10 flex shrink-0 flex-col rounded-t-[28px] bg-[rgb(24_35_34)] lg:h-full lg:max-h-none lg:w-[400px] lg:rounded-none',
        open ? 'h-[62dvh]' : 'max-h-[62dvh]'
      )}
    >
      <motion.button
        type="button"
        onClick={() => onOpen(!open)}
        onPanEnd={(_, info) => {
          if (Math.abs(info.offset.y) > 24) onOpen(info.offset.y < 0)
        }}
        aria-expanded={open}
        aria-label={open ? 'Show less' : 'Show more'}
        className="flex h-8 w-full shrink-0 touch-none items-center justify-center lg:hidden"
      >
        <span className="h-1.5 w-10 rounded-full bg-white/25" />
      </motion.button>
      <motion.div layout={reduce ? false : 'position'} className="flex min-h-0 flex-1 flex-col pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pt-6">
        {children}
      </motion.div>
    </motion.section>
  )
}

function Regions({ area, region, onRegion }: { area: AnatomyArea; region: AnatomyRegion | 'all'; onRegion: (r: AnatomyRegion | 'all') => void }) {
  const row = useRef<HTMLDivElement>(null)
  // Keep the chosen part in sight on a narrow phone
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (row.current && on) row.current.scrollTo({ left: on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' })
  }, [region])
  return (
    <div ref={row} className="relative flex shrink-0 gap-2 overflow-x-auto px-4 [scrollbar-width:none]" role="group" aria-label="Part of the body">
      {[{ id: 'all' as const, label: 'All' }, ...ANATOMY_AREAS.find((a) => a.id === area)!.regions].map((r) => (
        <button key={r.id} type="button" aria-pressed={region === r.id} onClick={() => onRegion(r.id)} className={chip(region === r.id)}>
          {r.label}
        </button>
      ))}
    </div>
  )
}

function Slider({ label, value, max, step, text, onChange }: { label: string; value: number; max: number; step: number; text: string; onChange: (n: number) => void }) {
  return (
    <label className="block">
      <span className="flex justify-between text-sm">
        <span className="font-semibold">{label}</span>
        <span className="text-white/55">{text}</span>
      </span>
      <input type="range" min={0} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-valuetext={text} className="h-8 w-full cursor-pointer accent-rh-lime" />
    </label>
  )
}

function Browse(p: {
  area: AnatomyArea
  list: Structure[]
  open: boolean
  region: AnatomyRegion | 'all'
  onRegion: (r: AnatomyRegion | 'all') => void
  peel: number
  onPeel: (n: number) => void
  spread: number
  onSpread: (n: number) => void
  hidden: number
  onShowAll: () => void
  onShow: (s: Structure) => void
  onSearch: () => void
  known: AnatomyState['known']
}) {
  const [text, setText] = useState('')
  const found = searchStructures(p.list, text)
  return (
    <>
      <Regions area={p.area} region={p.region} onRegion={p.onRegion} />
      <div className="grid shrink-0 grid-cols-2 gap-5 px-5 pt-4">
        <Slider label="Peel" value={p.peel} max={3} step={1} text={PEEL[p.peel]} onChange={p.onPeel} />
        <Slider label="Spread" value={p.spread} max={1} step={0.05} text={p.spread === 0 ? 'Together' : 'Apart'} onChange={p.onSpread} />
      </div>
      <div className="flex shrink-0 gap-2 px-4 pt-2">
        <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-white/10 px-4 focus-within:ring-2 focus-within:ring-rh-lime">
          <Search className="h-4 w-4 shrink-0 text-white/50" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={p.onSearch}
            placeholder="Search muscles, bones…"
            aria-label="Search structures"
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-white/45"
          />
        </label>
        {p.hidden > 0 && (
          <button type="button" onClick={p.onShowAll} className={cn(chip(false), 'h-12')}>
            <Eye className="mr-1.5 inline h-4 w-4" /> Show {p.hidden}
          </button>
        )}
      </div>
      <ul className={cn('mt-3 min-h-0 flex-1 overflow-y-auto px-3 lg:block', !p.open && 'hidden')}>
        {found.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => p.onShow(s)} className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-3 text-left hover:bg-white/[0.07]">
              <span className="min-w-0 flex-1 text-[15px] leading-5">{s.name}</span>
              {p.known[s.id] && <span className="shrink-0 text-xs text-white/50">{MASTERY.find((m) => m.id === p.known[s.id])?.label}</span>}
              <ChevronRight className="h-4 w-4 shrink-0 text-white/35" />
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="px-3 py-6 text-center text-sm text-white/55">Nothing by that name here.</li>}
      </ul>
    </>
  )
}

function Details({ s, open, canAsk, mastery, patients, known, onSolve, onOpen, onClose, onHide }: { s: Structure; open: boolean; canAsk: boolean; mastery?: string; patients: BodyCase[]; known: AnatomyState['known']; onSolve: (c: BodyCase) => void; onOpen: () => void; onClose: () => void; onHide: () => void }) {
  const ask = useAction(setsApi.askStructure)
  const [asking, setAsking] = useState(false)
  return (
    <div className="flex min-h-0 flex-1 flex-col px-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className={cn('text-[26px] leading-8 tracking-tight', displayFont)}>{s.name}</h2>
          {mastery && <p className="mt-0.5 text-sm text-white/55">{MASTERY.find((m) => m.id === mastery)?.label}</p>}
        </div>
        <button type="button" onClick={onHide} aria-label={`Hide ${s.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
          <EyeOff className="h-4 w-4" />
        </button>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/15">
          <X className="h-4 w-4" />
        </button>
      </div>
      {asking && open ? (
        <AskChat
          dark
          className="flex-1 pt-4"
          starters={[`Why does it matter in clinic?`, 'How would I test it in clinic?', 'How do I remember this for an exam?']}
          placeholder="Ask about this part"
          note="The tutor can be wrong. For studying only, never for a real patient."
          onAsk={(question, history) => ask({ structureId: s.id, question, history })}
        />
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto pt-3">
        <p className={cn('text-base leading-6 text-white/90', !open && 'line-clamp-3 lg:line-clamp-none')}>{s.clinic}</p>
        <dl className={cn('mt-5 divide-y divide-white/10 border-t border-white/10 lg:block', !open && 'hidden')}>
          {s.facts.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 py-3 text-[15px] leading-6">
              <dt className="text-white/55">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {patients.length > 0 && (
          <div className={cn('mt-4 lg:block', !open && 'hidden')}>
            <h3 className="text-[15px] font-semibold">When it goes wrong</h3>
            <ul className="mt-2 space-y-2">
              {patients.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onSolve(c)} className="flex min-h-14 w-full items-center gap-3 rounded-3xl bg-white/[0.08] px-4 py-3 text-left transition hover:bg-white/[0.14]">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold leading-5">{known[caseKey(c.id)] ? c.name : c.hint}</span>
                      <span className="mt-0.5 block text-sm leading-5 text-white/60">{c.who}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-white/40" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!open && (
          <button type="button" onClick={onOpen} className="mt-1 h-11 text-sm font-semibold text-white/70 underline underline-offset-4 lg:hidden">
            {patients.length > 0 ? 'Attachments and problems' : 'Attachments and more'}
          </button>
        )}
      </div>
      )}
      <div className="mt-3 grid shrink-0 grid-cols-2 gap-2">
        {asking && open ? (
          <button type="button" onClick={() => setAsking(false)} className="h-12 rounded-full bg-white/10 text-sm font-semibold hover:bg-white/15">
            Back to facts
          </button>
        ) : (
          <button
            type="button"
            disabled={!canAsk}
            onClick={() => {
              setAsking(true)
              onOpen()
            }}
            className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#e2dafb] text-sm font-semibold text-[rgb(11_19_18)] transition active:scale-95 disabled:opacity-40"
          >
            <MessageCircle className="h-4 w-4" /> Ask the tutor
          </button>
        )}
        <Link href={cardsPath({ area: s.region })} className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#cff5cc] text-sm font-semibold text-[rgb(11_19_18)] transition active:scale-95">
          <Layers className="h-4 w-4" /> Flashcards
        </Link>
      </div>
    </div>
  )
}

function Game(p: {
  area: AnatomyArea
  mode: 'find' | 'name'
  round: Round | null
  guess: string | null
  score: { right: number; asked: number }
  learnt: number
  total: number
  region: AnatomyRegion | 'all'
  onRegion: (r: AnatomyRegion | 'all') => void
  onAnswer: (id: string) => void
  onNext: () => void
}) {
  const { round, guess } = p
  const right = guess !== null && guess === round?.target.id
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!guess && <Regions area={p.area} region={p.region} onRegion={p.onRegion} />}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-3" aria-live="polite">
        {!round ? (
          <p className="py-6 text-center text-sm text-white/60">Loading</p>
        ) : guess ? (
          <>
            <p className={cn('flex items-center gap-2 text-lg font-semibold', right ? 'text-rh-lime' : 'text-[#ff9b82]')}>
              {right ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
              {right ? 'That’s right' : p.mode === 'find' ? `Not quite. You tapped: ${structureById(guess)?.name}` : 'Not quite'}
            </p>
            <p className="mt-1 text-lg font-semibold">{round.target.name}</p>
            <p className="mt-1.5 text-[15px] leading-6 text-white/80">{round.target.clinic}</p>
          </>
        ) : p.mode === 'find' ? (
          <>
            <p className="text-sm text-white/55">Tap it on the model</p>
            <p className={cn('mt-1 text-[28px] leading-9 tracking-tight', displayFont)}>{round.target.name}</p>
          </>
        ) : (
          <>
            <p className="text-sm text-white/55">What’s the part in green?</p>
            <div className="mt-2 grid gap-2">
              {round.choices.map((c) => (
                <button key={c.id} type="button" onClick={() => p.onAnswer(c.id)} className="min-h-12 rounded-2xl bg-white/10 px-4 text-left text-[15px] font-semibold leading-5 hover:bg-white/15">
                  {c.name}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="mt-3 flex shrink-0 items-center gap-3 px-5">
        <p className="min-w-0 flex-1 text-sm tabular-nums text-white/55">
          {p.score.asked > 0 ? `${p.score.right} of ${p.score.asked} right` : `You know ${p.learnt} of ${p.total}`}
        </p>
        <button type="button" onClick={p.onNext} disabled={!round} className={cn('h-12 rounded-full px-6 text-sm font-semibold', guess ? 'bg-rh-lime text-[rgb(11_19_18)]' : 'bg-white/10 text-white/80')}>
          {guess ? 'Next' : (
            <>
              <RotateCcw className="mr-1.5 inline h-3.5 w-3.5" /> Skip
            </>
          )}
        </button>
      </div>
    </div>
  )
}

function About({ open, onClose, state, area, hasExtra }: { open: boolean; onClose: () => void; state: AnatomyState; area: AnatomyArea | null; hasExtra: boolean }) {
  const setLive = useMutation(studyAdminApi.setAnatomyLive)
  const setCases = useMutation(studyAdminApi.setCasesLive)
  const [sure, setSure] = useState<'parts' | 'patients' | null>(null)
  const casesLive = area !== null && Boolean(state.cases?.includes(area))
  const credits = hasExtra ? [ANATOMY_CREDIT.base, ANATOMY_CREDIT.extra] : [ANATOMY_CREDIT.base]
  const live = area !== null && state.areas.includes(area)
  return (
    <Sheet open={open} onClose={onClose} title="About this model">
      <div className="space-y-5 text-[15px] leading-6 text-rh-ink/75">
        <p>One adult body in five areas, with the muscles of the right side. Real people vary, so use it to learn where things are, not to measure or diagnose.</p>
        <div>
          <h3 className="text-[15px] font-semibold text-rh-ink">Source and credits</h3>
          {credits.map((c) => (
            <p key={c.source} className="mt-2">
              {c.text}.{' '}
              <a href={c.source} target="_blank" rel="noreferrer" className="font-semibold text-rh-ink underline">
                Source
              </a>
              {' · '}
              <a href={c.licence} target="_blank" rel="noreferrer" className="font-semibold text-rh-ink underline">
                Licence
              </a>
            </p>
          ))}
          <p className="mt-2">Changed by Rehabify: right side only for the limbs and muscles, simplified, joined, recoloured{hasExtra ? ' and fitted together. Our changed Z-Anatomy files are free to reuse on the same licence' : ''}.</p>
        </div>
        {state.canPublish && area && (
          <div className="rounded-3xl bg-rh-cream p-5">
            <h3 className="text-[15px] font-semibold text-rh-ink">{ANATOMY_AREAS.find((a) => a.id === area)!.label}: {live ? 'students can see this' : 'only the team can see this'}</h3>
            <p className="mt-1 text-sm leading-5">
              {live ? 'Hide it again if something needs correcting.' : 'Open it once the clinical lead has checked every name, attachment and clinical note.'}
            </p>
            <button
              type="button"
              onClick={() => {
                if (sure !== 'parts') return setSure('parts')
                setSure(null)
                setLive({ live: !live, area }).catch((err) => toast.error(errorMessage(err, 'That didn’t save. Try again.')))
              }}
              className={cn(pillInk, 'mt-4 h-11 px-5')}
            >
              {sure === 'parts' ? 'Tap again to confirm' : live ? 'Hide from students' : 'Show to students'}
            </button>
            <h3 className="mt-6 text-[15px] font-semibold text-rh-ink">Patients to solve: {casesLive ? 'students can see these' : 'only the team can see these'}</h3>
            <p className="mt-1 text-sm leading-5">{casesLive ? 'Hide them again if something needs correcting.' : live ? `Open them once a physiotherapist has checked all ${casesIn(area).length}.` : 'Show the body part to students first.'}</p>
            <button
              type="button"
              disabled={!live && !casesLive}
              onClick={() => {
                if (sure !== 'patients') return setSure('patients')
                setSure(null)
                setCases({ live: !casesLive, area }).catch((err) => toast.error(errorMessage(err, 'That didn’t save. Try again.')))
              }}
              className={cn(pillInk, 'mt-4 h-11 px-5 disabled:opacity-40')}
            >
              {sure === 'patients' ? 'Tap again to confirm' : casesLive ? 'Hide from students' : 'Show to students'}
            </button>
          </div>
        )}
      </div>
    </Sheet>
  )
}
