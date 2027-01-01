'use client'

/** "Talk to Gama" in a study set: what it is, the call itself over the whole screen, and how it ended. */

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from 'convex/react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Keyboard, Mic, MicOff, PhoneOff, Send } from '@/components/icons'
import { captionLine, clock, talkMinutes, TALK } from '@/lib/learn/talk'
import { cn } from '@/lib/utils'
import { NewTag } from '@/components/common/NewTag'
import { BodyPeek, useOpenAreas } from '../anatomy/BodyPeek'
import { Gama, type GamaPose } from '../gama/Gama'
import { plansApi } from '../plans/plansApi'
import { displayFont, pillInk, pillLime } from '../shared'
import { PASTEL, type Pastel } from '../study/play'
import type { StudySet } from '../study/studyApi'
import { Board } from './Board'
import { useTalk, type Turn } from './useTalk'

/** When calls went live (the "New" tag shows for 72 hours) */
const TALK_SINCE = '2027-01-02T09:00:00Z'
const INK = 'text-[rgb(11_19_18)]'
const LOOK: Record<Turn, { pose: GamaPose; tone: Pastel; say: string }> = {
  talking: { pose: 'talk', tone: 'mint', say: '' },
  hearing: { pose: 'listen', tone: 'sky', say: 'Listening' },
  thinking: { pose: 'think', tone: 'butter', say: 'Thinking' },
  waiting: { pose: 'hello', tone: 'mint', say: 'Your turn. Just talk.' },
}

/** Five bars that move with their voice, so they can see they're heard. */
function MicLevel({ mic, on }: { mic: () => MediaStream | null; on: boolean }) {
  const bars = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const stream = on ? mic() : null
    if (!stream || typeof AudioContext === 'undefined') return
    let frame = 0
    let context: AudioContext | null = null
    try {
      context = new AudioContext()
      const ear = context.createAnalyser()
      ear.fftSize = 512
      context.createMediaStreamSource(stream).connect(ear)
      const data = new Uint8Array(ear.fftSize)
      const draw = () => {
        ear.getByteTimeDomainData(data)
        let peak = 0
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128))
        const level = Math.min(1, peak / 50)
        ;[...(bars.current?.children ?? [])].forEach((b, i) => ((b as HTMLElement).style.transform = `scaleY(${0.2 + level * [0.5, 0.8, 1, 0.8, 0.5][i]})`))
        frame = requestAnimationFrame(draw)
      }
      draw()
    } catch {
      // No level bars: the call still works
    }
    return () => {
      cancelAnimationFrame(frame)
      void context?.close().catch(() => undefined)
    }
  }, [mic, on])
  return (
    <span ref={bars} aria-hidden className="flex h-5 items-center gap-[3px]">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="h-5 w-[3px] rounded-full bg-current transition-transform duration-75" style={{ transform: 'scaleY(0.2)' }} />
      ))}
    </span>
  )
}

function Caption({ words, at }: { words: string[]; at: number }) {
  const line = captionLine(words, at)
  return (
    <p aria-hidden className="text-[20px] font-semibold leading-8 sm:text-[26px] sm:leading-10">
      {line.words.map((w, i) => (
        <span key={`${i}${w}`}>
          <span className={cn('rounded-lg px-1', i === line.on ? 'bg-[rgb(11_19_18)] text-[#fff]' : i > line.on && 'opacity-45')}>{w}</span>{' '}
        </span>
      ))}
    </p>
  )
}

