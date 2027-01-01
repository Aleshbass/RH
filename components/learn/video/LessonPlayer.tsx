'use client'

/**
 * The lesson player: a signed, expiring video link or a protected stream (or YouTube's
 * privacy-enhanced player for YouTube lessons), resume where you left off, progress saved as you
 * watch, and the next lesson queued at the end.
 *
 * Dec 2026: our own controls (PlayerControls.tsx) instead of each browser's: ±10 s (double-tap the
 * sides on a phone), a timeline with chapters, speed, captions from the transcript, quality with a
 * data saver, full screen that keeps the learner's name on protected videos (iPhones included),
 * keyboard shortcuts, a Netflix-style rating, and chapters + transcript under the video.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useAction, useMutation, useQuery } from 'convex/react'
import { useReducedMotion } from 'framer-motion'
import { toast } from 'sonner'
import { ArrowLeft, ArrowRight, Check, ClipboardCheck, Loader2, Play, RotateCcw, RotateCw } from '@/components/icons'
import { examApi, examPath } from '../exams/examApi'
import { TutorPanel } from '../exams/TutorPanel'
import { LessonStudyPanel } from '../study/LessonStudyPanel'
import { errorMessage } from '@/components/partners/portal/shared'
import type { Id } from '@/convex/_generated/dataModel'
import { buildCues, cueAt, keyAction, nextRate, type PlayerAction } from '@/lib/learn/player'
import { playSound } from '@/lib/sounds'
import { cn } from '@/lib/utils'
import { displayFont, pillLime, pillOutline } from '../shared'
import { LessonRating } from './LessonRating'
import {
  CaptionLine,
  ControlBar,
  ShortcutsPanel,
  YT_ENDED,
  YT_PAUSED,
  YT_PLAYING,
  createEngine,
  useCoarsePointer,
  useMediaState,
  usePlayerPrefs,
  type PlayerCtl,
  type QualityPref,
  type YouTubePlayer,
} from './PlayerControls'
import { playerApi, type LessonExtras } from './playerApi'
import { ProtectedStream, toggleFrameFullscreen, type HlsQuality, type HlsStream } from './ProtectedStream'
import { TranscriptPanel } from './TranscriptPanel'
import { formatClock, formatLength, imagekitLoader, videoApi, type VideoCourse } from './videoApi'

type LessonId = Id<'learnVideoLessons'>

const SAVE_EVERY_MS = 15_000
const NEXT_COUNTDOWN = 6
const HIDE_CONTROLS_MS = 2800
// Phones: longer, so there's time to reach a button after the tap that showed them
const HIDE_CONTROLS_TOUCH_MS = 4500

export function ProgressBar({ value, className, tone = 'ink' }: { value: number; className?: string; tone?: 'ink' | 'light' }) {
  return (
    <div
      className={cn('h-1.5 overflow-hidden rounded-full', tone === 'ink' ? 'bg-rh-ink/[0.08]' : 'bg-white/15', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      <div className="h-full rounded-full bg-rh-lime transition-[width] duration-500" style={{ width: `${Math.min(100, value * 100)}%` }} />
    </div>
  )
}

/**
 * How far through the course the learner is, counting the part of the lesson they're in (so the bar
 * moves while they watch, not only when a lesson finishes). `live`: the current lesson's watched
 * fraction while it plays; otherwise the saved resume point is used.
 */
export function courseFraction(
  progress: { completed: number; total: number; isComplete: boolean; resume?: { positionSec: number; durationSec: number } | null },
  live?: number | null
) {
  if (!progress.total) return 0
  if (progress.isComplete) return 1
  const r = progress.resume
  const partial = live ?? (r && r.durationSec > 0 ? r.positionSec / r.durationSec : 0)
  return Math.min(1, (progress.completed + Math.min(0.999, Math.max(0, partial))) / progress.total)
}

