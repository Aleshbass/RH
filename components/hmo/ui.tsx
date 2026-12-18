"use client";

import type { ReactNode } from "react";
import { InfoTip } from "@/components/patient/ui";
import { cn } from "@/lib/utils";

/**
 * Building blocks for HMO portal pages: Rehabify lime with ink text for the main action, portal
 * tokens for surfaces and text (they switch on their own in dark mode), no glows.
 */
export const btnPrimary =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-rh-lime px-5 text-sm font-semibold text-rh-ink transition-colors hover:bg-rh-lime-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-ink focus-visible:ring-offset-2 focus-visible:ring-offset-pt-canvas disabled:cursor-not-allowed disabled:opacity-50";
export const btnSecondary =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-pt-surface px-5 text-sm font-semibold text-pt-ink ring-1 ring-inset ring-pt-line-strong transition-colors hover:bg-pt-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-ink disabled:cursor-not-allowed disabled:opacity-50";
export const btnDark =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-pt-primary px-5 text-sm font-semibold text-pt-on-primary transition-colors hover:bg-pt-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pt-accent disabled:cursor-not-allowed disabled:opacity-50";
export const field =
  "mt-1 block w-full rounded-xl border-0 bg-pt-surface px-3.5 py-2.5 text-[15px] text-pt-ink ring-1 ring-inset ring-pt-line-strong placeholder:text-pt-faint focus:outline-none focus:ring-2 focus:ring-pt-ink";

export function PageTitle({ title, lead, actions, eyebrow }: { title: ReactNode; lead?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-pt-faint">{eyebrow}</p>}
        <h1 className="text-[26px] font-semibold tracking-tight text-pt-ink sm:text-[30px]">{title}</h1>
        {lead && <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-pt-muted">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({
  title,
  lead,
  children,
  className,
  id,
  actions,
}: {
  title?: ReactNode;
  lead?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  actions?: ReactNode;
}) {
  return (
    <section id={id} className={cn("scroll-mt-24 rounded-3xl bg-pt-surface p-5 text-pt-ink ring-1 ring-inset ring-pt-line sm:p-6", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-start justify-between gap-3">
          {title && <h2 className="text-lg font-semibold text-pt-ink">{title}</h2>}
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {lead && <p className="mt-1 text-sm leading-relaxed text-pt-muted">{lead}</p>}
      <div className={title || lead || actions ? "mt-4" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tip }: { label: string; value: ReactNode; hint?: ReactNode; tip?: ReactNode }) {
  return (
    <div className="rounded-2xl bg-pt-surface p-4 ring-1 ring-inset ring-pt-line">
      <p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-pt-faint">
        {label}
        {tip && <InfoTip label={label}>{tip}</InfoTip>}
      </p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-pt-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-pt-muted">{hint}</p>}
    </div>
  );
}

/** Saves a CSV in the browser (nothing is sent anywhere). */
export function downloadText(filename: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
