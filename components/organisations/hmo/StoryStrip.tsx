"use client";

/**
 * "See it on their phone": an endless strip of tall cards that drifts left by itself and can be
 * dragged (like nollahealth.com's "Real people" row: 209 x 352 cards, 24px corners, 16px apart).
 * Cards are real screens from the member journey and Joy speaking each language. Tap a card to play
 * it; the strip stops while something plays. Only the card being played loads a video.
 */
import Image from "next/image";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { motion, useAnimationFrame, useMotionValue, useReducedMotion } from "framer-motion";
import { Pause, Play } from "@/components/icons";
import { STORY_CARDS, type Cue, type StoryCard } from "./media";
import { useCaption, useInView } from "./video";

const SPEED = 34; // px per second
const NO_CUES: Cue[] = [];

export function StoryStrip() {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const inView = useInView(boxRef, 0.1);
  const x = useMotionValue(0);
  const drag = useRef<{ startX: number; startVal: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);
  const [playing, setPlaying] = useState<string | null>(null);

  const wrap = (v: number) => {
    const half = (trackRef.current?.scrollWidth ?? 0) / 2;
    if (!half) return v;
    let n = v % half;
    if (n > 0) n -= half;
    return n;
  };

  useAnimationFrame((_, delta) => {
    if (reduce || !inView || drag.current?.moved || playing) return;
    x.set(wrap(x.get() - (Math.min(delta, 64) / 1000) * SPEED));
  });

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = { startX: e.clientX, startVal: x.get(), moved: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    if (d.moved) x.set(wrap(d.startVal + dx));
  };
  const endDrag = () => {
    if (drag.current?.moved) {
      justDragged.current = true;
      window.setTimeout(() => (justDragged.current = false), 60);
    }
    drag.current = null;
  };

  const toggle = (key: string) => {
    if (justDragged.current) return;
    setPlaying((p) => (p === key ? null : key));
  };

  const cards = [...STORY_CARDS, ...STORY_CARDS];

  return (
    <div ref={boxRef} className="w-full overflow-hidden">
      <motion.div
        ref={trackRef}
        style={{ x }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex w-max cursor-grab touch-pan-y select-none active:cursor-grabbing"
      >
        {cards.map((card, i) => {
          const copy = i >= STORY_CARDS.length;
          const id = `${card.key}-${copy ? "b" : "a"}`;
          return <Card key={id} card={card} hidden={copy} playing={playing === id} onToggle={() => toggle(id)} onEnd={() => setPlaying(null)} />;
        })}
      </motion.div>
    </div>
  );
}

function Card({ card, hidden, playing, onToggle, onEnd }: { card: StoryCard; hidden: boolean; playing: boolean; onToggle: () => void; onEnd: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const isJoy = card.kind === "joy";
  const caption = useCaption(videoRef, isJoy ? card.clip.cues : NO_CUES, playing && isJoy);
  const poster = isJoy ? card.clip.poster : card.poster;

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playing) return;
    if (isJoy) {
      video.muted = false;
      video.currentTime = 0;
    } else {
      video.muted = true;
      video.currentTime = card.start;
    }
    video.play().catch(onEnd);
    // onEnd is the strip's setter; only a new play should restart the clip
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  return (
    <div aria-hidden={hidden || undefined} className="mr-4 shrink-0">
      <button
        type="button"
        tabIndex={hidden ? -1 : 0}
        onClick={onToggle}
        aria-label={`${playing ? "Stop" : "Play"}: ${card.label}`}
        className="relative block h-[352px] w-[209px] overflow-hidden rounded-[24px] bg-white text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink lg:h-[440px] lg:w-[261px]"
      >
        <Image
          src={poster}
          alt=""
          fill
          unoptimized
          draggable={false}
          sizes="261px"
          className={`pointer-events-none object-cover ${isJoy ? "object-[50%_18%]" : "object-top"}`}
        />
        {playing && (
          <video
            ref={videoRef}
            src={isJoy ? card.clip.video : card.video}
            playsInline
            loop={!isJoy}
            onEnded={onEnd}
            className={`absolute inset-0 h-full w-full object-cover ${isJoy ? "object-[50%_18%]" : "object-top"}`}
          />
        )}
        <span className="absolute left-3 top-3 rounded-full bg-rh-ink/75 px-2.5 py-1 text-[12px] font-semibold text-white">{card.label}</span>
        {isJoy && card.clip.status === "review" && (
          <span className="absolute bottom-[1.4rem] right-3 rounded-full bg-white/90 px-2 py-1 text-[11px] font-semibold text-rh-ink">Coming soon</span>
        )}
        {playing && caption && (
          <span className="absolute inset-x-3 bottom-[3.75rem] rounded-xl bg-rh-ink/85 px-3 py-2 text-center text-[12px] font-semibold leading-snug text-white">
            {caption}
          </span>
        )}
        <span className="absolute bottom-3 left-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-rh-ink">
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
        </span>
      </button>
    </div>
  );
}
