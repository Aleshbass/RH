"use client";

/**
 * The end of a check (build prompt P7): a clinician will contact them (with their reference and how
 * we'll reach them), or the self-guided plan. The wording comes from the pathway's
 * clinician-approved messages. "Talk to a person" stays on screen (the frame) either way.
 */
import { useEffect, useRef } from "react";
import { CheckCircle2, Dumbbell, Phone } from "@/components/icons";
import { JoyAvatar } from "@/components/marketing/JoyAvatar";
import { careBtnSecondary } from "@/components/care/CareFrame";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import type { DecisionView } from "@/lib/care/session/view";

const CHANNEL_TEXT: Record<string, string> = {
  whatsapp_call: "a WhatsApp call",
  video: "a video call",
  in_person: "a visit to a clinic",
  home: "a home visit",
};
const TIME_TEXT: Record<string, string> = { morning: "in the morning", afternoon: "in the afternoon", evening: "in the evening", any: "at any time" };

export function OutcomeScreen({ decision, demo }: { decision: DecisionView; demo: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  if (decision.level === "AUTONOMOUS" && decision.plan) {
    return (
      <section className="space-y-5 pt-2" aria-labelledby="care-outcome-heading">
        <JoyAvatar size={72} />
        <h1 id="care-outcome-heading" ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none">
          Your exercise plan
        </h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/75">{decision.explanation}</p>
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
        <p className="text-[15px] text-rh-ink/65">Stop any exercise that causes sharp pain. If anything gets worse, tap &quot;Talk to a person&quot;.</p>
      </section>
    );
  }

  return (
    <section className="space-y-5 pt-2 text-center" aria-labelledby="care-outcome-heading">
      <JoyAvatar size={88} className="mx-auto" />
      <h1 id="care-outcome-heading" ref={heading} tabIndex={-1} className="text-[26px] font-bold leading-tight focus:outline-none">
        {decision.humanRequested ? "A physiotherapist will contact you" : "A physiotherapist will look at this with you"}
      </h1>
      <p className="text-[17px] leading-relaxed text-rh-ink/75">
        {decision.humanRequested ? "We've paused your check. A licensed Rehabify physiotherapist will contact you, usually within one working day." : decision.explanation}
      </p>
      {decision.contact && (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-[16px] ring-1 ring-rh-ink/10">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-rh-ink/70" aria-hidden />
          <span>
            By {CHANNEL_TEXT[decision.contact.channel] ?? "phone"}
            {decision.contact.bestTime ? `, ${TIME_TEXT[decision.contact.bestTime] ?? ""}` : ""}
          </span>
        </p>
      )}
      {decision.caseRef && <p className="text-[16px] text-rh-ink/70">Your reference is <span className="font-semibold text-rh-ink">{decision.caseRef}</span>.</p>}
      {demo && <p className="text-sm text-rh-ink/60">Demo: no one will contact you.</p>}
      <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
        <Phone className="h-5 w-5" aria-hidden /> Call Rehabify on {REHABIFY_PHONE}
      </a>
    </section>
  );
}
