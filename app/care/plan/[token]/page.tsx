"use client";

/**
 * /care/plan/<token>: a member's self-guided plan (Rehabify Care, build prompt P9). Today's
 * exercises with 3D demonstrations (approved ones only), a tick for each one done, today's pain,
 * the pain trend, Joy's check-ins, the safety net and "Talk to a clinician", always there.
 * The token comes from Joy's WhatsApp message or "Open my plan" on the result screen.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { AlertTriangle, Calendar, Check, CheckCircle2, ChevronRight, Dumbbell, Loader2, MessageCircle, X } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { CareFrame, careApi, careBtn, careBtnSecondary, careField } from "@/components/care/CareFrame";
import { EXERCISE_CATALOG } from "@/convex/exerciseLibraryCatalog";
import type { ViewerGrant } from "@/lib/exercise3d/useViewerGrant";
import { cn } from "@/lib/utils";

const ExerciseViewer = dynamic(() => import("@/components/exercise3d/ExerciseViewer").then((m) => m.ExerciseViewer), {
  ssr: false,
  loading: () => (
    <div className="flex aspect-square w-full items-center justify-center rounded-2xl bg-rh-honeydew">
      <Loader2 className="h-6 w-6 animate-spin text-rh-ink/50" aria-label="Loading the demonstration" />
    </div>
  ),
});

type Exercise = { index: number; name: string; dose: string; frequency: string | null; steps: string[]; clipId: string | null; doneToday: number };
type Plan = {
  title: string;
  status: "active" | "completed" | "stopped" | "escalated";
  isDemo: boolean;
  locale?: string;
  weeks: number;
  day: number;
  totalDays: number;
  org: { name: string; emergencyNumber: string | null; primaryColor: string | null } | null;
  exercises: Exercise[];
  activeDays: number;
  painToday: number | null;
  painTrend: { day: string; pain: number }[];
  baselinePain: number | null;
  safetyNet: string[];
  checkIns: { day: number; dueAt: number; status: string }[];
  caseRef: string | null;
  caseStatus: string | null;
  whatsapp: boolean;
};

const p = <T,>(action: string, body: unknown) => careApi<T>(`p/${action}`, body);

function timesPerDay(frequency: string | null) {
  const m = /(\d+)\s*times/.exec(frequency ?? "");
  return m ? Number(m[1]) : 1;
}

export default function CarePlanPage() {
  const { token } = useParams<{ token: string }>();
  const [plan, setPlan] = useState<Plan | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [talking, setTalking] = useState(false);

  const load = useCallback(async () => {
    try {
      setPlan(await p<Plan | null>("view", { token }));
    } catch (e) {
      setError((e as Error).message);
      setPlan(null);
    }
  }, [token]);
  useEffect(() => void load(), [load]);

  // Keys for the 3D demonstrations, kept for this page only
  const grants = useMemo(() => new Map<string, ViewerGrant>(), []);
  const requestGrant = useCallback(
    async (clipIds: string[]) => {
      const known = grants.get("care");
      const missing = clipIds.filter((id) => !known?.clips[id] && !known?.denied.includes(id));
      if (known?.character && missing.length === 0) return known;
      const fresh = await p<ViewerGrant>("grant", { token, version: EXERCISE_CATALOG.version, clipIds: missing.length ? missing : clipIds });
      const merged: ViewerGrant = {
        version: fresh.version,
        character: fresh.character ?? known?.character ?? null,
        clips: { ...(known?.clips ?? {}), ...fresh.clips },
        denied: [...new Set([...(known?.denied ?? []), ...fresh.denied])],
        watermark: fresh.watermark,
      };
      grants.set("care", merged);
      return merged;
    },
    [grants, token]
  );

  const log = async (itemIndex: number, painScore?: number) => {
    setBusy(painScore !== undefined ? "pain" : `ex-${itemIndex}`);
    setError("");
    try {
      await p("log", { token, itemIndex, painScore });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  if (plan === undefined) {
    return (
      <CareFrame>
        <div className="flex min-h-[50vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-rh-ink/50" aria-label="Loading your plan" />
        </div>
      </CareFrame>
    );
  }
  if (!plan) {
    return (
      <CareFrame>
        <section className="space-y-4 pt-6 text-center">
          <JoyFace size={88} className="mx-auto" />
          <h1 className="text-[26px] font-bold">This link has expired</h1>
          <p className="text-[17px] text-rh-ink/75">{error || "Plan links end two weeks after the plan does. Message Joy on WhatsApp if you need your plan again."}</p>
        </section>
      </CareFrame>
    );
  }

  const active = plan.status === "active" || plan.status === "escalated";
  const doneToday = plan.exercises.filter((e) => e.doneToday >= timesPerDay(e.frequency)).length;
  const progress = Math.round((plan.day / plan.totalDays) * 100);
  const frameOrg = plan.org ? { name: plan.org.name, logoUrl: null, primaryColor: plan.org.primaryColor, emergencyNumber: plan.org.emergencyNumber, memberWhatsapp: null, memberPhone: null } : null;

  return (
    <CareFrame org={frameOrg} demo={plan.isDemo} onTalk={() => setTalking(true)} locale={plan.locale}>
      <div className="space-y-6">
        <header className="flex items-center gap-4">
          <JoyFace size={64} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-rh-ink/60">{active ? `Day ${plan.day} of ${plan.totalDays}` : plan.status === "completed" ? "Finished" : "Stopped"}</p>
            <h1 className="text-[24px] font-bold leading-tight">{plan.title}</h1>
          </div>
        </header>
        <div className="h-2.5 overflow-hidden rounded-full bg-rh-ink/10" role="progressbar" aria-valuenow={plan.day} aria-valuemin={1} aria-valuemax={plan.totalDays} aria-label="How far through your plan you are">
          <div className="h-full rounded-full bg-rh-lime" style={{ width: `${progress}%` }} />
        </div>

        {plan.caseRef && (
          <div className="flex gap-3 rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10">
            <MessageCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p className="text-[15px] leading-relaxed">
              A physiotherapist is looking at your plan ({plan.caseRef}) and will contact you. Keep going with any exercises that feel fine.
            </p>
          </div>
        )}
        {plan.status === "stopped" && (
          <div className="flex gap-3 rounded-3xl bg-red-50 p-4 text-red-900 ring-1 ring-red-200">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <p className="text-[15px] leading-relaxed">Please stop these exercises. A clinician will contact you. If you feel worse, call Rehabify on 0806 152 5811 or go to the nearest hospital.</p>
          </div>
        )}

        {active && (
          <section className="space-y-3 rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10" aria-labelledby="pain-heading">
            <h2 id="pain-heading" className="text-[18px] font-bold">
              How is your pain today?
            </h2>
            <p className="text-sm text-rh-ink/60">0 is no pain, 10 is the worst you can imagine.</p>
            <div className="grid grid-cols-6 gap-2 sm:grid-cols-11" role="radiogroup" aria-label="Pain today, 0 to 10">
              {Array.from({ length: 11 }, (_, n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={plan.painToday === n}
                  disabled={busy === "pain"}
                  onClick={() => void log(-1, n)}
                  className={cn(
                    "flex h-12 items-center justify-center rounded-xl text-[17px] font-bold ring-1 ring-inset transition-colors",
                    plan.painToday === n ? "bg-rh-ink text-white ring-rh-ink" : "bg-white ring-rh-ink/15 hover:bg-rh-ink/[0.04]"
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            {plan.painToday !== null && plan.painToday >= 8 && (
              <p className="rounded-2xl bg-amber-50 p-3 text-[15px] text-amber-900">That&apos;s a lot of pain. Rest today, and tap &quot;Talk to a person&quot; so a physiotherapist can call you.</p>
            )}
            {plan.painTrend.length > 1 && (
              <div className="pt-2" aria-label={`Your pain over the last ${plan.painTrend.length} days`}>
                <div className="flex h-16 items-end gap-1">
                  {plan.painTrend.map((d) => (
                    <div key={d.day} className="flex-1 rounded-t bg-rh-ink/70" style={{ height: `${Math.max(6, d.pain * 10)}%` }} title={`${d.day}: ${d.pain}/10`} />
                  ))}
                </div>
                <p className="mt-1 text-xs text-rh-ink/55">
                  Your pain{plan.baselinePain !== null ? `, from ${plan.baselinePain} at the start` : ""}
                </p>
              </div>
            )}
          </section>
        )}

        <section className="space-y-3" aria-labelledby="exercises-heading">
          <div className="flex items-baseline justify-between">
            <h2 id="exercises-heading" className="text-[18px] font-bold">
              Today&apos;s exercises
            </h2>
            <span className="text-sm font-semibold text-rh-ink/60">
              {doneToday} of {plan.exercises.length} done
            </span>
          </div>
          <ul className="space-y-3">
            {plan.exercises.map((e) => {
              const target = timesPerDay(e.frequency);
              const complete = e.doneToday >= target;
              const expanded = open === e.index;
              return (
                <li key={e.index} className={cn("overflow-hidden rounded-3xl bg-white ring-1", complete ? "ring-rh-lime" : "ring-rh-ink/10")}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 p-4 text-left"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : e.index)}
                  >
                    <span className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl", complete ? "bg-rh-lime text-rh-ink" : "bg-rh-honeydew text-rh-ink")}>
                      {complete ? <Check className="h-5 w-5" aria-hidden /> : <Dumbbell className="h-5 w-5" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{e.name}</span>
                      <span className="block text-[15px] text-rh-ink/65">
                        {e.dose}
                        {e.frequency ? `, ${e.frequency.toLowerCase()}` : ""}
                      </span>
                    </span>
                    <ChevronRight className={cn("h-5 w-5 shrink-0 text-rh-ink/40 transition-transform", expanded && "rotate-90")} aria-hidden />
                  </button>
                  {expanded && (
                    <div className="space-y-4 border-t border-rh-ink/10 p-4">
                      {e.clipId ? (
                        <ExerciseViewer clipId={e.clipId} requestGrant={requestGrant} className="w-full" />
                      ) : (
                        <p className="rounded-2xl bg-rh-honeydew p-3 text-sm text-rh-ink/70">A 3D demonstration for this exercise is on its way. Follow the steps below.</p>
                      )}
                      {e.steps.length > 0 && (
                        <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed">
                          {e.steps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      )}
                    </div>
                  )}
                  {active && (
                    <div className="flex items-center justify-between gap-3 border-t border-rh-ink/10 px-4 py-3">
                      <span className="text-sm text-rh-ink/60">
                        {e.doneToday ? `Done ${e.doneToday} of ${target} today` : target > 1 ? `${target} times today` : "Once today"}
                      </span>
                      <button
                        type="button"
                        disabled={busy === `ex-${e.index}` || complete}
                        onClick={() => void log(e.index)}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-rh-ink px-4 text-sm font-semibold text-white disabled:bg-rh-ink/20 disabled:text-rh-ink/60"
                      >
                        {busy === `ex-${e.index}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}
                        {complete ? "Done today" : "I did it"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {error && (
            <p role="alert" className="text-[15px] text-red-700">
              {error}
            </p>
          )}
        </section>

        <section className="space-y-3 rounded-3xl bg-white p-4 ring-1 ring-rh-ink/10" aria-labelledby="checkins-heading">
          <h2 id="checkins-heading" className="flex items-center gap-2 text-[18px] font-bold">
            <Calendar className="h-5 w-5" aria-hidden /> Joy&apos;s check-ins
          </h2>
          <ul className="space-y-2">
            {plan.checkIns.map((c) => (
              <li key={c.day} className="flex items-center justify-between text-[15px]">
                <span>Day {c.day}</span>
                <span className={cn("font-semibold", c.status === "completed" ? "text-rh-ink" : "text-rh-ink/55")}>
                  {c.status === "completed" ? "Answered" : c.status === "sent" ? "Waiting for you" : c.status === "missed" ? "Missed" : c.status === "cancelled" ? "Not needed" : new Date(c.dueAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", timeZone: "Africa/Lagos" })}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-rh-ink/60">{plan.whatsapp ? "Joy sends each one on WhatsApp. It takes about a minute." : "You chose not to get WhatsApp messages, so check back here."}</p>
        </section>

        <section className="space-y-2 rounded-3xl bg-rh-ink p-5 text-white" aria-labelledby="safety-heading">
          <h2 id="safety-heading" className="flex items-center gap-2 text-[18px] font-bold text-rh-lime">
            <AlertTriangle className="h-5 w-5" aria-hidden /> Stay safe
          </h2>
          <ul className="space-y-2 text-[15px] leading-relaxed text-white/85">
            {plan.safetyNet.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>
      </div>

      {talking && <TalkSheet token={token} onClose={() => setTalking(false)} onDone={() => void load()} />}
    </CareFrame>
  );
}

const CHANNELS = [
  { id: "whatsapp_call", label: "WhatsApp call" },
  { id: "video", label: "Video call" },
  { id: "in_person", label: "Visit a clinic" },
  { id: "home", label: "Home visit" },
];
const TIMES = [
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
  { id: "any", label: "Any time" },
];

function TalkSheet({ token, onClose, onDone }: { token: string; onClose: () => void; onDone: () => void }) {
  const [channel, setChannel] = useState("whatsapp_call");
  const [bestTime, setBestTime] = useState("any");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [caseRef, setCaseRef] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="talk-heading">
      <div className="max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-t-[28px] bg-[#eeeeec] p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="talk-heading" className="text-[22px] font-bold">
            Talk to a physiotherapist
          </h2>
          <button type="button" onClick={onClose} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-rh-ink/[0.06]" aria-label="Close">
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {caseRef ? (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12" aria-hidden />
            <p className="text-[17px]">
              A licensed Rehabify physiotherapist will contact you. Your reference is <span className="font-semibold">{caseRef}</span>.
            </p>
            <button type="button" className={careBtn} onClick={onClose}>
              Back to my plan
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <fieldset>
              <legend className="mb-2 text-[15px] font-semibold">How should they contact you?</legend>
              <div className="grid grid-cols-2 gap-2">
                {CHANNELS.map((c) => (
                  <button key={c.id} type="button" aria-pressed={channel === c.id} onClick={() => setChannel(c.id)} className={cn("min-h-[48px] rounded-2xl px-3 text-[15px] font-semibold ring-1 ring-inset", channel === c.id ? "bg-rh-ink text-white ring-rh-ink" : "bg-white ring-rh-ink/15")}>
                    {c.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-[15px] font-semibold">Best time</legend>
              <div className="grid grid-cols-4 gap-2">
                {TIMES.map((t) => (
                  <button key={t.id} type="button" aria-pressed={bestTime === t.id} onClick={() => setBestTime(t.id)} className={cn("min-h-[48px] rounded-2xl px-1 text-sm font-semibold ring-1 ring-inset", bestTime === t.id ? "bg-rh-ink text-white ring-rh-ink" : "bg-white ring-rh-ink/15")}>
                    {t.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block text-[15px] font-semibold" htmlFor="talk-note">
              Anything they should know? (optional)
              <textarea id="talk-note" rows={3} maxLength={500} className={careField} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            {error && (
              <p role="alert" className="text-[15px] text-red-700">
                {error}
              </p>
            )}
            <button
              type="button"
              className={careBtn}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const res = await p<{ caseRef: string }>("help", { token, channel, bestTime, note });
                  setCaseRef(res.caseRef);
                  onDone();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}
              Ask a physiotherapist to contact me
            </button>
            <button type="button" className={careBtnSecondary} onClick={onClose}>
              Not now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
