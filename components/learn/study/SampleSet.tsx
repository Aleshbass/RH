'use client'

/**
 * /study for visitors: a small study set they can use before joining. Everything is in this file, so
 * it costs no AI and saves nothing. The clinical facts are the ones the landing demo already shows.
 */

import { useState, type ComponentType } from 'react'
import Link from 'next/link'
import { useReducedMotion } from 'framer-motion'
import { ArrowRight, CalendarDays, FileText, Headphones, HelpCircle, Layers, MessageCircle, Pencil, RotateCcw } from '@/components/icons'
import { cn } from '@/lib/utils'
import { learnSignInHref, START_PATH } from '../platform/learnApi'
import { displayFont, pillInk, pillLime, pillOutline } from '../shared'
import { SeeInBody } from '../anatomy/BodyPeek'
import { FlipDeck, type PlayCard } from './FlipDeck'
import { celebrate, PASTEL, tick, type Pastel } from './play'
import { QuizRun } from './QuizRun'
import { StudyRing } from './ScoreRing'
import { newSetPath } from './studyApi'

const CARDS: PlayCard[] = [
  { id: 'a', front: 'Which ligament usually goes first when the ankle rolls in?', back: 'The anterior talofibular ligament (ATFL), at the front of the outer ankle.', mastery: 'new' },
  {
    id: 'b',
    scenario: 'A footballer rolled his ankle an hour ago. His outer ankle hurts. He couldn’t take four steps then, and he can’t now.',
    front: 'What do you do first?',
    back: 'Send him for an ankle X-ray. Pain there and not managing four steps, then and now, meets the Ottawa ankle rule.',
    mastery: 'new',
  },
  { id: 'c', front: 'Why wait 4 to 5 days before relying on the anterior drawer test?', back: 'Early swelling, pain and guarding hide the movement. The test tells you more once they settle.', mastery: 'new' },
  { id: 'd', front: 'Why start moving early after a simple sprain?', back: 'It limits stiffness and swelling, and gets people back to work and sport sooner.', mastery: 'new' },
]

const QUIZ = [
  {
    id: 'q1',
    prompt: 'A netball player twisted her foot and the outer side of it hurts. She couldn’t take four steps then, and she can’t now. The base of her fifth metatarsal is tender. What next?',
    options: ['Start balance work', 'Ice it and review in a week', 'Send her for a foot X-ray', 'Tape it and let her play'],
    answer: 2,
    why: 'With pain in the middle of the foot, either sign is enough for an X-ray under the Ottawa rules.',
  },
  {
    id: 'q2',
    prompt: 'Which test checks the ATFL?',
    options: ['Squeeze test', 'Anterior drawer test', 'Thompson test', 'Straight leg raise'],
    answer: 1,
    why: 'The anterior drawer pulls the talus forward, which the ATFL should stop.',
  },
  {
    id: 'q3',
    prompt: 'It’s day two of a simple ankle sprain and a fracture has been ruled out. What helps most?',
    options: ['Walking and moving as pain allows', 'Two weeks of complete rest', 'Crutches until nothing hurts', 'Sprinting to test it'],
    answer: 0,
    why: 'Moving early limits stiffness and gets people back sooner than resting alone.',
  },
]
/** The parts of the ankle these cards are about, for the 3D body */
const SHOWN = 'ATFL, calcaneofibular ligament, fifth metatarsal, talus, fibula'
const ITEMS = QUIZ.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options.map((text, at) => ({ at, text })) }))

const MORE: { icon: ComponentType<{ className?: string }>; tone: Pastel; title: string; text: string }[] = [
  { icon: Headphones, tone: 'butter', title: 'A podcast', text: 'Two hosts talk it through. Put your hand up and ask.' },
  { icon: MessageCircle, tone: 'lilac', title: 'Calls with Gama', text: 'Talk your notes through with a tutor who answers out loud.' },
  { icon: Pencil, tone: 'peach', title: 'Written tests', text: 'See which points you made and which you left out.' },
  { icon: CalendarDays, tone: 'mint', title: 'An exam plan', text: 'One short list a day, up to your exam.' },
]

type Tab = 'cards' | 'quiz'

