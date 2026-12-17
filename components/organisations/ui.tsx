"use client";

/**
 * Shared pieces for /organisations and /organisations/hmos: the same look and motion as the
 * employers and physio pages (green #00cd0f on ink, canvas background, no glows).
 */
import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { Phone, Plus } from "@/components/icons";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import { track } from "@/lib/analytics/posthog";

export const EASE = [0.22, 1, 0.36, 1] as const;

export const primaryButton =
  "group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-rh-lime px-7 text-[15px] font-semibold text-rh-ink transition-colors hover:bg-rh-lime-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
export const secondaryButton =
  "group inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-7 text-[15px] font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/10 transition-colors hover:bg-rh-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink";

/**
 * The member demo (/care/demo) opens with the care pathway (build prompt P5). Until then the
 * "Try the demo" buttons become "Book a demo".
 */
export const CARE_DEMO_LIVE = false;

/** Partnerships WhatsApp (digits, e.g. 2348012345678). The button hides when it isn't set. */
export const PARTNERSHIPS_WHATSAPP = (process.env.NEXT_PUBLIC_PARTNERSHIPS_WHATSAPP ?? "").replace(/\D/g, "");

export function partnershipsWhatsAppUrl(message: string): string | null {
  return PARTNERSHIPS_WHATSAPP ? `https://wa.me/${PARTNERSHIPS_WHATSAPP}?text=${encodeURIComponent(message)}` : null;
}

export function Rise({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.5, ease: EASE, delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function SectionHeading({ title, lead, id }: { title: string; lead?: string; id?: string }) {
  return (
    <Rise>
      <h2 id={id} className="max-w-2xl text-[34px] font-bold leading-[1.05] tracking-tight text-rh-ink sm:text-5xl">
        {title}
      </h2>
      {lead && <p className="mt-4 max-w-xl text-[17px] leading-relaxed text-rh-ink/70">{lead}</p>}
    </Rise>
  );
}

/** Rehabify's emergency line (112 doesn't work in Nigeria; owner, 17 Nov 2026). */
export function EmergencyBanner() {
  return (
    <div role="note" className="bg-rh-ink px-4 py-2.5 text-center text-[13px] leading-snug text-white sm:text-sm">
      <span className="font-semibold">If this is an emergency,</span> call Rehabify on{" "}
      <a href={`tel:${REHABIFY_PHONE_TEL}`} className="inline-flex items-center gap-1 font-semibold text-rh-lime underline-offset-2 hover:underline">
        <Phone className="h-3 w-3" aria-hidden />
        {REHABIFY_PHONE}
      </a>{" "}
      or go to the nearest hospital now.
    </div>
  );
}

export function FaqList({ items }: { items: ReadonlyArray<{ question: string; answer: string }> }) {
  return (
    <div className="border-b border-rh-ink/10">
      {items.map((item) => (
        <details key={item.question} className="group border-t border-rh-ink/10">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-6 text-lg font-semibold leading-snug sm:text-xl [&::-webkit-details-marker]:hidden">
            {item.question}
            <Plus className="h-4 w-4 shrink-0 transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="-mt-2 max-w-2xl pb-6 text-[15px] leading-relaxed text-rh-ink/65 sm:text-base">{item.answer}</p>
        </details>
      ))}
    </div>
  );
}

/** Analytics with no personal data: event names and step numbers only. Needs analytics consent. */
export function trackCare(event: string, props?: Record<string, string | number>) {
  try {
    track(event, props);
  } catch {
    // Analytics must never break the page
  }
}
