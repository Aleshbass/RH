"use client";

/**
 * /care/followup/<token>: Joy's check-in (Rehabify Care, build prompt P10). Joy asks the pathway's
 * follow-up questions (pain today, the red-flag screen again) with her clips and captions, then how
 * often they did the exercises, and on the last check-in how satisfied they are. The engine's
 * follow-up rules decide what happens next; the member sees it straight away.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Dumbbell, Loader2, Phone } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { CareFrame, careApi, careBtn, careBtnSecondary } from "@/components/care/CareFrame";
import { AnswerControls, type AnswerValue } from "@/components/care/session/AnswerControls";
import { GuidePlayer, type GuidePlayerHandle, type PlayerSignal } from "@/components/care/session/GuidePlayer";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import type { ClipView, NodeView } from "@/lib/care/session/view";
import type { ClipPhase } from "@/lib/care/session/flow";
import { cn } from "@/lib/utils";

type CheckIn = {
  day: number;
  final: boolean;
  status: string;
  result: { level: string; reasonCodes: string[] } | null;
  planStatus: string;
  planTitle: string;
  isDemo: boolean;
  locale?: string;
  org: { name: string; emergencyNumber: string | null } | null;
  nodes: { node: NodeView; clip: ClipView | null }[];
  caseRef: string | null;
};
type Result = { level: "ok" | "CLINICIAN" | "URGENT_MEDICAL"; caseRef: string | null };

const ADHERENCE = [
  { id: "most_days", label: "Most days" },
  { id: "some_days", label: "Some days" },
  { id: "not_at_all", label: "Not at all" },
];

const p = <T,>(action: string, body: unknown) => careApi<T>(`p/${action}`, body);

function Clip({ clip, caption }: { clip: ClipView; caption: string }) {
  const player = useRef<GuidePlayerHandle>(null);
  const [phase, setPhase] = useState<ClipPhase>("loading");
  const [captionsOn, setCaptionsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const onSignal = (s: PlayerSignal) => {
    if (s === "playing") setPhase("playing");
    else if (s === "ended") setPhase("ended");
    else if (s === "blocked") setPhase("blocked");
    else if (s === "error" || s === "timeout") setPhase("failed");
  };
  if (phase === "failed") return null;
  return (
    <GuidePlayer
      ref={player}
      clip={clip}
      phase={phase}
      saver="standard"
      autoplay
      captionsOn={captionsOn}
      muted={muted}
      caption={caption}
      showQuestionAtSec={null}
      onSignal={onSignal}
      onToggleCaptions={() => setCaptionsOn((c) => !c)}
      onToggleMute={() => setMuted((m) => !m)}
    />
  );
}

export default function CareCheckInPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<CheckIn | null | undefined>(undefined);
  const [step, setStep] = useState(-1); // -1 = hello, 0..n-1 = questions, n = adherence, n+1 = satisfaction
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [adherence, setAdherence] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await p<CheckIn | null>("checkin", { token }));
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    }
  }, [token]);
  useEffect(() => void load(), [load]);

  const submit = async (satisfaction?: number, adherenceNow?: string) => {
    setBusy(true);
    setError("");
    try {
      const res = await p<Result>("checkin-submit", { token, answers, adherence: adherenceNow ?? adherence, satisfaction });
      setResult(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (data === undefined) {
    return (
      <CareFrame>
        <div className="flex min-h-[50vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-rh-ink/50" aria-label="Loading your check-in" />
        </div>
      </CareFrame>
    );
  }
  if (!data) {
    return (
      <CareFrame>
        <section className="space-y-4 pt-6 text-center">
          <JoyFace size={88} className="mx-auto" />
          <h1 className="text-[26px] font-bold">This check-in has closed</h1>
          <p className="text-[17px] text-rh-ink/75">{error || "Check-in links work for three days. Joy will send the next one."}</p>
        </section>
      </CareFrame>
    );
  }

  const frameOrg = data.org ? { name: data.org.name, logoUrl: null, primaryColor: null, emergencyNumber: data.org.emergencyNumber, memberWhatsapp: null, memberPhone: null } : null;
  const done = result ?? (data.result ? { level: data.result.level as Result["level"], caseRef: data.caseRef } : null);

  if (done) {
    const urgent = done.level === "URGENT_MEDICAL";
    return (
      <CareFrame org={frameOrg} demo={data.isDemo} locale={data.locale}>
        <section className="space-y-5 pt-2 text-center" aria-live="polite">
          {urgent ? <AlertTriangle className="mx-auto h-14 w-14 text-red-700" aria-hidden /> : <JoyFace size={88} className="mx-auto" />}
          <h1 className="text-[26px] font-bold leading-tight">
            {urgent ? "Please get help now" : done.level === "CLINICIAN" ? "A physiotherapist will call you" : data.final ? "Well done. Your plan is complete" : "Thank you. Keep going"}
          </h1>
          <p className="text-[17px] leading-relaxed text-rh-ink/75">
            {urgent
              ? "What you told us needs a doctor today. Call Rehabify now, or go to the nearest hospital emergency department. Stop the exercises."
              : done.level === "CLINICIAN"
                ? "Your answers mean a physiotherapist should look at your plan with you. Keep doing the exercises that feel fine until they call."
                : data.final
                  ? "Keep moving with the exercises that helped. If the pain comes back or gets worse, open your Rehabify Care link again any time."
                  : "You're on track. Joy will check in again soon."}
          </p>
          {done.caseRef && (
            <p className="text-[16px] text-rh-ink/70">
              Your reference is <span className="font-semibold text-rh-ink">{done.caseRef}</span>.
            </p>
          )}
          {urgent ? (
            <a href={`tel:${REHABIFY_PHONE_TEL}`} className="inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-red-700 px-6 text-lg font-bold text-white">
              <Phone className="h-5 w-5" aria-hidden /> Call Rehabify on {REHABIFY_PHONE}
            </a>
          ) : (
            <Link href={`/care/plan/${token}`} className={careBtn}>
              <Dumbbell className="h-5 w-5" aria-hidden /> Open my plan
            </Link>
          )}
        </section>
      </CareFrame>
    );
  }

  const n = data.nodes.length;
  const current = step >= 0 && step < n ? data.nodes[step] : null;

  return (
    <CareFrame org={frameOrg} demo={data.isDemo} locale={data.locale}>
      <div className="space-y-5">
        <div className="flex items-center gap-2" aria-hidden>
          {Array.from({ length: n + (data.final ? 2 : 1) }, (_, i) => (
            <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-rh-lime" : "bg-rh-ink/10")} />
          ))}
        </div>

        {step === -1 && (
          <section className="space-y-5 pt-2 text-center">
            <JoyFace size={96} className="mx-auto" />
            <p className="text-sm font-semibold uppercase tracking-wide text-rh-ink/55">Day {data.day} check-in</p>
            <h1 className="text-[26px] font-bold leading-tight">How are you getting on?</h1>
            <p className="text-[17px] leading-relaxed text-rh-ink/75">
              {n + 1} quick questions about your {data.planTitle.toLowerCase()} plan. It takes about a minute.
            </p>
            <button type="button" className={careBtn} onClick={() => setStep(0)}>
              Start
            </button>
          </section>
        )}

        {current && (
          <section className="space-y-4" key={current.node.id}>
            {current.clip && <Clip clip={current.clip} caption={current.node.script ?? current.node.prompt} />}
            <h1 className="text-[22px] font-bold leading-snug">{current.node.prompt}</h1>
            <AnswerControls
              node={current.node}
              busy={busy}
              onAnswer={(value) => {
                setAnswers((a) => ({ ...a, [current.node.id]: value }));
                setStep((s) => s + 1);
              }}
            />
          </section>
        )}

        {step === n && (
          <section className="space-y-4">
            <h1 className="text-[22px] font-bold leading-snug">Since the last check-in, how often did you do your exercises?</h1>
            <div className="space-y-2">
              {ADHERENCE.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  disabled={busy}
                  className={careBtnSecondary}
                  onClick={() => {
                    setAdherence(a.id);
                    if (data.final) setStep(n + 1);
                    else void submit(undefined, a.id);
                  }}
                >
                  {busy && adherence === a.id ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : null}
                  {a.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {step === n + 1 && data.final && (
          <section className="space-y-4">
            <h1 className="text-[22px] font-bold leading-snug">How happy are you with Rehabify Care?</h1>
            <p className="text-[15px] text-rh-ink/65">1 is not at all, 5 is very happy.</p>
            <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="How happy you are, 1 to 5">
              {[1, 2, 3, 4, 5].map((s) => (
                <button key={s} type="button" role="radio" aria-checked={false} disabled={busy} onClick={() => void submit(s)} className="flex h-14 items-center justify-center rounded-2xl bg-white text-xl font-bold ring-1 ring-inset ring-rh-ink/15 hover:bg-rh-ink/[0.04]">
                  {s}
                </button>
              ))}
            </div>
            {busy && <Loader2 className="mx-auto h-6 w-6 animate-spin" aria-label="Sending" />}
          </section>
        )}

        {error && (
          <p role="alert" className="text-[15px] text-red-700">
            {error}
          </p>
        )}
        {step >= 0 && !busy && (
          <button type="button" className="min-h-[44px] text-[15px] font-semibold underline underline-offset-4" onClick={() => setStep((s) => Math.max(-1, s - 1))}>
            Back
          </button>
        )}
        {step === -1 && (
          <p className="flex items-center justify-center gap-2 text-sm text-rh-ink/60">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Your answers go to Rehabify&apos;s clinical team, not your HMO.
          </p>
        )}
      </div>
    </CareFrame>
  );
}