export function LessonList({
  course,
  currentId,
  currentFraction,
  onSelect,
}: {
  course: VideoCourse
  currentId?: LessonId | null
  /** How much of the current lesson has been watched (0 to 1), shown as a thin bar under it. */
  currentFraction?: number
  onSelect: (id: LessonId) => void
}) {
  return (
    <ol className="space-y-1">
      {course.lessons.map((lesson, i) => {
        const current = lesson.id === currentId
        return (
          <li key={lesson.id}>
            <button
              type="button"
              onClick={() => onSelect(lesson.id)}
              aria-current={current ? 'true' : undefined}
              className={cn(
                'group flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition',
                current ? 'bg-rh-ink text-white' : 'hover:bg-rh-cream'
              )}
            >
              <span
                className={cn(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                  lesson.done ? 'bg-rh-lime text-rh-ink' : current ? 'bg-white/10 text-white' : 'bg-rh-ink/[0.06] text-rh-ink/70'
                )}
              >
                {lesson.done ? <Check className="h-3.5 w-3.5" /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn('block truncate text-sm font-semibold', current ? 'text-white' : 'text-rh-ink')}>{lesson.title}</span>
                <span className={cn('block text-xs', current ? 'text-white/60' : 'text-rh-ink/50')}>{formatLength(lesson.durationSec)}</span>
                {current && !lesson.done && Boolean(currentFraction) && (
                  <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
                    <span
                      className="block h-full rounded-full bg-rh-lime transition-[width] duration-700 ease-linear"
                      style={{ width: `${Math.min(100, (currentFraction ?? 0) * 100)}%` }}
                    />
                  </span>
                )}
              </span>
              {current ? (
                <Play className="h-3.5 w-3.5 shrink-0 text-rh-lime" />
              ) : (
                <Play className="h-3.5 w-3.5 shrink-0 text-rh-ink/30 opacity-0 transition group-hover:opacity-100" />
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// YouTube lessons: YouTube's IFrame API (its own controls hidden), so position, pause and end
// report like a <video> and our controls drive it
// ─────────────────────────────────────────────────────────────────────────────

type YouTubeApi = {
  Player: new (
    element: HTMLElement,
    options: {
      videoId: string
      host?: string
      playerVars?: Record<string, number | string>
      events?: { onReady?: () => void; onStateChange?: (event: { data: number }) => void; onError?: () => void }
    }
  ) => YouTubePlayer
}

let youtubeApi: Promise<YouTubeApi> | null = null

/** Loads YouTube's player script once per page. */
function loadYoutubeApi(): Promise<YouTubeApi> {
  const w = window as unknown as { YT?: YouTubeApi & { loaded?: number }; onYouTubeIframeAPIReady?: () => void }
  if (w.YT?.Player) return Promise.resolve(w.YT)
  youtubeApi ??= new Promise((resolve, reject) => {
    const previous = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => {
      previous?.()
      if (w.YT) resolve(w.YT)
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.async = true
    script.onerror = () => {
      youtubeApi = null
      reject(new Error('YouTube didn’t load. Check your connection and try again.'))
    }
    document.head.appendChild(script)
  })
  return youtubeApi
}

/** A YouTube video in the lesson frame. Reports what a <video> element would, through callbacks. */
function YoutubeFrame({
  videoId,
  playerRef,
  onReady,
  onTick,
  onPlay,
  onPause,
  onEnded,
  onError,
}: {
  videoId: string
  playerRef: RefObject<YouTubePlayer | null>
  onReady: () => void
  onTick: () => void
  onPlay: () => void
  onPause: () => void
  onEnded: () => void
  onError: (message: string) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  // Latest callbacks without recreating the player
  const handlers = useRef({ onReady, onTick, onPlay, onPause, onEnded, onError })
  useEffect(() => {
    handlers.current = { onReady, onTick, onPlay, onPause, onEnded, onError }
  })

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setInterval> | null = null
    const stopTicking = () => {
      if (timer) clearInterval(timer)
      timer = null
    }
    loadYoutubeApi()
      .then((YT) => {
        if (cancelled || !host.current) return
        const target = document.createElement('div')
        host.current.appendChild(target)
        playerRef.current = new YT.Player(target, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          // Our controls drive the player; YouTube's own bar, keys and full screen are off
          playerVars: { autoplay: 1, rel: 0, modestbranding: 1, playsinline: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, cc_load_policy: 0 },
          events: {
            onReady: () => handlers.current.onReady(),
            onStateChange: ({ data }) => {
              if (data === YT_PLAYING) {
                handlers.current.onPlay()
                stopTicking()
                timer = setInterval(() => handlers.current.onTick(), 1000)
              } else {
                stopTicking()
                if (data === YT_PAUSED) handlers.current.onPause()
                if (data === YT_ENDED) handlers.current.onEnded()
              }
            },
            onError: () => handlers.current.onError('This YouTube video can’t be played here right now.'),
          },
        })
      })
      .catch((err: Error) => !cancelled && handlers.current.onError(err.message))
    return () => {
      cancelled = true
      stopTicking()
      playerRef.current?.destroy()
      playerRef.current = null
    }
  }, [videoId, playerRef])

  return <div ref={host} className="h-full w-full [&_iframe]:h-full [&_iframe]:w-full" />
}

/** Lets the page around the player jump the video (tutor links, transcript) and read where it is. */
export type PlayerControls = { seek: (sec: number, opts?: { scroll?: boolean }) => void; time: () => number }

/** This lesson's check (a few questions after the lesson), when it has one. */
type LessonCheckInfo = { questions: number; passed: boolean; bestPct: number | null }

type TapState = { at: number; side: 'back' | 'mid' | 'forward'; chain: boolean; timer?: number }

/** Everything that belongs to one lesson; keyed by lesson so it starts fresh on every switch. */
function Stage({
  course,
  lessonId,
  onSelectLesson,
  onWatch,
  startAt,
  controls,
  check,
  onStartCheck,
  extras,
}: {
  course: VideoCourse
  lessonId: LessonId
  onSelectLesson: (id: LessonId) => void
  /** How much of this lesson has been watched (0 to 1), reported as it plays. */
  onWatch?: (fraction: number) => void
  /** Open at this second (a "watch this part again" link) instead of the saved place */
  startAt?: number | null
  controls?: MutableRefObject<PlayerControls | null>
  check?: LessonCheckInfo | null
  onStartCheck?: () => void
  /** Chapters and transcript (captions) */
  extras?: LessonExtras | null
}) {
  const reduce = useReducedMotion()
  const getPlayback = useAction(videoApi.playback)
  const saveProgress = useMutation(videoApi.saveProgress)

  const index = course.lessons.findIndex((l) => l.id === lessonId)
  const lesson = course.lessons[index]
  const next = course.lessons[index + 1] ?? null
  const youtubeId = lesson?.youtubeId ?? null

  // Read once when the lesson opens: the live query updates as progress saves
  const [resumeAt] = useState(() =>
    startAt && startAt > 0
      ? startAt
      : course.progress.resume?.lessonId === lessonId && !lesson?.done
        ? course.progress.resume.positionSec
        : 0
  )
  const [source, setSource] = useState<string | null>(null)
  // Protected lessons: an encrypted stream with a short-lived token (ProtectedStream)
  const [stream, setStream] = useState<HlsStream | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [ended, setEnded] = useState(false)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [resumedChip, setResumedChip] = useState(false)
  const [finishedCourse, setFinishedCourse] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const ytRef = useRef<YouTubePlayer | null>(null)
  const [ytAttempt, setYtAttempt] = useState(0)
  const lastSaved = useRef(0)
  const markedDone = useRef(Boolean(lesson?.done))
  const retried = useRef(false)
  const played = useRef(false)
  const restoreAt = useRef(resumeAt)
  const reported = useRef(-1)
  const report = (fraction: number) => {
    const f = Math.min(1, Math.max(0, fraction))
    if (Math.abs(f - reported.current) < 0.002 && f < 1) return
    reported.current = f
    onWatch?.(f)
  }

  // ── The controls' state ──
  const waitingRef = useRef(false)
  const engine = useMemo(() => createEngine(ytRef, videoRef, waitingRef), [])
  const [media, refresh] = useMediaState(engine, lesson?.durationSec ?? 0)
  const [prefs, setPrefs, prefsLoaded] = usePlayerPrefs()
  const prefsRef = useRef(prefs)
  useEffect(() => {
    prefsRef.current = prefs
  }, [prefs])
  const coarse = useCoarsePointer()
  const [quality, setQuality] = useState<HlsQuality | null>(null)
  const [nativeFull, setNativeFull] = useState(false)
  const [pseudoFull, setPseudoFull] = useState(false)
  const full = nativeFull || pseudoFull
  const [help, setHelp] = useState(false)
  const [pinned, setPinned] = useState(false)
  const [ratingOpen, setRatingOpen] = useState(false)
  const [shown, setShown] = useState(true)
  const shownRef = useRef(true)
  const hideTimer = useRef<number | undefined>(undefined)
  const tapRef = useRef<TapState>({ at: 0, side: 'mid', chain: false })
  const lastPointer = useRef<string>('mouse')
  const [ripple, setRipple] = useState<{ side: 'back' | 'forward'; key: number } | null>(null)
  const isYoutube = Boolean(youtubeId)
  const variant = isYoutube ? 'below' : 'overlay'

  useEffect(() => {
    shownRef.current = shown
  }, [shown])

  // The same questions of either player: where it is, how long the video is
  const position = () => engine.time()
  const length = () => engine.duration()
  const seek = (seconds: number) => engine.seek(seconds)

  // The tutor's time links and the transcript jump the video; the tutor also asks where the learner paused
  useEffect(() => {
    if (!controls) return
    controls.current = {
      seek: (sec: number, opts?: { scroll?: boolean }) => {
        engine.seek(sec)
        engine.play()
        setEnded(false)
        setCountdown(null)
        if (opts?.scroll !== false) frameRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
      },
      time: () => engine.time(),
    }
    return () => {
      controls.current = null
    }
  }, [controls, reduce, engine])

  const load = useCallback(async () => {
    setError(null)
    // YouTube lessons need no link: YouTube's own player loads them
    if (youtubeId) return
    try {
      const playback = await getPlayback({ lessonId })
      if (playback.hls) setStream(playback.hls)
      else setSource(playback.url ?? null)
    } catch (err) {
      setError(errorMessage(err, 'We couldn’t load this lesson. Please try again.'))
    }
  }, [getPlayback, lessonId, youtubeId])

  useEffect(() => {
    void load()
  }, [load])

  const save = useCallback(
    (completed: boolean) => {
      if (!videoRef.current && !ytRef.current) return
      lastSaved.current = Date.now()
      const at = engine.time()
      saveProgress({ lessonId, positionSec: at || 0, completed })
        .then((result) => {
          if (result?.completedCourse) {
            setFinishedCourse(true)
            playSound('success')
          }
        })
        .catch(() => {
          // Progress is best-effort; the next save catches up
        })
    },
    [lessonId, saveProgress, engine]
  )

  // Save when the tab is hidden or the lesson closes, so a resume point is never lost
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && !engine.paused()) save(false)
    }
    document.addEventListener('visibilitychange', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      // The video element is gone by now, so use the last position it reported
      if (played.current && !markedDone.current) {
        saveProgress({ lessonId, positionSec: restoreAt.current, completed: false }).catch(() => {})
      }
    }
  }, [save, saveProgress, lessonId, engine])

  // Up-next countdown (skipped for reduced motion: the learner chooses)
  useEffect(() => {
    if (countdown === null || !next) return
    if (countdown <= 0) {
      onSelectLesson(next.id)
      return
    }
    const timer = setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000)
    return () => clearTimeout(timer)
  }, [countdown, next, onSelectLesson])

  useEffect(() => {
    if (!resumedChip) return
    const timer = setTimeout(() => setResumedChip(false), 6000)
    return () => clearTimeout(timer)
  }, [resumedChip])

  // ── Controls showing and hiding ──
  const keepShown = media.paused || pinned || ratingOpen || help || ended || Boolean(error)
  const poke = useCallback(() => {
    setShown(true)
    window.clearTimeout(hideTimer.current)
    hideTimer.current = window.setTimeout(() => setShown(false), lastPointer.current === 'touch' ? HIDE_CONTROLS_TOUCH_MS : HIDE_CONTROLS_MS)
  }, [])
  useEffect(() => {
    if (keepShown) {
      window.clearTimeout(hideTimer.current)
      setShown(true)
    } else poke()
  }, [keepShown, poke])
  useEffect(() => () => window.clearTimeout(hideTimer.current), [])
  const controlsShown = variant === 'below' || shown || keepShown

  // ── Full screen (the frame, so the watermark and controls stay; iPhones fill the screen instead) ──
  useEffect(() => {
    const onChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null }
      const el = document.fullscreenElement ?? doc.webkitFullscreenElement ?? null
      setNativeFull(Boolean(el && el === frameRef.current))
    }
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('webkitfullscreenchange', onChange)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('webkitfullscreenchange', onChange)
    }
  }, [])
  useEffect(() => {
    if (!pseudoFull) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [pseudoFull])
  // Phones: turn to landscape in full screen where the browser allows it
  useEffect(() => {
    if (!nativeFull || !coarse) return
    const orientation = (typeof screen !== 'undefined' ? screen.orientation : undefined) as unknown as
      | { lock?: (to: string) => Promise<void>; unlock?: () => void }
      | undefined
    orientation?.lock?.('landscape').catch(() => {})
    return () => {
      try {
        orientation?.unlock?.()
      } catch {
        // Not supported: nothing to undo
      }
    }
  }, [nativeFull, coarse])
  const toggleFull = () => toggleFrameFullscreen(frameRef.current, videoRef.current, { active: pseudoFull, set: setPseudoFull })

  // ── Remembered settings: applied when the video is ready, and quality once the stream says its levels ──
  const applyPrefs = useCallback(() => {
    const p = prefsRef.current
    engine.setRate(p.rate)
    engine.setVolume(p.volume)
    engine.setMuted(p.muted)
  }, [engine])
  useEffect(() => {
    if (prefsLoaded && engine.ready()) applyPrefs()
  }, [prefsLoaded, applyPrefs, engine])

  const applyQuality = useCallback(
    (pref: QualityPref) => {
      if (!quality) return
      if (pref === 'auto') {
        quality.set(-1)
        return
      }
      const levels = quality.levels()
      if (!levels.length) return
      // The chosen size, or the nearest smaller one (a data saver never goes up)
      const fit = [...levels].sort((a, b) => b.height - a.height).find((l) => l.height <= pref) ?? levels.reduce((a, b) => (a.height < b.height ? a : b))
      quality.set(fit.index)
    },
    [quality]
  )
  useEffect(() => {
    if (quality && prefsLoaded && prefsRef.current.quality !== 'auto') applyQuality(prefsRef.current.quality)
  }, [quality, prefsLoaded, applyQuality])

  // ── Captions from the transcript ──
  const durationKey = Math.round(media.duration || lesson?.durationSec || 0)
  const cues = useMemo(
    () => (extras?.transcript?.timed ? buildCues(extras.transcript.segments, durationKey) : []),
    [extras?.transcript, durationKey]
  )
  const captionsAvailable = cues.length > 0
  const captionText = prefs.captions && captionsAvailable ? (cueAt(cues, media.time)?.text ?? null) : null

  useEffect(() => {
    if (!ripple) return
    const timer = setTimeout(() => setRipple(null), 650)
    return () => clearTimeout(timer)
  }, [ripple])

  const replay = () => {
    setEnded(false)
    setCountdown(null)
    seek(0)
    engine.play()
    setResumedChip(false)
  }

  const ctl: PlayerCtl = {
    toggle: () => {
      if (ended) replay()
      else if (engine.paused()) engine.play()
      else engine.pause()
      poke()
      window.setTimeout(refresh, 60)
    },
    skip: (by) => {
      const d = engine.duration()
      engine.seek(Math.max(0, Math.min(d > 0 ? d - 0.5 : Infinity, engine.time() + by)))
      setEnded(false)
      setCountdown(null)
      poke()
      refresh()
    },
    seekTo: (sec, final) => {
      engine.seek(sec, final)
      if (final) {
        setEnded(false)
        setCountdown(null)
      }
      refresh()
    },
    setRate: (rate) => {
      engine.setRate(rate)
      setPrefs({ rate })
      refresh()
    },
    setVolume: (volume) => {
      const to = Math.max(0, Math.min(1, volume))
      engine.setVolume(to)
      engine.setMuted(to === 0)
      setPrefs({ volume: to, muted: to === 0 })
      refresh()
    },
    toggleMute: () => {
      const muted = !engine.muted()
      if (!muted && engine.volume() === 0) engine.setVolume(0.5)
      engine.setMuted(muted)
      setPrefs({ muted, volume: engine.volume() })
      refresh()
    },
    toggleCaptions: () => setPrefs({ captions: !prefsRef.current.captions }),
    toggleFull,
    setQuality: (pref) => {
      setPrefs({ quality: pref })
      applyQuality(pref)
    },
    next: () => {
      if (next) onSelectLesson(next.id)
    },
    help: () => setHelp((h) => !h),
  }

  // ── Keyboard shortcuts: when the player has focus, or nothing else on the page does ──
  const keys = useRef({ ctl, help, pseudoFull, captionsAvailable, poke, isYoutube })
  useEffect(() => {
    keys.current = { ctl, help, pseudoFull, captionsAvailable, poke, isYoutube }
  })
  useEffect(() => {
    const run = (action: PlayerAction) => {
      const { ctl: c, captionsAvailable: canCaption, poke: show, isYoutube: yt } = keys.current
      show()
      switch (action.kind) {
        case 'toggle':
          return c.toggle()
        case 'skip':
          c.skip(action.by)
          if (!yt) setRipple({ side: action.by < 0 ? 'back' : 'forward', key: Date.now() })
          return
        case 'seekPct':
          return c.seekTo((engine.duration() * action.pct) / 100 - (action.pct === 100 ? 1 : 0), true)
        case 'volume':
          return c.setVolume((engine.muted() ? 0 : engine.volume()) + action.by)
        case 'mute':
          return c.toggleMute()
        case 'fullscreen':
          return c.toggleFull()
        case 'captions':
          if (canCaption) c.toggleCaptions()
          return
        case 'rate':
          return c.setRate(nextRate(engine.rate(), action.dir))
        case 'help':
          return c.help()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      const frame = frameRef.current
      if (!frame || e.defaultPrevented) return
      const target = e.target as HTMLElement | null
      const active = document.activeElement
      const inFrame = Boolean(active && frame.contains(active))
      if (!inFrame && active && active !== document.body) return
      if (e.key === 'Escape') {
        if (keys.current.help) setHelp(false)
        else if (keys.current.pseudoFull) setPseudoFull(false)
        return
      }
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (target?.closest('[role="slider"]') && /^(Arrow|Page|Home|End)/.test(e.key)) return
      if (target?.closest('button, a, [role="menuitem"], [role="menuitemradio"]') && (e.key === ' ' || e.key === 'Enter')) return
      const action = keyAction(e)
      if (!action) return
      e.preventDefault()
      run(action)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [engine])

  if (!lesson) return null

  // Ready to play: pick up where the learner left off, with the learner's speed and volume
  const restore = () => {
    applyPrefs()
    const duration = length()
    const at = restoreAt.current
    if (at > 5 && (!duration || at < duration - 10)) {
      seek(at)
      if (at === resumeAt && !retried.current) setResumedChip(true)
      if (duration) report(at / duration)
    }
    refresh()
  }

  const tick = () => {
    const duration = length()
    if (!duration) return
    const now = position()
    restoreAt.current = now
    report(markedDone.current ? 1 : now / duration)
    // Counts as watched near the end, so skipping the last seconds still completes it
    if (!markedDone.current && now >= duration - Math.min(15, duration * 0.05)) {
      markedDone.current = true
      save(true)
    } else if (Date.now() - lastSaved.current > SAVE_EVERY_MS) {
      save(false)
    }
  }

  const onEnded = () => {
    report(1)
    if (!markedDone.current) {
      markedDone.current = true
      save(true)
    }
    setEnded(true)
    if (next && !reduce) setCountdown(NEXT_COUNTDOWN)
  }

  // A link that expired mid-lesson (or a dropped connection): fetch a fresh one once and carry on
  // Protected streams: a fresh token (Convex re-checks access each time)
  const refreshStream = async () => (await getPlayback({ lessonId })).hls ?? null

  const onVideoError = () => {
    // hls.js reports its own errors (ProtectedStream); this is for the older file links
    if (stream) return
    if (retried.current) {
      setError('This lesson stopped playing. Check your connection and try again.')
      return
    }
    retried.current = true
    void load()
  }

  const startOver = () => {
    seek(0)
    engine.play()
    setResumedChip(false)
  }

  const onPlay = () => {
    played.current = true
    setEnded(false)
    setCountdown(null)
  }

  // Taps on our own videos: a click plays or pauses (double-click: full screen); on a phone a tap
  // shows or hides the controls and a double-tap on either side skips 10 seconds.
  // Whether a tap hides or shows is decided by what was on screen when the finger lifted: the
  // browser's follow-up events for the same tap (a mouse move, focus) mustn't count as "showing".
  const onTap = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const x = r.width ? (e.clientX - r.left) / r.width : 0.5
    const side: TapState['side'] = x < 0.35 ? 'back' : x > 0.65 ? 'forward' : 'mid'
    const now = Date.now()
    const t = tapRef.current
    window.clearTimeout(t.timer)
    if (side !== 'mid' && side === t.side && now - t.at < (t.chain ? 650 : 300)) {
      ctl.skip(side === 'back' ? -10 : 10)
      setRipple({ side, key: now })
      tapRef.current = { at: now, side, chain: true }
      return
    }
    const wasShown = shownRef.current && !engine.paused()
    const act = () => {
      if (wasShown) {
        window.clearTimeout(hideTimer.current)
        setShown(false)
      } else poke()
    }
    // The middle has no double-tap, so it answers at once; the sides wait to see if a second tap comes
    if (side === 'mid') {
      act()
      tapRef.current = { at: now, side, chain: false }
      return
    }
    tapRef.current = { at: now, side, chain: false, timer: window.setTimeout(act, 280) }
  }

  const hasMedia = isYoutube ? !error : Boolean((source || stream) && !error)
  const showBar = hasMedia && !(variant === 'overlay' && ended)
  const bar = showBar ? (
    <ControlBar
      media={media}
      ctl={ctl}
      variant={variant}
      shown={controlsShown}
      chapters={extras?.chapters ?? []}
      captions={{ available: captionsAvailable, on: prefs.captions }}
      quality={quality}
      qualityPref={prefs.quality}
      full={full}
      next={next ? { title: next.title } : null}
      rating={variant === 'overlay' ? <LessonRating lessonId={lessonId} variant="bar" onOpenChange={setRatingOpen} /> : undefined}
      coarse={coarse}
      onPinned={setPinned}
    />
  ) : null

  return (
    <div className="min-w-0">
      <div
        ref={frameRef}
        tabIndex={-1}
        role="region"
        aria-label={`Lesson video: ${lesson.title}. Press question mark for keyboard shortcuts.`}
        onPointerDownCapture={(e) => {
          lastPointer.current = e.pointerType
        }}
        // A real mouse moving shows the controls (phones send a fake mouse move after each tap: ignored)
        onPointerMove={
          variant === 'overlay'
            ? (e) => {
                if (e.pointerType === 'mouse') poke()
              }
            : undefined
        }
        // Keyboard focus on a control shows them; the frame itself taking focus from a tap doesn't
        onFocusCapture={
          variant === 'overlay'
            ? (e) => {
                if (e.target !== e.currentTarget) poke()
              }
            : undefined
        }
        className={cn(
          'group/frame relative overflow-hidden bg-rh-ink outline-none',
          full ? 'flex h-full w-full flex-col bg-black' : 'rounded-[1.5rem] shadow-soft sm:rounded-[1.75rem]',
          pseudoFull && 'fixed inset-0 z-[100] h-[100dvh] w-screen rounded-none',
          full && variant === 'overlay' && !controlsShown && 'cursor-none'
        )}
      >
        <div className={cn('relative', full ? 'min-h-0 flex-1' : 'aspect-video')}>
          {youtubeId && !error ? (
            <YoutubeFrame
              key={ytAttempt}
              videoId={youtubeId}
              playerRef={ytRef}
              onReady={restore}
              onTick={tick}
              onPlay={onPlay}
              onPause={() => !markedDone.current && save(false)}
              onEnded={onEnded}
              onError={setError}
            />
          ) : (source || stream) && !error ? (
            <video
              ref={videoRef}
              src={source ?? undefined}
              disablePictureInPicture
              poster={lesson.posterUrl ?? undefined}
              autoPlay
              playsInline
              preload="metadata"
              onContextMenu={(e) => e.preventDefault()}
              onLoadedMetadata={restore}
              onTimeUpdate={tick}
              onPause={() => !markedDone.current && save(false)}
              onPlay={onPlay}
              onEnded={onEnded}
              onError={onVideoError}
              onWaiting={() => (waitingRef.current = true)}
              onPlaying={() => (waitingRef.current = false)}
              onCanPlay={() => (waitingRef.current = false)}
              className="h-full w-full bg-rh-ink object-contain"
            />
          ) : (
            <>
              {lesson.posterUrl && (
                <Image
                  src={lesson.posterUrl}
                  loader={imagekitLoader}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 66vw, 100vw"
                  className="object-cover opacity-50"
                />
              )}
              {!error && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="h-8 w-8 animate-spin text-white" />
                </div>
              )}
            </>
          )}

          {/* Our own videos: taps and clicks on the picture */}
          {variant === 'overlay' && hasMedia && (
            <div
              className="absolute inset-0 z-[1]"
              aria-hidden
              onPointerUp={(e) => {
                if (e.pointerType === 'touch') onTap(e)
              }}
              onClick={() => {
                if (lastPointer.current === 'touch') return
                frameRef.current?.focus({ preventScroll: true })
                ctl.toggle()
              }}
              onDoubleClick={() => {
                if (lastPointer.current !== 'touch') toggleFull()
              }}
            />
          )}

          {variant === 'overlay' && <CaptionLine variant="overlay" text={captionText} raised={controlsShown && showBar} full={full} />}

          {variant === 'overlay' && hasMedia && media.paused && !ended && !media.waiting && media.duration > 0 && (
            <button
              type="button"
              onClick={() => {
                frameRef.current?.focus({ preventScroll: true })
                ctl.toggle()
              }}
              aria-label="Play"
              className={cn(
                'absolute left-1/2 top-1/2 z-[2] flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-rh-lime text-rh-ink transition hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60',
                full && 'sm:h-20 sm:w-20'
              )}
            >
              <Play className="ml-1 h-6 w-6" />
            </button>
          )}

          {variant === 'overlay' && hasMedia && media.waiting && !media.paused && (
            <div className="pointer-events-none absolute inset-0 z-[2] flex items-center justify-center">
              <Loader2 className="h-10 w-10 animate-spin text-white/90" />
            </div>
          )}

          {ripple && (
            <div
              key={ripple.key}
              className={cn('pointer-events-none absolute inset-y-0 z-[3] flex w-1/3 items-center justify-center', ripple.side === 'back' ? 'left-0' : 'right-0')}
            >
              <span className="flex flex-col items-center gap-1 rounded-full bg-black/50 px-4 py-3 text-xs font-semibold text-white">
                {ripple.side === 'back' ? <RotateCcw className="h-5 w-5" /> : <RotateCw className="h-5 w-5" />}
                10 seconds
              </span>
            </div>
          )}

          {stream && !error && (
            <ProtectedStream
              stream={stream}
              videoRef={videoRef}
              frameRef={frameRef}
              refresh={refreshStream}
              onFatal={setError}
              onTamper={() => setError('Playback paused: the name on the video was hidden. Reload the lesson to keep watching.')}
              onQuality={setQuality}
            />
          )}

          {resumedChip && (
            <div className="absolute left-3 top-3 z-[4] flex items-center gap-2 rounded-full bg-rh-ink/85 py-1.5 pl-3.5 pr-1.5 text-xs font-medium text-white backdrop-blur">
              Picked up at {formatClock(resumeAt)}
              <button type="button" onClick={startOver} className="rounded-full bg-white/15 px-2.5 py-1 font-semibold hover:bg-white/25">
                Start over
              </button>
            </div>
          )}

          {error && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-rh-ink/90 p-6 text-center">
              <p className="max-w-sm text-sm text-white/80">{error}</p>
              <button
                type="button"
                onClick={() => {
                  retried.current = false
                  setSource(null)
                  if (youtubeId) {
                    setError(null)
                    setYtAttempt((n) => n + 1)
                  } else void load()
                }}
                className={cn(pillLime, 'h-11')}
              >
                <RotateCcw className="h-4 w-4" /> Try again
              </button>
            </div>
          )}

          {ended && check && check.questions > 0 && !check.passed && onStartCheck && (
            <div className="absolute inset-0 z-[31] flex flex-col items-center justify-center overflow-y-auto bg-rh-ink/95 p-6 text-center text-white">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rh-lime text-rh-ink">
                <ClipboardCheck className="h-5 w-5" />
              </span>
              <p className={cn('mt-4 max-w-md text-xl leading-snug sm:text-2xl', displayFont)}>Check what you learnt</p>
              <p className="mt-1 text-sm text-white/60">
                {check.questions} quick {check.questions === 1 ? 'question' : 'questions'} · about a minute
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={onStartCheck} className={cn(pillLime, 'h-11')}>
                  Start the check
                </button>
                {next && (
                  <button type="button" onClick={() => onSelectLesson(next.id)} className="h-11 rounded-full px-5 text-sm font-semibold text-white/75 hover:text-white">
                    Skip to the next lesson
                  </button>
                )}
              </div>
            </div>
          )}

          {ended && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center overflow-y-auto bg-rh-ink/90 p-6 text-center text-white">
              <div className="mb-5 hidden sm:block">
                <LessonRating lessonId={lessonId} variant="end" onInteract={() => setCountdown(null)} />
              </div>
              {next ? (
                <>
                  <p className="text-sm text-white/60">Up next</p>
                  <p className={cn('mt-1 max-w-md text-xl leading-snug sm:text-2xl', displayFont)}>{next.title}</p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <button type="button" onClick={() => onSelectLesson(next.id)} className={cn(pillLime, 'h-11')}>
                      <Play className="h-3.5 w-3.5" />
                      {countdown !== null ? `Playing in ${countdown}` : 'Play next lesson'}
                    </button>
                    <button
                      type="button"
                      onClick={countdown !== null ? () => setCountdown(null) : replay}
                      className="h-11 rounded-full px-5 text-sm font-semibold text-white/75 hover:text-white"
                    >
                      {countdown !== null ? 'Stay here' : 'Watch again'}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-rh-lime text-rh-ink">
                    <Check className="h-5 w-5" />
                  </span>
                  <p className={cn('mt-4 max-w-md text-xl leading-snug sm:text-2xl', displayFont)}>
                    {finishedCourse || course.progress.isComplete ? `You’ve finished ${course.title}` : 'That’s the last lesson'}
                  </p>
                  <button type="button" onClick={replay} className="mt-5 h-11 rounded-full px-5 text-sm font-semibold text-white/75 hover:text-white">
                    Watch again
                  </button>
                </>
              )}
            </div>
          )}

          {help && variant === 'overlay' && <ShortcutsPanel onClose={() => setHelp(false)} />}

          {variant === 'overlay' && bar}
        </div>

        {/* YouTube lessons: captions, controls and shortcuts sit under the video, never over it */}
        {variant === 'below' && prefs.captions && captionsAvailable && <CaptionLine variant="below" text={captionText} raised={false} full={full} />}
        {variant === 'below' && bar}
        {variant === 'below' && help && <ShortcutsPanel inline onClose={() => setHelp(false)} />}
      </div>

      <div className="mt-6">
        <p className="text-sm text-rh-ink/55">
          Lesson {index + 1} of {course.lessons.length} · {formatLength(lesson.durationSec)}
        </p>
        <h1 className={cn('mt-1 text-[26px] leading-tight tracking-tight text-rh-ink sm:text-[32px]', displayFont)}>{lesson.title}</h1>
        {lesson.description && <p className="mt-3 max-w-2xl whitespace-pre-line text-[15px] leading-7 text-rh-ink/70">{lesson.description}</p>}

        <div className="mt-4">
          <LessonRating lessonId={lessonId} variant="inline" />
        </div>

        {check && check.questions > 0 && onStartCheck && (
          <button
            type="button"
            onClick={onStartCheck}
            className="mt-5 flex w-full max-w-md items-center gap-3 rounded-2xl border border-rh-ink/[0.08] bg-white px-4 py-3 text-left transition hover:border-rh-ink/25"
          >
            <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', check.passed ? 'bg-rh-lime text-rh-ink' : 'bg-rh-ink text-rh-lime')}>
              {check.passed ? <Check className="h-4 w-4" /> : <ClipboardCheck className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-rh-ink">Lesson check</span>
              <span className="block text-xs text-rh-ink/55">
                {check.passed
                  ? `Passed${check.bestPct !== null ? ` · best ${check.bestPct}%` : ''} · take it again any time`
                  : `${check.questions} ${check.questions === 1 ? 'question' : 'questions'} on this lesson`}
              </span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 text-rh-ink/40" />
          </button>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          {index > 0 && (
            <button type="button" onClick={() => onSelectLesson(course.lessons[index - 1].id)} className={cn(pillOutline, 'h-11')}>
              <ArrowLeft className="h-4 w-4" /> Previous
            </button>
          )}
          {next && (
            <button type="button" onClick={() => onSelectLesson(next.id)} className={cn(pillOutline, 'h-11')}>
              Next lesson <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function LessonPlayer({
  course,
  lessonId,
  startAt,
  onSelectLesson,
  onBack,
}: {
  course: VideoCourse
  lessonId: LessonId
  /** Open the lesson at this second (links back from exam answers and the tutor) */
  startAt?: number | null
  onSelectLesson: (id: LessonId) => void
  onBack: () => void
}) {
  const router = useRouter()
  const exams = useQuery(examApi.courseState, { courseId: course.id })
  const extras = useQuery(playerApi.extras, { lessonId })
  const startCheck = useMutation(examApi.startLessonCheck)
  const controls = useRef<PlayerControls | null>(null)
  const checkRow = exams?.lessonChecks.find((c) => c.lessonId === lessonId) ?? null
  const check = checkRow && exams?.settings.lessonChecks ? { questions: checkRow.questions, passed: checkRow.passed, bestPct: checkRow.bestPct } : null
  const onStartCheck = async () => {
    try {
      const id = await startCheck({ lessonId })
      router.push(examPath(id))
    } catch (err) {
      toast.error(errorMessage(err, 'Couldn’t start the check. Try again.'))
    }
  }
  const getTime = useCallback(() => controls.current?.time() ?? 0, [])
  // The current lesson's watched part, while it plays (dropped once the lesson counts as done)
  const [watch, setWatch] = useState<{ id: LessonId; fraction: number } | null>(null)
  const current = course.lessons.find((l) => l.id === lessonId)
  const live = watch && watch.id === lessonId && current && !current.done ? watch.fraction : null
  const fraction = courseFraction(course.progress, live)
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex max-w-full items-center gap-2 text-sm font-semibold text-rh-ink/60 transition hover:text-rh-ink"
      >
        <ArrowLeft className="h-4 w-4 shrink-0" />
        <span className="truncate">{course.title}</span>
      </button>

      <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0">
          <Stage
            key={lessonId}
            course={course}
            lessonId={lessonId}
            onSelectLesson={onSelectLesson}
            onWatch={(f) => setWatch({ id: lessonId, fraction: f })}
            startAt={startAt}
            controls={controls}
            check={check}
            onStartCheck={() => void onStartCheck()}
            extras={extras}
          />
          <LessonStudyPanel
            key={`study-${lessonId}`}
            lessonId={lessonId}
            words={extras?.transcript || extras?.chapters?.length ? <TranscriptPanel extras={extras} getTime={getTime} onSeek={(sec) => controls.current?.seek(sec, { scroll: false })} /> : null}
            tutor={<TutorPanel lessonId={lessonId} onSeek={(sec) => controls.current?.seek(sec)} getTime={getTime} />}
          />
        </div>

        <aside className="min-w-0 rounded-[1.75rem] bg-white p-4 shadow-soft lg:sticky lg:top-28">
          <div className="px-2 pb-3 pt-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-rh-ink">Lessons</span>
              <span className="tabular-nums text-rh-ink/55">
                {course.progress.completed} of {course.progress.total} done
              </span>
            </div>
            <ProgressBar value={fraction} className="mt-2.5" />
          </div>
          <div className="max-h-[60vh] overflow-y-auto lg:max-h-[calc(100vh-14rem)]">
            <LessonList course={course} currentId={lessonId} currentFraction={live ?? undefined} onSelect={onSelectLesson} />
          </div>
        </aside>
      </div>
    </div>
  )
}
