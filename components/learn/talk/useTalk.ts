'use client'

/**
 * A live call with Gama: the microphone and voice go straight between the browser and OpenAI (WebRTC);
 * what Gama wants on the page comes over the data channel as tool calls (lib/learn/talk.ts). The server
 * opens and ends the call (convex/learnTalk.ts).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAction, useMutation } from 'convex/react'
import { makeFunctionReference } from 'convex/server'
import type { Id } from '@/convex/_generated/dataModel'
import { structureById } from '@/lib/learn/anatomy'
import { TALK, type TalkSection } from '@/lib/learn/talk'
import { studyError } from '../plans/plansApi'

type TalkId = Id<'learnTalks'>
const talkApi = {
  start: makeFunctionReference<'action', { setId: Id<'learnStudySets'>; offer: string }, { talkId: TalkId; answer: string; endsAt: number; minutes: number; sections: TalkSection[] }>('learnTalk:start'),
  beat: makeFunctionReference<'mutation', { talkId: TalkId }, boolean>('learnTalk:beat'),
  end: makeFunctionReference<'mutation', { talkId: TalkId }, null>('learnTalk:end'),
}

export type BoardItem = { id: number; kind: 'notes'; heading: string; points: string[] } | { id: number; kind: 'choice'; question: string; options: string[]; answer: number; picked: number | null }
type NewItem = { kind: 'notes'; heading: string; points: string[] } | { kind: 'choice'; question: string; options: string[]; answer: number; picked: null }
export type Turn = 'waiting' | 'hearing' | 'thinking' | 'talking'
export type Phase = 'idle' | 'connecting' | 'live' | 'ended'

/** Spoken English runs at about this many words a second; the captions keep the same pace */
const WORDS_PER_SECOND = 2.7
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const texts = (v: unknown, max: number, each: number) => (Array.isArray(v) ? v.map((x) => text(x, each)).filter(Boolean).slice(0, max) : [])

const MIC_BLOCKED = 'Your microphone is off for this site. Turn it on in your browser’s settings, then try again.'

