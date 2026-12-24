"use client";

/** The HMO portal on our demo HMO (made-up data): members and links, then analytics. */
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "@/components/icons";
import { PORTAL_CLIP } from "./media";
import { playMuted, useInView } from "./video";

export function PortalShowcase() {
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
    <figure ref={boxRef}>
      <div className="overflow-hidden rounded-[1.25rem] bg-white ring-1 ring-rh-ink/10 sm:rounded-[1.5rem]">
        <video
          ref={videoRef}
          src={PORTAL_CLIP.video}
          poster={PORTAL_CLIP.poster}
          muted
          loop
          playsInline
          preload="metadata"
          aria-label="Screen recording of the HMO portal: member links, the member roster, then analytics"
          className="block aspect-video w-full"
        />
      </div>
      <figcaption className="mt-3 flex items-center justify-between gap-3 text-[13px] text-rh-ink/55">
        <span>Sample data from our demo HMO.</span>
        <button
          type="button"
          onClick={() => setWantPlay(!playing)}
          aria-label={playing ? "Pause the portal recording" : "Play the portal recording"}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
        >
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
      </figcaption>
    </figure>
  );
}
