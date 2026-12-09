'use client'

/**
 * The lesson player's own controls (Dec 2026), the same on every browser and for both kinds of
 * lesson: our videos (protected HLS or a signed file) and YouTube lessons (YouTube's IFrame API with
 * its own controls hidden). Play, ±10 s, a timeline with chapters and a time preview, volume,
 * speed (remembered), captions from the lesson transcript, quality with a data saver (protected
 * videos), full screen and keyboard shortcuts. Rules are in lib/learn/player.ts.
 *
 * YouTube lessons: nothing is drawn over YouTube's player (their embed rules); the bar and the
 * captions sit under the video instead.
 */

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import {
  Captions,
  Check,
  Keyboard,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from '@/components/icons'
import { cn } from '@/lib/utils'
import { PLAYBACK_RATES, SHORTCUTS, chapterAt, formatRate, spokenTime, type Chapter } from '@/lib/learn/player'
import type { HlsQuality } from './ProtectedStream'
import { formatClock } from './videoApi'

// ─────────────────────────────────────────────────────────────────────────────
// One engine over both players
// ─────────────────────────────────────────────────────────────────────────────

/** The parts of YouTube's IFrame player the lesson uses. */
export type YouTubePlayer = {
  getCurrentTime: () => number
  getDuration: () => number
  getPlayerState: () => number
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  playVideo: () => void
  pauseVideo: () => void
  destroy: () => void
  getPlaybackRate: () => number
  setPlaybackRate: (rate: number) => void
  mute: () => void
  unMute: () => void
  isMuted: () => boolean
  getVolume: () => number
  setVolume: (volume: number) => void
  getVideoLoadedFraction: () => number
}

export const YT_ENDED = 0
export const YT_PLAYING = 1
export const YT_PAUSED = 2
export const YT_BUFFERING = 3

export type MediaEngine = {
  ready: () => boolean
  play: () => void
  pause: () => void
  paused: () => boolean
  time: () => number
  duration: () => number
  /** `final`: false while dragging the timeline (YouTube then skips loading the new spot) */
  seek: (sec: number, final?: boolean) => void
  rate: () => number
  setRate: (rate: number) => void
  volume: () => number
  setVolume: (volume: number) => void
  muted: () => boolean
  setMuted: (muted: boolean) => void
  buffered: () => number
  waiting: () => boolean
}

/** YouTube's player throws if asked things before it's ready; the lesson just carries on. */
function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn()
  } catch {
    return fallback
  }
}