export function useTalk(setId: Id<'learnStudySets'>) {
  const start = useAction(talkApi.start)
  const beat = useMutation(talkApi.beat)
  const end = useMutation(talkApi.end)

  const [phase, setPhase] = useState<Phase>('idle')
  const [turn, setTurn] = useState<Turn>('waiting')
  const [board, setBoard] = useState<BoardItem[]>([])
  const [body, setBody] = useState<string | null>(null)
  const [words, setWords] = useState<string[]>([])
  const [at, setAt] = useState(0)
  const [left, setLeft] = useState(0)
  const [quiet, setQuiet] = useState(false)
  const [muted, setMuted] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [lasted, setLasted] = useState(0)

  /** Everything the call holds, outside React so events always see the latest */
  const call = useRef<{ pc: RTCPeerConnection; channel: RTCDataChannel; mic: MediaStream; audio: HTMLAudioElement; talkId: TalkId | null; sections: TalkSection[]; endsAt: number; startedAt: number; quietSince: number; warned: boolean; spoke: boolean; caption: string; ending: boolean } | null>(null)
  const nextId = useRef(1)
  const trying = useRef(0)

  const close = useCallback(
    (say: string | null = null) => {
      trying.current++
      const c = call.current
      call.current = null
      if (!c) return
      c.mic.getTracks().forEach((t) => t.stop())
      c.channel.onmessage = null
      c.pc.onconnectionstatechange = null
      c.pc.close()
      c.audio.srcObject = null
      if (c.talkId) void end({ talkId: c.talkId }).catch(() => undefined)
      setLasted(c.startedAt ? Date.now() - c.startedAt : 0)
      setProblem(say)
      setPhase(c.startedAt ? 'ended' : 'idle')
    },
    [end]
  )
  useEffect(() => () => close(), [close])

  const send = (event: unknown) => {
    const channel = call.current?.channel
    if (channel?.readyState === 'open') channel.send(JSON.stringify(event))
  }
  const note = (role: 'user' | 'system', words: string, reply: boolean) => {
    send({ type: 'conversation.item.create', item: { type: 'message', role, content: [{ type: 'input_text', text: words }] } })
    if (reply) send({ type: 'response.create' })
  }
  const awake = () => {
    if (call.current) call.current.quietSince = Date.now()
    setQuiet(false)
  }

  /** Runs one tool call; says what to tell Gama, and whether Gama should carry on talking. */
  const runTool = (name: string, args: Record<string, unknown>): { output: string; talk: boolean; hang?: boolean } => {
    const c = call.current!
    const add = (item: NewItem) => setBoard((b) => [...b, { ...item, id: nextId.current++ }])
    if (name === 'show_notes') {
      const s = c.sections[Number(args.section) - 1]
      if (!s) return { output: 'There is no section with that number.', talk: true }
      add({ kind: 'notes', heading: s.heading, points: s.points })
      return { output: 'It is on the board. Carry on talking about it: do not read it out.', talk: true }
    }
    if (name === 'write_board') {
      const heading = text(args.heading, 80)
      const points = texts(args.points, 4, 160)
      if (!heading || !points.length) return { output: 'Nothing was written: it needs a heading and points.', talk: true }
      add({ kind: 'notes', heading, points })
      return { output: 'It is on the board. Carry on.', talk: true }
    }
    if (name === 'show_body') {
      const s = structureById(text(args.part, 60))
      if (!s) return { output: 'That part is not in the model.', talk: true }
      setBody(s.id)
      return { output: `The 3D body now shows the ${s.name}, lit up in green. They can turn it with a finger. Say where it sits in one sentence.`, talk: true }
    }
    if (name === 'ask_choice') {
      const question = text(args.question, 240)
      const options = texts(args.options, 4, 120)
      const answer = Number(args.answer)
      if (!question || options.length < 2 || !Number.isInteger(answer) || answer < 0 || answer >= options.length) return { output: 'The question was not shown: check the options and the answer.', talk: true }
      add({ kind: 'choice', question, options, answer, picked: null })
      // Already said out loud: wait for the answer
      return { output: 'The question is on the board. Wait for their answer.', talk: !c.spoke }
    }
    if (name === 'end_call') return { output: 'Ending.', talk: false, hang: true }
    return { output: 'That is not something you can do.', talk: true }
  }

  const onEvent = (raw: string) => {
    const c = call.current
    if (!c) return
    let e: { type?: string; delta?: string; response?: { output?: { type?: string; name?: string; call_id?: string; arguments?: string }[] } }
    try {
      e = JSON.parse(raw)
    } catch {
      return
    }
    switch (e.type) {
      case 'response.created':
        c.spoke = false
        c.caption = ''
        setTurn((t) => (t === 'talking' ? t : 'thinking'))
        break
      case 'response.output_audio_transcript.delta':
        if (!c.caption) setAt(0)
        c.spoke = true
        c.caption += e.delta ?? ''
        setWords(c.caption.split(/\s+/).filter(Boolean))
        setTurn('talking')
        break
      case 'output_audio_buffer.started':
        setTurn('talking')
        break
      case 'output_audio_buffer.stopped':
      case 'output_audio_buffer.cleared':
        setTurn((t) => (t === 'talking' ? 'waiting' : t))
        awake()
        if (c.ending) close()
        break
      case 'input_audio_buffer.speech_started':
        // They cut in: the voice stops by itself, so the words do too
        awake()
        setWords([])
        setTurn('hearing')
        break
      case 'input_audio_buffer.speech_stopped':
        awake()
        setTurn('thinking')
        break
      case 'response.done': {
        const asked = (e.response?.output ?? []).filter((o) => o.type === 'function_call')
        if (!asked.length) {
          if (!c.spoke) setTurn((t) => (t === 'thinking' ? 'waiting' : t))
          break
        }
        let talk = false
        for (const tool of asked) {
          let args: Record<string, unknown> = {}
          try {
            args = JSON.parse(tool.arguments || '{}') as Record<string, unknown>
          } catch {
            // Left empty: the tool says what was wrong
          }
          const done = runTool(tool.name ?? '', args)
          send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: tool.call_id, output: done.output } })
          talk ||= done.talk
          // Let the goodbye finish, then hang up
          if (done.hang) {
            c.ending = true
            window.setTimeout(() => call.current === c && close(), 6000)
          }
        }
        if (talk) send({ type: 'response.create' })
        break
      }
    }
  }

  /** Call it inside the tap: phones only play sound that starts from one. */
  const begin = async () => {
    if (phase === 'connecting' || phase === 'live') return
    const mine = ++trying.current
    setProblem(null)
    setBoard([])
    setBody(null)
    setWords([])
    setQuiet(false)
    setMuted(false)
    setTurn('thinking')
    setPhase('connecting')
    const audio = new Audio()
    audio.autoplay = true
    audio.setAttribute('playsinline', '')
    let mic: MediaStream
    try {
      mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch {
      if (mine !== trying.current) return
      setPhase('idle')
      setProblem(MIC_BLOCKED)
      return
    }
    if (mine !== trying.current) return mic.getTracks().forEach((t) => t.stop())
    const pc = new RTCPeerConnection()
    const channel = pc.createDataChannel('oai-events')
    const c = { pc, channel, mic, audio, talkId: null, sections: [], endsAt: 0, startedAt: 0, quietSince: Date.now(), warned: false, spoke: false, caption: '', ending: false } as NonNullable<typeof call.current>
    call.current = c
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track])
      void audio.play().catch(() => undefined)
    }
    mic.getTracks().forEach((t) => pc.addTrack(t, mic))
    channel.onmessage = (e) => onEvent(String(e.data))
    // Gama speaks first
    channel.onopen = () => {
      if (call.current !== c) return
      setPhase('live')
      send({ type: 'response.create' })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close('The call dropped. Check your connection and call again.')
    }
    try {
      await pc.setLocalDescription(await pc.createOffer())
      const opened = await start({ setId, offer: pc.localDescription?.sdp ?? '' })
      if (call.current !== c) {
        // They hung up while it was connecting
        void end({ talkId: opened.talkId }).catch(() => undefined)
        return
      }
      c.talkId = opened.talkId
      c.sections = opened.sections
      c.startedAt = Date.now()
      // From the minutes, not the server's clock: a phone's clock can be wrong
      c.endsAt = c.startedAt + opened.minutes * 60_000
      c.quietSince = Date.now()
      setLeft(c.endsAt - Date.now())
      await pc.setRemoteDescription({ type: 'answer', sdp: opened.answer })
    } catch (err) {
      if (call.current !== c) return
      const say = studyError(err, 'Gama couldn’t pick up just now. Try again in a minute.')
      c.startedAt = 0
      close(say)
    }
  }

  // The clock, silence, and the server's check-in
  useEffect(() => {
    if (phase !== 'live') return
    const clock = window.setInterval(() => {
      const c = call.current
      if (!c) return
      const now = Date.now()
      const rest = c.endsAt - now
      setLeft(rest)
      if (rest <= 0) return close()
      if (rest < TALK.warnMs && !c.warned) {
        c.warned = true
        note('system', 'One minute is left on this call. Finish your point, then give them one thing to remember and say goodbye.', false)
      }
      const silent = now - c.quietSince
      if (silent > TALK.quietEndMs) return close('Gama hung up because it went quiet. The minutes you didn’t use went back.')
      setQuiet(silent > TALK.quietAskMs)
    }, 500)
    const beats = window.setInterval(() => {
      const talkId = call.current?.talkId
      if (!talkId) return
      // False: the server has already ended it
      beat({ talkId })
        .then((on) => {
          if (!on && call.current?.talkId === talkId) close()
        })
        .catch(() => undefined)
    }, TALK.beatMs)
    return () => {
      window.clearInterval(clock)
      window.clearInterval(beats)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, beat, close])

  // Talking or listening isn't silence
  useEffect(() => {
    if (phase !== 'live' || turn === 'waiting') return
    const t = window.setInterval(() => {
      if (call.current) call.current.quietSince = Date.now()
    }, 1000)
    return () => window.clearInterval(t)
  }, [phase, turn])

  // The words keep the voice's pace
  useEffect(() => {
    if (turn !== 'talking') return
    const t = window.setInterval(() => setAt((n) => n + 1), 1000 / WORDS_PER_SECOND)
    return () => window.clearInterval(t)
  }, [turn])

  return {
    phase,
    turn,
    board,
    body,
    words,
    at,
    left,
    quiet,
    muted,
    problem,
    lasted,
    begin,
    hangUp: () => close(),
    /** The microphone's sound, for the level bars */
    mic: () => call.current?.mic ?? null,
    closeBody: () => setBody(null),
    mute: () => {
      const on = !muted
      call.current?.mic.getAudioTracks().forEach((t) => (t.enabled = !on))
      setMuted(on)
    },
    type: (words: string) => {
      const say = words.trim().slice(0, 500)
      if (!say) return
      awake()
      send({ type: 'response.cancel' })
      send({ type: 'output_audio_buffer.clear' })
      setWords([])
      setTurn('thinking')
      note('user', say, true)
    },
    choose: (id: number, picked: number) => {
      const item = board.find((b) => b.id === id)
      if (item?.kind !== 'choice' || item.picked !== null) return
      awake()
      setBoard((b) => b.map((x) => (x.id === id && x.kind === 'choice' ? { ...x, picked } : x)))
      setTurn('thinking')
      note('user', `I tapped: ${item.options[picked]}. ${picked === item.answer ? '(That is the right answer.)' : `(The right answer is: ${item.options[item.answer]}. Explain why kindly.)`}`, true)
    },
    wake: () => awake(),
  }
}
