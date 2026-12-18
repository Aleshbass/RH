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

const CHANNEL_TEXT: Record<string, string> = {
  whatsapp_call: "a WhatsApp call",
  video: "a video call",
  in_person: "a visit to a clinic",
  home: "a home visit",
};
const TIME_TEXT: Record<string, string> = { morning: "in the morning", afternoon: "in the afternoon", evening: "in the evening", any: "at any time" };

const STEPS = [
  { key: "open", label: "We have your request" },
  { key: "accepted", label: "A physiotherapist has your case" },
  { key: "contacted", label: "They've contacted you" },
  { key: "scheduled", label: "Your appointment is booked" },
] as const;
const ORDER = ["open", "accepted", "contacted", "scheduled", "resolved"];

function contactByText(at: number) {
  const d = new Date(at);
  const sameDay = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
  return sameDay ? `today by ${time}` : `by ${d.toLocaleDateString("en-NG", { weekday: "long", timeZone: "Africa/Lagos" })}, ${time}`;
}

function OpenPlanButton() {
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
        Open my plan
      </button>
      {error && (
        <p role="alert" className="text-center text-[15px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function CaseActions({ urgent }: { urgent: boolean }) {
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
      setDone(action === "cancel" ? "Your request is cancelled. If you need help later, open your link again or message Joy." : "Thanks. Your note is with the physiotherapist.");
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
            Add a note for the physiotherapist
          </button>
          {!urgent && (
            <button type="button" className="min-h-[44px] text-rh-ink/70 underline underline-offset-4" onClick={() => setMode("cancel")}>
              Cancel my request
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3 rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10">
          <label className="block text-[15px] font-semibold" htmlFor="care-case-note">
            {mode === "note" ? "Your note" : "Why are you cancelling? (optional)"}
          </label>
          <textarea id="care-case-note" rows={3} maxLength={1000} className={careField} value={note} onChange={(e) => setNote(e.target.value)} />
          {error && (
            <p role="alert" className="text-[15px] text-red-700">
              {error}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={careBtnSecondary} onClick={() => setMode("idle")} disabled={busy}>
              Back
            </button>
            <button type="button" className={careBtn} onClick={() => void send(mode)} disabled={busy || (mode === "note" && !note.trim())}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {mode === "note" ? "Send note" : "Cancel request"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function OutcomeScreen({ decision, demo }: { decision: DecisionView; demo: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  if (decision.level === "AUTONOMOUS" && decision.plan) {
    return (
      <section className="space-y-5 pt-2" aria-labelledby="care-outcome-heading">
        <JoyFace size={72} />
        <h1 id="care-outcome-heading" ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none">
          Your exercise plan
        </h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/75">{decision.explanation}</p>
        {decision.planReady && <OpenPlanButton />}
        <div className="rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10">
          <p className="mb-3 text-sm font-semibold uppercase tracking-wide text-rh-ink/55">For {decision.plan.weeks} weeks</p>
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
            {decision.planReady
              ? "Joy will check in on WhatsApp on day 2, 7 and 14. Your plan shows each exercise, with a 3D demonstration where we have one."
              : "In a real check, the plan opens here and Joy checks in on WhatsApp on day 2, 7 and 14."}
          </p>
        </div>
        <p className="text-[15px] text-rh-ink/65">Stop any exercise that causes sharp pain. If anything gets worse, tap &quot;Talk to a person&quot;.</p>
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
          ? "Your request is cancelled"
          : decision.humanRequested
            ? "A physiotherapist will contact you"
            : "A physiotherapist will look at this with you"}
      </h1>
      <p className="text-[17px] leading-relaxed text-rh-ink/75">
        {decision.humanRequested ? "We've paused your check. A licensed Rehabify physiotherapist will contact you." : decision.explanation}
        {decision.contactBy && status !== "cancelled" ? ` Expect to hear from them ${contactByText(decision.contactBy)}.` : ""}
      </p>
      {decision.contact && status !== "cancelled" && (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-[16px] ring-1 ring-rh-ink/10">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-rh-ink/70" aria-hidden />
          <span>
            By {CHANNEL_TEXT[decision.contact.channel] ?? "phone"}
            {decision.contact.bestTime ? `, ${TIME_TEXT[decision.contact.bestTime] ?? ""}` : ""}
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
                  {step.label}
                  <span className="sr-only">{done ? " (done)" : " (not yet)"}</span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {decision.caseRef && <p className="text-[16px] text-rh-ink/70">Your reference is <span className="font-semibold text-rh-ink">{decision.caseRef}</span>.</p>}
      {demo && <p className="text-sm text-rh-ink/60">Demo: no one will contact you.</p>}
      {decision.caseRef && status && status !== "cancelled" && status !== "resolved" && <CaseActions urgent={urgent} />}
      <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
        <Phone className="h-5 w-5" aria-hidden /> Call Rehabify on {REHABIFY_PHONE}
      </a>
    </section>
  );
}
