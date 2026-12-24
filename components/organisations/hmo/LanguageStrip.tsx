"use client";

/**
 * "Joy speaks their language": Joy's introduction in each language, one card per language.
 * Tap a card to hear it with captions; only one plays at a time. Nothing loads until pressed.
 */
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "@/components/icons";
import { JOY_CLIPS, type JoyClip } from "./media";
import { useCaption } from "./video";

export function LanguageStrip() {
  const [playing, setPlaying] = useState<string | null>(null);
  return (
    <ul className="-mx-5 mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-2 [scrollbar-width:none] sm:-mx-10 sm:px-10 lg:mx-0 lg:grid lg:grid-cols-5 lg:gap-4 lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden">
      {JOY_CLIPS.map((clip) => (
        <LanguageCard
          key={clip.locale}
          clip={clip}
          playing={playing === clip.locale}
          onPlay={() => setPlaying(clip.locale)}
          onStop={() => setPlaying((p) => (p === clip.locale ? null : p))}
        />
      ))}
    </ul>
  );
}

function LanguageCard({ clip, playing, onPlay, onStop }: { clip: JoyClip; playing: boolean; onPlay: () => void; onStop: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const caption = useCaption(videoRef, clip.cues, playing);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) {
      video.currentTime = 0;
      video.muted = false;
      video.play().catch(onStop);
    } else {
      video.pause();
    }
    // onStop is recreated each render; only a change of `playing` should restart the clip
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  return (
    <li className="w-[184px] shrink-0 snap-start sm:w-[208px] lg:w-auto">
      <button
        type="button"
        onClick={playing ? onStop : onPlay}
        aria-label={playing ? `Stop Joy in ${clip.label}` : `Hear Joy in ${clip.label}`}
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-[1.5rem] bg-[#f3f7fa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-lime focus-visible:ring-offset-2 focus-visible:ring-offset-rh-ink"
      >
        <video
          ref={videoRef}
          src={clip.video}
          poster={clip.poster}
          playsInline
          preload="none"
          onEnded={onStop}
          className="absolute inset-0 h-full w-full object-cover"
        />
        {clip.status === "review" && (
          <span className="absolute right-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-rh-ink">Coming soon</span>
        )}
        {playing && caption && (
          <span className="absolute inset-x-3 bottom-[4.25rem] rounded-xl bg-rh-ink/85 px-3 py-2 text-center text-[13px] font-semibold leading-snug text-white">
            {caption}
          </span>
        )}
        <span className="absolute bottom-3 left-3 flex h-11 w-11 items-center justify-center rounded-full bg-rh-lime text-rh-ink">
          {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
        </span>
      </button>
      <p className="mt-3 text-base font-bold text-white">{clip.label}</p>
      <p lang={clip.locale === "pcm" ? "pcm" : clip.locale} className="mt-0.5 text-sm text-white/60">
        {clip.hello}
      </p>
    </li>
  );
}
