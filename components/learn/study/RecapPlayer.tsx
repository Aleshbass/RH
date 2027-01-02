'use client'

/**
 * A lesson's audio recap: two hosts, the words following along, speed, and "Raise hand" — pause the
 * hosts, ask by voice (or type), hear the answer in the host's own voice, and carry on from where
 * you were. The question isn't kept anywhere; the exchange is only on this screen.
 *
 * iPhones only let sound start inside a tap, so the answer plays through an AudioContext opened by
 * the tap that raised the hand.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, Hand, Headphones, Keyboard, Loader2, Mic, Pause, Play, RotateCcw, Send, SkipForward, X } from '@/components/icons'
import { studyError as errorMessage } from '../plans/plansApi'
import { formatStamp } from '@/lib/learn/exams'
import { RECAP_HOSTS, turnAt } from '@/lib/learn/study'
import { cn } from '@/lib/utils'
import { canPushToTalk, PushToTalk } from '../sims/consult/pushToTalk'
import type { HandAnswer, Recap } from './studyApi'

const BARS = Array.from({ length: 44 }, (_, i) => 0.28 + 0.72 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6 + 1)))

/** Bars that fill as the recap plays; tap one to jump there. */
function Wave({ playing, at, onSeek }: { playing: boolean; at: number; onSeek: (fraction: number) => void }) {
  return (
    <div
      aria-hidden
      onClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        onSeek((e.clientX - box.left) / box.width)
      }}
      className="mt-6 flex h-16 cursor-pointer items-center gap-[3px]"
    >
      {BARS.map((h, i) => (
        <span
          key={i}
          className={cn('flex-1 rounded-full transition-colors duration-300', i / BARS.length <= at ? 'bg-rh-lime' : 'bg-white/20', playing && 'motion-safe:animate-pulse')}
          style={{ height: `${h * 100}%`, animationDelay: `${(i % 7) * 130}ms`, animationDuration: '1.1s' }}
        />
      ))}
    </div>
  )
}

const SPEEDS = [1, 1.25, 1.5, 0.8]
const HOST_TONE = { a: 'bg-rh-lime text-rh-ink', b: 'bg-white text-[rgb(11_19_18)]' } as const

type HandState = 'idle' | 'listening' | 'typing' | 'thinking' | 'answering'

