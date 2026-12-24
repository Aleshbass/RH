"use client";

/**
 * Joy's clip for the current question (build prompt P7). One visible player, reused for every
 * question so the first Start tap unlocks sound for the rest of the check.
 *
 * Delivery (lib/care/clips/delivery.ts, 24 Dec 2026): Cloudinary clips play as one small progressive
 * MP4 sized for the connection (540p, or 360p when slow or saving data; Joy's voice alone in
 * "Sound and picture"), which starts as soon as the first bytes arrive and is often already in the
 * cache. If that file fails, the clip's HLS stream is tried (Safari natively, elsewhere the light
 * hls.js build, loaded only then), and after that the text card.
 *
 * - Captions are on by default (many members watch muted): the clip's script, which is exactly what
 *   Joy says, shown over the video.
 * - Data saver caps the quality (about 480p), "sound and picture" plays the lowest quality behind a
 *   still image, and text-only shows no player at all (the parent doesn't render it).
 * - Signals go up to the session flow: playing, ended, error, timeout (no start within 8 s),
 *   blocked (the browser refused to play without a tap), question_time, stall.
 * No member data is sent to the video host: the manifest URL is the clip's, shared by every member.
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { Captions, Loader2, Play, RotateCcw, Volume2, VolumeX } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { CLIP_START_TIMEOUT_MS, type ClipPhase } from "@/lib/care/session/flow";
import type { ClipView } from "@/lib/care/session/view";
import { cueAt } from "@/lib/care/clips/captions";
import { connectionHint, fastClipUrl, pickClipQuality } from "@/lib/care/clips/delivery";

export type Saver = "standard" | "low" | "audio" | "text";
export type PlayerSignal = "playing" | "ended" | "error" | "timeout" | "blocked" | "question_time" | "stall";
export type GuidePlayerHandle = { play: () => void; replay: () => void };

type HlsLike = { destroy: () => void; autoLevelCapping: number };

type Props = {
  clip: ClipView;
  phase: ClipPhase;
  saver: Saver;
  autoplay: boolean;
  captionsOn: boolean;
  muted: boolean;
  caption: string | null;
  showQuestionAtSec: number | null;
  onSignal: (signal: PlayerSignal, info?: { ms?: number }) => void;
  onToggleCaptions: () => void;
  onToggleMute: () => void;
};

const QUALITY_CAP_HEIGHT = 480;

export const GuidePlayer = forwardRef<GuidePlayerHandle, Props>(function GuidePlayer(
  { clip, phase, saver, autoplay, captionsOn, muted, caption, showQuestionAtSec, onSignal, onToggleCaptions, onToggleMute },
  ref
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const signal = useRef(onSignal);
  signal.current = onSignal;
  const autoplayRef = useRef(autoplay);
  autoplayRef.current = autoplay;
  const questionAt = useRef(showQuestionAtSec);
  questionAt.current = showQuestionAtSec;
  // Timed captions: the phrase Joy is saying right now
  const [cueText, setCueText] = useState<string | null>(null);

  const tryPlay = () => {
    const video = videoRef.current;
    if (!video) return;
    video.play().catch((err: unknown) => {
      const name = (err as { name?: string })?.name;
      if (name === "NotAllowedError") signal.current("blocked");
      else if (name !== "AbortError") signal.current("error");
    });
  };

  useImperativeHandle(ref, () => ({
    play: tryPlay,
    replay: () => {
      const video = videoRef.current;
      if (!video) return;
      video.currentTime = 0;
      tryPlay();
    },
  }));

  // Load the clip (and play it once the check has started)
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let hls: HlsLike | null = null;
    let cancelled = false;
    let started = false;
    let askedQuestion = false;
    let stallAt: number | null = null;
    const t0 = performance.now();
    const timer = window.setTimeout(() => {
      if (!started && !cancelled) signal.current("timeout");
    }, CLIP_START_TIMEOUT_MS);

    const onPlaying = () => {
      if (!started) {
        started = true;
        window.clearTimeout(timer);
        signal.current("playing", { ms: performance.now() - t0 });
      } else signal.current("playing");
      if (stallAt !== null) {
        signal.current("stall", { ms: performance.now() - stallAt });
        stallAt = null;
      }
    };
    const onWaiting = () => {
      if (started) stallAt = performance.now();
    };
    const onEnded = () => signal.current("ended");
    // The quick progressive file first; HLS only if it fails
    const quality = pickClipQuality(saver, connectionHint());
    const fastUrl = quality ? fastClipUrl(clip.playbackUrl, quality) : null;
    let usingFast = false;
    const onError = () => {
      if (usingFast && !cancelled) {
        usingFast = false;
        video.removeAttribute("src");
        video.load();
        startHls();
        return;
      }
      signal.current("error");
    };
    const cues = clip.cues;
    let raf = 0;
    let lastCue: string | null = null;
    setCueText(null);
    const showCue = () => {
      const text = cues ? (cueAt(cues, video.currentTime)?.t ?? null) : null;
      if (text !== lastCue) {
        lastCue = text;
        setCueText(text);
      }
    };
    // Every frame while playing, so the words change with Joy's voice (timeupdate is only ~4 a second)
    const tick = () => {
      showCue();
      if (!video.paused && !video.ended) raf = requestAnimationFrame(tick);
    };
    const onTime = () => {
      showCue();
      const at = questionAt.current;
      if (at !== null && !askedQuestion && video.currentTime >= at) {
        askedQuestion = true;
        signal.current("question_time");
      }
    };
    const onPlayCues = () => {
      cancelAnimationFrame(raf);
      if (cues) raf = requestAnimationFrame(tick);
    };
    video.addEventListener("playing", onPlaying);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);
    video.addEventListener("timeupdate", onTime);
    video.addEventListener("playing", onPlayCues);

    const ready = () => {
      if (!cancelled && autoplayRef.current) tryPlay();
    };
    // hls.js wherever Media Source exists. Newer Chrome and Edge say they play HLS themselves but
    // refuse some streams (Cloudinary's fMP4 parts gave error 4 on 18 Dec 2026); iPhones have no
    // MediaSource and use Safari's own player, which plays them.
    const nativeHls = !!video.canPlayType("application/vnd.apple.mpegurl");
    const playNative = () => {
      video.src = clip.playbackUrl;
      ready();
    };
    // An arrow function (not a declaration), so TypeScript keeps knowing the video element exists
    const startHls = () => {
      if (nativeHls && typeof window.MediaSource === "undefined") {
        playNative();
        return;
      }
      import("hls.js/light")
        .then(({ default: Hls }) => {
          if (cancelled) return;
          if (!Hls.isSupported()) return nativeHls ? playNative() : signal.current("error");
          const instance = new Hls({ capLevelToPlayerSize: true, startLevel: saver === "standard" ? -1 : 0, maxBufferLength: 12, backBufferLength: 10 });
          hls = instance;
          instance.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
            if (saver === "standard") return;
            const capped = data.levels.reduce((best, l, i) => (l.height && l.height <= QUALITY_CAP_HEIGHT ? i : best), 0);
            instance.autoLevelCapping = saver === "audio" ? 0 : capped;
          });
          instance.on(Hls.Events.ERROR, (_e, data) => {
            if (data.fatal) signal.current("error");
          });
          instance.loadSource(clip.playbackUrl);
          instance.attachMedia(video);
          ready();
        })
        .catch(() => signal.current("error"));
    };

    if (fastUrl) {
      usingFast = true;
      video.src = fastUrl;
      ready();
    } else {
      startHls();
    }

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("playing", onPlayCues);
      cancelAnimationFrame(raf);
      hls?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
    // A new clip URL (or quality setting) reloads; the same clip carrying over from Start does not,
    // and one URL always has the same captions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.playbackUrl, saver]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  const audioOnly = saver === "audio";

  return (
    <div className="relative mx-auto overflow-hidden rounded-[28px] bg-[#f3f7fa] shadow-[0_24px_50px_-30px_rgba(11,19,18,0.5)]" style={{ aspectRatio: "9 / 16", height: "min(65vh, calc((min(100vw, 460px) - 2rem) * 16 / 9))" }}>
      <video
        ref={videoRef}
        playsInline
        // Standard: buffer ahead (the first clip loads while the start screen is up). Saving data: only on play.
        preload={saver === "standard" ? "auto" : "none"}
        poster={clip.thumbnailUrl ?? undefined}
        aria-label="Joy, your guide, explains this step. The same words are written on the screen."
        className={audioOnly ? "pointer-events-none absolute inset-0 h-full w-full opacity-0" : "absolute inset-0 h-full w-full object-cover"}
      />
      {audioOnly && (
        <div className="absolute inset-0 flex items-center justify-center">
          {clip.thumbnailUrl ? (
            <Image src={clip.thumbnailUrl} alt="" fill unoptimized className="object-cover" />
          ) : (
            <JoyFace size={120} className="ring-4 ring-white/20" />
          )}
        </div>
      )}
      {clip.placeholder && (
        <p className="absolute left-0 right-0 top-3 mx-auto w-max rounded-full bg-amber-400 px-3 py-1 text-xs font-bold tracking-wide text-rh-ink">PLACEHOLDER CLIP</p>
      )}
      {phase === "loading" && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/85">
            <Loader2 className="h-7 w-7 animate-spin text-rh-ink/70" aria-label="Loading Joy's clip" />
          </span>
        </div>
      )}
      {phase === "blocked" && (
        <button
          type="button"
          onClick={tryPlay}
          className="absolute inset-0 m-auto flex h-24 w-24 items-center justify-center rounded-full bg-white text-rh-ink shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
          aria-label="Play Joy's clip"
        >
          <Play className="ml-1 h-10 w-10" aria-hidden />
        </button>
      )}
      {captionsOn && phase !== "loading" && (clip.cues?.length ? cueText : caption) && (
        <p
          className="absolute inset-x-0 bottom-16 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-xl bg-black/75 px-3 py-2 text-center text-[17px] font-semibold leading-snug text-white"
          aria-hidden
        >
          {clip.cues?.length ? cueText : caption}
        </p>
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-3 bg-gradient-to-t from-black/60 to-transparent px-3 pb-3 pt-6">
        <PlayerButton label="Watch again" onClick={() => {
          const video = videoRef.current;
          if (video) video.currentTime = 0;
          tryPlay();
        }}>
          <RotateCcw className="h-5 w-5" aria-hidden />
        </PlayerButton>
        <PlayerButton label={captionsOn ? "Hide captions" : "Show captions"} pressed={captionsOn} onClick={onToggleCaptions}>
          <Captions className="h-5 w-5" aria-hidden />
        </PlayerButton>
        <PlayerButton label={muted ? "Turn sound on" : "Turn sound off"} pressed={!muted} onClick={onToggleMute}>
          {muted ? <VolumeX className="h-5 w-5" aria-hidden /> : <Volume2 className="h-5 w-5" aria-hidden />}
        </PlayerButton>
      </div>
    </div>
  );
});

function PlayerButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      {children}
    </button>
  );
}