/** One set of calls for whichever player the lesson uses; reads the refs on every call. */
export function createEngine(
  yt: { current: YouTubePlayer | null },
  video: { current: HTMLVideoElement | null },
  waiting: { current: boolean }
): MediaEngine {
  const p = () => yt.current
  const v = () => video.current
  return {
    ready: () => Boolean((p() && safe(() => p()!.getDuration() > 0, false)) || (v() && v()!.readyState >= 1)),
    play: () => {
      if (p()) safe(() => p()!.playVideo(), undefined)
      else void v()?.play().catch(() => {})
    },
    pause: () => {
      if (p()) safe(() => p()!.pauseVideo(), undefined)
      else v()?.pause()
    },
    paused: () => {
      if (p()) {
        const state = safe(() => p()!.getPlayerState(), YT_PAUSED)
        return state !== YT_PLAYING && state !== YT_BUFFERING
      }
      return v()?.paused ?? true
    },
    time: () => (p() ? safe(() => p()!.getCurrentTime(), 0) : (v()?.currentTime ?? 0)),
    duration: () => {
      const d = p() ? safe(() => p()!.getDuration(), 0) : (v()?.duration ?? 0)
      return Number.isFinite(d) ? d : 0
    },
    seek: (sec, final = true) => {
      const to = Math.max(0, sec)
      if (p()) safe(() => p()!.seekTo(to, final), undefined)
      else if (v()) v()!.currentTime = to
    },
    rate: () => (p() ? safe(() => p()!.getPlaybackRate(), 1) : (v()?.playbackRate ?? 1)),
    setRate: (rate) => {
      if (p()) safe(() => p()!.setPlaybackRate(rate), undefined)
      else if (v()) v()!.playbackRate = rate
    },
    volume: () => (p() ? safe(() => p()!.getVolume() / 100, 1) : (v()?.volume ?? 1)),
    setVolume: (volume) => {
      const to = Math.max(0, Math.min(1, volume))
      if (p()) safe(() => p()!.setVolume(Math.round(to * 100)), undefined)
      else if (v()) v()!.volume = to
    },
    muted: () => (p() ? safe(() => p()!.isMuted(), false) : (v()?.muted ?? false)),
    setMuted: (muted) => {
      if (p()) safe(() => (muted ? p()!.mute() : p()!.unMute()), undefined)
      else if (v()) v()!.muted = muted
    },
    buffered: () => {
      if (p()) return safe(() => p()!.getVideoLoadedFraction() * p()!.getDuration(), 0)
      const el = v()
      if (!el || el.buffered.length === 0) return 0
      const now = el.currentTime
      for (let i = 0; i < el.buffered.length; i++) {
        if (el.buffered.start(i) <= now + 0.5 && now <= el.buffered.end(i)) return el.buffered.end(i)
      }
      return el.buffered.end(el.buffered.length - 1)
    },
    waiting: () => (p() ? safe(() => p()!.getPlayerState() === YT_BUFFERING, false) : waiting.current),
  }
}

export type MediaSnapshot = {
  paused: boolean
  time: number
  duration: number
  buffered: number
  rate: number
  volume: number
  muted: boolean
  waiting: boolean
}

const EMPTY: MediaSnapshot = { paused: true, time: 0, duration: 0, buffered: 0, rate: 1, volume: 1, muted: false, waiting: false }

function same(a: MediaSnapshot, b: MediaSnapshot) {
  return (
    a.paused === b.paused &&
    Math.abs(a.time - b.time) < 0.2 &&
    Math.abs(a.duration - b.duration) < 0.5 &&
    Math.abs(a.buffered - b.buffered) < 0.5 &&
    a.rate === b.rate &&
    Math.abs(a.volume - b.volume) < 0.01 &&
    a.muted === b.muted &&
    a.waiting === b.waiting
  )
}

/** What the player is doing, read four times a second (YouTube has no time events). */
export function useMediaState(engine: MediaEngine, durationHint: number): [MediaSnapshot, () => void] {
  const [snap, setSnap] = useState<MediaSnapshot>(() => ({ ...EMPTY, duration: durationHint }))
  const read = useCallback(() => {
    const next: MediaSnapshot = {
      paused: engine.paused(),
      time: engine.time(),
      duration: engine.duration() || durationHint,
      buffered: engine.buffered(),
      rate: engine.rate(),
      volume: engine.volume(),
      muted: engine.muted(),
      waiting: engine.waiting(),
    }
    setSnap((prev) => (same(prev, next) ? prev : next))
  }, [engine, durationHint])
  useEffect(() => {
    const timer = window.setInterval(read, 250)
    return () => window.clearInterval(timer)
  }, [read])
  return [snap, read]
}

// ─────────────────────────────────────────────────────────────────────────────
// Remembered settings (this browser only)
// ─────────────────────────────────────────────────────────────────────────────

export type QualityPref = 'auto' | number
export type PlayerPrefs = { rate: number; volume: number; muted: boolean; captions: boolean; quality: QualityPref }

const PREFS_KEY = 'rh-learn-player'
const DEFAULT_PREFS: PlayerPrefs = { rate: 1, volume: 1, muted: false, captions: false, quality: 'auto' }

