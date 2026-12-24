"use client";

/**
 * Like nollahealth.com's "Guided by doctors" card: a large rounded card with Joy on video and the
 * promise written over it. Muted loop; pauses off screen; still when reduced motion is on.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "@/components/icons";
import { JOY_ENGLISH } from "./media";
import { playMuted, useInView } from "./video";

export function JoyTrustCard({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inView = useInView(boxRef, 0.3);
  const [wantPlay, setWantPlay] = useState<boolean | null>(null);
  const playing = inView && (wantPlay ?? !reduce);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) playMuted(video, () => setWantPlay(false));
    else video.pause();
  }, [playing]);

  return (
    <article
      ref={boxRef}
      className="relative isolate flex w-full flex-col items-center overflow-hidden rounded-[24px] bg-[#f3f7fa] px-6 pb-8 text-center sm:aspect-[16/10] sm:items-end sm:justify-center sm:px-10 sm:pb-0 sm:text-left lg:aspect-[2/1] lg:rounded-[32px] lg:px-16"
    >
      <video
        ref={videoRef}
        src={JOY_ENGLISH.video}
        poster={JOY_ENGLISH.poster}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 h-[360px] w-full object-cover object-[50%_8%] sm:inset-y-0 sm:h-full sm:w-1/2 lg:object-[50%_15%]"
      />
      {/* Fades the video into the card so the words stay readable */}
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-[360px] bg-[linear-gradient(180deg,rgba(243,247,250,0)_62%,#f3f7fa_100%)] sm:inset-0 sm:h-full sm:bg-[linear-gradient(90deg,rgba(243,247,250,0)_30%,rgba(243,247,250,0.9)_47%,#f3f7fa_55%)]" />
      <div aria-hidden className="h-[346px] shrink-0 sm:hidden" />
      <div className="max-w-md sm:w-[46%]">{children}</div>
      <button
        type="button"
        onClick={() => setWantPlay(!playing)}
        aria-label={playing ? "Pause Joy's video" : "Play Joy's video"}
        className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-rh-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
      </button>
    </article>
  );
}
