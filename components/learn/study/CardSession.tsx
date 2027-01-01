'use client'

/** One sitting of flashcards, full screen: today's, a lesson's, a course's, or a part of the 3D body. */

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Bone, Check, Play, ShieldCheck } from '@/components/icons'
import type { Id } from '@/convex/_generated/dataModel'
import { ANATOMY_AREAS, areaOfRegion, CHECKED_AREAS, EXTRA_ON, inRegion, STRUCTURES, structureCard } from '@/lib/learn/anatomy'
import { formatStamp } from '@/lib/learn/exams'
import { skillLabel } from '@/lib/learn/skills'
import type { Mastery } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { displayFont, pillInk, pillOutline } from '../shared'
import { JoinPrompt, Skeleton } from '../social/ui'
import { lessonPath } from '../exams/examApi'
import { FlipDeck } from './FlipDeck'
import { MasteryRow } from './MasteryRow'
import { NextUp } from './NextUp'
import { celebrate } from './play'
import { StudyFrame } from './StudyFrame'
import { ANATOMY_PATH, cardsPath, STUDY_PATH, studyApi, type StudyDeck } from './studyApi'

type Ready = Extract<StudyDeck, { state: 'ok' }>
const chip = 'inline-flex h-9 items-center gap-1.5 rounded-full learn-fixed-dark bg-[rgb(11_19_18)] px-4 text-xs font-semibold text-white'

export function CardSession() {
  const params = useSearchParams()
  const area = ANATOMY_AREAS.flatMap((a) => a.regions).find((r) => r.id === params.get('area'))
  return area ? <AreaSession area={area} /> : <CourseSession lessonId={params.get('lesson') as Id<'learnVideoLessons'> | null} courseId={params.get('course') as Id<'learnVideoCourses'> | null} />
}

function CourseSession({ lessonId, courseId }: { lessonId: Id<'learnVideoLessons'> | null; courseId: Id<'learnVideoCourses'> | null }) {
  const [sitting, setSitting] = useState(0)
  const deck = useQuery(studyApi.deck, lessonId ? { lessonId } : courseId ? { courseId } : {})
  const back = lessonId && deck?.state === 'ok' && deck.cards[0] ? lessonPath(deck.cards[0].courseId, lessonId) : STUDY_PATH
  if (deck === undefined) {
    return (
      <StudyFrame back={back} title="Cards">
        <Skeleton className="mx-auto h-[min(30rem,70dvh)] w-full max-w-xl rounded-[2rem]" />
      </StudyFrame>
    )
  }
  if (deck.state !== 'ok') {
    return (
      <StudyFrame back={STUDY_PATH} title="Cards">
        <div className="mx-auto w-full max-w-xl">
          <JoinPrompt signedIn={deck.state === 'no_access'} returnTo={cardsPath({ lessonId: lessonId ?? undefined, courseId: courseId ?? undefined })}>
            {deck.state === 'no_access' ? 'These cards come with the course. Join the course to study them.' : 'Sign in to study cards and keep your progress.'}
          </JoinPrompt>
        </div>
      </StudyFrame>
    )
  }
  return <Sitting key={sitting} live={deck} back={back} today={!lessonId && !courseId} onAgain={() => setSitting((n) => n + 1)} />
}

function Sitting({ live, back, today, onAgain }: { live: Ready; back: string; today: boolean; onAgain: () => void }) {
  const [deck] = useState(live)
  const [results, setResults] = useState<Map<string, Mastery> | null>(deck.cards.length === 0 ? new Map() : null)
  const mark = useMutation(studyApi.mark)
  if (results) return <DoneScreen title={deck.title} back={back} results={results} empty={deck.cards.length === 0} next={today ? <NextUp /> : null} left={deck.left} onAgain={onAgain} />
  return (
    <StudyFrame back={back} title={deck.title}>
      <FlipDeck
        cards={deck.cards.map((c) => ({ ...c, tag: skillLabel(c.skill) }))}
        badge={
          <span className="inline-flex shrink-0 items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5" /> Checked by a physio
          </span>
        }
        below={(c) =>
          c.sourceSec === null ? null : (
            <Link href={lessonPath(c.courseId, c.lessonId, c.sourceSec)} className={chip}>
              <Play className="h-3 w-3" /> See it in the lesson, {formatStamp(c.sourceSec)}
            </Link>
          )
        }
        voice={(c) => ({ cardId: c.id })}
        onMark={(c, knew) => mark({ cardId: c.id, knew })}
        onFinish={setResults}
      />
    </StudyFrame>
  )
}

