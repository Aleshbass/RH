'use client'

/**
 * /study/set: one of the learner's own study sets. Cards, quiz, recap, notes and tutor in one row. Each
 * fills in as it's ready, so they can start on the cards while the rest is still being written.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAction, useMutation, useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowRight, FileText, Headphones, Layers, ListChecks, Loader2, MessageCircle, MoreHorizontal, RotateCcw, Trash2 } from '@/components/icons'
import { errorMessage } from '@/components/partners/portal/shared'
import type { Mastery } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont, fieldClass, pillInk } from '../shared'
import { Sheet, Skeleton } from '../social/ui'
import { AskChat } from './AskChat'
import { Done } from './CardSession'
import { FlipDeck } from './FlipDeck'
import { PASTEL, type Pastel } from './play'
import { QuizRun } from './QuizRun'
import { RecapPlayer } from './RecapPlayer'
import { StudyFrame } from './StudyFrame'
import { StudyTabs, type StudyTab } from './StudyTabs'
import { setsApi, STUDY_PATH, type StudySet } from './studyApi'

type Tab = 'cards' | 'quiz' | 'listen' | 'notes' | 'ask'

export function SetSpace() {
  const id = useSearchParams().get('id') ?? ''
  const set = useQuery(setsApi.get, { setId: id })
  const [tab, setTab] = useState<Tab>('cards')
  const [opened, setOpened] = useState<Tab[]>([])
  const [menu, setMenu] = useState(false)
  if (set === undefined) {
    return (
      <StudyFrame back={STUDY_PATH} title="">
        <Skeleton className="mx-auto h-[min(30rem,70dvh)] w-full max-w-xl rounded-[2rem]" />
      </StudyFrame>
    )
  }
  if (set === null) {
    return (
      <StudyFrame back={STUDY_PATH} title="Your notes">
        <p className="mx-auto max-w-sm text-center text-[15px] leading-6 text-rh-ink/60">This study set isn’t here. It may have been deleted, or you may be signed in with another account.</p>
      </StudyFrame>
    )
  }
  const tabs: StudyTab<Tab>[] = [
    { id: 'cards', label: 'Cards', icon: Layers, tone: 'mint', busy: set.cards.state === 'making' },
    { id: 'quiz', label: 'Quiz', icon: ListChecks, tone: 'sky', busy: set.quiz.state === 'making' },
    { id: 'listen', label: 'Listen', icon: Headphones, tone: 'butter', busy: set.recap?.state === 'making' },
    { id: 'notes', label: 'Notes', icon: FileText, tone: 'peach', busy: set.notes.state === 'making' },
    { id: 'ask', label: 'Ask', icon: MessageCircle, tone: 'lilac' },
  ]
  const fills = (t: Tab) => t === 'cards' || t === 'ask'
  const body: Record<Tab, ReactNode> = {
    cards: <Part state={set.cards.state} part="cards" set={set}>{() => <SetCards set={set} onQuiz={() => setTab('quiz')} />}</Part>,
    quiz: <Part state={set.quiz.state} part="quiz" set={set}>{() => <SetQuiz set={set} />}</Part>,
    listen: <SetRecap set={set} />,
    notes: <Part state={set.notes.state} part="notes" set={set}>{() => <SetNotes set={set} />}</Part>,
    ask: <SetAsk set={set} />,
  }
  return (
    <StudyFrame
      back={STUDY_PATH}
      title={set.title}
      action={
        <button type="button" onClick={() => setMenu(true)} aria-label="Rename or delete" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-rh-ink/70 hover:bg-rh-ink/[0.06]">
          <MoreHorizontal className="h-5 w-5" />
        </button>
      }
    >
      <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
        <StudyTabs
          label="Ways to study"
          tabs={tabs}
          value={tab}
          onChange={(t) => {
            setOpened((o) => [...new Set([...o, tab, t])])
            setTab(t)
          }}
          className="-mx-4 shrink-0 px-4 sm:mx-auto"
        />
        {/* An opened tab stays put: the recap plays on while they read the notes */}
        {tabs
          .filter((t) => t.id === tab || opened.includes(t.id))
          .map((t) => (
            <div key={t.id} role="tabpanel" aria-label={t.label} hidden={t.id !== tab} className={cn('min-h-0 flex-1 pt-4', t.id === tab && 'flex flex-col', !fills(t.id) && 'scrollbar-hide overflow-y-auto')}>
              {body[t.id]}
            </div>
          ))}
        <p className="mt-3 shrink-0 text-center text-xs text-rh-ink/50">Made by AI from your notes. No physio has checked it.</p>
      </div>
      <SetMenu key={String(menu)} set={set} open={menu} onClose={() => setMenu(false)} />
    </StudyFrame>
  )
}

