"use client";

/**
 * "Three places a member can land", drawn like nollahealth.com's "End-to-end care" orbit: the
 * signed-off rules in the middle, the three levels of care as dark circles, and the ways care is
 * delivered as light ones, turning slowly. Reduced motion: still.
 */
import { motion, useReducedMotion } from "framer-motion";
import { ListChecks } from "@/components/icons";

type Planet = { label: string; sub?: string; angle: number; radius: number; size: number; tone: "dark" | "light" | "ghost" };

// Angles in degrees from the top, radius as a share of the orbit's half-width
const PLANETS: Planet[] = [
  { label: "Home programme", sub: "3D exercises", angle: 0, radius: 0.68, size: 0.3, tone: "dark" },
  { label: "Physiotherapist", sub: "Licensed", angle: 120, radius: 0.68, size: 0.3, tone: "dark" },
  { label: "Urgent help", sub: "Straight away", angle: 240, radius: 0.68, size: 0.3, tone: "dark" },
  { label: "Video visit", angle: 60, radius: 0.8, size: 0.23, tone: "light" },
  { label: "Clinic or home visit", angle: 180, radius: 0.8, size: 0.23, tone: "light" },
  { label: "WhatsApp check-ins", angle: 300, radius: 0.8, size: 0.23, tone: "light" },
  { label: "", angle: 28, radius: 0.93, size: 0.1, tone: "ghost" },
  { label: "", angle: 208, radius: 0.93, size: 0.1, tone: "ghost" },
];

const SPIN = { duration: 120, repeat: Infinity, ease: "linear" as const };

export function CareOrbit() {
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[360px] lg:max-w-[480px]" role="img" aria-label="Clinician-approved rules send each member to a home programme, a physiotherapist or urgent help, delivered by video, at a clinic, at home or with WhatsApp check-ins.">
      <motion.div className="absolute inset-0" animate={reduce ? undefined : { rotate: 360 }} transition={SPIN}>
        {PLANETS.map((p) => {
          const rad = (p.angle * Math.PI) / 180;
          const cx = 50 + Math.sin(rad) * p.radius * 50;
          const cy = 50 - Math.cos(rad) * p.radius * 50;
          const size = `${p.size * 100}%`;
          return (
            <div
              key={`${p.label}-${p.angle}`}
              className="absolute"
              style={{ left: `${cx}%`, top: `${cy}%`, width: size, height: size, transform: "translate(-50%, -50%)" }}
            >
              <motion.div
                animate={reduce ? undefined : { rotate: -360 }}
                transition={SPIN}
                className={`flex h-full w-full flex-col items-center justify-center rounded-full p-2 text-center ${
                  p.tone === "dark"
                    ? "bg-rh-ink text-white shadow-[0_20px_40px_-20px_rgba(11,19,18,0.6)]"
                    : p.tone === "light"
                      ? "bg-white text-rh-ink shadow-[0_16px_32px_-20px_rgba(11,19,18,0.35)]"
                      : "border border-dashed border-rh-ink/20 text-rh-ink/50"
                }`}
              >
                <span className={`font-semibold leading-tight ${p.tone === "dark" ? "text-[11.5px] lg:text-[14px]" : "text-[10.5px] lg:text-[12.5px]"}`}>{p.label}</span>
                {p.sub && <span className="mt-0.5 text-[9.5px] leading-tight text-white/60 lg:text-[11px]">{p.sub}</span>}
              </motion.div>
            </div>
          );
        })}
      </motion.div>

      <div className="absolute left-1/2 top-1/2 flex w-[34%] -translate-x-1/2 -translate-y-1/2 flex-col items-center text-center">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rh-lime lg:h-12 lg:w-12">
          <ListChecks className="h-5 w-5 text-rh-ink" />
        </span>
        <span className="mt-2 text-[12px] font-semibold leading-tight lg:text-[14px]">Clinician-approved rules</span>
      </div>
    </div>
  );
}