/** Cards on one part of the body, from the 3D page's own facts. */
function AreaSession({ area }: { area: (typeof ANATOMY_AREAS)[number]['regions'][number] }) {
  const state = useQuery(studyApi.anatomy, {})
  const model = areaOfRegion(area.id)
  const live = state?.areas.includes(model) ?? false
  const allowed = live || Boolean(state?.team)
  const back = `${ANATOMY_PATH}?area=${model}`
  const mark = useMutation(studyApi.markStructure)
  const [results, setResults] = useState<Map<string, Mastery> | null>(null)
  const [round, setRound] = useState(0)
  const [cards, setCards] = useState<{ id: string; front: string; back: string; tag: string; mastery: Mastery }[] | null>(null)
  useEffect(() => {
    if (!state || !allowed || cards) return
    const order: Mastery[] = ['learning', 'new', 'familiar', 'mastered']
    setCards(
      STRUCTURES.filter((s) => inRegion(s, area.id) && (s.pack === 'base' || EXTRA_ON))
        .map((s) => ({ id: s.id, ...structureCard(s), tag: s.name, mastery: state.known[s.id] ?? ('new' as const) }))
        .sort((a, b) => order.indexOf(a.mastery) - order.indexOf(b.mastery))
        .slice(0, 15)
    )
  }, [allowed, area.id, cards, state])
  if (state && !allowed) {
    return (
      <StudyFrame back={STUDY_PATH} title={area.label}>
        <p className="mx-auto max-w-sm text-center text-[15px] leading-6 text-rh-ink/60">These cards are on their way. A physio is checking every name first.</p>
      </StudyFrame>
    )
  }
  if (results) return <DoneScreen title={area.label} back={back} results={results} empty={false} next={null} left={0} onAgain={() => { setCards(null); setResults(null); setRound((n) => n + 1) }} again />
  return (
    <StudyFrame back={back} title={area.label}>
      {!cards || !state ? (
        <Skeleton className="mx-auto h-[min(30rem,70dvh)] w-full max-w-xl rounded-[2rem]" />
      ) : (
        <FlipDeck
          key={round}
          cards={cards}
          badge={!live ? <span>Team preview, not checked yet</span> : CHECKED_AREAS.includes(model) ? undefined : <span>A physio is still checking this</span>}
          below={(c) => (
            <Link href={`${ANATOMY_PATH}?show=${c.id}`} className={chip}>
              <Bone className="h-3 w-3" /> See it in 3D
            </Link>
          )}
          voice={state.signedIn ? (c) => ({ structureId: c.id }) : undefined}
          onMark={async (c, knew) => {
            if (state.signedIn) await mark({ structureId: c.id, knew })
            return { mastery: knew ? (c.mastery === 'mastered' ? 'mastered' : 'familiar') : 'learning' }
          }}
          onFinish={setResults}
        />
      )}
    </StudyFrame>
  )
}

export function DoneScreen({ title, back, results, empty, next, left, onAgain, again = false }: { title: string; back: string; results: Map<string, Mastery>; empty: boolean; next: React.ReactNode; left: number; onAgain: () => void; again?: boolean }) {
  return (
    <StudyFrame back={back} title={title}>
      <Done results={results} empty={empty} next={next} left={left} onAgain={onAgain} back={back} again={again} />
    </StudyFrame>
  )
}

export function Done({ results, empty, next, left, onAgain, back, again = false }: { results: Map<string, Mastery>; empty: boolean; next?: React.ReactNode; left: number; onAgain: () => void; back?: string; again?: boolean }) {
  const reduce = useReducedMotion()
  const counts: Record<Mastery, number> = { new: 0, learning: 0, familiar: 0, mastered: 0 }
  for (const m of results.values()) counts[m]++
  const total = results.size
  const knew = total - counts.learning
  useEffect(() => {
    if (!empty) celebrate(counts.learning === 0)
    // Once, when the set is finished
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <motion.div initial={reduce ? false : { opacity: 0, y: 24, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 24 }} className="mx-auto w-full max-w-xl rounded-[2rem] learn-raise bg-white p-7 text-center shadow-lift sm:p-9">
      <motion.span initial={reduce ? false : { scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 320, damping: 14, delay: 0.12 }} className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#00cd0f] text-[rgb(11_19_18)]">
        <Check className="h-7 w-7" />
      </motion.span>
      <h2 className={cn('mt-5 text-[34px] leading-tight tracking-tight text-rh-ink', displayFont)}>{empty ? 'Nothing due right now' : counts.learning === 0 ? 'You knew them all' : `You knew ${knew} of ${total}`}</h2>
      <p className="mx-auto mt-2 max-w-sm text-[15px] leading-6 text-rh-ink/60">
        {empty
          ? 'Cards come back just before you’d forget them. Open a lesson to study new ones.'
          : counts.learning > 0
            ? `${counts.learning} ${counts.learning === 1 ? 'card comes' : 'cards come'} back tomorrow. The rest wait until you’re about to forget them.`
            : 'They come back later, when you’re about to forget them.'}
      </p>
      <MasteryRow counts={counts} className="mt-6 text-left" />
      <div className="mt-7 flex flex-col gap-2.5">
        {next}
        {(left > 0 || again) && (
          <button type="button" onClick={onAgain} className={cn(next ? pillOutline : pillInk, 'h-12')}>
            {left > 0 ? `Next ${Math.min(30, left)} cards` : 'Go again'} <ArrowRight className="h-4 w-4" />
          </button>
        )}
        {back && (
          <Link href={back} className={cn(next || left > 0 || again ? pillOutline : pillInk, 'h-12')}>
            Done
          </Link>
        )}
      </div>
    </motion.div>
  )
}