export function TalkToGama({ set, onCards }: { set: StudySet; onCards: () => void }) {
  const talk = useTalk(set.id)
  const plans = useQuery(plansApi.state, {})
  const areas = useOpenAreas()
  const reduce = useReducedMotion()
  const [typing, setTyping] = useState(false)
  const [words, setWords] = useState('')
  const on = talk.phase === 'connecting' || talk.phase === 'live'

  // The screen stays on, and the page behind stays still
  useEffect(() => {
    if (!on) return
    let lock: { release: () => Promise<void> } | null = null
    void (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      ?.request('screen')
      .then((l) => (lock = l))
      .catch(() => undefined)
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = was
      void lock?.release().catch(() => undefined)
    }
  }, [on])

  if (!on) {
    const ended = talk.phase === 'ended'
    const mine = plans?.signedIn ? plans : null
    const left = !mine ? 0 : mine.team ? Infinity : mine.passes.length ? mine.passes.reduce((n, p) => n + p.left, 0) : mine.free.left
    const minutes = mine ? talkMinutes(left, mine.team || mine.passes.length > 0) : 0
    const spoke = Math.max(1, Math.round(talk.lasted / 60_000))
    return (
      <div className="mx-auto flex w-full max-w-md flex-col items-center pb-4 text-center">
        <div className={cn('flex h-56 w-full items-end justify-center rounded-[2rem] pt-4 sm:h-64', PASTEL[ended ? 'butter' : 'mint'])}>
          <Gama pose={talk.problem && !ended ? 'oops' : ended ? 'cheer' : 'hello'} className="h-full w-auto" />
        </div>
        <h2 className={cn('mt-5 text-[32px] leading-[1.1] tracking-tight text-rh-ink', displayFont)}>{ended ? `You talked for ${spoke} ${spoke === 1 ? 'minute' : 'minutes'}` : 'Talk it through with Gama'}</h2>
        {!ended && <NewTag since={TALK_SINCE} className="mt-2" />}
        {talk.problem ? (
          <p role="alert" className="mt-2 text-[16px] leading-6 text-rh-ink/70">{talk.problem}</p>
        ) : (
          <p className="mt-2 text-[16px] leading-6 text-rh-ink/65">{ended ? 'Go over the cards now, while it’s fresh.' : `Ask out loud. Gama answers, writes on the board${areas.length ? ' and turns the 3D body' : ''}.`}</p>
        )}
        {ended && (
          <button type="button" onClick={onCards} className={cn(pillLime, 'mt-5 h-14 w-full text-base')}>
            Go over my cards
          </button>
        )}
        <button type="button" onClick={() => void talk.begin()} className={cn(ended ? pillInk : pillLime, ended ? 'mt-2.5' : 'mt-5', 'h-14 w-full text-base')}>
          <Mic className="h-4 w-4" /> {ended ? 'Talk again' : 'Start talking'}
        </button>
        <p className="mt-3 text-sm leading-5 text-rh-ink/55">
          {minutes ? `This call can last up to ${minutes} minutes. ` : ''}We don’t record it. Gama can be wrong, and never advises on a real patient.
        </p>
      </div>
    )
  }

  const look = LOOK[talk.turn]
  const live = talk.phase === 'live'
  const last = live && talk.left < TALK.warnMs
  const say = !live ? 'Gama is picking up' : talk.quiet ? 'Still there? Gama hangs up soon.' : look.say
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Call with Gama" className="fixed inset-0 z-[80] flex flex-col bg-learn-page p-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] lg:flex-row lg:gap-2.5">
      <div className="relative flex min-h-0 flex-1 flex-col gap-2.5">
        <AnimatePresence initial={false}>
          {talk.body && (
            <motion.div key="body" initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: '46%', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 180, damping: 26 }} className="shrink-0 overflow-hidden">
              <BodyPeek id={talk.body} areas={areas} onClose={talk.closeBody} className="h-full" />
            </motion.div>
          )}
        </AnimatePresence>
        <Board items={talk.board} onPick={talk.choose} className="min-h-0 flex-1" />
      </div>

      <div className={cn('mt-2.5 flex shrink-0 flex-col overflow-hidden rounded-[1.75rem] transition-colors duration-500 lg:mt-0 lg:w-[24rem]', INK, PASTEL[talk.quiet ? 'peach' : look.tone])}>
        <div className="flex items-end gap-1 px-3 pt-3 lg:flex-1 lg:flex-col lg:items-center lg:justify-center lg:text-center">
          <Gama pose={!live ? 'hello' : talk.quiet ? 'oops' : look.pose} className="h-32 w-auto shrink-0 sm:h-40 lg:h-72" />
          <div className="flex min-h-32 min-w-0 flex-1 flex-col justify-center pb-3 lg:min-h-28 lg:flex-none lg:px-4">
            {live && !talk.quiet && talk.turn === 'talking' && talk.words.length > 0 ? <Caption words={talk.words} at={talk.at} /> : <p role="status" className="px-1 text-[19px] font-semibold leading-7">{say}</p>}
          </div>
        </div>
        {typing && (
          <form
            className="flex gap-2 px-3 pb-2"
            onSubmit={(e) => {
              e.preventDefault()
              talk.type(words)
              setWords('')
              setTyping(false)
            }}
          >
            <input autoFocus aria-label="Type to Gama" value={words} onChange={(e) => setWords(e.target.value)} maxLength={500} placeholder="Type to Gama" className={cn('h-12 min-w-0 flex-1 rounded-full bg-[#fff] px-5 text-base outline-none', INK)} />
            <button type="submit" aria-label="Send" disabled={!words.trim()} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[rgb(11_19_18)] text-[#fff] disabled:opacity-40">
              <Send className="h-4 w-4" />
            </button>
          </form>
        )}
        <div className="flex items-center gap-2 p-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" disabled={!live} onClick={talk.mute} aria-pressed={talk.muted} aria-label={talk.muted ? 'Turn your microphone on' : 'Mute your microphone'} className={cn('flex h-12 items-center gap-2.5 rounded-full px-4', talk.muted ? 'bg-[rgb(11_19_18)] text-[#fff]' : 'bg-[#fff]/70')}>
            {talk.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {talk.muted ? <span className="text-sm font-semibold">Muted</span> : <MicLevel mic={talk.mic} on={live} />}
          </button>
          <button type="button" disabled={!live} onClick={() => setTyping((t) => !t)} aria-pressed={typing} aria-label="Type instead" className="flex h-12 w-12 items-center justify-center rounded-full bg-[#fff]/70">
            <Keyboard className="h-4 w-4" />
          </button>
          {live && <span className={cn('ml-auto text-[15px] font-semibold tabular-nums', last && 'rounded-full bg-[rgb(11_19_18)] px-3 py-1.5 text-[#fff]')}>{clock(talk.left)} left</span>}
          <button type="button" onClick={talk.hangUp} aria-label="Hang up" className={cn('flex h-12 w-16 items-center justify-center rounded-full bg-[#d92d20] text-[#fff] active:scale-95', !live && 'ml-auto')}>
            <PhoneOff className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