/** `member`: someone signed in, so it asks for their notes and not for an account. */
export function SampleSet({ member = false }: { member?: boolean }) {
  const reduce = useReducedMotion()
  const [tab, setTab] = useState<Tab>('cards')
  // Starting again is a fresh deck or quiz
  const [round, setRound] = useState(0)
  const [knew, setKnew] = useState<number | null>(null)
  const again = () => {
    setKnew(null)
    setRound((n) => n + 1)
  }
  const show = (next: Tab) => {
    tick()
    setTab(next)
    again()
  }
  const join = (
    <Link href={member ? newSetPath('upload') : START_PATH} className={cn(pillLime, 'h-14 w-full text-base')}>
      Make one from my notes <ArrowRight className="h-4 w-4" />
    </Link>
  )
  return (
    <>
      <h1 className={cn('text-[40px] leading-[1.05] tracking-tight text-rh-ink sm:text-[56px]', displayFont)}>Try a study set</h1>
      <p className="mt-3 max-w-lg text-base leading-7 text-rh-ink/65">This one comes from a lecture on ankle sprains. {member ? 'Yours work the same way.' : 'Join free and make one from your own notes.'}</p>

      <section aria-label="Example study set" className="mt-7">
        <div className="flex items-center gap-2">
          {(
            [
              { id: 'cards', label: 'Flashcards', icon: Layers, tone: 'sky' },
              { id: 'quiz', label: 'Quiz', icon: HelpCircle, tone: 'butter' },
            ] as const
          ).map(({ id, label, icon: Icon, tone }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => show(id)}
              className={cn('flex h-12 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-semibold transition-colors', tab === id ? 'learn-fixed-dark bg-[rgb(11_19_18)] text-white' : 'text-rh-ink/65 hover:text-rh-ink')}
            >
              <span className={cn('flex h-9 w-9 items-center justify-center rounded-full', PASTEL[tone])}>
                <Icon className="h-4 w-4" />
              </span>
              {label}
            </button>
          ))}
          <span className="ml-auto hidden items-center gap-2 text-sm text-rh-ink/55 sm:flex">
            <FileText className="h-4 w-4" /> Example
          </span>
        </div>

        <div className="mt-5">
          {tab === 'quiz' ? (
            <QuizRun
              key={`quiz${round}`}
              items={ITEMS}
              onAnswer={async (id) => {
                const q = QUIZ.find((x) => x.id === id)!
                return { answer: q.answer, why: q.why }
              }}
              after={join}
              onAgain={again}
            />
          ) : knew === null ? (
            <div className="h-[31rem]">
              <FlipDeck
                key={`cards${round}`}
                cards={CARDS}
                keys={false}
                onMark={async (_, right) => ({ mastery: right ? 'familiar' : 'learning' })}
                onFinish={(results) => {
                  const n = [...results.values()].filter((m) => m === 'familiar').length
                  setKnew(n)
                  if (n === CARDS.length && !reduce) celebrate()
                }}
              />
            </div>
          ) : (
            <div className="mx-auto max-w-xl text-center">
              <StudyRing pct={Math.round((knew / CARDS.length) * 100)} className="mx-auto" />
              <h2 className={cn('mt-5 text-[30px] leading-tight tracking-tight text-rh-ink', displayFont)}>
                You knew {knew} of {CARDS.length}
              </h2>
              <p className="mx-auto mt-2 max-w-sm text-[15px] leading-6 text-rh-ink/60">In your own sets, the ones you miss come back sooner.</p>
              <div className="mt-6 grid gap-2.5">
                {join}
                <button type="button" onClick={() => show('quiz')} className={cn(pillOutline, 'h-12')}>
                  Try the quiz
                </button>
                <button type="button" onClick={again} className="flex h-11 items-center justify-center gap-2 text-sm font-semibold text-rh-ink/65">
                  <RotateCcw className="h-4 w-4" /> Go again
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <SeeInBody text={SHOWN} className="mt-10" />

      <h2 className={cn('mt-14 text-[26px] leading-tight tracking-tight text-rh-ink sm:text-[32px]', displayFont)}>Your own notes also give you</h2>
      <ul className="mt-5 grid grid-cols-2 gap-3">
        {MORE.map(({ icon: Icon, tone, title, text }) => (
          <li key={title} className={cn('rounded-[1.75rem] p-5', PASTEL[tone])}>
            <Icon className="h-5 w-5" />
            <p className={cn('mt-6 text-xl leading-6 tracking-tight', displayFont)}>{title}</p>
            <p className="mt-1.5 text-sm leading-5 opacity-70">{text}</p>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-2.5">
        <Link href={member ? newSetPath('upload') : START_PATH} className={cn(pillInk, 'h-12 px-6')}>
          {member ? 'Add my first lecture' : 'Start studying free'} <ArrowRight className="h-4 w-4" />
        </Link>
        {!member && (
          <Link href={learnSignInHref()} className={cn(pillOutline, 'h-12 px-6')}>
            Sign in
          </Link>
        )}
      </div>
    </>
  )
}