const STEPS = { cards: ['Reading your notes', 'Picking out what matters', 'Writing your cards'], quiz: ['Reading your notes', 'Writing questions', 'Checking every answer'], notes: ['Reading your notes', 'Finding the main ideas', 'Writing it up'], listen: ['Reading your notes', 'Writing the conversation', 'Recording Ada and Tobi'] }

/** Cards shuffling while the AI works, with what it's doing. */
function Making({ kind }: { kind: keyof typeof STEPS }) {
  const reduce = useReducedMotion()
  const [step, setStep] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => setStep((s) => Math.min(STEPS[kind].length - 1, s + 1)), kind === 'listen' ? 14_000 : 4500)
    return () => window.clearInterval(t)
  }, [kind])
  const tones: Pastel[] = ['sky', 'butter', 'mint']
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-10 text-center" role="status">
      <div className="relative h-40 w-32" aria-hidden>
        {tones.map((tone, i) => (
          <motion.span
            key={tone}
            className={cn('absolute inset-0 rounded-3xl shadow-lift', PASTEL[tone])}
            style={{ zIndex: i }}
            animate={reduce ? { rotate: (i - 1) * 9 } : { x: [0, i % 2 ? 74 : -74, 0], rotate: [(i - 1) * 7, i % 2 ? 14 : -14, (i - 1) * 7], zIndex: [i, 3, (i + 2) % 3] }}
            transition={reduce ? undefined : { duration: 1.8, repeat: Infinity, delay: i * 0.6, ease: [0.45, 0, 0.2, 1] }}
          />
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.p key={step} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className={cn('mt-9 text-[26px] leading-8 tracking-tight text-rh-ink', displayFont)}>
          {STEPS[kind][step]}
        </motion.p>
      </AnimatePresence>
      <p className="mt-2 text-sm text-rh-ink/55">{kind === 'listen' ? 'This takes a minute or two. Carry on with the cards.' : 'Try another tab. Each one opens as soon as it’s ready.'}</p>
    </div>
  )
}

function Part({ state, part, set, children }: { state: 'making' | 'ready' | 'failed'; part: 'cards' | 'quiz' | 'notes'; set: StudySet; children: () => ReactNode }) {
  const retry = useMutation(setsApi.retry)
  if (state === 'making') return <Making kind={part} />
  if (state === 'failed') {
    return (
      <Problem
        text={`We couldn’t make the ${part} from these notes.`}
        onRetry={() => retry({ setId: set.id, part })}
      />
    )
  }
  return <>{children()}</>
}

function Problem({ text, onRetry }: { text: string; onRetry: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  return (
    <div className="m-auto max-w-sm text-center">
      <p className="text-base leading-6 text-rh-ink/70">{text}</p>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          onRetry()
            .catch((err) => toast.error(errorMessage(err, 'That didn’t work. Try again.')))
            .finally(() => setBusy(false))
        }}
        className={cn(pillInk, 'mt-5 h-12 px-6')}
      >
        <RotateCcw className="h-4 w-4" /> Try again
      </button>
    </div>
  )
}

function SetCards({ set, onQuiz }: { set: StudySet; onQuiz: () => void }) {
  const mark = useMutation(setsApi.mark)
  const [round, setRound] = useState(0)
  const [results, setResults] = useState<Map<string, Mastery> | null>(null)
  // Due and new cards first; if none are left for today, the whole set again
  const deck = useMemo(() => {
    const now = Date.now()
    const items = set.cards.items.map((c) => ({ ...c, tag: null }))
    const due = items.filter((c) => c.dueAt === null || c.dueAt <= now)
    return due.length ? due : items
    // Fixed for the round: marking a card must not reshuffle it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round])
  if (results) {
    return (
      <div className="flex flex-1 flex-col justify-center overflow-y-auto">
        <Done
          results={results}
          empty={false}
          left={0}
          again
          onAgain={() => {
            setResults(null)
            setRound((n) => n + 1)
          }}
          next={
            set.quiz.state === 'ready' ? (
              <button type="button" onClick={onQuiz} className="flex h-14 items-center justify-center gap-2 rounded-full bg-[#00cd0f] text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-95">
                Now try the quiz <ArrowRight className="h-4 w-4" />
              </button>
            ) : null
          }
        />
      </div>
    )
  }
  return <FlipDeck key={round} cards={deck} onMark={(c, knew) => mark({ setId: set.id, cardId: c.id, knew })} onFinish={setResults} />
}

function SetQuiz({ set }: { set: StudySet }) {
  const score = useMutation(setsApi.score)
  const [round, setRound] = useState(0)
  const items = useMemo(() => set.quiz.items.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options.map((text, at) => ({ at, text })) })), [set.quiz.items])
  return (
    <div className="pb-4">
      <QuizRun
        key={round}
        items={items}
        onAnswer={async (id) => {
          const q = set.quiz.items.find((x) => x.id === id)!
          return { answer: q.answer, why: q.why }
        }}
        onFinish={(right) => void score({ setId: set.id, right }).catch(() => undefined)}
        onAgain={() => setRound((n) => n + 1)}
      />
    </div>
  )
}

