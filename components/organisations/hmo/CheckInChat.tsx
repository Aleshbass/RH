"use client";

/**
 * Joy's WhatsApp check-in, typed out message by message (the "Health Assistant" card on
 * nollahealth.com types its prompt the same way). Joy's words are her real ones, from
 * convex/careFollowUps.ts and lib/care/joyChat.ts; the HMO is our made-up demo one.
 * Reduced motion: the whole conversation, still.
 */
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Check, WhatsApp } from "@/components/icons";
import { useInView } from "./video";

type Line = { from: "joy" | "member"; text: string };

const LINES: Line[] = [
  { from: "joy", text: "Hello, it's Joy from Rehabify, with Crestline Health. It's day 7 of your exercise plan." },
  { from: "joy", text: "How are you doing? Answer 2 or 3 quick questions here (it takes a minute)." },
  { from: "member", text: "When do you check in?" },
  { from: "joy", text: "I check in on WhatsApp on day 2, 7 and 14 of your plan. Reply STOP to stop these messages." },
];

const TYPE_MS = 26;
const PAUSE_MS = 900;

export function CheckInChat() {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const inView = useInView(boxRef, 0.4);
  const [shown, setShown] = useState(0); // whole lines shown
  const [chars, setChars] = useState(0); // characters of the line being typed

  useEffect(() => {
    if (reduce || !inView) return;
    if (shown >= LINES.length) {
      const t = window.setTimeout(() => {
        setShown(0);
        setChars(0);
      }, 4500);
      return () => window.clearTimeout(t);
    }
    const line = LINES[shown];
    if (chars < line.text.length) {
      const t = window.setTimeout(() => setChars((c) => c + (line.from === "member" ? 2 : 1)), TYPE_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => {
      setShown((s) => s + 1);
      setChars(0);
    }, PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [reduce, inView, shown, chars]);

  const visible = reduce ? LINES.length : shown;

  return (
    <div ref={boxRef} className="w-full max-w-[400px] overflow-hidden rounded-[24px] bg-[#efeae2] text-left text-rh-ink shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)]">
      <div className="flex items-center gap-3 bg-white px-4 py-3">
        <Image src="/care/joy-face.jpg" alt="" width={36} height={36} className="h-9 w-9 rounded-full object-cover" />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold leading-tight">Joy, Rehabify</p>
          <p className="text-[12px] text-rh-ink/55">AI guide</p>
        </div>
        <WhatsApp className="h-5 w-5 text-[#25d366]" />
      </div>
      <div className="flex min-h-[236px] flex-col gap-2 px-3 py-4" aria-live="off">
        {LINES.slice(0, visible).map((line, i) => (
          <Bubble key={i} line={line} text={line.text} />
        ))}
        {!reduce && shown < LINES.length && chars > 0 && <Bubble line={LINES[shown]} text={LINES[shown].text.slice(0, chars)} typing />}
      </div>
      <p className="sr-only">
        {LINES.map((l) => `${l.from === "joy" ? "Joy" : "Member"}: ${l.text}`).join(" ")}
      </p>
    </div>
  );
}

function Bubble({ line, text, typing = false }: { line: Line; text: string; typing?: boolean }) {
  const joy = line.from === "joy";
  return (
    <div aria-hidden className={`flex ${joy ? "justify-start" : "justify-end"}`}>
      <p
        className={`max-w-[85%] rounded-2xl px-3 py-2 text-[13.5px] leading-snug ${
          joy ? "rounded-tl-md bg-white text-rh-ink" : "rounded-tr-md bg-[#d9fdd3] text-rh-ink"
        }`}
      >
        {text}
        {typing && <span className="ml-0.5 inline-block h-3.5 w-[2px] translate-y-0.5 animate-pulse bg-rh-ink/60" />}
        {!typing && !joy && <Check className="ml-1.5 inline h-3 w-3 text-[#53bdeb]" />}
      </p>
    </div>
  );
}
