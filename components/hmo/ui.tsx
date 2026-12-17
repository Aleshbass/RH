"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Building blocks for HMO portal pages (green on ink, no glows). */
export const btnPrimary =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-rh-lime px-5 text-sm font-semibold text-rh-ink transition-colors hover:bg-rh-lime-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
export const btnSecondary =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-rh-ink ring-1 ring-inset ring-rh-ink/15 transition-colors hover:bg-rh-ink/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rh-ink disabled:cursor-not-allowed disabled:opacity-50";
export const field =
  "mt-1 block w-full rounded-xl border-0 bg-white px-3.5 py-2.5 text-[15px] text-rh-ink ring-1 ring-inset ring-rh-ink/15 placeholder:text-rh-ink/35 focus:outline-none focus:ring-2 focus:ring-rh-ink";

export function PageTitle({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-[28px] font-bold tracking-tight sm:text-[32px]">{title}</h1>
        {lead && <p className="mt-1 max-w-2xl text-[15px] leading-relaxed text-rh-ink/65">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, lead, children, className, id }: { title?: string; lead?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-24 rounded-[1.5rem] bg-white p-5 ring-1 ring-inset ring-rh-ink/[0.06] sm:p-6", className)}>
      {title && <h2 className="text-lg font-bold">{title}</h2>}
      {lead && <p className="mt-1 text-sm leading-relaxed text-rh-ink/65">{lead}</p>}
      <div className={title || lead ? "mt-4" : ""}>{children}</div>
    </section>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-2xl bg-rh-canvas p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-rh-ink/55">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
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
