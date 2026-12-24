"use client";

/**
 * "Three places a member can land": a member's answers go through the signed-off rules to one of
 * three levels of care. The outcomes light up in turn while the section is on screen.
 */
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { Building2, Home, ListChecks, PhoneCall, Video } from "@/components/icons";
import { REHABIFY_PHONE } from "@/lib/rehabifyContact";
import { HOME_PROGRAMME_STILL } from "./media";
import { useInView } from "./video";

// A made-up member's answers, to show what the rules read
const ANSWERS = ["Lower back", "Six weeks", "Pain 6 of 10", "No red flags"];

type Outcome = { title: string; body: string; visual: ReactNode };

const OUTCOMES: Outcome[] = [
  {
    title: "A home programme",
    body: "Guided exercises in 3D, with Joy checking in on WhatsApp.",
    visual: (
      <Image
        src={HOME_PROGRAMME_STILL}
        alt="A 3D demonstration of an exercise in a member's plan"
        width={330}
        height={180}
        unoptimized
        className="h-full w-full object-cover"
      />
    ),
  },
  {
    title: "A physiotherapist",
    body: "By video, at a clinic or at home. Unclear answers always come here.",
    visual: (
      <div className="flex h-full items-center justify-center gap-3 bg-rh-canvas px-4">
        {[
          { icon: Video, label: "Video" },
          { icon: Building2, label: "Clinic" },
          { icon: Home, label: "Home" },
        ].map(({ icon: Icon, label }) => (
          <span key={label} className="flex w-[72px] flex-col items-center gap-2 rounded-2xl bg-white py-4 text-[13px] font-semibold">
            <Icon className="h-5 w-5" />
            {label}
          </span>
        ))}
      </div>
    ),
  },
  {
    title: "Urgent help",
    body: "Clear instructions straight away, and a Rehabify clinician is alerted.",
    visual: (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-rh-danger-soft px-4 text-center">
        <span className="text-[15px] font-bold text-rh-danger-ink">Get medical help now</span>
        <span className="inline-flex items-center gap-2 rounded-xl bg-[#c81e1e] px-4 py-2.5 text-[13px] font-semibold text-white">
          <PhoneCall className="h-3.5 w-3.5" />
          Call Rehabify on {REHABIFY_PHONE}
        </span>
      </div>
    ),
  },
];

export function CareRouting() {
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const inView = useInView(boxRef, 0.3);
  const [lit, setLit] = useState(0);

  useEffect(() => {
    if (!inView || reduce) return;
    const id = window.setInterval(() => setLit((l) => (l + 1) % OUTCOMES.length), 2600);
    return () => window.clearInterval(id);
  }, [inView, reduce]);

  const active = reduce ? -1 : lit;

  return (
    <div ref={boxRef} className="mt-10 lg:mt-14">
      {/* The member's answers */}
      <div className="flex flex-wrap justify-center gap-2">
        {ANSWERS.map((a) => (
          <span key={a} className="rounded-full bg-white px-4 py-2 text-sm font-semibold ring-1 ring-inset ring-rh-ink/[0.08]">
            {a}
          </span>
        ))}
      </div>

      <Stem reduce={!!reduce} />

      {/* The rules */}
      <div className="flex justify-center">
        <span className="inline-flex items-center gap-2.5 rounded-full bg-rh-ink px-5 py-3 text-sm font-semibold text-white sm:text-[15px]">
          <ListChecks className="h-4 w-4 text-rh-lime" />
          Rules signed off by licensed physiotherapists
        </span>
      </div>

      {/* Branches to the three outcomes (wide screens); a single stem on phones */}
      <svg aria-hidden viewBox="0 0 300 48" preserveAspectRatio="none" className="mt-0 hidden h-12 w-full md:block">
        {["M150 0 V22 H50 V48", "M150 0 V48", "M150 0 V22 H250 V48"].map((d, i) => (
          <path
            key={d}
            d={d}
            fill="none"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            className={`transition-colors duration-500 ${i === active ? "stroke-rh-lime" : "stroke-rh-ink/15"}`}
          />
        ))}
      </svg>
      <div className="md:hidden">
        <Stem reduce={!!reduce} />
      </div>

      <ul className="grid gap-4 md:grid-cols-3">
        {OUTCOMES.map((o, i) => {
          const on = i === active;
          return (
            <li
              key={o.title}
              className={`flex flex-col overflow-hidden rounded-[1.75rem] bg-white p-3 ring-inset transition-[box-shadow,transform] duration-500 motion-reduce:transition-none ${
                on ? "-translate-y-1 ring-2 ring-rh-lime" : "ring-1 ring-rh-ink/[0.06]"
              }`}
            >
              <div className="h-40 overflow-hidden rounded-[1.25rem] bg-[#e9fbe3]">{o.visual}</div>
              <div className="px-3 pb-3 pt-4">
                <h3 className="text-lg font-bold">{o.title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-rh-ink/65">{o.body}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Stem({ reduce }: { reduce: boolean }) {
  return (
    <div aria-hidden className="relative mx-auto h-12 w-3 overflow-hidden">
      <span className="absolute inset-y-0 left-[5px] w-0.5 bg-rh-ink/15" />
      {!reduce && (
        <motion.span
          className="absolute left-[3px] top-0 h-3 w-1.5 rounded-full bg-rh-lime"
          animate={{ y: [-12, 48] }}
          transition={{ duration: 1.3, repeat: Infinity, ease: "easeInOut", repeatDelay: 0.4 }}
        />
      )}
    </div>
  );
}