function readPrefs(): PlayerPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<PlayerPrefs>
    return {
      rate: PLAYBACK_RATES.some((r) => r === raw.rate) ? (raw.rate as number) : 1,
      volume: typeof raw.volume === 'number' ? Math.max(0, Math.min(1, raw.volume)) : 1,
      muted: raw.muted === true,
      captions: raw.captions === true,
      quality: typeof raw.quality === 'number' && raw.quality > 0 ? raw.quality : 'auto',
    }
  } catch {
    return DEFAULT_PREFS
  }
}

/** Speed, volume, captions and quality, kept in this browser (read after mount: no SSR mismatch). */
export function usePlayerPrefs(): [PlayerPrefs, (patch: Partial<PlayerPrefs>) => void, boolean] {
  const [prefs, setPrefs] = useState<PlayerPrefs>(DEFAULT_PREFS)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    setPrefs(readPrefs())
    setLoaded(true)
  }, [])
  const update = useCallback((patch: Partial<PlayerPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      try {
        window.localStorage.setItem(PREFS_KEY, JSON.stringify(next))
      } catch {
        // Private windows: the setting lasts for this lesson only
      }
      return next
    })
  }, [])
  return [prefs, update, loaded]
}

/** Touch screens (no hover): volume is the phone's buttons, menus open on tap. */
export function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(hover: none) and (pointer: coarse)')
    const set = () => setCoarse(mq.matches)
    set()
    mq.addEventListener?.('change', set)
    return () => mq.removeEventListener?.('change', set)
  }, [])
  return coarse
}

// ─────────────────────────────────────────────────────────────────────────────
// Pieces
// ─────────────────────────────────────────────────────────────────────────────

export type PlayerCtl = {
  toggle: () => void
  skip: (by: number) => void
  seekTo: (sec: number, final: boolean) => void
  setRate: (rate: number) => void
  setVolume: (volume: number) => void
  toggleMute: () => void
  toggleCaptions: () => void
  toggleFull: () => void
  setQuality: (pref: QualityPref) => void
  next: () => void
  help: () => void
}

function BarButton({
  label,
  onClick,
  children,
  className,
  pressed,
  expanded,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  className?: string
  pressed?: boolean
  expanded?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      className={cn(
        'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white/90 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
        className
      )}
    >
      {children}
    </button>
  )
}

/** Skip icon with the seconds inside the arrow, like most video players. */
function SkipIcon({ back }: { back: boolean }) {
  const Icon = back ? RotateCcw : RotateCw
  return (
    <span className="relative flex items-center justify-center">
      <Icon className="h-[19px] w-[19px]" />
      <span className="absolute pt-px text-[7px] font-bold leading-none" aria-hidden>
        10
      </span>
    </span>
  )
}

/** A horizontal slider driven by pointer (drag) and keys, for the timeline and the volume. */
function useDragSlider(onValue: (fraction: number, final: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || r.width === 0) return 0
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width))
  }
  const handlers = {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      setDragging(true)
      onValue(at(e.clientX), false)
    },
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (dragging) onValue(at(e.clientX), false)
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!dragging) return
      setDragging(false)
      onValue(at(e.clientX), true)
    },
    onPointerCancel: () => setDragging(false),
  }
  return { ref, dragging, handlers, at }
}

