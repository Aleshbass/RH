"use client";

/**
 * "What your members go through": the five steps beside a phone that plays the real screens for
 * the chosen step, then moves on to the next. Wide screens list the steps on the left; phones get
 * a row of step icons above the phone. No step numbers (owner, 24 Dec 2026): the icons carry it.
 */
import { useEffect, useRef, useState, type ComponentType } from "react";
import { useReducedMotion } from "framer-motion";
import { Pause, Play } from "@/components/icons";
import { STEP_CLIPS, type StepClipKey } from "./media";
import { playMuted, useInView } from "./video";

export type JourneyStep = {
  icon: ComponentType<{ className?: string }>;
  title: string;
  body: string;
  clip: StepClipKey;
  /** What the recording shows, for screen readers */
  shows: string;
};

export function JourneyPlayer({ steps }: { steps: JourneyStep[] }) {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const inView = useInView(boxRef, 0.3);
  const [active, setActive] = useState(0);
  const [progress, setProgress] = useState(0);
  /** null until someone presses a button: then their choice wins over reduced motion */
  const [wantPlay, setWantPlay] = useState<boolean | null>(null);
  const playing = inView && (wantPlay ?? !reduce);
  const step = steps[active];
  const clip = STEP_CLIPS[step.clip];

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (playing) playMuted(video, () => setWantPlay(false));
    else video.pause();
  }, [playing, active]);

  const choose = (i: number) => {
    setActive(i);
    setProgress(0);
    setWantPlay(true);
  };

  const next = () => {
    setActive((a) => (a + 1) % steps.length);
    setProgress(0);
  };

  return (
    <div ref={boxRef} className="mt-10 grid items-center gap-8 lg:mt-14 lg:grid-cols-[1fr_auto] lg:gap-16">
      {/* Wide screens: the steps as a list */}
      <ol className="hidden space-y-2 lg:block">
        {steps.map((s, i) => {
          const on = i === active;
          return (
            <li key={s.title}>
              <button
                type="button"
                onClick={() => choose(i)}
                aria-pressed={on}
                className={`flex w-full items-start gap-4 rounded-[1.5rem] p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink ${
                  on ? "bg-white ring-1 ring-inset ring-rh-ink/[0.06]" : "hover:bg-white/55"
                }`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rh-lime">
                  <s.icon className="h-5 w-5 text-rh-ink" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-lg font-bold leading-snug ${on ? "text-rh-ink" : "text-rh-ink/75"}`}>{s.title}</span>
                  <span className={`mt-1 block text-[15px] leading-relaxed ${on ? "text-rh-ink/70" : "text-rh-ink/50"}`}>{s.body}</span>
                  <span aria-hidden className={`mt-4 block h-1 overflow-hidden rounded-full bg-rh-ink/[0.08] ${on ? "" : "invisible"}`}>
                    <span
                      className="block h-full rounded-full bg-rh-lime transition-[width] duration-300 ease-linear motion-reduce:transition-none"
                      style={{ width: `${on ? Math.round(progress * 100) : 0}%` }}
                    />
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div>
        {/* Phones: a row of step icons and the chosen step's words */}
        <div className="lg:hidden">
          <div className="flex justify-center gap-2" role="group" aria-label="Choose a step">
            {steps.map((s, i) => {
              const on = i === active;
              return (
                <button
                  key={s.title}
                  type="button"
                  onClick={() => choose(i)}
                  aria-pressed={on}
                  aria-label={s.title}
                  className={`relative flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink ${
                    on ? "bg-rh-lime" : "bg-white ring-1 ring-inset ring-rh-ink/[0.08]"
                  }`}
                >
                  <s.icon className="h-5 w-5 text-rh-ink" />
                  {on && (
                    <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-rh-ink/15">
                      <span className="block h-full bg-rh-ink transition-[width] duration-300 ease-linear" style={{ width: `${Math.round(progress * 100)}%` }} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="mx-auto mt-5 min-h-[96px] max-w-sm text-center">
            <h3 className="text-lg font-bold leading-snug">{step.title}</h3>
            <p className="mt-1 text-[15px] leading-relaxed text-rh-ink/65">{step.body}</p>
          </div>
        </div>

        <figure className="mx-auto mt-4 w-[244px] sm:w-[272px] lg:mt-0 lg:w-[300px]">
          <div className="rounded-[2.5rem] bg-rh-ink p-[9px]">
            <div className="relative aspect-[390/844] overflow-hidden rounded-[2rem] bg-rh-canvas">
              <video
                key={clip.video}
                ref={videoRef}
                src={clip.video}
                poster={clip.poster}
                muted
                playsInline
                preload="metadata"
                aria-label={`Screen recording: ${step.shows}`}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (v.duration) setProgress(v.currentTime / v.duration);
                }}
                onEnded={next}
                className="absolute inset-0 h-full w-full object-cover object-top"
              />
            </div>
          </div>
          <figcaption className="mt-4 flex items-center justify-between gap-3 text-[13px] text-rh-ink/55">
            <span>Your HMO&apos;s name sits beside ours. Shown: our demo HMO.</span>
            <button
              type="button"
              onClick={() => setWantPlay(!playing)}
              aria-label={playing ? "Pause the recording" : "Play the recording"}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            </button>
          </figcaption>
        </figure>
      </div>
    </div>
  );
}
