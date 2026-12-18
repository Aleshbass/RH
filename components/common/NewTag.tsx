"use client";

/**
 * The "New" tag for a feature that went live in the last 72 hours (lib/newFeature.ts). Brand green
 * with ink text, no glow. Reads the clock only after the page has loaded (so the server and the
 * browser render the same thing) and checks again every 10 minutes, so it goes away on time.
 */
import { useEffect, useState } from "react";
import { isNewFeature } from "@/lib/newFeature";
import { cn } from "@/lib/utils";

/** The current time for "New" checks: null until the page has loaded in the browser. */
export function useNewFeatureClock(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 10 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export const newTagClass = "inline-flex shrink-0 items-center rounded-full bg-rh-lime px-2 py-0.5 text-[10px] font-bold leading-none text-rh-ink";

export function NewTag({ since, className }: { since: string | undefined | null; className?: string }) {
  const now = useNewFeatureClock();
  if (now === null || !isNewFeature(since, now)) return null;
  return <span className={cn(newTagClass, className)}>New</span>;
}
