"use client";

/**
 * The video-guided check (build prompt P7). The server decides every step: this screen plays Joy's
 * clip, shows the question, sends the answer and shows whatever comes back (the next question or
 * the outcome). Context Block invariants it keeps:
 *  - "Talk to a person" (the frame's bottom bar) and "Urgent help" (its header) on every screen.
 *  - The urgent screen shows at once, from static text, whatever the network or video is doing.
 *  - The check works without video: no clip, a failed clip, a clip that doesn't start within 8 s,
 *    or text-only mode all show the question as text with the same controls (the fallback ladder).
 *  - Offline, an answer is kept (with its event id) and sent when the connection comes back.
 *  - Telemetry carries no health data: player events and which question they happened on.
 */
import { useCallback, useEffect, useReducer, useRef, useState, type CSSProperties } from "react";
import { Loader2, Play } from "@/components/icons";
import { JoyFace } from "@/components/care/JoyFace";
import { CareFrame, careApi, careBtn, careBtnSecondary } from "@/components/care/CareFrame";
import { REHABIFY_PHONE, REHABIFY_PHONE_TEL } from "@/lib/rehabifyContact";
import { flowReducer, initialFlow, newClientEventId, shouldPrefetch, type PendingAnswer } from "@/lib/care/session/flow";
import type { CheckView, TelemetryEvent } from "@/lib/care/session/view";
import { AnswerControls, type AnswerValue } from "./AnswerControls";
import { GuidePlayer, type GuidePlayerHandle, type PlayerSignal, type Saver } from "./GuidePlayer";
import { HumanHelpModal, type HelpRequest } from "./HumanHelpModal";
import { OutcomeScreen } from "./OutcomeScreen";
import { NetworkBanner, ProgressIndicator, QuestionSheet, SaverMenu, TranscriptDrawer } from "./SessionPanels";
import { UrgentScreen } from "./UrgentScreen";
import { t } from "@/lib/care/i18n/ui";
import { fastClipUrl, pickClipQuality, warmClip } from "@/lib/care/clips/delivery";

const PENDING_KEY = "rh_care_pending";
const SAVER_KEY = "rh_care_saver";
const BRAND_ACCENT = "#00cd0f";
const URGENT_FALLBACK_TEXT =
  "If this is an emergency, get help now. Call Rehabify on 0806 152 5811, or go to the nearest hospital emergency department.";

type Connection = { effectiveType?: string; saveData?: boolean; downlink?: number; addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
const connection = (): Connection | undefined => (typeof navigator !== "undefined" ? (navigator as Navigator & { connection?: Connection }).connection : undefined);

function initialSaver(): Saver {
  if (typeof window === "undefined") return "standard";
  const stored = window.localStorage.getItem(SAVER_KEY);
  if (stored === "standard" || stored === "low" || stored === "audio" || stored === "text") return stored;
  return connection()?.saveData ? "low" : "standard";
}

/** Stops the clip (text-only switch, a failed clip that starts late, the urgent screen). */
function pausePlayer() {
  document.querySelector<HTMLVideoElement>("[data-care-player] video")?.pause();
}

const isNetworkError = (e: unknown) => e instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);

