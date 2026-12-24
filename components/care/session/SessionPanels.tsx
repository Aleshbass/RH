"use client";

/**
 * The small pieces of the check screen (build prompt P7): steps (not percentages), the connection
 * banner, video settings (data saver), the transcript drawer and the question sheet.
 */
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { FileText, Settings2, Undo2, WifiOff, X } from "@/components/icons";
import type { ProgressView } from "@/lib/care/session/view";
import type { Saver } from "./GuidePlayer";
import { cn } from "@/lib/utils";
import { stageLabel, t } from "@/lib/care/i18n/ui";

export function ProgressIndicator({ progress, locale }: { progress: ProgressView; locale?: string }) {
  return (
    <nav aria-label="Progress" className="mb-3">
      <p className="text-sm font-semibold text-rh-ink/70">
        {t(locale, "step", { n: progress.step, total: progress.total })}: {stageLabel(locale, progress.label)}
      </p>
      <ol className="mt-2 flex gap-1.5" aria-hidden>
        {Array.from({ length: progress.total }, (_, i) => (
          <li key={i} className={cn("h-1.5 flex-1 rounded-full", i < progress.step ? "bg-[var(--care-accent)]" : "bg-rh-ink/10")} />
        ))}
      </ol>
    </nav>
  );
}

/** Offline, an answer waiting to be sent, or a slow connection (with a way to switch to text). */
export function NetworkBanner({ online, queued, slow, onTextOnly }: { online: boolean; queued: boolean; slow: boolean; onTextOnly?: () => void }) {
  if (online && !queued && !slow) return null;
  return (
    <div role="status" className="mb-3 flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-[15px] text-amber-950 ring-1 ring-amber-300">
      <WifiOff className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="flex-1">
        {!online
          ? queued
            ? "You're offline. Your answer is saved and will be sent when you're back online."
            : "You're offline. You can carry on when your connection comes back."
          : queued
            ? "Sending your answer…"
            : "Your connection looks slow."}
        {online && slow && !queued && onTextOnly && (
          <button type="button" onClick={onTextOnly} className="ml-1 font-semibold underline">
            Switch to text only
          </button>
        )}
      </div>
    </div>
  );
}

const SAVER_OPTIONS: { id: Saver; label: string; hint: string }[] = [
  { id: "standard", label: "Standard video", hint: "Best picture" },
  { id: "low", label: "Data saver", hint: "Lower quality, no preloading" },
  { id: "audio", label: "Sound and picture", hint: "Joy's voice with a still picture" },
  { id: "text", label: "Text only", hint: "No video at all" },
];

export function SaverMenu({ saver, onChange }: { saver: Saver; onChange: (s: Saver) => void }) {
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    panel.current?.querySelector<HTMLElement>("input")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-rh-ink/75 hover:bg-rh-ink/5"
      >
        <Settings2 className="h-4 w-4" aria-hidden /> {SAVER_OPTIONS.find((o) => o.id === saver)?.label}
      </button>
      {open && (
        <div ref={panel} className="absolute right-0 z-30 mt-1 w-64 rounded-2xl bg-white p-2 shadow-xl ring-1 ring-rh-ink/10">
          <fieldset>
            <legend className="sr-only">Video settings</legend>
            {SAVER_OPTIONS.map((o) => (
              <label key={o.id} className={cn("flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl px-3 py-2", saver === o.id && "bg-rh-ink/[0.05]")}>
                <input
                  type="radio"
                  name="care-saver"
                  checked={saver === o.id}
                  onChange={() => {
                    onChange(o.id);
                    setOpen(false);
                  }}
                  className="mt-1 h-4 w-4 accent-rh-ink"
                />
                <span>
                  <span className="block text-[15px] font-semibold">{o.label}</span>
                  <span className="block text-[13px] text-rh-ink/60">{o.hint}</span>
                </span>
              </label>
            ))}
          </fieldset>
        </div>
      )}
    </div>
  );
}

export function TranscriptDrawer({ open, text, onClose }: { open: boolean; text: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="care-transcript-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      >
        <div className="flex items-center justify-between">
          <h2 id="care-transcript-title" className="text-lg font-bold">
            What Joy says
          </h2>
          <button ref={close} type="button" onClick={onClose} aria-label="Close" className="inline-flex h-12 w-12 items-center justify-center rounded-full hover:bg-rh-ink/5">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <p className="mt-2 whitespace-pre-line text-[17px] leading-relaxed">{text}</p>
      </div>
    </div>
  );
}

/**
 * The question, sliding up from the bottom over the lower part of the video (it sits above the
 * "Talk to a person" bar; the video doesn't move, so nothing jumps when it opens).
 */
export function QuestionSheet({
  open,
  prompt,
  headingRef,
  canUndo,
  busy,
  onUndo,
  onTranscript,
  onReplay,
  children,
  locale,
}: {
  open: boolean;
  prompt: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  canUndo: boolean;
  busy: boolean;
  onUndo: () => void;
  onTranscript: (() => void) | null;
  onReplay: (() => void) | null;
  children: ReactNode;
  locale?: string;
}) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 z-30 mx-auto w-full max-w-[460px] px-2 motion-safe:transition-transform motion-safe:duration-300",
        "bottom-[calc(4.75rem+env(safe-area-inset-bottom))]",
        open ? "translate-y-0" : "pointer-events-none translate-y-[120%]"
      )}
      aria-hidden={!open}
      inert={!open}
    >
      <section className="max-h-[62vh] overflow-y-auto rounded-[28px] bg-white p-5 shadow-[0_-12px_40px_-12px_rgba(11,19,18,0.28)]">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-rh-ink/15" aria-hidden />
        <h2 ref={headingRef} tabIndex={-1} aria-live="polite" className="text-[21px] font-semibold leading-snug tracking-[-0.01em] focus:outline-none">
          {prompt}
        </h2>
        <div className="mt-4">{children}</div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[15px]">
          {canUndo ? (
            <button type="button" onClick={onUndo} disabled={busy} className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-rh-ink/75 underline-offset-2 hover:underline">
              <Undo2 className="h-4 w-4" aria-hidden /> {t(locale, "changeLastAnswer")}
            </button>
          ) : (
            <span />
          )}
          <span className="flex items-center gap-3">
            {onReplay && (
              <button type="button" onClick={onReplay} className="min-h-[44px] font-semibold text-rh-ink/75 underline-offset-2 hover:underline">
                {t(locale, "watchJoyAgain")}
              </button>
            )}
            {onTranscript && (
              <button type="button" onClick={onTranscript} className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-rh-ink/75 underline-offset-2 hover:underline">
                <FileText className="h-4 w-4" aria-hidden /> {t(locale, "transcript")}
              </button>
            )}
          </span>
        </div>
      </section>
    </div>
  );
}