export function Timeline({
  time,
  duration,
  buffered,
  chapters,
  onSeek,
  onDrag,
}: {
  time: number
  duration: number
  buffered: number
  chapters: readonly Chapter[]
  onSeek: (sec: number, final: boolean) => void
  onDrag?: (dragging: boolean) => void
}) {
  const [scrub, setScrub] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const lastSeek = useRef(0)
  const slider = useDragSlider((fraction, final) => {
    const sec = fraction * duration
    if (final) {
      setScrub(null)
      onSeek(sec, true)
      return
    }
    setScrub(sec)
    // Live preview while dragging, at most every 120 ms
    const now = Date.now()
    if (now - lastSeek.current > 120) {
      lastSeek.current = now
      onSeek(sec, false)
    }
  })
  useEffect(() => {
    onDrag?.(slider.dragging)
  }, [slider.dragging, onDrag])

  const current = scrub ?? time
  const pct = (sec: number) => (duration > 0 ? `${Math.min(100, Math.max(0, (sec / duration) * 100))}%` : '0%')
  const hoverChapter = hover !== null ? chapterAt(chapters, hover) : -1

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, PageDown: -60, PageUp: 60 }[e.key]
    if (step !== undefined) onSeek(Math.max(0, Math.min(duration, time + step)), true)
    else if (e.key === 'Home') onSeek(0, true)
    else if (e.key === 'End') onSeek(Math.max(0, duration - 1), true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div
      ref={slider.ref}
      role="slider"
      tabIndex={0}
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(current)}
      aria-valuetext={`${spokenTime(current)} of ${spokenTime(duration)}`}
      onKeyDown={onKeyDown}
      {...slider.handlers}
      onPointerMove={(e) => {
        if (e.pointerType === 'mouse') setHover(slider.at(e.clientX) * duration)
        slider.handlers.onPointerMove(e)
      }}
      onPointerLeave={() => setHover(null)}
      className="group/track relative flex h-5 cursor-pointer touch-none items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime"
    >
      <div className={cn('relative w-full overflow-hidden rounded-full bg-white/25 transition-[height]', slider.dragging ? 'h-1.5' : 'h-1 group-hover/track:h-1.5')}>
        <div className="absolute inset-y-0 left-0 bg-white/35" style={{ width: pct(buffered) }} />
        {hover !== null && <div className="absolute inset-y-0 left-0 bg-white/25" style={{ width: pct(hover) }} />}
        <div className="absolute inset-y-0 left-0 bg-rh-lime" style={{ width: pct(current) }} />
        {duration > 0 &&
          chapters.slice(1).map((c) => (
            <span key={c.at} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-black/80" style={{ left: pct(c.at) }} aria-hidden />
          ))}
      </div>
      <span
        className={cn(
          'pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-rh-lime transition-transform',
          slider.dragging ? 'scale-100' : 'scale-0 group-hover/track:scale-100 group-focus-visible/track:scale-100'
        )}
        style={{ left: pct(current) }}
        aria-hidden
      />
      {(hover !== null || scrub !== null) && duration > 0 && (
        <div
          className="pointer-events-none absolute bottom-6 -translate-x-1/2 whitespace-nowrap rounded-lg bg-rh-ink/95 px-2 py-1 text-center text-[11px] font-semibold tabular-nums text-white"
          style={{ left: `clamp(2.5rem, ${pct(scrub ?? hover ?? 0)}, calc(100% - 2.5rem))` }}
        >
          {hoverChapter >= 0 && scrub === null && <span className="block max-w-[11rem] truncate font-medium text-white/70">{chapters[hoverChapter].title}</span>}
          {formatClock(scrub ?? hover ?? 0)}
        </div>
      )}
    </div>
  )
}

