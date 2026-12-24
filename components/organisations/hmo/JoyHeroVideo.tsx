"use client";

/**
 * The hero's right half: Joy introducing herself, muted with her own captions, on a loop.
 * "Hear Joy" restarts it with sound. Reduced motion: the still, until someone presses play.
 */
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play, Volume2, VolumeX } from "@/components/icons";
import { JOY_ENGLISH } from "./media";
import { playMuted, useCaption, useInView } from "./video";

export function JoyHeroVideo() {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inView = useInView(boxRef, 0.25);
  /** null until someone presses a button: then their choice wins over reduced motion */
  const [wantPlay, setWantPlay] = useState<boolean | null>(null);
  const [sound, setSound] = useState(false);
  const caption = useCaption(videoRef, JOY_ENGLISH.cues);
  const playing = inView && (wantPlay ?? !reduce);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!playing) {
      video.pause();
      return;
    }
    if (sound) {
      video.muted = false;
      video.play().catch(() => setSound(false));
    } else {
      playMuted(video, () => setWantPlay(false));
    }
  }, [playing, sound]);

  const toggleSound = () => {
    const video = videoRef.current;
    if (video && !sound) video.currentTime = 0;
    setSound((s) => !s);
    setWantPlay(true);
  };

  return (
    <div ref={boxRef} className="relative h-[440px] sm:h-[540px] lg:h-full lg:min-h-[600px]">
      <video
        ref={videoRef}
        src={JOY_ENGLISH.video}
        poster={JOY_ENGLISH.poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-label="Joy, Rehabify's AI guide, introducing herself to a member"
        className="absolute inset-0 h-full w-full object-cover object-[50%_12%]"
      />

      <p className="absolute left-4 top-4 rounded-full bg-white/90 px-3.5 py-1.5 text-[13px] font-semibold text-rh-ink sm:left-6 sm:top-6">
        Joy, Rehabify&apos;s AI guide
      </p>

      <div className="absolute inset-x-4 bottom-4 flex flex-col gap-3 sm:inset-x-6 sm:bottom-6 sm:flex-row sm:items-end">
        <p
          aria-live="off"
          className={`min-h-[44px] flex-1 rounded-2xl bg-rh-ink/85 px-4 py-2.5 text-[15px] font-semibold leading-snug text-white transition-opacity duration-200 ${caption ? "opacity-100" : "opacity-0"}`}
        >
          {caption}
        </p>
        <div className="flex shrink-0 justify-end gap-2">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={sound}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
          >
            {sound ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {sound ? "Mute" : "Hear Joy"}
          </button>
          <button
            type="button"
            onClick={() => setWantPlay(!playing)}
            aria-label={playing ? "Pause Joy's video" : "Play Joy's video"}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