export function RecapPlayer({ recap, onAsk, checked, onEnd }: { recap: Recap; onEnd?: () => void; onAsk: (question: { turn: number; audio?: ArrayBuffer; text?: string }) => Promise<HandAnswer | { question: '' }>; checked: boolean }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [words, setWords] = useState(false)
  const [hand, setHand] = useState<HandState>('idle')
  const [level, setLevel] = useState(0)
  const [typed, setTyped] = useState('')
  const [asked, setAsked] = useState<HandAnswer[]>([])
  const [note, setNote] = useState<string | null>(null)
  const mic = useRef<PushToTalk | null>(null)
  const sound = useRef<AudioContext | null>(null)
  const voice = useRef<AudioBufferSourceNode | null>(null)
  const alive = useRef(true)
  // Rises whenever a question is dropped, so a late answer doesn't start talking
  const round = useRef(0)
  const line = useRef<HTMLButtonElement>(null)

  const duration = recap.durationSec
  const turn = turnAt(recap.starts, time + 0.15)
  const who = recap.turns[turn]?.who ?? 'a'

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      mic.current?.cancel()
      voice.current?.stop()
      void sound.current?.close().catch(() => undefined)
    }
  }, [])
  useEffect(() => {
    if (words && playing) line.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [turn, words, playing])

  const play = useCallback(() => {
    void audio.current?.play().catch(() => setNote('The podcast couldn’t play. Check your connection and try again.'))
  }, [])
  const seek = (sec: number) => {
    if (!audio.current) return
    audio.current.currentTime = Math.max(0, Math.min(duration - 0.1, sec))
    setTime(audio.current.currentTime)
  }

  /** Puts the hand down and carries on listening. */
  const resume = useCallback(() => {
    round.current++
    mic.current?.cancel()
    mic.current = null
    voice.current?.stop()
    voice.current = null
    setHand('idle')
    setLevel(0)
    play()
  }, [play])

  const answerFor = async (input: { audio?: ArrayBuffer; text?: string }) => {
    const mine = ++round.current
    setHand('thinking')
    try {
      const reply = await onAsk({ turn, ...input })
      if (!alive.current || mine !== round.current) return
      if (!('answer' in reply)) {
        setNote('We didn’t catch that. Hold on a little closer to the phone, or type it.')
        setHand('typing')
        return
      }
      setAsked((list) => [...list, reply])
      const context = sound.current
      if (!reply.audio || !context) {
        // No voice: the answer is on the screen, so wait for them to carry on
        setHand('answering')
        return
      }
      const buffer = await context.decodeAudioData(reply.audio.slice(0))
      if (!alive.current || mine !== round.current) return
      if (context.state === 'suspended') await context.resume()
      const node = context.createBufferSource()
      node.buffer = buffer
      node.connect(context.destination)
      voice.current = node
      node.onended = () => {
        if (alive.current && mine === round.current) resume()
      }
      setHand('answering')
      node.start()
    } catch (err) {
      if (!alive.current || mine !== round.current) return
      setNote(errorMessage(err, 'We couldn’t answer that just now. Try again.'))
      setHand('typing')
    }
  }

  const send = async () => {
    const recorder = mic.current
    mic.current = null
    setLevel(0)
    setHand('thinking')
    const recording = await recorder?.stop()
    if (!recording) {
      setNote('We didn’t hear anything. Try again, or type it.')
      setHand('typing')
      return
    }
    await answerFor({ audio: recording })
  }

  const raise = async () => {
    setNote(null)
    audio.current?.pause()
    // Opened inside the tap (see the note at the top)
    sound.current ??= new AudioContext()
    void sound.current.resume()
    if (!canPushToTalk()) {
      setHand('typing')
      return
    }
    const mine = ++round.current
    setHand('listening')
    const recorder = new PushToTalk()
    mic.current = recorder
    try {
      await recorder.start(setLevel, () => void send())
      if (!alive.current || mine !== round.current) recorder.cancel()
    } catch {
      recorder.cancel()
      if (mine !== round.current) return
      mic.current = null
      setNote('The microphone is off for this site, so type your question.')
      setHand('typing')
    }
  }

  return (
    <section className="overflow-hidden rounded-[1.75rem] learn-fixed-dark bg-[rgb(11_19_18)] text-white" aria-label="Podcast">
      <audio
        ref={audio}
        src={recap.url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setTime(0)
          onEnd?.()
        }}
      />
      <div className="p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-rh-lime">
            <Headphones className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold">
              Listen to the podcast
            </h2>
            <p className="text-xs leading-4 text-white/55">
              {Math.max(1, Math.round(duration / 60))} min with {RECAP_HOSTS.a} and {RECAP_HOSTS.b}, our AI voices.{checked ? ' Checked by a physio.' : ''}
            </p>
          </div>
          <a
            href={recap.url}
            download={`${recap.title}.mp3`}
            aria-label="Download the podcast"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/60 hover:bg-white/10 hover:text-white"
          >
            <Download className="h-4 w-4" />
          </a>
        </div>

        {hand === 'idle' ? (
          <>
            <Wave playing={playing} at={time / Math.max(1, duration)} onSeek={(f) => seek(f * duration)} />
            <div className="mt-5 flex items-start gap-3" aria-live="off">
              <span className={cn('mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold', HOST_TONE[who])}>{RECAP_HOSTS[who]}</span>
              <p className="line-clamp-3 min-h-[4.5rem] text-[15px] leading-6 text-white/85">{recap.turns[turn]?.text}</p>
            </div>
            <input
              type="range"
              min={0}
              max={duration}
              step={1}
              value={Math.min(time, duration)}
              onChange={(e) => seek(Number(e.target.value))}
              aria-label="Position in the podcast"
              aria-valuetext={`${formatStamp(time)} of ${formatStamp(duration)}`}
              className="mt-3 h-6 w-full cursor-pointer accent-rh-lime"
            />
            <div className="flex justify-between text-xs tabular-nums text-white/50">
              <span>{formatStamp(time)}</span>
              <span>{formatStamp(duration)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() => {
                  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
                  setSpeed(next)
                  if (audio.current) audio.current.playbackRate = next
                }}
                aria-label={`Speed ${speed} times. Change speed`}
                className="h-11 w-14 rounded-full text-sm font-semibold tabular-nums text-white/75 hover:bg-white/10"
              >
                {speed}×
              </button>
              <button type="button" onClick={() => seek(time - 15)} aria-label="Back 15 seconds" className="flex h-11 w-11 items-center justify-center rounded-full text-white/75 hover:bg-white/10">
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => (playing ? audio.current?.pause() : play())}
                aria-label={playing ? 'Pause' : 'Play'}
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white text-[rgb(11_19_18)] transition active:scale-95"
              >
                {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
              </button>
              <button
                type="button"
                onClick={() => seek(recap.starts[turn + 1] ?? duration)}
                aria-label="Skip to the next line"
                className="flex h-11 w-11 items-center justify-center rounded-full text-white/75 hover:bg-white/10"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setWords((w) => !w)}
                aria-expanded={words}
                className="h-11 w-14 rounded-full text-sm font-semibold text-white/75 hover:bg-white/10"
              >
                Words
              </button>
            </div>
            <button
              type="button"
              onClick={() => void raise()}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-rh-lime text-[15px] font-semibold text-[rgb(11_19_18)] transition active:scale-[0.98]"
            >
              <Hand className="h-4 w-4" /> Raise hand and ask
            </button>
          </>
        ) : (
          <div className="mt-5 rounded-3xl bg-white/[0.07] p-4 text-center" aria-live="polite">
            {hand === 'listening' && (
              <>
                <span className="relative mx-auto flex h-20 w-20 items-center justify-center">
                  <span className="absolute inset-0 rounded-full bg-rh-lime/25 transition-transform duration-100" style={{ transform: `scale(${1 + level * 0.6})` }} aria-hidden />
                  <span className="relative flex h-14 w-14 items-center justify-center rounded-full bg-rh-lime text-[rgb(11_19_18)]">
                    <Mic className="h-5 w-5" />
                  </span>
                </span>
                <p className="mt-3 text-base font-semibold">Go on, we’re listening</p>
                <p className="mt-1 text-sm text-white/60">Ask about what you just heard. Your question isn’t kept.</p>
                <div className="mt-4 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      round.current++
                      mic.current?.cancel()
                      mic.current = null
                      setHand('typing')
                    }}
                    className="flex h-12 items-center gap-2 rounded-full px-5 text-sm font-semibold text-white/80 hover:bg-white/10"
                  >
                    <Keyboard className="h-4 w-4" /> Type
                  </button>
                  <button type="button" onClick={() => void send()} className="flex h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-[rgb(11_19_18)]">
                    <Send className="h-4 w-4" /> Ask
                  </button>
                </div>
              </>
            )}
            {hand === 'typing' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const text = typed.trim()
                  if (text.length < 3) return
                  setNote(null)
                  setTyped('')
                  void answerFor({ text })
                }}
              >
                <label className="block text-left text-sm font-semibold">
                  Your question
                  <textarea
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    rows={2}
                    maxLength={500}
                    className="mt-2 w-full resize-none rounded-2xl bg-white px-4 py-3 text-base font-normal leading-6 text-[rgb(11_19_18)] outline-none focus:ring-2 focus:ring-rh-lime"
                  />
                </label>
                <button
                  type="submit"
                  disabled={typed.trim().length < 3}
                  className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-semibold text-[rgb(11_19_18)] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" /> Ask
                </button>
                {canPushToTalk() && (
                  <button type="button" onClick={() => void raise()} className="mt-1 inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white">
                    <Mic className="h-3.5 w-3.5" /> Say it instead
                  </button>
                )}
              </form>
            )}
            {hand === 'thinking' && (
              <p className="flex items-center justify-center gap-2 py-8 text-base font-semibold">
                <Loader2 className="h-4 w-4 animate-spin" /> {RECAP_HOSTS[who]} is thinking
              </p>
            )}
            {hand === 'answering' && asked.length > 0 && (
              <div className="text-left">
                <p className="text-sm text-white/55">You asked: {asked[asked.length - 1].question}</p>
                <p className="mt-3 flex items-start gap-3">
                  <span className={cn('mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold', HOST_TONE[asked[asked.length - 1].who])}>{RECAP_HOSTS[asked[asked.length - 1].who]}</span>
                  <span className="text-[17px] leading-7">{asked[asked.length - 1].answer}</span>
                </p>
              </div>
            )}
            <button type="button" onClick={resume} className="mt-4 inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white">
              {hand === 'answering' ? <Play className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />} {hand === 'answering' ? 'Carry on with the podcast' : 'Never mind, carry on'}
            </button>
          </div>
        )}
        {note && <p className="mt-3 text-center text-sm text-amber-200" role="status">{note}</p>}

        {hand === 'idle' && asked.length > 0 && (
          <div className="mt-5 border-t border-white/10 pt-4">
            <h3 className="text-sm font-semibold">What you asked</h3>
            {asked.map((a, i) => (
              <div key={i} className="mt-3 text-sm leading-6">
                <p className="text-white/55">{a.question}</p>
                <p className="text-white/90">{a.answer}</p>
              </div>
            ))}
            <p className="mt-3 text-xs leading-5 text-white/45">AI answers can be wrong and are for this lesson only, never for a real patient.</p>
          </div>
        )}
        {hand === 'idle' && words && (
          <div className="mt-5 max-h-80 space-y-1 overflow-y-auto border-t border-white/10 pt-3">
            {recap.turns.map((t, i) => (
              <button
                key={i}
                ref={i === turn ? line : undefined}
                type="button"
                onClick={() => {
                  seek(recap.starts[i] ?? 0)
                  play()
                }}
                className={cn('block w-full rounded-2xl px-3 py-2 text-left text-[15px] leading-6', i === turn ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white')}
              >
                <span className="font-semibold">{RECAP_HOSTS[t.who]}:</span> {t.text}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
