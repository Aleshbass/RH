"use client";

/**
 * /care/<token>: a member's way in (Rehabify Care, P5). Landing (their HMO's name, Joy, Start),
 * the notice and consents (nothing pre-ticked) with year of birth, then the phone check: "Verify
 * with WhatsApp" (send a code to Joy) or a text-message code. Then the session (/care/session).
 * Every state has a way out: urgent help, and a person to talk to.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { Check, Loader2, MessageSquare, WhatsApp } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { CareFrame, careApi, careBtn, careBtnSecondary, careField, type CareOrgBranding } from "@/components/care/CareFrame";
import { MEMBER_CONSENTS, MEMBER_NOTICE, type MemberConsentKey } from "@/lib/care/memberNotice";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import { t, type UiKey } from "@/lib/care/i18n/ui";

const NOTICE_KEYS: UiKey[] = ["notice1", "notice2", "notice3", "notice4", "notice5", "notice6"];

type OpenResult = {
  state: "ok" | "not_found" | "revoked" | "expired" | "used_up" | "full" | "resume" | "completed" | "opening_soon" | "care_disabled";
  kind?: "member" | "cohort" | "demo";
  org?: CareOrgBranding;
  maskedPhone?: string;
  languages?: string[];
};
type Step = "loading" | "landing" | "notice" | "verify" | "escalated" | "over_cap" | "closed";

// Which are open comes from the link (careMember.openLink: drafts only on demo and test organisations)
const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "pcm", label: "Pidgin" },
  { code: "yo", label: "Yorùbá" },
  { code: "ig", label: "Igbo" },
  { code: "ha", label: "Hausa" },
];

export default function CareEntryPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [link, setLink] = useState<OpenResult | null>(null);
  const [step, setStep] = useState<Step>("loading");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [locale, setLocale] = useState("en");
  const [consents, setConsents] = useState<Record<MemberConsentKey, boolean>>({
    health_data: false,
    share_with_clinician: false,
    share_outcome_with_hmo: false,
    whatsapp_followup: false,
  });
  const [birthYear, setBirthYear] = useState("");
  const [caseRef, setCaseRef] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    careApi<OpenResult>("open", { token })
      .then((res) => {
        setLink(res);
        setStep(res.state === "ok" || res.state === "resume" ? "landing" : "closed");
      })
      .catch(() => {
        setLink({ state: "not_found" });
        setStep("closed");
      });
  }, [token]);

  // Focus each step's heading for screen readers and keyboards
  useEffect(() => {
    if (step !== "loading") requestAnimationFrame(() => headingRef.current?.focus());
  }, [step]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const begin = () =>
    run(async () => {
      const res = await careApi<{ next: "verify" | "session" | "escalated"; caseRef?: string }>("begin", {
        token,
        consents,
        birthYear: Number(birthYear),
        locale,
      });
      if (res.next === "session") router.push("/care/session");
      else if (res.next === "escalated") {
        setCaseRef(res.caseRef ?? null);
        setStep("escalated");
      } else setStep("verify");
    });

  const resume = () =>
    run(async () => {
      await careApi("resume", { token });
      setStep("verify");
    });

  const org = link?.org ?? null;
  const required = MEMBER_CONSENTS.filter((c) => c.required).every((c) => consents[c.key]);
  const yearOk = /^\d{4}$/.test(birthYear);

  if (step === "loading") {
    return (
      <CareFrame>
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-rh-ink/50" aria-label="Loading" />
        </div>
      </CareFrame>
    );
  }

  if (step === "closed") return <ClosedLink result={link ?? { state: "not_found" }} headingRef={headingRef} />;

  return (
    <CareFrame org={org} demo={link?.kind === "demo"} locale={locale}>
      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-[15px] font-medium text-red-800">
          {error}
        </p>
      )}

      {step === "landing" && (
        <section className="space-y-6 pt-4 text-center">
          <JoyFace size={112} className="mx-auto ring-4 ring-white" />
          <div>
            <h1 ref={headingRef} tabIndex={-1} className="text-[30px] font-bold leading-tight tracking-tight focus:outline-none">
              {link?.state === "resume" ? t(locale, "welcomeBack") : t(locale, "startTitle")}
            </h1>
            <p className="mt-3 text-[17px] leading-relaxed text-rh-ink/70">
              {link?.state === "resume"
                ? t(locale, "resumeText")
                : t(locale, "startIntro", { org: org?.name ?? t(locale, "yourHmo") })}
            </p>
          </div>
          {link?.state !== "resume" && (
            <label className="mx-auto block max-w-xs text-left text-sm font-semibold">
              {t(locale, "language")}
              <select className={careField} value={locale} onChange={(e) => setLocale(e.target.value)}>
                {LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code} disabled={!(link?.languages ?? ["en"]).includes(l.code)}>
                    {l.label}
                    {(link?.languages ?? ["en"]).includes(l.code) ? "" : ` (${t(locale, "comingSoon")})`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button type="button" className={careBtn} disabled={busy} onClick={() => (link?.state === "resume" ? resume() : setStep("notice"))}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            {link?.state === "resume" ? t(locale, "carryOn") : t(locale, "start")}
          </button>
        </section>
      )}

      {step === "notice" && (
        <section className="space-y-5">
          <h1 ref={headingRef} tabIndex={-1} className="text-[26px] font-bold tracking-tight focus:outline-none">
            {t(locale, "noticeTitle")}
          </h1>
          <ul className="space-y-3">
            {MEMBER_NOTICE.points.map((point, i) => (
              <li key={point} className="flex gap-3 text-[16px] leading-relaxed text-rh-ink/80">
                <Check className="mt-1 h-4 w-4 shrink-0 text-rh-ink" aria-hidden />
                <span>{NOTICE_KEYS[i] ? t(locale, NOTICE_KEYS[i]) : point}</span>
              </li>
            ))}
          </ul>
          <fieldset className="space-y-3 rounded-2xl bg-white p-4 ring-1 ring-inset ring-rh-ink/[0.06]">
            <legend className="sr-only">Your choices</legend>
            {MEMBER_CONSENTS.map((c) => (
              <label key={c.key} className="flex min-h-[48px] cursor-pointer items-start gap-3 text-[16px] leading-snug">
                <input
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0 accent-rh-ink"
                  checked={consents[c.key]}
                  onChange={(e) => setConsents((s) => ({ ...s, [c.key]: e.target.checked }))}
                  aria-required={c.required}
                />
                <span>
                  {t(locale, `consent_${c.key}` as UiKey)}
                  {c.required && <span className="text-rh-ink/50"> {t(locale, "required")}</span>}
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block text-[16px] font-semibold">
            {t(locale, "yearBorn")}
            <input className={careField} inputMode="numeric" pattern="\d{4}" maxLength={4} placeholder={t(locale, "yearExample")} value={birthYear} onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, ""))} />
          </label>
          <button type="button" className={careBtn} disabled={!required || !yearOk || busy} onClick={begin}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            {t(locale, "continue")}
          </button>
        </section>
      )}

      {step === "verify" && link && (
        <VerifyPhone
          headingRef={headingRef}
          cohort={link.kind === "cohort" && link.state !== "resume"}
          maskedPhone={link.maskedPhone}
          locale={locale}
          onDone={(next) => {
            if (next === "escalated") setStep("escalated");
            else if (next === "over_cap") setStep("over_cap");
            else router.push("/care/session");
          }}
        />
      )}

      {step === "escalated" && (
        <section className="space-y-4 pt-4 text-center">
          <JoyFace size={88} className="mx-auto" />
          <h1 ref={headingRef} tabIndex={-1} className="text-[26px] font-bold tracking-tight focus:outline-none">
            A physiotherapist will contact you
          </h1>
          <p className="text-[17px] leading-relaxed text-rh-ink/70">
            For your safety, a licensed Rehabify physiotherapist will look at this with you personally, usually within one working day.
            {caseRef ? ` Your reference is ${caseRef}.` : ""}
          </p>
          <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
            Call Rehabify on {REHABIFY_PHONE}
          </a>
        </section>
      )}

      {step === "over_cap" && (
        <section className="space-y-4 pt-4 text-center">
          <h1 ref={headingRef} tabIndex={-1} className="text-[26px] font-bold tracking-tight focus:outline-none">
            This link is full
          </h1>
          <p className="text-[17px] leading-relaxed text-rh-ink/70">
            All the places on this link have been taken. Please ask {org?.name ?? "your HMO"} for a new link, or talk to Rehabify.
          </p>
          <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
            Call Rehabify on {REHABIFY_PHONE}
          </a>
        </section>
      )}
    </CareFrame>
  );
}

function VerifyPhone({
  cohort,
  maskedPhone,
  onDone,
  headingRef,
  locale,
}: {
  cohort: boolean;
  maskedPhone?: string;
  locale: string;
  onDone: (next: "session" | "escalated" | "over_cap") => void;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [enroleeRef, setEnroleeRef] = useState("");
  const [phone, setPhone] = useState("");
  const [mode, setMode] = useState<"choose" | "whatsapp" | "sms">("choose");
  const [wa, setWa] = useState<{ url: string; code: string } | null>(null);
  const [masked, setMasked] = useState(maskedPhone ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  const start = async (method: "whatsapp" | "sms") => {
    setBusy(true);
    setError("");
    try {
      const res = await careApi<{ maskedPhone: string; waUrl?: string; code?: string }>("verify-start", {
        method,
        enroleeRef: cohort ? enroleeRef : undefined,
        phone: cohort ? phone : undefined,
      });
      setMasked(res.maskedPhone);
      if (method === "whatsapp" && res.waUrl && res.code) {
        setWa({ url: res.waUrl, code: res.code });
        setMode("whatsapp");
        window.open(res.waUrl, "_blank", "noopener");
      } else setMode("sms");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  // While they're on WhatsApp: check every few seconds whether Joy has confirmed the code
  const poll = useCallback(async () => {
    try {
      const res = await careApi<{ state: string }>("verify-status");
      if (res.state === "verified") onDone("session");
      if (res.state === "escalated") onDone("escalated");
    } catch {
      // Try again next tick
    }
  }, [onDone]);
  useEffect(() => {
    if (mode !== "whatsapp") return;
    const t = setInterval(poll, 3000);
    return () => clearInterval(t);
  }, [mode, poll]);

  const check = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await careApi<{ verified: boolean; next?: "session" | "escalated" | "over_cap"; attemptsLeft?: number }>("verify-check", { code });
      if (res.verified) onDone(res.next ?? "session");
      else setError(`That code isn't right. ${res.attemptsLeft ?? 0} tries left.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-5">
      <h1 ref={headingRef} tabIndex={-1} className="text-[26px] font-bold tracking-tight focus:outline-none">
        {t(locale, "verifyTitle")}
      </h1>
      <p className="text-[16px] leading-relaxed text-rh-ink/70">
        {cohort
          ? "Enter your member ID from your HMO card and your phone number."
          : masked
            ? t(locale, "verifyLead", { phone: masked })
            : `We'll confirm it's you on the number your HMO has for you.`}
      </p>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-[15px] font-medium text-red-800">
          {error}
        </p>
      )}

      {mode === "choose" && (
        <>
          {cohort && (
            <div className="space-y-3">
              <label className="block text-[16px] font-semibold">
                Member ID
                <input className={careField} autoComplete="off" value={enroleeRef} onChange={(e) => setEnroleeRef(e.target.value)} />
              </label>
              <label className="block text-[16px] font-semibold">
                Phone number
                <input className={careField} type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
            </div>
          )}
          <button type="button" className={careBtn} disabled={busy || (cohort && (!enroleeRef.trim() || !phone.trim()))} onClick={() => start("whatsapp")}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <WhatsApp className="h-5 w-5" />}
            {t(locale, "verifyWhatsApp")}
          </button>
          <button type="button" className={careBtnSecondary} disabled={busy || (cohort && (!enroleeRef.trim() || !phone.trim()))} onClick={() => start("sms")}>
            <MessageSquare className="h-5 w-5" />
            {t(locale, "sendText")}
          </button>
        </>
      )}

      {mode === "whatsapp" && wa && (
        <div className="space-y-4 rounded-2xl bg-white p-5 ring-1 ring-inset ring-rh-ink/[0.06]">
          <p className="text-[16px] leading-relaxed">
            {t(locale, "waInstructions")}
          </p>
          <p className="text-center font-mono text-2xl font-bold tracking-[0.3em]" aria-label={`Your code is ${wa.code.split("").join(" ")}`}>
            {wa.code}
          </p>
          <a href={wa.url} target="_blank" rel="noopener" className={careBtn}>
            <WhatsApp className="h-5 w-5" /> {t(locale, "openWhatsAppAgain")}
          </a>
          <p className="flex items-center justify-center gap-2 text-sm text-rh-ink/60" aria-live="polite">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> {t(locale, "waitingMessage")}
          </p>
          <button
            type="button"
            className="w-full text-sm font-semibold underline-offset-2 hover:underline"
            onClick={() => {
              setNote("");
              setMode("choose");
            }}
          >
            {t(locale, "useTextInstead")}
          </button>
          {note && <p className="text-sm">{note}</p>}
        </div>
      )}

      {mode === "sms" && (
        <div className="space-y-4">
          <p className="text-[16px]">We sent a 6-digit code to {masked}. It works for 10 minutes.</p>
          <label className="block text-[16px] font-semibold">
            Code
            <input
              className={`${careField} text-center font-mono text-2xl tracking-[0.4em]`}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <button type="button" className={careBtn} disabled={busy || code.length !== 6} onClick={check}>
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}
            Confirm
          </button>
          <button type="button" className="w-full text-sm font-semibold underline-offset-2 hover:underline" onClick={() => setMode("choose")}>
            Send a new code
          </button>
        </div>
      )}
    </section>
  );
}

function ClosedLink({ result, headingRef }: { result: OpenResult; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
  const org = result.org ?? null;
  const copy: Record<string, { title: string; body: string }> = {
    care_disabled: { title: "Rehabify Care is paused", body: "We're making some changes. If you need care now, call Rehabify." },
    opening_soon: { title: "Opening soon", body: `${org?.name ?? "Your HMO"}'s Rehabify Care isn't open yet. Please try your link again later.` },
    completed: { title: "You've finished your check", body: "Your next steps were shown at the end of your check. If you need anything, talk to us." },
    expired: { title: "This link has expired", body: `Please ask ${org?.name ?? "your HMO"} for a new link.` },
    revoked: { title: "This link was cancelled", body: "Please ask your HMO for a new link." },
    used_up: { title: "This link has already been used", body: "Please ask your HMO for a new link." },
    full: { title: "This link is full", body: `All the places on this link have been taken. Please ask ${org?.name ?? "your HMO"} for a new link.` },
    not_found: { title: "We couldn't open this link", body: "Check you copied the whole link, or ask your HMO for a new one." },
  };
  const c = copy[result.state] ?? copy.not_found;
  const contact = org?.memberWhatsapp ? `https://wa.me/${org.memberWhatsapp.replace(/\D/g, "")}` : null;
  return (
    <CareFrame org={org}>
      <section className="space-y-4 pt-6 text-center">
        <h1 ref={headingRef} tabIndex={-1} className="text-[26px] font-bold tracking-tight focus:outline-none">
          {c.title}
        </h1>
        <p className="text-[17px] leading-relaxed text-rh-ink/70">{c.body}</p>
        <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
          Call Rehabify on {REHABIFY_PHONE}
        </a>
        {contact && (
          <a href={contact} target="_blank" rel="noopener" className={careBtnSecondary}>
            <WhatsApp className="h-5 w-5" /> WhatsApp {org?.name}
          </a>
        )}
      </section>
    </CareFrame>
  );
}
