'use client'

/**
 * Under a lesson's video: every way to study it, in one row. Cards, a quiz, the audio recap, the words
 * and the tutor. A tab shows only once there's something in it.
 */

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useAction, useMutation, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, FileText, Headphones, Layers, ListChecks, MessageCircle } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { NewTag } from '@/components/common/NewTag'
import { cn } from '@/lib/utils'
import { displayFont, pillInk } from '../shared'
import { Skeleton } from '../social/ui'
import { MasteryRow } from './MasteryRow'
import { PASTEL } from './play'
import { QuizRun } from './QuizRun'
import { RecapPlayer } from './RecapPlayer'
import { StudyTabs, type StudyTab } from './StudyTabs'
import { cardsPath, STUDY_SINCE, studyApi, type LessonStudy } from './studyApi'

type LessonId = Id<'learnVideoLessons'>
type Tab = 'cards' | 'quiz' | 'listen' | 'words' | 'ask'

export function LessonStudyPanel({ lessonId, words, tutor }: { lessonId: LessonId; words: ReactNode; tutor: ReactNode }) {
  const study = useQuery(studyApi.lesson, { lessonId })
  const raise = useAction(studyApi.raiseHand)
  const [picked, setPicked] = useState<Tab | null>(null)
  const [opened, setOpened] = useState<Tab[]>([])
  if (study === undefined) return <Skeleton className="mt-6 h-40 rounded-[2rem]" />
  const all: (StudyTab<Tab> & { show: boolean })[] = [
    { id: 'cards', label: 'Cards', icon: Layers, tone: 'mint', show: (study?.cards.total ?? 0) > 0 },
    { id: 'quiz', label: 'Quiz', icon: ListChecks, tone: 'sky', show: (study?.quiz ?? 0) > 0 },
    { id: 'listen', label: 'Podcast', icon: Headphones, tone: 'butter', show: Boolean(study?.recap) },
    { id: 'words', label: 'Words', icon: FileText, tone: 'peach', show: Boolean(words) },
    { id: 'ask', label: 'Ask', icon: MessageCircle, tone: 'lilac', show: Boolean(study?.tutor) },
  ]
  const tabs = all.filter((t) => t.show)
  if (tabs.length === 0) return null
  const tab = tabs.find((t) => t.id === picked)?.id ?? tabs[0].id
  const body: Record<Tab, ReactNode> = {
    cards: study && <CardsCover study={study} lessonId={lessonId} />,
    quiz: study && <LessonQuiz lessonId={lessonId} count={study.quiz} />,
    listen: study?.recap && <RecapPlayer recap={study.recap} checked onAsk={(q) => raise({ lessonId, ...q })} />,
    words,
    ask: tutor,
  }
  return (
    <section className="mt-6" aria-label="Study this lesson">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-rh-ink">
        Study this lesson <NewTag since={STUDY_SINCE} />
      </h2>
      {tabs.length > 1 && (
        <StudyTabs
          label="Ways to study"
          tabs={tabs}
          value={tab}
          onChange={(t) => {
            setOpened((o) => [...new Set([...o, tab, t])])
            setPicked(t)
          }}
          className="-mx-4 px-4 pb-1 sm:mx-0 sm:px-0"
        />
      )}
      {/* An opened tab stays put, so the recap keeps playing while they look at the words */}
      {tabs
        .filter((t) => t.id === tab || opened.includes(t.id))
        .map((t) => (
          <div key={t.id} role="tabpanel" aria-label={t.label} hidden={t.id !== tab} className={cn('mt-3', (t.id === 'words' || t.id === 'ask') && '[&>section]:mt-0')}>
            {body[t.id]}
          </div>
        ))}
    </section>
  )
}

