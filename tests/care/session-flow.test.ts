import { describe, expect, it } from "vitest";
import { flowReducer, initialFlow, newClientEventId, shouldPrefetch, toggleMulti, type FlowEvent, type FlowState } from "../../lib/care/session/flow";
import { cleanAnswer, cleanTelemetry, engineEventsFrom, lastEffectiveAnswerSeq, progressFor, toNodeView } from "../../lib/care/session/view";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";

const run = (events: FlowEvent[], start: FlowState = initialFlow()) => events.reduce(flowReducer, start);

describe("session screen flow", () => {
  it("plays the clip, then opens the question when it ends", () => {
    let s = run([{ type: "NODE", nodeId: "intro", hasClip: true }]);
    expect(s).toMatchObject({ clip: "loading", sheetOpen: false });
    s = run([{ type: "CLIP_PLAYING" }], s);
    expect(s.clip).toBe("playing");
    s = run([{ type: "CLIP_ENDED" }], s);
    expect(s).toMatchObject({ clip: "ended", sheetOpen: true });
  });

  it("opens the question early at showQuestionAtSec, or when asked", () => {
    expect(run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_PLAYING" }, { type: "QUESTION_TIME" }])).toMatchObject({ clip: "playing", sheetOpen: true });
    expect(run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "SHOW_QUESTION" }]).sheetOpen).toBe(true);
  });

  it("falls back to the text card: no clip, an error, or no start within the time limit", () => {
    expect(run([{ type: "NODE", nodeId: "a", hasClip: false }])).toMatchObject({ clip: "none", sheetOpen: true, fallback: "no_clip" });
    expect(run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_ERROR" }])).toMatchObject({ clip: "failed", sheetOpen: true, fallback: "error" });
    expect(run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_TIMEOUT" }])).toMatchObject({ clip: "failed", sheetOpen: true, fallback: "timeout" });
    // A clip that already started isn't cut off by the start timer
    expect(run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_PLAYING" }, { type: "CLIP_TIMEOUT" }])).toMatchObject({ clip: "playing", sheetOpen: false });
  });

  it("shows a Play button when the browser blocks playback, and plays on tap", () => {
    let s = run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "PLAY_BLOCKED" }]);
    expect(s.clip).toBe("blocked");
    s = run([{ type: "CLIP_PLAYING" }], s);
    expect(s.clip).toBe("playing");
  });

  it("text-only mode skips video for every question, and turning it off brings video back", () => {
    let s = run([{ type: "TEXT_ONLY", on: true }, { type: "NODE", nodeId: "a", hasClip: true }]);
    expect(s).toMatchObject({ clip: "none", sheetOpen: true, fallback: "text_only" });
    s = run([{ type: "NODE", nodeId: "b", hasClip: true }], s);
    expect(s.clip).toBe("none");
    s = run([{ type: "TEXT_ONLY", on: false }], s);
    expect(s).toMatchObject({ clip: "loading", sheetOpen: false, textOnly: false });
  });

  it("replays the clip with the question hidden; nothing to replay without a clip", () => {
    const ended = run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_PLAYING" }, { type: "CLIP_ENDED" }]);
    expect(run([{ type: "REPLAY" }], ended)).toMatchObject({ clip: "playing", sheetOpen: false });
    const none = run([{ type: "NODE", nodeId: "a", hasClip: false }]);
    expect(run([{ type: "REPLAY" }], none)).toEqual(none);
  });

  it("queues an answer while offline and clears it once sent", () => {
    const pending = { nodeId: "a", answer: true, clientEventId: "abcdefgh1" };
    let s = run([{ type: "NODE", nodeId: "a", hasClip: false }, { type: "SUBMIT" }, { type: "QUEUED", pending }]);
    expect(s).toMatchObject({ submitting: false, queued: pending });
    s = run([{ type: "SUBMIT" }, { type: "SUBMIT_DONE" }, { type: "NODE", nodeId: "b", hasClip: false }], s);
    expect(s).toMatchObject({ queued: null, nodeId: "b", submitting: false });
  });

  it("the same question coming back (a stale tap) keeps the screen as it is", () => {
    const open = run([{ type: "NODE", nodeId: "a", hasClip: true }, { type: "CLIP_ENDED" }, { type: "SUBMIT" }]);
    const again = run([{ type: "NODE", nodeId: "a", hasClip: true }], open);
    expect(again).toMatchObject({ clip: "ended", sheetOpen: true, submitting: false });
  });

  it("an outcome (no next question) closes the question", () => {
    expect(run([{ type: "NODE", nodeId: "a", hasClip: false }, { type: "NODE", nodeId: null, hasClip: false }])).toMatchObject({ sheetOpen: false, clip: "none" });
  });
});

describe("helpers", () => {
  it("never warms up clips with data saver on or on a 2G connection", () => {
    expect(shouldPrefetch({ saver: "standard", effectiveType: "4g" })).toBe(true);
    expect(shouldPrefetch({ saver: "low", effectiveType: "4g" })).toBe(false);
    expect(shouldPrefetch({ saver: "standard", effectiveType: "2g" })).toBe(false);
    expect(shouldPrefetch({ saver: "standard", saveData: true })).toBe(false);
  });

  it("makes event ids the server accepts", () => {
    expect(newClientEventId(() => "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed")).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("'None of these' can't be ticked with other options", () => {
    expect(toggleMulti(["a"], "none")).toEqual(["none"]);
    expect(toggleMulti(["none"], "a")).toEqual(["a"]);
    expect(toggleMulti(["a", "b"], "a")).toEqual(["b"]);
  });

  it("the node view carries labels only", () => {
    const flags = MSK_LOW_BACK_PAIN_V0.nodes.find((n) => n.id === "red_flags")!;
    const view = toNodeView(flags);
    expect(JSON.stringify(view)).not.toMatch(/urgent|RF_|setsFlags|tags/);
    expect(view.transcript).toBeNull();
    expect(progressFor("movement")).toEqual({ step: 3, total: 4, label: "A simple movement" });
  });

  it("rebuilds the engine's events, leaving out taken-back answers", () => {
    const rows = [
      { seq: 1, type: "engine_started", payload: { age: 40, safeMode: false }, at: 0 },
      { seq: 2, type: "answer", nodeId: "intro", payload: { answer: true }, at: 1 },
      { seq: 3, type: "ui_clip_started", nodeId: "red_flags", at: 2 },
      { seq: 4, type: "answer", nodeId: "red_flags", payload: { answer: ["none"] }, at: 3 },
      { seq: 5, type: "answer_retracted", payload: { seq: 4 }, at: 4 },
    ];
    expect(engineEventsFrom(rows).map((e) => e.type)).toEqual(["started", "answer"]);
    expect(lastEffectiveAnswerSeq(rows)).toBe(2);
    expect(lastEffectiveAnswerSeq(rows.slice(0, 1))).toBeNull();
  });

  it("accepts only answer shapes the engine knows, and only known telemetry", () => {
    expect(cleanAnswer(["a", "b"])).toEqual(["a", "b"]);
    expect(cleanAnswer(Number.NaN)).toBeNull();
    expect(cleanAnswer("x".repeat(65))).toBeNull();
    expect(cleanAnswer({ evil: true })).toBeNull();
    expect(cleanTelemetry({ name: "stall", ms: -5 })).toEqual({ name: "stall" });
    expect(cleanTelemetry({ name: "answer_text", value: "pain" })).toBeNull();
  });
});
