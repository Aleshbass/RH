'use client'

/**
 * Learn's landing page: what each study tool does, shown rather than told. One stage plays a short
 * scene for each tool and moves on by itself while it's on screen; tapping a tool stops that and plays
 * the one they chose. Drawn in code, not video, so it costs almost no data.
 */

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useQuery } from 'convex/react'
import { AnimatePresence, motion, useInView, useReducedMotion } from 'framer-motion'
import { Bone, CalendarDays, Camera, Check, FileText, Headphones, Layers, MessageCircle, Mic, Pause, Pencil, PhoneOff, Play, Stethoscope, Upload, X } from '@/components/icons'
import { ANATOMY_AREAS, ANATOMY_CREDIT } from '@/lib/learn/anatomy'
import { cn } from '@/lib/utils'
import { Gama } from '../gama/Gama'
import { displayFont } from '../shared'
import { Board } from '../talk/Board'
import type { BoardItem } from '../talk/useTalk'
import { PASTEL, tick, type Pastel } from './play'
import { simApi } from '../sims/simApi'
import { studyApi } from './studyApi'

type Scene = { id: string; label: string; icon: ComponentType<{ className?: string }>; tone: Pastel; title: string; sub: string; ms: number; Show: ComponentType }

const SHEET = 'rounded-3xl bg-[#fff] p-5 text-[rgb(11_19_18)] shadow-lift'

/** Comes in after `at` seconds. With less motion asked for, it's simply there. */
function In({ at, children, className, from = 'up' }: { at: number; children: ReactNode; className?: string; from?: 'up' | 'left' | 'right' | 'pop' }) {
  const reduce = useReducedMotion()
  const start = { up: { y: 18 }, left: { x: -26 }, right: { x: 26 }, pop: { scale: 0.6 } }[from]
  return (
    <motion.div className={className} initial={reduce ? false : { opacity: 0, ...start }} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 24, delay: at }}>
      {children}
    </motion.div>
  )
}