/** The deck, fanned out, with its first question on top. */
function CardsCover({ study, lessonId }: { study: LessonStudy; lessonId: LessonId }) {
  const reduce = useReducedMotion()
  const { cards } = study
  const started = cards.mastery.new < cards.total
  return (
    <div className="overflow-hidden rounded-[2rem] learn-raise bg-white p-5 shadow-soft sm:p-7">
      <DeckFan front={cards.first ?? ''} reduce={Boolean(reduce)} />
      {started && <MasteryRow counts={cards.mastery} className="mt-6" />}
      <div className="mt-5 flex items-center justify-between gap-4">
        <p className="text-sm leading-5 text-rh-ink/55">
          {cards.total} {cards.total === 1 ? 'card' : 'cards'}, physio-checked
        </p>
        <Link href={cardsPath({ lessonId })} className={cn(pillInk, 'h-12 shrink-0 px-6')}>
          {started ? 'Carry on' : 'Start'} <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  )
}

export function DeckFan({ front, reduce }: { front: string; reduce: boolean }) {
  const from = reduce ? false : { rotate: 0, x: 0, opacity: 0 }
  const spring = { type: 'spring' as const, stiffness: 220, damping: 18 }
  return (
    <div className="relative mx-auto h-44 w-full max-w-[17rem]" aria-hidden>
      <motion.span initial={from} animate={{ rotate: -9, x: -26, opacity: 1 }} transition={{ ...spring, delay: 0.05 }} className={cn('absolute inset-0 rounded-3xl', PASTEL.sky)} />
      <motion.span initial={from} animate={{ rotate: 8, x: 24, opacity: 1 }} transition={{ ...spring, delay: 0.1 }} className={cn('absolute inset-0 rounded-3xl', PASTEL.butter)} />
      <motion.span initial={reduce ? false : { y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ ...spring, delay: 0.16 }} className={cn('absolute inset-0 flex items-center rounded-3xl p-5', PASTEL.mint)}>
        <span className={cn('line-clamp-4 text-xl leading-7 tracking-tight', displayFont)}>{front}</span>
      </motion.span>
    </div>
  )
}

function LessonQuiz({ lessonId, count }: { lessonId: LessonId; count: number }) {
  const [seed, setSeed] = useState(0)
  return seed === 0 ? (
    <div className={cn('rounded-[2rem] p-6 sm:p-8', PASTEL.sky)}>
      <p className={cn('text-[28px] leading-9 tracking-tight', displayFont)}>{Math.min(10, count)} quick questions</p>
      <p className="mt-2 max-w-sm text-[15px] leading-6 opacity-70">You see the answer and the reason straight away. This isn’t the lesson check, so nothing is graded.</p>
      <button type="button" onClick={() => setSeed(Date.now())} className="mt-6 inline-flex h-12 items-center gap-2 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-7 text-sm font-semibold text-white transition active:scale-95">
        Start <ArrowRight className="h-4 w-4" />
      </button>
    </div>
  ) : (
    <PracticeRun key={seed} scope={{ lessonId }} seed={seed} onAgain={() => setSeed(Date.now())} />
  )
}

/** One round of practice questions, kept as they were when it started. */
export function PracticeRun({ scope, seed, onAgain, after }: { scope: { lessonId?: LessonId; skill?: string }; seed: number; onAgain: () => void; after?: ReactNode }) {
  const live = useQuery(studyApi.practice, { ...scope, seed })
  const answer = useMutation(studyApi.answerPractice)
  const [kept, setKept] = useState<typeof live>(undefined)
  if (live && !kept) setKept(live)
  const quiz = kept ?? live
  if (!quiz) return <Skeleton className="h-96 rounded-[2rem]" />
  if (quiz.state !== 'ok' || quiz.questions.length === 0) return <p className="rounded-3xl learn-raise bg-white p-6 text-[15px] leading-6 text-rh-ink/60 shadow-soft">There are no practice questions here yet. A physio checks each one before it shows.</p>
  return <QuizRun items={quiz.questions} onAnswer={(id, choice) => answer({ questionId: id as Id<'learnQuestions'>, choice })} onAgain={onAgain} after={after} />
}