function VolumeControl({ volume, muted, coarse, ctl }: { volume: number; muted: boolean; coarse: boolean; ctl: PlayerCtl }) {
  const level = muted ? 0 : volume
  const Icon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2
  const slider = useDragSlider((fraction) => ctl.setVolume(fraction))
  return (
    <div className="group/volume flex items-center">
      <BarButton label={muted || volume === 0 ? 'Unmute (M)' : 'Mute (M)'} onClick={ctl.toggleMute}>
        <Icon className="h-[18px] w-[18px]" />
      </BarButton>
      {!coarse && (
        <div
          ref={slider.ref}
          role="slider"
          tabIndex={0}
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(level * 100)}
          onKeyDown={(e) => {
            const step = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[e.key]
            if (step === undefined) return
            e.preventDefault()
            e.stopPropagation()
            ctl.setVolume(level + step)
          }}
          {...slider.handlers}
          className="relative hidden h-5 w-0 cursor-pointer touch-none items-center overflow-hidden rounded transition-[width,margin] duration-200 focus-visible:w-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime group-hover/volume:mr-1 group-hover/volume:w-16 sm:flex"
        >
          <div className="relative h-1 w-full rounded-full bg-white/25">
            <div className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${level * 100}%` }} />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * A menu above the buttons (over our own videos; it may cover the timeline), or, under a YouTube
 * video, a panel inside the bar (nothing goes over YouTube's player).
 */
function MenuPanel({ title, children, onClose, inline }: { title: string; children: ReactNode; onClose: () => void; inline: boolean }) {
  return (
    <div
      role="menu"
      aria-label={title}
      className={cn(
        'text-white',
        inline
          ? 'mb-1 mt-0.5 rounded-2xl bg-white/[0.06] p-1.5'
          : 'absolute bottom-[calc(100%+0.25rem)] right-0 z-30 max-h-[11.5rem] w-56 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl bg-rh-ink/95 p-1.5 shadow-lg backdrop-blur sm:max-h-80'
      )}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <p className="px-2.5 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-white/50">{title}</p>
      {children}
    </div>
  )
}

function MenuItem({ checked, onClick, children }: { checked?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role={checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={checked}
      onClick={onClick}
      className="flex h-8 w-full items-center justify-between gap-3 rounded-xl px-2.5 text-left text-sm transition hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
    >
      <span className="flex min-w-0 items-center gap-2 truncate">{children}</span>
      {checked && <Check className="h-3.5 w-3.5 shrink-0 text-rh-lime" />}
    </button>
  )
}

type Menu = 'speed' | 'settings' | null

export function ControlBar({
  media,
  ctl,
  variant,
  shown,
  chapters,
  captions,
  quality,
  qualityPref,
  full,
  next,
  rating,
  coarse,
  onPinned,
}: {
  media: MediaSnapshot
  ctl: PlayerCtl
  /** overlay: on our own videos (fades while playing). below: under a YouTube video, always shown */
  variant: 'overlay' | 'below'
  shown: boolean
  chapters: readonly Chapter[]
  captions: { available: boolean; on: boolean }
  quality: HlsQuality | null
  qualityPref: QualityPref
  full: boolean
  next: { title: string } | null
  rating?: ReactNode
  coarse: boolean
  /** A menu is open or the timeline is being dragged: keep the controls showing */
  onPinned: (pinned: boolean) => void
}) {
  const [menu, setMenu] = useState<Menu>(null)
  const [dragging, setDragging] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    onPinned(menu !== null || dragging)
  }, [menu, dragging, onPinned])

  // A tap or click anywhere else closes the open menu
  useEffect(() => {
    if (!menu) return
    const close = (e: PointerEvent) => {
      if (!barRef.current?.contains(e.target as Node)) setMenu(null)
    }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [menu])

  const toggleMenu = (m: Exclude<Menu, null>) => setMenu((cur) => (cur === m ? null : m))
  const chapter = chapterAt(chapters, media.time)
  const levels = quality?.levels() ?? []
  const lowest = levels.length ? Math.min(...levels.map((l) => l.height)) : 0
  const autoHeight = quality && quality.isAuto() ? levels.find((l) => l.index === quality.current())?.height : undefined
  const showSettings = levels.length > 1 || !coarse
  const inline = variant === 'below'

  const menus = (
    <>
      {menu === 'speed' && (
        <MenuPanel title="Speed" inline={inline} onClose={() => setMenu(null)}>
          <div className="grid grid-cols-3 gap-1 p-0.5">
            {PLAYBACK_RATES.map((r) => {
              const on = Math.abs(media.rate - r) < 0.01
              return (
                <button
                  key={r}
                  type="button"
                  role="menuitemradio"
                  aria-checked={on}
                  onClick={() => {
                    ctl.setRate(r)
                    setMenu(null)
                  }}
                  className={cn(
                    'h-8 rounded-xl text-sm font-semibold tabular-nums transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
                    on ? 'bg-rh-lime text-rh-ink' : 'bg-white/[0.06] text-white hover:bg-white/15'
                  )}
                >
                  {formatRate(r)}
                </button>
              )
            })}
          </div>
        </MenuPanel>
      )}
      {menu === 'settings' && (
        <MenuPanel title={levels.length > 1 ? 'Quality' : 'Player'} inline={inline} onClose={() => setMenu(null)}>
          {levels.length > 1 && (
            <>
              <MenuItem
                checked={qualityPref === 'auto'}
                onClick={() => {
                  ctl.setQuality('auto')
                  setMenu(null)
                }}
              >
                Auto{autoHeight ? <span className="text-white/50">{autoHeight}p</span> : null}
              </MenuItem>
              {[...levels]
                .sort((a, b) => b.height - a.height)
                .map((l) => (
                  <MenuItem
                    key={l.index}
                    checked={qualityPref === l.height}
                    onClick={() => {
                      ctl.setQuality(l.height)
                      setMenu(null)
                    }}
                  >
                    {l.height}p{l.height === lowest ? <span className="text-white/50">Data saver</span> : null}
                  </MenuItem>
                ))}
            </>
          )}
          {!coarse && (
            <>
              {levels.length > 1 && <div className="mx-3 my-1 h-px bg-white/10" />}
              <MenuItem
                onClick={() => {
                  setMenu(null)
                  ctl.help()
                }}
              >
                <Keyboard className="h-3.5 w-3.5 text-white/60" /> Keyboard shortcuts
              </MenuItem>
            </>
          )}
        </MenuPanel>
      )}
    </>
  )

  return (
    <div
      ref={barRef}
      className={cn(
        variant === 'overlay'
          ? cn('absolute inset-x-0 bottom-0 z-20 transition-opacity duration-200', shown ? 'opacity-100' : 'pointer-events-none opacity-0')
          : 'relative z-20 bg-rh-ink'
      )}
    >
      {variant === 'overlay' && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/80 via-black/35 to-transparent" aria-hidden />
      )}
      <div className={cn('relative px-2.5 sm:px-3.5', variant === 'overlay' ? 'pb-1.5 pt-8' : 'pb-1.5 pt-1.5')}>
        <div className="px-1">
          <Timeline time={media.time} duration={media.duration} buffered={media.buffered} chapters={chapters} onSeek={ctl.seekTo} onDrag={setDragging} />
        </div>
        <div className="relative flex items-center gap-0.5 text-white">
          <BarButton label={media.paused ? 'Play (K)' : 'Pause (K)'} onClick={ctl.toggle}>
            {media.paused ? <Play className="h-[18px] w-[18px]" /> : <Pause className="h-[18px] w-[18px]" />}
          </BarButton>
          <BarButton label="Back 10 seconds (J)" onClick={() => ctl.skip(-10)} className="hidden min-[400px]:flex">
            <SkipIcon back />
          </BarButton>
          <BarButton label="Forward 10 seconds (L)" onClick={() => ctl.skip(10)} className="hidden min-[400px]:flex">
            <SkipIcon back={false} />
          </BarButton>
          {next && (
            <BarButton label={`Next lesson: ${next.title}`} onClick={ctl.next} className="hidden sm:flex">
              <SkipForward className="h-4 w-4" />
            </BarButton>
          )}
          <VolumeControl volume={media.volume} muted={media.muted} coarse={coarse} ctl={ctl} />
          <span className="ml-1 shrink-0 text-xs font-medium tabular-nums text-white/90">
            {formatClock(media.time)}
            <span className="text-white/50"> / {formatClock(media.duration)}</span>
          </span>
          {chapter >= 0 && (
            <span className="ml-2 hidden min-w-0 truncate text-xs text-white/65 md:block" title={chapters[chapter].title}>
              · {chapters[chapter].title}
            </span>
          )}

          <div className="ml-auto flex shrink-0 items-center gap-0.5">
            {rating && <div className="hidden sm:block">{rating}</div>}
            {captions.available && (
              <BarButton
                label={captions.on ? 'Captions off (C)' : 'Captions on (C)'}
                onClick={ctl.toggleCaptions}
                pressed={captions.on}
                className={cn(captions.on && 'after:absolute after:bottom-1 after:left-2.5 after:right-2.5 after:h-0.5 after:rounded-full after:bg-rh-lime')}
              >
                <Captions className="h-[18px] w-[18px]" />
              </BarButton>
            )}
            <button
              type="button"
              onClick={() => toggleMenu('speed')}
              aria-label={`Speed: ${formatRate(media.rate)}`}
              title="Speed (< and >)"
              aria-expanded={menu === 'speed'}
              aria-haspopup="menu"
              className={cn(
                'flex h-9 min-w-[2.75rem] shrink-0 items-center justify-center rounded-full px-2 text-xs font-semibold tabular-nums transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime',
                media.rate !== 1 ? 'text-rh-lime' : 'text-white/90'
              )}
            >
              {formatRate(media.rate)}
            </button>
            {showSettings && (
              <BarButton label="Settings" onClick={() => toggleMenu('settings')} expanded={menu === 'settings'}>
                <Settings className={cn('h-[17px] w-[17px] transition-transform duration-300', menu === 'settings' && 'rotate-45')} />
              </BarButton>
            )}
            <BarButton label={full ? 'Exit full screen (F)' : 'Full screen (F)'} onClick={ctl.toggleFull}>
              {full ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </BarButton>
          </div>
          {!inline && menus}
        </div>
        {inline && menus}
      </div>
    </div>
  )
}

/** The caption line: over our videos (above the bar when it shows), or in a band under YouTube. */
export function CaptionLine({ text, variant, raised, full }: { text: string | null; variant: 'overlay' | 'below'; raised: boolean; full: boolean }) {
  if (variant === 'below') {
    return (
      <div className="flex min-h-[3.25rem] items-center justify-center bg-black px-4 py-2" aria-live="off">
        <p className={cn('max-w-3xl text-center font-medium leading-snug text-white', full ? 'text-lg sm:text-2xl' : 'text-[13px] sm:text-base')}>{text ?? ''}</p>
      </div>
    )
  }
  if (!text) return null
  return (
    <div
      className={cn('pointer-events-none absolute inset-x-0 z-10 flex justify-center px-4 transition-[bottom] duration-200', raised ? 'bottom-[5.25rem]' : 'bottom-6')}
      aria-live="off"
    >
      <p
        className={cn(
          'max-w-[min(92%,46rem)] rounded-lg bg-black/75 px-3 py-1.5 text-center font-medium leading-snug text-white',
          full ? 'text-lg sm:text-2xl' : 'text-[13px] sm:text-base'
        )}
      >
        {text}
      </p>
    </div>
  )
}

export function ShortcutsPanel({ onClose, inline }: { onClose: () => void; inline?: boolean }) {
  return (
    <div className={cn(inline ? 'bg-rh-ink px-3 pb-3' : 'absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4')} onClick={onClose}>
      <div
        role="dialog"
        aria-label="Keyboard shortcuts"
        className={cn('max-h-full w-full overflow-y-auto rounded-2xl text-white', inline ? 'bg-white/[0.06] p-4' : 'max-w-sm bg-rh-ink p-5')}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="text-base font-semibold">Keyboard shortcuts</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <dl className="mt-3 space-y-1.5 text-sm">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="flex items-baseline justify-between gap-4">
              <dt className="shrink-0 rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold">{s.keys}</dt>
              <dd className="text-right text-white/75">{s.does}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  )
}
