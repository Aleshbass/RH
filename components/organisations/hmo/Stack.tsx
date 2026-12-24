"use client";

/**
 * The scroll feel of nollahealth.com on phones, measured 24 Dec 2026: every section is a panel with
 * 40px rounded top corners (80px on wide screens) that pulls up 40px over the one before. When a
 * panel's bottom reaches the bottom of the screen, it drifts down at 40% of the scroll speed and a
 * black layer fades to 85%, so the next panel seems to slide over it. The hero drifts at about 24%.
 * Reduced motion: panels simply scroll.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { motion, useMotionValue, useReducedMotion, useScroll, useTransform } from "framer-motion";

function useViewportHeight() {
  const vh = useMotionValue(800);
  useEffect(() => {
    const set = () => vh.set(window.innerHeight);
    set();
    window.addEventListener("resize", set);
    return () => window.removeEventListener("resize", set);
  }, [vh]);
  return vh;
}

export function StackPanel({
  children,
  z,
  className = "",
  last = false,
  id,
  labelledBy,
}: {
  children: ReactNode;
  /** Stacking order: each panel sits above the one before */
  z: number;
  className?: string;
  /** The last panel never drifts or dims */
  last?: boolean;
  id?: string;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const vh = useViewportHeight();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["end end", "end start"] });
  const y = useTransform([scrollYProgress, vh], ([p, h]: number[]) => p * h * 0.4);
  const dim = useTransform(scrollYProgress, [0, 1], [0, 0.85]);
  const still = reduce || last;

  return (
    <motion.div ref={ref} style={{ zIndex: z, y: still ? 0 : y }} className="relative -mt-10 lg:-mt-20">
      <section id={id} aria-labelledby={labelledBy} className={`relative scroll-mt-16 rounded-t-[40px] lg:rounded-t-[80px] ${className}`}>
        {children}
      </section>
      {!still && (
        <motion.div
          aria-hidden
          style={{ opacity: dim }}
          className="pointer-events-none absolute inset-0 z-10 rounded-t-[40px] bg-black lg:rounded-t-[80px]"
        />
      )}
    </motion.div>
  );
}

/** The hero drifts down at about a quarter of the scroll speed while the first panel covers it. */
export function HeroDrift({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [0, 170]);
  return (
    <motion.div ref={ref} style={{ y: reduce ? 0 : y }} className="relative z-0">
      {children}
    </motion.div>
  );
}
