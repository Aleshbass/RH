"use client";

/**
 * "Meet Joy" product shot: Joy's real introduction playing in a tilted phone, with the screen's own
 * pieces floating around it. Muted with captions until someone presses "Hear Joy".
 *
 * Phones (iPhone Safari especially) only allow sound when play() runs inside the tap itself, so
 * "Hear Joy" unmutes and plays the video directly in its click handler, never in an effect.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "framer-motion";
import { Captions, MessageCircle, Pause, Play, ShieldCheck, Volume2, VolumeX } from "@/components/icons";
import { JOY_ENGLISH } from "./media";
import { playMuted, useCaption, useInView } from "./video";

/** Shared by the phone and the "Hear Joy" button: the video, whether sound is on, and the tap that switches it */
export function useJoySound() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [sound, setSound] = useState(false);
  const toggle = () => {
    const video = videoRef.current;
    if (!video) return;
    if (sound) {
      video.muted = true;
      setSound(false);
      return;
    }
    // With sound, Joy plays her introduction once, then goes back to the muted loop
    video.loop = false;
    video.muted = false;
    video.currentTime = 0;
    const started = video.play();
    setSound(true);
    started?.catch(() => {
      video.muted = true;
      video.loop = true;
      setSound(false);
    });
    // On a phone the video sits below the button: bring it into view
    const box = video.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) video.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  const lost = () => {
    const video = videoRef.current;
    if (video) {
      video.muted = true;
      video.loop = true;
    }
    setSound(false);
  };
  return { videoRef, sound, toggle, lost };
}

export function JoyPhone({
  videoRef,
  sound,
  onToggleSound,
  onSoundLost,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  sound: boolean;
  onToggleSound: () => void;
  onSoundLost: () => void;
}) {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const inView = useInView(boxRef, 0.3);
  const [wantPlay, setWantPlay] = useState<boolean | null>(null);
  const caption = useCaption(videoRef, JOY_ENGLISH.cues);
  // With sound on, Joy keeps talking even when partly off screen (pausing would cut her off)
  const playing = sound || (inView && (wantPlay ?? !reduce));

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!playing) {
      video.pause();
      return;
    }
    if (sound) {
      // Back on screen with sound on: a phone may refuse sound outside a tap, so fall back to muted
      video.play().catch(onSoundLost);
    } else {
      playMuted(video, () => setWantPlay(false));
    }
    // onSoundLost is the parent's handler; videoRef is stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sound]);

  return (
    <div ref={boxRef} className="relative mx-auto h-[540px] w-full max-w-[360px] sm:h-[600px] lg:h-[660px] lg:max-w-[440px]">
      {/* The phone */}
      <div className="absolute left-1/2 top-1/2 w-[220px] -translate-x-1/2 -translate-y-1/2 -rotate-[7deg] sm:w-[248px] lg:w-[270px]">
        <div className="rounded-[2.6rem] bg-rh-ink p-[8px] shadow-[0_40px_80px_-30px_rgba(11,19,18,0.55)]">
          <div className="relative aspect-[9/19.5] overflow-hidden rounded-[2.15rem] bg-[#f3f7fa]">
            <video
              ref={videoRef}
              src={JOY_ENGLISH.video}
              poster={JOY_ENGLISH.poster}
              muted
              loop
              playsInline
              preload="metadata"
              onEnded={onSoundLost}
              aria-label="Joy, Rehabify's AI guide, introducing herself to a member"
              className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
            />
            <p
              className={`absolute inset-x-3 bottom-14 rounded-xl bg-rh-ink/85 px-3 py-2 text-center text-[12px] font-semibold leading-snug text-white transition-opacity duration-200 sm:text-[13px] ${
                caption ? "opacity-100" : "opacity-0"
              }`}
            >
              {caption}
            </p>
            <div className="absolute inset-x-3 bottom-3 flex justify-end">
              <button
                type="button"
                onClick={() => (sound ? onToggleSound() : setWantPlay(!playing))}
                aria-label={playing ? "Pause Joy's video" : "Play Joy's video"}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-rh-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
              >
                {playing ? <Pause className="h-3 w-3" /> : <Play className="ml-0.5 h-3 w-3" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Pieces of the member's screen, floating around the phone */}
      <span aria-hidden className="absolute left-0 top-[8%] flex rotate-[-4deg] items-center gap-2 rounded-2xl bg-white px-3.5 py-2.5 text-[12px] font-semibold shadow-[0_18px_40px_-18px_rgba(11,19,18,0.35)] sm:text-[13px]">
        <ShieldCheck className="h-3.5 w-3.5 text-rh-lime" />
        Step 1 of 4: Safety questions
      </span>
      <span aria-hidden className="absolute right-0 top-[38%] flex rotate-[5deg] items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[12px] font-semibold shadow-[0_18px_40px_-18px_rgba(11,19,18,0.35)] sm:text-[13px]">
        <Captions className="h-3.5 w-3.5" />
        Captions on
      </span>
      <span aria-hidden className="absolute bottom-[3%] left-[2%] flex rotate-[3deg] items-center gap-2 rounded-full bg-rh-ink px-4 py-2.5 text-[12px] font-semibold text-white shadow-[0_18px_40px_-18px_rgba(11,19,18,0.5)] sm:text-[13px]">
        <MessageCircle className="h-3.5 w-3.5" />
        Talk to a person
      </span>
    </div>
  );
}

/** The dark "Hear Joy" pill beside the product shot */
export function HearJoyButton({ sound, onToggle }: { sound: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={sound}
      className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-rh-ink px-6 text-[15px] font-semibold text-white transition-colors hover:bg-rh-ink-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink focus-visible:ring-offset-2"
    >
      {sound ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
      {sound ? "Mute Joy" : "Hear Joy"}
    </button>
  );
}
