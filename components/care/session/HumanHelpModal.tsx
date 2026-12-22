"use client";

/**
 * "Talk to a clinician" (build prompt P7, invariant 4): how and when they'd like to be contacted,
 * and the number to use. Sending always creates a clinician case and pauses the check.
 */
import { useEffect, useRef, useState } from "react";
import { Home, Loader2, MapPin, Video, WhatsApp, X } from "@/components/icons";
import { careBtn, careField } from "@/components/care/CareFrame";
import { BEST_TIMES, type ContactChannel } from "@/lib/care/session/view";
import { cn } from "@/lib/utils";
import { t, type UiKey } from "@/lib/care/i18n/ui";

const CHANNELS: { id: ContactChannel; label: UiKey; icon: typeof WhatsApp }[] = [
  { id: "whatsapp_call", label: "hc_whatsapp_call", icon: WhatsApp },
  { id: "video", label: "hc_video", icon: Video },
  { id: "in_person", label: "hc_in_person", icon: MapPin },
  { id: "home", label: "hc_home", icon: Home },
];
const TIME_LABELS: Record<(typeof BEST_TIMES)[number], UiKey> = { morning: "bt_morning", afternoon: "bt_afternoon", evening: "bt_evening", any: "bt_any" };

export type HelpRequest = { channel: ContactChannel; bestTime: (typeof BEST_TIMES)[number]; phone?: string };

export function HumanHelpModal({
  open,
  maskedPhone,
  demo,
  onClose,
  onSend,
  locale,
}: {
  open: boolean;
  maskedPhone: string | null;
  demo: boolean;
  onClose: () => void;
  onSend: (req: HelpRequest) => Promise<void>;
  locale?: string;
}) {
  const [channel, setChannel] = useState<ContactChannel>("whatsapp_call");
  const [bestTime, setBestTime] = useState<(typeof BEST_TIMES)[number]>("any");
  const [otherNumber, setOtherNumber] = useState(false);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    dialog.current?.querySelector<HTMLElement>("button, input, select")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSend({ channel, bestTime, phone: otherNumber && phone.trim() ? phone.trim() : undefined });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't go through. Please try again, or call Rehabify on 0806 152 5811.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={() => !busy && onClose()}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="care-help-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-[460px] overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-rh-ink sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="care-help-title" className="text-[22px] font-bold leading-tight">
            {t(locale, "helpTitle")}
          </h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="-mr-2 -mt-1 inline-flex h-12 w-12 items-center justify-center rounded-full hover:bg-rh-ink/5">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <p className="mt-1 text-[16px] text-rh-ink/70">{t(locale, "helpLead")}</p>

        <fieldset className="mt-5">
          <legend className="text-[16px] font-semibold">{t(locale, "howTalk")}</legend>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            {CHANNELS.map(({ id, label, icon: Icon }) => (
              <label
                key={id}
                className={cn(
                  "flex min-h-[56px] cursor-pointer items-center gap-2 rounded-2xl px-3 text-[16px] font-medium ring-1 ring-inset",
                  channel === id ? "bg-rh-ink/[0.04] ring-2 ring-rh-ink" : "ring-rh-ink/15"
                )}
              >
                <input type="radio" name="care-help-channel" value={id} checked={channel === id} onChange={() => setChannel(id)} className="sr-only" />
                <Icon className="h-5 w-5 shrink-0" aria-hidden /> {t(locale, label)}
              </label>
            ))}
          </div>
        </fieldset>

        <label htmlFor="care-help-time" className="mt-5 block text-[16px] font-semibold">
          {t(locale, "bestTime")}
        </label>
        <select id="care-help-time" value={bestTime} onChange={(e) => setBestTime(e.target.value as (typeof BEST_TIMES)[number])} className={careField}>
          {BEST_TIMES.map((bt) => (
            <option key={bt} value={bt}>
              {t(locale, TIME_LABELS[bt])}
            </option>
          ))}
        </select>

        {!demo && (
          <div className="mt-5 space-y-2">
            <p className="text-[16px] font-semibold">{t(locale, "yourNumber")}</p>
            {maskedPhone && !otherNumber && <p className="text-[16px] text-rh-ink/75">{t(locale, "useHmoNumber", { phone: maskedPhone })}</p>}
            <label className="flex min-h-[48px] items-center gap-3 text-[16px]">
              <input type="checkbox" checked={otherNumber} onChange={(e) => setOtherNumber(e.target.checked)} className="h-5 w-5 accent-rh-ink" />
              {t(locale, "useOtherNumber")}
            </label>
            {otherNumber && (
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="0803 123 4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                aria-label="Phone number to call"
                className={careField}
              />
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-[15px] text-red-800">
            {error}
          </p>
        )}
        <button type="button" onClick={send} disabled={busy || (otherNumber && !phone.trim())} className={cn(careBtn, "mt-6")}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : t(locale, "askContact")}
        </button>
      </div>
    </div>
  );
}