function SetRecap({ set }: { set: StudySet }) {
  const start = useMutation(setsApi.startRecap)
  const raise = useAction(setsApi.raiseHand)
  const [busy, setBusy] = useState(false)
  if (set.recap?.player) return <RecapPlayer recap={set.recap.player} checked={false} onAsk={(q) => raise({ setId: set.id, ...q })} />
  if (set.recap?.state === 'making') return <Making kind="listen" />
  const go = async () => {
    setBusy(true)
    try {
      await start({ setId: set.id })
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t start. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={cn('rounded-[2rem] p-7 sm:p-9', PASTEL.butter)}>
      <Headphones className="h-8 w-8" />
      <p className={cn('mt-5 text-[30px] leading-9 tracking-tight', displayFont)}>{set.recap?.state === 'failed' ? 'That recording didn’t work' : 'Hear your notes as a conversation'}</p>
      <p className="mt-2 max-w-md text-[15px] leading-6 opacity-70">Ada and Tobi talk it through in about three minutes. Raise your hand and ask them anything on the way.</p>
      <button type="button" disabled={busy} onClick={() => void go()} className="mt-6 inline-flex h-14 items-center gap-2 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-7 text-[15px] font-semibold text-white transition active:scale-95">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {set.recap?.state === 'failed' ? 'Try again' : 'Make my recap'}
      </button>
    </div>
  )
}

function SetNotes({ set }: { set: StudySet }) {
  const { notes } = set
  return (
    <article className="space-y-3 pb-4">
      <p className={cn('rounded-[2rem] p-6 text-[22px] leading-8 tracking-tight', PASTEL.peach, displayFont)}>{notes.summary}</p>
      {notes.check.length > 0 && (
        <section className={cn('rounded-[2rem] p-6', PASTEL.butter)}>
          <h2 className="text-base font-semibold">Worth checking in your notes</h2>
          <ul className="mt-2 space-y-2 text-[15px] leading-6">
            {notes.check.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>
      )}
      {notes.sections.map((s) => (
        <section key={s.heading} className="rounded-[2rem] learn-raise bg-white p-6 shadow-soft">
          <h2 className="text-lg font-semibold leading-6 text-rh-ink">{s.heading}</h2>
          <ul className="mt-3 space-y-2.5">
            {s.points.map((p) => (
              <li key={p} className="flex gap-3 text-base leading-6 text-rh-ink/80">
                <span aria-hidden className="mt-2 h-2 w-2 shrink-0 rounded-full bg-rh-lime" /> {p}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  )
}

function SetAsk({ set }: { set: StudySet }) {
  const ask = useAction(setsApi.ask)
  return (
    <AskChat
      className="flex-1"
      starters={set.notes.ask.length ? [...set.notes.ask, 'Quiz me on the hardest part'] : ['Explain the main idea simply', 'What would an examiner ask about this?', 'Quiz me on the hardest part']}
      placeholder="Ask about your notes"
      note="The tutor can be wrong. It helps you study and never advises on a real patient. Your questions aren’t kept."
      onAsk={(question, history) => ask({ setId: set.id, question, history })}
    />
  )
}

function SetMenu({ set, open, onClose }: { set: StudySet; open: boolean; onClose: () => void }) {
  const router = useRouter()
  const rename = useMutation(setsApi.rename)
  const remove = useMutation(setsApi.remove)
  const [title, setTitle] = useState(set.title)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>, then: () => void) => {
    setBusy(true)
    try {
      await work()
      then()
    } catch (err) {
      toast.error(errorMessage(err, 'That didn’t save. Try again.'))
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="This study set">
      <form
        className="space-y-4 pt-1"
        onSubmit={(e) => {
          e.preventDefault()
          void run(() => rename({ setId: set.id, title }), onClose)
        }}
      >
        <label className="block text-sm font-semibold text-rh-ink">
          Name
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} className={cn(fieldClass, 'mt-2 w-full font-normal')} />
        </label>
        <button type="submit" disabled={busy || title.trim().length < 2} className={cn(pillInk, 'h-12 w-full')}>
          Save name
        </button>
        <button type="button" disabled={busy} onClick={() => (sure ? void run(() => remove({ setId: set.id }), () => router.push(STUDY_PATH)) : setSure(true))} className="flex h-12 w-full items-center justify-center gap-2 text-sm font-semibold text-red-600">
          <Trash2 className="h-4 w-4" /> {sure ? 'Delete it for good: cards, notes and all' : 'Delete this set'}
        </button>
      </form>
    </Sheet>
  )
}