/** Counts up through the seconds given, for scenes that change as they go. */
function useSteps(at: number[]) {
  const reduce = useReducedMotion()
  const [step, setStep] = useState(0)
  const times = at.join()
  useEffect(() => {
    if (reduce) return
    const timers = times.split(',').map((s, i) => window.setTimeout(() => setStep(i + 1), Number(s) * 1000))
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [reduce, times])
  return reduce ? at.length : step
}

function Typed({ text, at, speed = 26 }: { text: string; at: number; speed?: number }) {
  const reduce = useReducedMotion()
  const [n, setN] = useState(0)
  useEffect(() => {
    if (reduce) return
    let timer = 0
    const wait = window.setTimeout(() => {
      timer = window.setInterval(() => setN((x) => Math.min(text.length, x + 1)), speed)
    }, at * 1000)
    return () => {
      window.clearTimeout(wait)
      window.clearInterval(timer)
    }
  }, [at, reduce, speed, text])
  const shown = reduce ? text.length : n
  // The rest holds its place, so nothing jumps as it's typed
  return (
    <>
      {text.slice(0, shown)}
      <span className="opacity-0">{text.slice(shown)}</span>
    </>
  )
}

/** Where each file waits around the box, and how it's tilted. Percent of the stage. */
const FILES: { icon: ComponentType<{ className?: string }>; name: string; tone: Pastel; x: number; y: number; tilt: number }[] = [
  { icon: FileText, name: 'Lecture.pdf', tone: 'peach', x: 13, y: 17, tilt: -8 },
  { icon: Layers, name: 'Slides', tone: 'lilac', x: 87, y: 15, tilt: 8 },
  { icon: Camera, name: 'Photo of notes', tone: 'sky', x: 14, y: 90, tilt: 6 },
  { icon: Mic, name: 'Class recording', tone: 'butter', x: 86, y: 90, tilt: -6 },
  { icon: Pencil, name: 'Typed notes', tone: 'peach', x: 50, y: 92, tilt: -3 },
]
const MADE: { icon: ComponentType<{ className?: string }>; name: string; tone: Pastel; x: number; y: number; tilt: number }[] = [
  { icon: Layers, name: '16 flashcards', tone: 'sky', x: 20, y: 5, tilt: -6 },
  { icon: Pencil, name: '10 questions', tone: 'butter', x: 80, y: 4, tilt: 6 },
  { icon: Headphones, name: 'A podcast', tone: 'lilac', x: 20, y: 89, tilt: 5 },
  { icon: Mic, name: 'A call with Gama', tone: 'peach', x: 79, y: 90, tilt: -5 },
]

/** Files gather round the box, go in one at a time, and come back out as a study set. */
function UploadScene() {
  const reduce = useReducedMotion()
  const step = useSteps([1.7, 2.05, 2.4, 2.75, 3.1, 3.55, 5.1])
  const eaten = Math.min(step, FILES.length)
  const making = step === 6
  const made = step >= 7
  return (
    <div className="relative h-[24rem] w-full max-w-md">
      {/* Gama looks over the top of the box */}
      <motion.div className="absolute left-1/2 top-[10%] w-36 -translate-x-1/2" animate={reduce ? undefined : { y: made ? -14 : 0 }} transition={{ type: 'spring', stiffness: 300, damping: 14 }}>
        <Gama pose={made ? 'cheer' : making ? 'pressups' : step > 0 ? 'listen' : 'hello'} className="h-40 w-auto" />
      </motion.div>
      <motion.div
        className="absolute left-1/2 top-[38%] z-10 flex h-[9.5rem] w-[15.5rem] -translate-x-1/2 flex-col items-center justify-center rounded-[2rem] bg-[#fff] p-3 text-center text-[rgb(11_19_18)] shadow-lift"
        animate={reduce ? undefined : { scale: step > 0 && step <= 5 ? [1, 1.05, 1] : made ? [1, 1.07, 1] : 1 }}
        transition={{ duration: 0.3 }}
        key={step > 0 && step <= 5 ? 'taking' + step : made ? 'made' : 'box'}
      >
        <span className={cn('absolute inset-2.5 rounded-[1.5rem] border-2 border-dashed transition-colors duration-300', step > 0 ? 'border-[#00cd0f]' : 'border-[rgb(11_19_18)]/15')} />
        {made ? (
          <>
            <motion.span initial={reduce ? false : { scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 380, damping: 15 }} className="flex h-11 w-11 items-center justify-center rounded-full bg-[#00cd0f]">
              <Check className="h-5 w-5" />
            </motion.span>
            <span className={cn('mt-2.5 text-[22px] leading-6 tracking-tight', displayFont)}>Ankle sprains</span>
            <span className="mt-0.5 text-sm opacity-60">Ready to study</span>
          </>
        ) : making ? (
          <>
            <span className={cn('text-[20px] leading-6 tracking-tight', displayFont)}>Making your set</span>
            <span className="mt-4 block h-2.5 w-40 overflow-hidden rounded-full bg-[rgb(11_19_18)]/10">
              <motion.span className="block h-full rounded-full bg-[#00cd0f]" initial={{ width: '6%' }} animate={{ width: '100%' }} transition={{ duration: 1.4, ease: [0.4, 0, 0.3, 1] }} />
            </span>
          </>
        ) : (
          <>
            <Upload className="h-7 w-7" />
            <span className={cn('mt-2.5 text-[22px] leading-6 tracking-tight', displayFont)}>{eaten ? `${eaten} added` : 'Drop it here'}</span>
            <span className="mt-0.5 text-sm opacity-60">Whatever your lecturer gave you</span>
          </>
        )}
      </motion.div>
      {!reduce &&
        FILES.map((f, i) => (
          <motion.div
            key={f.name}
            className={cn('absolute z-20 -ml-12 -mt-11 flex h-[5.5rem] w-24 flex-col justify-between rounded-2xl p-3 shadow-lift ring-2 ring-[#fff]', PASTEL[f.tone])}
            initial={{ left: `${f.x}%`, top: `${f.y + 14}%`, opacity: 0, scale: 0.5, rotate: 0 }}
            animate={eaten > i ? { left: '50%', top: '57%', opacity: [1, 1, 0], scale: [1, 0.55, 0.15], rotate: f.tilt * 5 } : { left: `${f.x}%`, top: `${f.y}%`, opacity: 1, scale: 1, rotate: f.tilt }}
            transition={eaten > i ? { duration: 0.42, ease: [0.5, 0, 0.75, 0.4] } : { type: 'spring', stiffness: 220, damping: 17, delay: 0.15 + i * 0.12 }}
          >
            <f.icon className="h-5 w-5" />
            <span className="text-[13px] font-semibold leading-4">{f.name}</span>
          </motion.div>
        ))}
      {made &&
        MADE.map((m, i) => (
          <motion.div
            key={m.name}
            className={cn('absolute z-20 flex items-center gap-2 whitespace-nowrap rounded-full py-2 pl-2.5 pr-4 text-[15px] font-semibold shadow-lift ring-2 ring-[#fff]', PASTEL[m.tone])}
            style={{ x: '-50%', y: '-50%' }}
            initial={reduce ? false : { left: '50%', top: '57%', scale: 0.2, opacity: 0, rotate: 0 }}
            animate={{ left: `${m.x}%`, top: `${m.y}%`, scale: 1, opacity: 1, rotate: m.tilt }}
            transition={{ type: 'spring', stiffness: 260, damping: 16, delay: reduce ? 0 : 0.12 + i * 0.09 }}
          >
            <m.icon className="h-4 w-4" /> {m.name}
          </motion.div>
        ))}
    </div>
  )
}

const CALL: BoardItem[] = [{ id: 1, kind: 'notes', heading: 'Ankle sprains', points: ['ATFL goes first', 'Foot down and rolled in', 'Check the bones first'] }]

/** A call with Gama: the real board writing as Gama talks, and a question asked out loud. */
function TalkScene() {
  const reduce = useReducedMotion()
  const step = useSteps([3.6, 5.4])
  return (
    <div className="relative w-full max-w-md">
      <div className="rounded-[2rem] bg-white p-2 shadow-lift">
        <Board items={CALL} onPick={() => undefined} className="h-[11.5rem]" />
        <div className="flex items-center gap-3 rounded-[1.5rem] learn-fixed-dark bg-[rgb(11_19_18)] py-2 pl-4 pr-2 text-[#fff]">
          <span className="flex h-6 items-center gap-1" aria-hidden>
            {[0.5, 0.9, 0.6, 1, 0.45].map((h, i) => (
              <motion.span key={i} className="w-1 rounded-full bg-[#00cd0f]" style={{ height: '100%' }} initial={{ scaleY: 0.3 }} animate={reduce ? { scaleY: h } : { scaleY: [0.25, h, 0.25] }} transition={reduce ? undefined : { duration: 0.7 + i * 0.09, repeat: Infinity, delay: i * 0.07 }} />
            ))}
          </span>
          <span className="flex-1 text-[15px] font-semibold">{step === 1 ? 'Listening to you' : 'Gama is talking'}</span>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#fff]/10">
            <Mic className="h-4 w-4" />
          </span>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-red-600">
            <PhoneOff className="h-4 w-4" />
          </span>
        </div>
      </div>
      <div className="mt-2 flex items-end gap-2">
        <Gama pose={step === 1 ? 'listen' : 'talk'} className="-mb-6 h-36 w-auto shrink-0" />
        <div className="min-h-[7.5rem] flex-1 space-y-2">
          {step >= 1 && (
            <In at={0} from="right" className="learn-fixed-dark ml-6 rounded-3xl rounded-br-lg bg-[rgb(11_19_18)] px-4 py-3 text-[15px] leading-5 text-[#fff]">
              Wait, why that one first?
            </In>
          )}
          {step >= 2 && (
            <In at={0} from="left" className={cn(SHEET, 'rounded-bl-lg px-4 py-3 text-[15px] leading-5')}>
              It’s the weakest of the three.
            </In>
          )}
        </div>
      </div>
    </div>
  )
}

function CardsScene() {
  const step = useSteps([1.6, 3.9])
  return (
    <div className="relative h-72 w-full max-w-xs" style={{ perspective: 1400 }}>
      <div className={cn('absolute inset-0 rotate-3 rounded-[2rem]', PASTEL.sky)} />
      <div className="absolute inset-0 flex flex-col justify-between rounded-[2rem] bg-[#fff] p-6 text-[rgb(11_19_18)] shadow-lift">
        <span className="text-sm font-semibold opacity-50">Next card</span>
        <span className={cn('text-[24px] leading-8 tracking-tight', displayFont)}>When can someone start hopping after a sprain?</span>
        <span />
      </div>
      <motion.div className="absolute inset-0 [transform-style:preserve-3d]" initial={false} animate={{ rotateY: step > 0 ? 180 : 0, x: step > 1 ? 420 : 0, rotate: step > 1 ? 16 : 0, opacity: step > 1 ? 0 : 1 }} transition={{ type: 'spring', stiffness: 120, damping: 20 }}>
        <div className="absolute inset-0 flex flex-col justify-between rounded-[2rem] bg-[#fff] p-6 text-[rgb(11_19_18)] shadow-lift [backface-visibility:hidden]">
          <span className="text-sm font-semibold opacity-50">Question</span>
          <span className={cn('text-[24px] leading-8 tracking-tight', displayFont)}>Which ligament usually goes first when the ankle rolls in?</span>
          <span />
        </div>
        <div className={cn('absolute inset-0 flex flex-col justify-between rounded-[2rem] p-6 shadow-lift [backface-visibility:hidden] [transform:rotateY(180deg)]', PASTEL.mint)}>
          <span className="text-sm font-semibold opacity-50">Answer</span>
          <span className={cn('text-[24px] leading-8 tracking-tight', displayFont)}>The ATFL, at the front of the outer ankle.</span>
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Check className="h-4 w-4" /> Knew it
          </span>
        </div>
      </motion.div>
    </div>
  )
}

function TestScene() {
  const step = useSteps([3.4])
  const points = [
    { text: 'Limits stiffness and swelling', got: true },
    { text: 'Back to sport and work sooner', got: true },
    { text: 'Rest alone weakens the calf', got: false },
  ]
  return (
    <div className="w-full max-w-sm space-y-3">
      <div className={SHEET}>
        <p className="text-sm leading-5 opacity-60">Why start moving early after a simple sprain?</p>
        <p className="mt-3 text-base leading-6">
          <Typed at={0.5} text="It stops the ankle getting stiff and gets them back to sport sooner." speed={38} />
        </p>
      </div>
      <motion.div initial={false} animate={{ opacity: step ? 1 : 0, y: step ? 0 : 20 }} className={cn('rounded-3xl p-5 ring-2 ring-[#fff]', PASTEL.butter)}>
        <p className={cn('text-[28px] leading-8 tracking-tight', displayFont)}>2 of 3 marks</p>
        <ul className="mt-3 space-y-2">
          {points.map((p, i) => (
            <motion.li key={p.text} initial={false} animate={{ opacity: step ? 1 : 0, x: step ? 0 : -12 }} transition={{ delay: step ? 0.25 + i * 0.2 : 0 }} className={cn('flex items-center gap-2.5 text-[15px] leading-5', !p.got && 'font-semibold')}>
              {p.got ? <Check className="h-4 w-4 shrink-0" /> : <X className="h-4 w-4 shrink-0 opacity-50" />} {p.text}
            </motion.li>
          ))}
        </ul>
      </motion.div>
    </div>
  )
}

function PodcastScene() {
  const reduce = useReducedMotion()
  return (
    <div className="w-full max-w-sm space-y-3">
      <div className="rounded-3xl learn-fixed-dark bg-[rgb(11_19_18)] p-5 text-[#fff] shadow-lift">
        <div className="flex items-center justify-between text-sm">
          <span className="font-semibold">Ankle sprains, explained</span>
          <span className="tabular-nums opacity-60">3 min</span>
        </div>
        <div className="mt-5 flex h-12 items-center gap-1" aria-hidden>
          {Array.from({ length: 32 }, (_, i) => (
            <motion.span key={i} className="w-full flex-1 origin-center rounded-full bg-rh-lime" style={{ height: '100%' }} initial={{ scaleY: 0.25 }} animate={reduce ? { scaleY: 0.2 + Math.abs(Math.sin(i * 1.7)) * 0.7 } : { scaleY: [0.2, 0.3 + Math.abs(Math.sin(i * 1.7)) * 0.7, 0.2] }} transition={reduce ? undefined : { duration: 0.9 + (i % 5) * 0.13, repeat: Infinity, delay: (i % 7) * 0.08 }} />
          ))}
        </div>
      </div>
      <In at={0.9} from="left" className={cn(SHEET, 'mr-8 py-4 text-[15px] leading-6')}>
        <b>Tobi:</b> Press the bone behind the outer ankle. Tender there? Send for an X-ray.
      </In>
      <In at={2.6} from="right" className={cn('ml-8 rounded-3xl px-5 py-4 text-[15px] leading-6 ring-2 ring-[#fff]', PASTEL.lilac)}>
        <b>You:</b> What if only the front is sore?
      </In>
      <In at={4} from="left" className={cn(SHEET, 'mr-8 py-4 text-[15px] leading-6')}>
        <b>Tobi:</b> Good question. Soft tissue alone doesn’t count.
      </In>
    </div>
  )
}

function TutorScene() {
  const step = useSteps([1.5, 2.8])
  return (
    <div className="w-full max-w-sm space-y-3">
      <In at={0.3} from="right" className="ml-10 rounded-3xl learn-fixed-dark bg-[rgb(11_19_18)] px-5 py-4 text-base leading-6 text-[#fff]">
        Why does the ATFL go first and not the CFL?
      </In>
      {step === 1 && (
        <div className={cn(SHEET, 'flex w-fit gap-1.5')}>
          {[0, 1, 2].map((i) => (
            <motion.span key={i} className="h-2 w-2 rounded-full bg-[rgb(11_19_18)]" animate={{ opacity: [0.2, 1, 0.2] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />
          ))}
        </div>
      )}
      {step > 1 && (
        <In at={0} from="left" className={cn(SHEET, 'mr-6 text-base leading-7')}>
          It’s the weakest of the three, and it’s tight when the foot points down. That’s how most people land.
        </In>
      )}
    </div>
  )
}

function BodyScene() {
  const step = useSteps([0.7, 1.5, 2.3, 3.1, 3.9, 4.8])
  const order = ['head', 'shoulder', 'spine', 'arm', 'leg'] as const
  const lit = order[step - 1] ?? null
  return (
    <div className="flex w-full max-w-md items-center justify-center gap-5">
      <div className="relative aspect-[2/5] h-[23rem] shrink-0">
        <Image src="/learn/body/all.webp" alt="" fill sizes="160px" className="object-contain" />
        {order.map((id) => (
          <Image key={id} src={`/learn/body/${id}.webp`} alt="" fill sizes="160px" className={cn('object-contain transition-opacity duration-300', lit === id ? 'opacity-100' : 'opacity-0')} />
        ))}
      </div>
      <ul className="space-y-2.5">
        {order.map((id) => (
          <li key={id} className={cn('text-[17px] leading-6 transition-opacity duration-300', displayFont, lit === id ? 'opacity-100' : 'opacity-45')}>
            {ANATOMY_AREAS.find((a) => a.id === id)!.label}
          </li>
        ))}
        <li className="pt-2 text-[11px] leading-4 opacity-55">
          <a href={ANATOMY_CREDIT.base.source} target="_blank" rel="noreferrer" className="underline">
            BodyParts3D
          </a>
          , © DBCLS,{' '}
          <a href={ANATOMY_CREDIT.base.licence} target="_blank" rel="noreferrer" className="underline">
            CC BY 4.0
          </a>
          , changed
        </li>
      </ul>
    </div>
  )
}

function SimScene() {
  const step = useSteps([4.6])
  return (
    <div className="w-full max-w-sm">
      <div className="relative aspect-[16/10] overflow-hidden rounded-3xl ring-2 ring-[#fff]">
        <Image src="/sims/ankle-sprain-after-football/v1/scene/couch-2d.webp" alt="" fill sizes="384px" className="object-cover" />
      </div>
      <div className="relative -mt-8 space-y-2.5 px-3">
        <In at={0.5} from="right" className="ml-8 rounded-3xl rounded-br-lg learn-fixed-dark bg-[rgb(11_19_18)] px-5 py-3.5 text-[15px] leading-6 text-[#fff]">
          Could you put weight on it straight after?
        </In>
        <In at={2.2} from="left" className={cn(SHEET, 'mr-6 rounded-bl-lg py-3.5 text-[15px] leading-6')}>
          <b>Tunde:</b> No, my teammates carried me off. This morning I can take a few steps.
        </In>
        <motion.div initial={false} animate={{ opacity: step ? 1 : 0, y: step ? 0 : 16 }} className={cn('flex items-center gap-2.5 rounded-3xl px-5 py-3.5 text-[15px] font-semibold leading-5 ring-2 ring-[#fff]', PASTEL.mint)}>
          <Check className="h-4 w-4 shrink-0" /> Next: check for a fracture
        </motion.div>
      </div>
    </div>
  )
}

function PlanScene() {
  const step = useSteps([1.4, 2.3, 3.2])
  const tasks = ['18 cards', '7 questions you missed', 'Timed mock exam']
  return (
    <div className={cn(SHEET, 'w-full max-w-sm p-6')}>
      <p className={cn('text-[30px] leading-9 tracking-tight', displayFont)}>14 days to MSK finals</p>
      <p className="mt-1 text-[15px] opacity-60">Today, 30 minutes</p>
      <ul className="mt-5 space-y-2.5">
        {tasks.map((t, i) => (
          <li key={t} className={cn('flex items-center gap-3 rounded-2xl p-3.5 text-base font-semibold transition-colors duration-300', step > i ? PASTEL.mint : 'bg-[rgb(11_19_18)]/[0.05]')}>
            <span className={cn('flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-300', step > i ? 'bg-[#00cd0f]' : 'bg-[#fff]')}>{step > i && <Check className="h-3.5 w-3.5" />}</span>
            {t}
          </li>
        ))}
      </ul>
    </div>
  )
}

const SCENES: Scene[] = [
  { id: 'upload', label: 'Upload', icon: Upload, tone: 'mint', title: 'Drop in your lecture', sub: 'Slides, a photo of your notes, or a recording of the class.', ms: 8200, Show: UploadScene },
  { id: 'talk', label: 'Talk to Gama', icon: Mic, tone: 'lilac', title: 'A tutor you can talk to', sub: 'Gama explains your notes out loud and writes on the board. Interrupt any time.', ms: 8500, Show: TalkScene },
  { id: 'body', label: '3D body', icon: Bone, tone: 'sky', title: 'Turn the body, peel it back', sub: 'Then find each part, and work out what’s wrong with a patient.', ms: 6500, Show: BodyScene },
  { id: 'sim', label: 'Simulation', icon: Stethoscope, tone: 'butter', title: 'Meet your first patient', sub: 'Talk to them, examine them and choose their exercises. It’s safe to make mistakes here.', ms: 7500, Show: SimScene },
  { id: 'cards', label: 'Flashcards', icon: Layers, tone: 'sky', title: 'Flip, swipe, remember', sub: 'The ones you miss come back sooner.', ms: 6000, Show: CardsScene },
  { id: 'test', label: 'Written test', icon: Pencil, tone: 'peach', title: 'Write it, get it marked', sub: 'See which points you made and which you left out.', ms: 7000, Show: TestScene },
  { id: 'podcast', label: 'Podcast', icon: Headphones, tone: 'butter', title: 'Your notes as a podcast', sub: 'Put your hand up and ask the hosts.', ms: 7500, Show: PodcastScene },
  { id: 'tutor', label: 'Tutor', icon: MessageCircle, tone: 'lilac', title: 'Stuck? Just ask', sub: 'Ask anything about your own notes.', ms: 6000, Show: TutorScene },
  { id: 'plan', label: 'Exam plan', icon: CalendarDays, tone: 'mint', title: 'Give us your exam date', sub: 'Get one short list a day, up to the exam.', ms: 6000, Show: PlanScene },
]

export function StudyShow() {
  const reduce = useReducedMotion()
  // Nothing is promised as ready before students can open it
  const body = useQuery(studyApi.anatomy, {})
  const sims = useQuery(simApi.list, {})
  const soon: Record<string, boolean> = { body: body !== undefined && body.open !== 'live', sim: sims !== undefined && !sims.cases.some((c) => c.live) }
  const scenes = SCENES
  const [id, setId] = useState('upload')
  const [auto, setAuto] = useState(true)
  // Tapping the one that's on plays it again
  const [run, setRun] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const seen = useInView(box, { amount: 0.4 })
  const at = Math.max(0, scenes.findIndex((s) => s.id === id))
  const scene = scenes[at]
  const playing = auto && seen && !reduce
  const next = scenes[(at + 1) % scenes.length].id
  useEffect(() => {
    if (!playing) return
    const t = window.setTimeout(() => setId(next), scene.ms)
    return () => window.clearTimeout(t)
  }, [playing, next, scene.ms])
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-pressed=true]')
    if (row.current && on) row.current.scrollTo({ left: on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2, behavior: reduce ? 'auto' : 'smooth' })
  }, [id, reduce])
  const { Show } = scene
  return (
    <div ref={box}>
      <div className="flex items-center gap-2">
        <div ref={row} role="group" aria-label="See how it works" className="relative -ml-4 flex min-w-0 flex-1 gap-2 overflow-x-auto pl-4 [scrollbar-width:none] sm:ml-0 sm:pl-0">
          {scenes.map(({ id: key, label, icon: Icon, tone }) => {
            const on = key === scene.id
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  tick()
                  setAuto(false)
                  setId(key)
                  setRun((n) => n + 1)
                }}
                className={cn('flex h-12 shrink-0 items-center gap-2 rounded-full pl-1.5 pr-4 text-sm font-semibold transition-colors', on ? 'learn-fixed-dark bg-[rgb(11_19_18)] text-white' : 'text-rh-ink/65 hover:text-rh-ink')}
              >
                <span className={cn('flex h-9 w-9 items-center justify-center rounded-full', PASTEL[tone])}>
                  <Icon className="h-4 w-4" />
                </span>
                {label}
              </button>
            )
          })}
        </div>
        {!reduce && (
          <button type="button" onClick={() => setAuto((a) => !a)} aria-label={auto ? 'Stop the demo' : 'Play the demo'} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rh-ink/[0.06] text-rh-ink">
            {auto ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
        )}
      </div>
      <div className={cn('mt-4 grid overflow-hidden rounded-[2.25rem] transition-colors duration-500 lg:grid-cols-[0.8fr_1.2fr]', PASTEL[scene.tone])}>
        <div className="min-h-[10.5rem] p-6 pb-0 sm:p-10 sm:pb-0 lg:self-center lg:pb-10">
          {soon[scene.id] && <p className="mb-3 w-fit rounded-full bg-[#fff] px-3 py-1 text-sm font-semibold">Coming soon</p>}
          <h3 className={cn('text-balance text-[32px] leading-[1.1] tracking-tight sm:text-[44px]', displayFont)}>{scene.title}</h3>
          <p className="mt-2 max-w-sm text-base leading-6 opacity-70">{scene.sub}</p>
        </div>
        {/* A picture of the tool, not the tool: screen readers get the words beside it */}
        <div className="flex h-[27rem] items-center justify-center overflow-hidden p-6 sm:h-[30rem]" aria-hidden={scene.id !== 'body'}>
          <AnimatePresence mode="wait">
            <motion.div key={`${scene.id}${run}`} className="flex w-full justify-center" initial={reduce ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: -16 }} transition={{ duration: 0.22 }}>
              {/* Starts when it's scrolled to, so nobody meets it half over */}
              {(seen || reduce) && <Show />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}
