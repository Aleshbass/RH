"use client";

/**
 * The end of a check (build prompts P7 and P9): the self-guided plan ("Open my plan"), or a
 * clinician will contact them, with their reference, what happens next and by when, and a way to
 * add a note or cancel. The wording comes from the pathway's clinician-approved messages. "Talk to
 * a person" stays on screen (the frame) either way.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Dumbbell, Loader2, Phone } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { careApi, careBtn, careBtnSecondary, careField } from "@/components/care/CareFrame";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import type { DecisionView } from "@/lib/care/session/view";
import { t, type UiKey } from "@/lib/care/i18n/ui";

const CHANNEL_KEY: Record<string, UiKey> = {
  whatsapp_call: "ch_whatsapp_call",
  video: "ch_video",
  in_person: "ch_in_person",
  home: "ch_home",
};
const TIME_KEY: Record<string, UiKey> = { morning: "tm_morning", afternoon: "tm_afternoon", evening: "tm_evening", any: "tm_any" };

const STEPS = [
  { key: "open", label: "stepReceived" },
  { key: "accepted", label: "stepAccepted" },
  { key: "contacted", label: "stepContacted" },
  { key: "scheduled", label: "stepScheduled" },
] as const satisfies readonly { key: string; label: UiKey }[];
const ORDER = ["open", "accepted", "contacted", "scheduled", "resolved"];

function contactByText(at: number, locale: string) {
  const d = new Date(at);
  const sameDay = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
  return sameDay
    ? t(locale, "todayBy", { time })
    : t(locale, "dayBy", { day: d.toLocaleDateString("en-NG", { weekday: "long", timeZone: "Africa/Lagos" }), time });
}

function OpenPlanButton({ locale }: { locale: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={careBtn}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const { url } = await careApi<{ url: string }>("plan-link", {});
            router.push(url);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Dumbbell className="h-5 w-5" aria-hidden />}
        {t(locale, "openMyPlan")}
      </button>
      {error && (
        <p role="alert" className="text-center text-[15px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function CaseActions({ urgent, locale }: { urgent: boolean; locale: string }) {
  const [mode, setMode] = useState<"idle" | "note" | "cancel">("idle");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const send = async (action: "note" | "cancel") => {
    setBusy(true);
    setError(null);
    try {
      await careApi("case-update", { action, note });
      setDone(action === "cancel" ? t(locale, "cancelledDone") : t(locale, "noteDone"));
      setMode("idle");
      setNote("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (done) return <p className="rounded-2xl bg-white px-4 py-3 text-left text-[15px] ring-1 ring-rh-ink/10">{done}</p>;
  return (
    <div className="space-y-3 text-left">
      {mode === "idle" ? (
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-[15px] font-semibold">
          <button type="button" className="min-h-[44px] underline underline-offset-4" onClick={() => setMode("note")}>
            {t(locale, "addNote")}
          </button>
          {!urgent && (
            <button type="button" className="min-h-[44px] text-rh-ink/70 underline underline-offset-4" onClick={() => setMode("cancel")}>
              {t(locale, "cancelRequest")}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10">
          <label className="block text-[15px] font-semibold" htmlFor="care-case-note">
            {mode === "note" ? t(locale, "yourNote") : t(locale, "whyCancel")}
          </label>
          <textarea id="care-case-note" rows={3} maxLength={1000} className={careField} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && (
            <p role="alert" className="text-[15px] text-red-700">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={careBtnSecondary} onClick={() => setMode("idle")} disabled={busy}>
              {t(locale, "back")}
            </button>
            <button type="button" className={careBtn} onClick={() => void send(mode)} disabled={busy || (mode === "note" && !note.trim())}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {mode === "note" ? t(locale, "sendNote") : t(locale, "cancelRequestBtn")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function OutcomeScreen({ decision, demo, locale = "en" }: { decision: DecisionView; demo: boolean; locale?: string }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  if (decision.level === "AUTONOMOUS" && decision.plan) {
    return (
      <section className="space-y-5 pt-2" aria-labelledby="care-outcome-heading">
        <JoyFace size={72} />
        <h1 id="care-outcome-heading" ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none">
          {t(locale, "yourPlan")}
        </h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/75">{decision.explanation}</p>
        {decision.planReady && <OpenPlanButton locale={locale} />}
        <div className="rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-rh-ink/55">{t(locale, "forWeeks", { n: decision.plan.weeks })}</p>
          <ul className="divide-y divide-rh-ink/10">
            {decision.plan.exercises.map((e) => (
              <li key={e.name} className="flex items-start gap-3 py-3">
                <Dumbbell className="mt-0.5 h-5 w-5 shrink-0 text-rh-ink/60" aria-hidden />
                <div>
                  <p className="font-semibold">{e.name}</p>
                  <p className="text-[15px] text-rh-ink/70">
                    {e.sets} {e.sets === 1 ? "set" : "sets"}
                    {e.reps ? ` of ${e.reps}` : ""}
                    {e.holdSec ? `, hold ${e.holdSec} seconds` : ""}, {e.perDay === 1 ? "once" : `${e.perDay} times`} a day
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex gap-3 rounded-3xl bg-rh-lime/15 p-4">
          <ArrowRight className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <p className="text-[15px] leading-relaxed">
            {decision.planReady ? t(locale, "planCheckins") : t(locale, "planDemoCheckins")}
          </p>
        </div>
        <p className="text-[15px] text-rh-ink/65">{t(locale, "stopSharpPain")}</p>
      </section>
    );
  }

  const status = decision.caseStatus;
  const reached = status ? ORDER.indexOf(status) : -1;
  const urgent = decision.level === "URGENT_MEDICAL";
  return (
    <section className="space-y-5 pt-2 text-center" aria-labelledby="care-outcome-heading">
      <JoyFace size={88} className="mx-auto" />
      <h1 id="care-outcome-heading" ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none">
        {status === "cancelled"
          ? t(locale, "requestCancelled")
          : decision.humanRequested
            ? t(locale, "physioWillContact")
            : t(locale, "physioWillLook")}
      </h1>
      <p className="text-[17px] leading-relaxed text-rh-ink/75">
        {decision.humanRequested ? t(locale, "pausedCheck") : decision.explanation}
        {decision.contactBy && status !== "cancelled" ? ` ${t(locale, "expectHear", { when: contactByText(decision.contactBy, locale) })}` : ""}
      </p>
      {decision.contact && status !== "cancelled" && (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-[16px] ring-1 ring-rh-ink/10">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-rh-ink/70" aria-hidden />
          <span>
            {t(locale, CHANNEL_KEY[decision.contact.channel] ?? "ch_phone")}
            {decision.contact.bestTime && TIME_KEY[decision.contact.bestTime] ? `, ${t(locale, TIME_KEY[decision.contact.bestTime])}` : ""}
          </span>
        </p>
      )}
      {status && status !== "cancelled" && status !== "resolved" && (
        <ol className="space-y-2 rounded-3xl bg-white p-4 text-left ring-1 ring-rh-ink/10" aria-label="What happens next">
          {STEPS.map((step, i) => {
            const done = i <= reached;
            return (
              <li key={step.key} className="flex items-center gap-3 text-[15px]">
                <span
                  className={
                    done
                      ? "flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-rh-lime text-rh-ink"
                      : "flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-2 ring-inset ring-rh-ink/15"
                  }
                  aria-hidden
                >
                  {done && <CheckCircle2 className="h-4 w-4" />}
                </span>
                <span className={done ? "font-semibold" : "text-rh-ink/60"}>
                  {t(locale, step.label)}
                  <span className="sr-only">{done ? t(locale, "stepDoneSr") : t(locale, "stepNotYetSr")}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {decision.caseRef && <p className="text-[16px] text-rh-ink/70">{t(locale, "yourReference")} <span className="font-semibold text-rh-ink">{decision.caseRef}</span>.</p>}
      {demo && <p className="text-sm text-rh-ink/60">{t(locale, "demoNoContact")}</p>}
      {decision.caseRef && status && status !== "cancelled" && status !== "resolved" && <CaseActions urgent={urgent} locale={locale} />}
      <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
        <Phone className="h-5 w-5" aria-hidden /> {locale === "en" ? `Call Rehabify on ${REHABIFY_PHONE}` : t(locale, "callRehabify")}
      </a>
    </section>
  );
}
