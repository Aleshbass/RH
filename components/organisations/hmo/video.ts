"use client";

import { useEffect, useState, type RefObject } from "react";
import type { Cue } from "./media";

/** True while at least `threshold` of the element is on screen. */
export function useInView(ref: RefObject<Element | null>, threshold = 0.35): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, threshold]);
  return inView;
}

/** The caption for the video's current time, from the clip's timed cues. */
export function useCaption(ref: RefObject<HTMLVideoElement | null>, cues: Cue[], enabled = true): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video || !enabled) {
      setText(null);
      return;
    }
    const update = () => {
      const t = video.currentTime;
      // Hold the last cue through short gaps so the caption doesn't flicker
      let current: Cue | undefined;
      for (const cue of cues) if (cue.s <= t + 0.05) current = cue;
      setText(current && t <= current.e + 0.6 ? current.t : null);
    };
    update();
    video.addEventListener("timeupdate", update);
    video.addEventListener("seeked", update);
    return () => {
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("seeked", update);
    };
  }, [ref, cues, enabled]);
  return text;
}

/** Start a muted video, ignoring the promise rejection browsers raise when autoplay is refused. */
export function playMuted(video: HTMLVideoElement, onRefused?: () => void) {
  video.muted = true;
  const p = video.play();
  if (p) p.catch(() => onRefused?.());
}