export function CareSessionShell() {
  const [view, setView] = useState<CheckView | null | undefined>(undefined);
  const [saver, setSaver] = useState<Saver>("standard");
  const [flow, dispatch] = useReducer(flowReducer, undefined, () => initialFlow(false));
  const [startedHere, setStartedHere] = useState(false);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [urgent, setUrgent] = useState<{ notified: boolean; caseRef: string | null } | null>(null);
  const [online, setOnline] = useState(true);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const player = useRef<GuidePlayerHandle>(null);
  const sheetHeading = useRef<HTMLHeadingElement>(null);
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const viewRef = useRef(view);
  viewRef.current = view;
  const playerStatus = useRef<{ url: string | null; status: PlayerSignal | null }>({ url: null, status: null });
  const telemetry = useRef<{ name: TelemetryEvent; nodeId?: string; ms?: number; reason?: string }[]>([]);

  // ── Telemetry (no health data) ──
  const track = useCallback((name: TelemetryEvent, extra: { ms?: number; reason?: string } = {}) => {
    telemetry.current.push({ name, nodeId: viewRef.current?.node?.id, ...extra });
  }, []);
  const flush = useCallback(() => {
    const items = telemetry.current.splice(0, 20);
    if (!items.length) return;
    fetch("/api/care/telemetry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }), keepalive: true }).catch(() => undefined);
  }, []);
  useEffect(() => {
    const timer = window.setInterval(flush, 10_000);
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [flush]);

  // ── Loading the check, and sending an answer that waited for the connection ──
  const sendAnswer = useCallback(
    async (pending: PendingAnswer) => {
      try {
        const next = await careApi<CheckView & { stale?: boolean }>("answer", pending);
        window.sessionStorage.removeItem(PENDING_KEY);
        dispatch({ type: "SUBMIT_DONE" });
        setError(null);
        setView(next);
      } catch (e) {
        if (isNetworkError(e)) {
          window.sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
          dispatch({ type: "QUEUED", pending });
          track("offline_queued");
        } else {
          window.sessionStorage.removeItem(PENDING_KEY);
          dispatch({ type: "SUBMIT_FAILED" });
          setError(e instanceof Error ? e.message : "That didn't go through. Please try again.");
          careApi<CheckView | null>("check").then(setView, () => undefined);
        }
      }
    },
    [track]
  );

  useEffect(() => {
    const s = initialSaver();
    setSaver(s);
    if (s === "text") dispatch({ type: "TEXT_ONLY", on: true });
    setOnline(navigator.onLine);
    const c = connection();
    const checkSpeed = () => setSlow(["slow-2g", "2g"].includes(connection()?.effectiveType ?? ""));
    checkSpeed();
    c?.addEventListener?.("change", checkSpeed);
    careApi<CheckView | null>("check").then(
      (v) => {
        setView(v);
        const raw = window.sessionStorage.getItem(PENDING_KEY);
        if (v?.node && raw) {
          try {
            const pending = JSON.parse(raw) as PendingAnswer;
            dispatch({ type: "SUBMIT" });
            void sendAnswer(pending);
          } catch {
            window.sessionStorage.removeItem(PENDING_KEY);
          }
        }
      },
      () => setView(null)
    );
    return () => c?.removeEventListener?.("change", checkSpeed);
  }, [sendAnswer]);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      const pending = flowRef.current.queued;
      if (pending) {
        dispatch({ type: "SUBMIT" });
        void sendAnswer(pending);
      }
    };
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, [sendAnswer]);

  // ── Each new question from the server ──
  const clipUrl = view?.clip?.playbackUrl ?? null;
  const nodeId = view?.node?.id ?? null;
  useEffect(() => {
    if (view === undefined) return;
    dispatch({ type: "NODE", nodeId, hasClip: !!clipUrl });
    // The first clip may already be playing from the Start tap
    if (clipUrl && playerStatus.current.url === clipUrl) {
      if (playerStatus.current.status === "playing") dispatch({ type: "CLIP_PLAYING" });
      if (playerStatus.current.status === "ended") dispatch({ type: "CLIP_ENDED" });
    }
  }, [nodeId, clipUrl, view]);

  useEffect(() => {
    if (flow.sheetOpen && nodeId) sheetHeading.current?.focus({ preventScroll: true });
  }, [flow.sheetOpen, nodeId]);

  useEffect(() => {
    if (flow.clip === "failed") pausePlayer();
  }, [flow.clip]);

  // Warm up the likely next clips while the member reads the question, so Joy starts at once after the
  // answer. The whole small file (the one the player will ask for), not just the playlist. Waits for the
  // question so it never competes with the clip playing now; never with data saver or on 2G.
  const prefetch = view?.prefetch;
  const sheetOpen = flow.sheetOpen;
  useEffect(() => {
    const c = connection();
    if (!sheetOpen || !prefetch?.length || !shouldPrefetch({ saver, effectiveType: c?.effectiveType, saveData: c?.saveData })) return;
    const quality = pickClipQuality(saver, c);
    for (const next of prefetch.slice(0, 2)) {
      warmClip((quality && fastClipUrl(next.playbackUrl, quality)) || next.playbackUrl);
      if (next.thumbnailUrl) new window.Image().src = next.thumbnailUrl;
    }
  }, [sheetOpen, prefetch, saver]);

  // ── Player signals ──
  const onSignal = useCallback(
    (signal: PlayerSignal, info?: { ms?: number }) => {
      playerStatus.current = { url: viewRef.current?.clip?.playbackUrl ?? viewRef.current?.firstClip?.playbackUrl ?? null, status: signal };
      const phase = flowRef.current.clip;
      switch (signal) {
        case "playing":
          if (info?.ms !== undefined) track("clip_started", { ms: info.ms });
          dispatch({ type: "CLIP_PLAYING" });
          break;
        case "ended":
          track("clip_ended");
          dispatch({ type: "CLIP_ENDED" });
          break;
        case "error":
          if (phase === "loading" || phase === "playing" || phase === "blocked") {
            track("clip_error");
            track("fallback_used", { reason: "error" });
          }
          dispatch({ type: "CLIP_ERROR" });
          break;
        case "timeout":
          if (phase === "loading") track("fallback_used", { reason: "timeout" });
          dispatch({ type: "CLIP_TIMEOUT" });
          break;
        case "blocked":
          track("play_blocked");
          dispatch({ type: "PLAY_BLOCKED" });
          break;
        case "question_time":
          dispatch({ type: "QUESTION_TIME" });
          break;
        case "stall":
          if (info?.ms !== undefined) track("stall", { ms: info.ms });
          break;
      }
    },
    [track]
  );

  // ── What the member does ──
  const start = () => {
    setStartedHere(true);
    // Inside the tap, so sound is allowed for this and every later clip
    if (view?.firstClip && saver !== "text") player.current?.play();
    careApi<CheckView>("check-start", {}).then(setView, (e) => setError(e instanceof Error ? e.message : "That didn't go through. Please try again."));
  };

  const answer = (value: AnswerValue) => {
    if (!view?.node || flow.submitting) return;
    const pending: PendingAnswer = { nodeId: view.node.id, answer: value, clientEventId: newClientEventId() };
    dispatch({ type: "SUBMIT" });
    setError(null);
    void sendAnswer(pending);
  };

  const undo = () => {
    dispatch({ type: "SUBMIT" });
    careApi<CheckView>("undo", { clientEventId: newClientEventId() }).then(
      (v) => {
        dispatch({ type: "SUBMIT_DONE" });
        setView(v);
      },
      (e) => {
        dispatch({ type: "SUBMIT_FAILED" });
        setError(e instanceof Error ? e.message : "That didn't go through. Please try again.");
      }
    );
  };

  const openHelp = () => {
    track("human_help_clicked");
    setHelpOpen(true);
  };

  const sendHelp = async (req: HelpRequest) => {
    const res = await careApi<{ view: CheckView; caseRef: string | null }>("help", { ...req, clientEventId: newClientEventId() });
    setHelpOpen(false);
    setView(res.view);
  };

  const urgentHelp = () => {
    if (urgent) return;
    setUrgent({ notified: false, caseRef: null });
    pausePlayer();
    track("urgent_shown");
    flush();
    const clientEventId = newClientEventId();
    const attempt = (n: number) =>
      careApi<{ caseRef: string | null }>("urgent", { clientEventId }).then(
        (r) => {
          setUrgent({ notified: true, caseRef: r.caseRef });
          careApi<CheckView | null>("check").then((v) => v && setView(v), () => undefined);
        },
        () => n < 3 && window.setTimeout(() => attempt(n + 1), 3000 * n)
      );
    attempt(1);
  };

  const changeSaver = (s: Saver) => {
    setSaver(s);
    window.localStorage.setItem(SAVER_KEY, s);
    if (s === "text") {
      pausePlayer();
      track("text_only_on");
    } else if (s === "low" || s === "audio") track("data_saver_on");
    dispatch({ type: "TEXT_ONLY", on: s === "text" });
  };

  const replay = () => {
    dispatch({ type: "REPLAY" });
    player.current?.replay();
  };

  // ── Screens ──
  if (view === undefined) {
    return (
      <CareFrame>
        <div className="flex justify-center py-20">
          <Loader2 className="h-7 w-7 animate-spin text-rh-ink/50" aria-label="Loading" />
        </div>
      </CareFrame>
    );
  }
  if (view === null && !urgent) {
    return (
      <CareFrame>
        <section className="space-y-4 pt-6 text-center">
          <h1 className="text-[26px] font-bold">{t(null, "checkEnded")}</h1>
          <p className="text-[17px] text-rh-ink/70">{t(null, "checkEndedLead")}</p>
          <a href={`tel:${REHABIFY_PHONE_TEL}`} className={careBtnSecondary}>
            Call Rehabify on {REHABIFY_PHONE}
          </a>
        </section>
      </CareFrame>
    );
  }

  const accent = view?.org?.primaryColor && /^#[0-9a-f]{3,8}$/i.test(view.org.primaryColor) ? view.org.primaryColor : BRAND_ACCENT;
  const decision = view?.decision ?? null;
  const showUrgent = !!urgent || decision?.level === "URGENT_MEDICAL";
  const inCheck = !!view && !decision && !showUrgent && (view.started || startedHere);
  const playerClip = saver !== "text" ? (view?.clip ?? (!view?.started ? view?.firstClip : null) ?? null) : null;
  // Between the Start tap and the first question arriving, the first clip is already playing
  const awaitingFirst = startedHere && !view?.started;
  const videoVisible = inCheck && !!playerClip && (awaitingFirst || ["loading", "playing", "ended", "blocked"].includes(flow.clip));
  const node = view?.node ?? null;
  const script = node?.script ?? null;
  const locale = view?.locale ?? "en";

  return (
    <div style={{ "--care-accent": accent } as CSSProperties}>
      <CareFrame org={view?.org ?? null} demo={view?.isDemo ?? false} onTalk={openHelp} onUrgent={urgentHelp} locale={locale}>
        {showUrgent && (
          <UrgentScreen
            explanation={decision?.level === "URGENT_MEDICAL" ? decision.explanation : URGENT_FALLBACK_TEXT}
            caseRef={urgent?.caseRef ?? decision?.caseRef ?? null}
            org={view?.org ?? null}
            demo={view?.isDemo ?? false}
            notified={!urgent || urgent.notified}
            locale={locale}
          />
        )}
        {!showUrgent && decision && <OutcomeScreen decision={decision} demo={view?.isDemo ?? false} locale={locale} />}

        {!showUrgent && !decision && view && !view.started && !startedHere && (
          <section className="space-y-5 pt-8 text-center">
            <JoyFace size={128} className="mx-auto ring-[6px] ring-white shadow-[0_20px_40px_-20px_rgba(11,19,18,0.5)]" />
            <h1 className="text-[32px] font-semibold leading-[1.1] tracking-[-0.02em]">{t(locale, "allSet")}</h1>
            <p className="mx-auto max-w-[32ch] text-[17px] leading-relaxed text-rh-ink/65">{t(locale, "allSetLead")}</p>
            <button type="button" onClick={start} className={careBtn}>
              <Play className="h-5 w-5" aria-hidden /> {t(locale, "startMyCheck")}
            </button>
            <div className="flex justify-center">
              <SaverMenu saver={saver} onChange={changeSaver} />
            </div>
          </section>
        )}

        {inCheck && (
          <div className="mb-1 flex items-start justify-between gap-2">
            <div className="flex-1">{view?.progress && <ProgressIndicator progress={view.progress} locale={locale} />}</div>
            <SaverMenu saver={saver} onChange={changeSaver} />
          </div>
        )}
        {inCheck && <NetworkBanner online={online} queued={!!flow.queued} slow={slow && saver !== "text"} onTextOnly={() => changeSaver("text")} />}
        {error && inCheck && (
          <p role="alert" className="mb-3 rounded-2xl bg-red-50 px-4 py-3 text-[15px] text-red-800">
            {error}
          </p>
        )}

        {/* One player, kept in the same place from the Start tap onwards (so sound stays allowed) */}
        {playerClip && !decision && !showUrgent && (
          <div data-care-player className={videoVisible ? "" : "hidden"}>
            <GuidePlayer
              key={reloadKey}
              ref={player}
              clip={playerClip}
              phase={flow.clip}
              saver={saver}
              autoplay={startedHere || !!view?.started}
              captionsOn={captionsOn}
              muted={muted}
              caption={script}
              showQuestionAtSec={node?.showQuestionAtSec ?? null}
              onSignal={onSignal}
              onToggleCaptions={() => setCaptionsOn((c) => !c)}
              onToggleMute={() => setMuted((m) => !m)}
            />
            {node && !flow.sheetOpen && (flow.clip === "playing" || flow.clip === "blocked") && (
              <div className="mt-3 text-center">
                <button type="button" onClick={() => dispatch({ type: "SHOW_QUESTION" })} className="min-h-[44px] text-[15px] font-semibold text-rh-ink/75 underline underline-offset-2">
                  {t(locale, "showQuestionNow")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* The text card: no clip, a failed clip, or text only */}
        {inCheck && node && !videoVisible && (
          <section className="rounded-[24px] bg-white p-5 shadow-[0_16px_40px_-28px_rgba(11,19,18,0.4)]" aria-label="Joy's words">
            <div className="flex items-start gap-3">
              <JoyFace size={48} />
              <div className="flex-1">
                <p className="text-sm font-semibold text-rh-ink/60">{t(locale, "joyGuide")}</p>
                <p className="mt-1 text-[17px] leading-relaxed">{script ?? node.prompt}</p>
              </div>
            </div>
            {(flow.fallback === "error" || flow.fallback === "timeout") && (
              <button
                type="button"
                onClick={() => {
                  setReloadKey((k) => k + 1);
                  dispatch({ type: "TEXT_ONLY", on: false });
                }}
                className="mt-4 min-h-[44px] text-[15px] font-semibold underline underline-offset-2"
              >
                {t(locale, "videoFailed")}
              </button>
            )}
          </section>
        )}
        {inCheck && !node && !videoVisible && (
          <div className="flex justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-rh-ink/50" aria-label="Loading the first question" />
          </div>
        )}

        {inCheck && node && (
          <QuestionSheet
            open={flow.sheetOpen}
            prompt={node.prompt}
            headingRef={sheetHeading}
            canUndo={!!view?.canUndo}
            busy={flow.submitting || !!flow.queued}
            onUndo={undo}
            onTranscript={node.transcript || script ? () => setTranscriptOpen(true) : null}
            onReplay={videoVisible ? replay : null}
            locale={locale}
          >
            <AnswerControls node={node} busy={flow.submitting || !!flow.queued} onAnswer={answer} locale={locale} />
          </QuestionSheet>
        )}

        <HumanHelpModal open={helpOpen} maskedPhone={view?.maskedPhone ?? null} demo={view?.isDemo ?? false} onClose={() => setHelpOpen(false)} onSend={sendHelp} locale={locale} />
        <TranscriptDrawer open={transcriptOpen} text={node?.transcript ?? script ?? ""} onClose={() => setTranscriptOpen(false)} />
      </CareFrame>
    </div>
  );
}
