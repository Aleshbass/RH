import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  buildClinicianSummary,
  candidateNext,
  canonicalJson,
  evaluate,
  pathwayChecksum,
  replay,
  requestHuman,
  startSession,
  submitAnswer,
  validatePathway,
  type Answer,
  type EngineEvent,
  type EngineState,
  type PathwayDefinition,
} from "../../lib/care/engine";
import { parseCsv } from "../../lib/care/csv";
import { MSK_LOW_BACK_PAIN_V0 as SEED } from "../../lib/care/pathways/mskLowBackPainV0";

const NOW = "2026-12-17T09:00:00.000Z";
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

function run(def: PathwayDefinition, answers: Record<string, Answer>, ctx: { age: number | null; safeMode?: boolean } = { age: 35 }) {
  const started = startSession(def, { age: ctx.age, safeMode: ctx.safeMode ?? false, rulesetChecksum: "test", nowIso: NOW });
  let state = started.state;
  const events: EngineEvent[] = [...started.events];
  let next = started.next;
  for (let i = 0; i < 30 && next.kind === "node"; i++) {
    const nodeId: string = next.nodeId;
    const answer = answers[nodeId];
    if (answer === undefined) break;
    const r = submitAnswer(def, state, nodeId, answer, NOW);
    state = r.state;
    events.push(...r.events);
    next = r.next;
  }
  return { state, events, next };
}

// ── Golden cases (tests/golden/*.csv, editable by a physiotherapist) ───────────────────────────

describe("golden cases: msk-low-back-pain-v0", () => {
  const rows = parseCsv(readFileSync(join(__dirname, "../golden/msk-low-back-pain-v0.csv"), "utf8"));
  const header = rows[0];
  const col = (r: string[], name: string) => r[header.indexOf(name)] ?? "";
  for (const r of rows.slice(1)) {
    it(`${col(r, "case_id")}: ${col(r, "notes")}`, () => {
      const list = (s: string) => s.split(";").map((x) => x.trim()).filter(Boolean);
      const answers: Record<string, Answer> = { intro: true, red_flags: list(col(r, "red_flags")) };
      if (col(r, "pain_region")) answers.pain_region = col(r, "pain_region");
      if (col(r, "duration")) answers.duration = col(r, "duration");
      if (col(r, "severity")) answers.severity = Number(col(r, "severity"));
      if (col(r, "function")) answers.function = col(r, "function");
      if (col(r, "leg_symptoms")) answers.leg_symptoms = list(col(r, "leg_symptoms"));
      if (col(r, "movement")) answers.movement_bend = col(r, "movement");
      const { state } = run(SEED, answers, { age: Number(col(r, "age")), safeMode: col(r, "safe_mode") === "true" });
      expect(state.decision).not.toBeNull();
      expect(state.decision!.level).toBe(col(r, "expected_level"));
      expect(state.decision!.mode ?? "").toBe(col(r, "expected_mode"));
      expect(state.decision!.reasonCodes).toEqual(list(col(r, "expected_reason_codes")));
    });
  }
});

// ── Expressions ─────────────────────────────────────────────────────────────────────────────────

describe("expressions", () => {
  const state = (answers: Record<string, Answer>, extra: Partial<EngineState> = {}): EngineState => ({
    ...startSession(SEED, { age: 40, safeMode: false, rulesetChecksum: "x", nowIso: NOW }).state,
    answers,
    ...extra,
  });
  it("compares answers by their option values, and never matches a missing answer", () => {
    const s = state({ severity: 8, pain_region: "back_only", leg_symptoms: ["leg_pins", "leg_numb"] });
    expect(evaluate(SEED, s, { op: "gte", left: { answer: "severity" }, right: { const: 8 } })).toBe(true);
    expect(evaluate(SEED, s, { op: "lt", left: { answer: "severity" }, right: { const: 8 } })).toBe(false);
    expect(evaluate(SEED, s, { op: "eq", left: { answer: "leg_symptoms" }, right: { const: "leg_numb" } })).toBe(true);
    expect(evaluate(SEED, s, { op: "in", left: { answer: "pain_region" }, values: ["back_only", "x"] })).toBe(true);
    expect(evaluate(SEED, s, { op: "eq", left: { answer: "duration" }, right: { const: "lt6w" } })).toBe(false);
    expect(evaluate(SEED, s, { op: "neq", left: { answer: "duration" }, right: { const: "lt6w" } })).toBe(false);
    expect(evaluate(SEED, s, { op: "isMissing", node: "duration" })).toBe(true);
    expect(evaluate(SEED, s, { op: "gt", left: { age: true }, right: { const: 39 } })).toBe(true);
    expect(evaluate(SEED, s, { op: "not", arg: { op: "and", args: [{ op: "true" }, { op: "false" }] } })).toBe(true);
    expect(evaluate(SEED, state({}, { tagCounts: { neuro: 2 } }), { op: "gte", left: { count: "neuro" }, right: { const: 2 } })).toBe(true);
    expect(evaluate(SEED, state({}, { flags: ["RF_DVT"] }), { op: "hasFlag", flag: "RF_DVT" })).toBe(true);
  });
});

// ── Safety rules built into the engine ──────────────────────────────────────────────────────────

describe("built-in safety", () => {
  const happy: Record<string, Answer> = {
    intro: true,
    red_flags: ["none"],
    pain_region: "back_only",
    duration: "lt6w",
    severity: 4,
    function: "fn_ok",
    leg_symptoms: ["none"],
    movement_bend: "mv_easy",
  };

  it("a red flag ends the check immediately, even with None ticked too", () => {
    const { state, next } = run(SEED, { intro: true, red_flags: ["none", "rf_calf"] });
    expect(next.kind).toBe("decision");
    expect(state.decision).toMatchObject({ level: "URGENT_MEDICAL", mode: "urgent_medical", reasonCodes: ["RED_FLAG:rf_calf"], ruleIds: ["screen_red_flag"] });
    expect(state.decision!.memberExplanation).toContain("0806 152 5811");
  });

  it("unknown nodes and invalid answers go to a clinician; stale taps change nothing", () => {
    const s0 = startSession(SEED, { age: 30, safeMode: false, rulesetChecksum: "c", nowIso: NOW }).state;
    expect(submitAnswer(SEED, s0, "nope", true, NOW).state.decision).toMatchObject({ level: "CLINICIAN", reasonCodes: ["UNKNOWN_NODE"] });
    expect(submitAnswer(SEED, s0, "intro", false, NOW).state.decision).toMatchObject({ level: "CLINICIAN", reasonCodes: ["INVALID_ANSWER"] });
    const stale = submitAnswer(SEED, s0, "severity", 3, NOW);
    expect(stale.rejected).toBe("not_current");
    expect(stale.state).toEqual(s0);
    const s1 = submitAnswer(SEED, s0, "intro", true, NOW).state;
    expect(submitAnswer(SEED, s1, "red_flags", ["made_up"], NOW).state.decision?.reasonCodes).toEqual(["INVALID_ANSWER"]);
    expect(submitAnswer(SEED, s1, "red_flags", [], NOW).state.decision?.reasonCodes).toEqual(["INVALID_ANSWER"]);
  });

  it("scale answers must be whole numbers in range", () => {
    const partial = run(SEED, { ...happy, severity: undefined as never });
    expect(partial.next).toEqual({ kind: "node", nodeId: "severity" });
    for (const bad of [11, -1, 4.5, Number.NaN]) {
      expect(submitAnswer(SEED, partial.state, "severity", bad, NOW).state.decision?.reasonCodes).toEqual(["INVALID_ANSWER"]);
    }
  });

  it("asking for a person always reaches a clinician in the chosen mode; urgent stays urgent", () => {
    const mid = run(SEED, { intro: true, red_flags: ["none"] }).state;
    expect(requestHuman(SEED, mid, "home", NOW).state.decision).toMatchObject({ level: "CLINICIAN", mode: "home", reasonCodes: ["MEMBER_REQUESTED_HUMAN"] });
    const done = run(SEED, happy).state;
    expect(done.decision?.level).toBe("AUTONOMOUS");
    expect(requestHuman(SEED, done, "video", NOW).state.decision).toMatchObject({ level: "CLINICIAN", mode: "video" });
    const urgent = run(SEED, { intro: true, red_flags: ["rf_cauda"] }).state;
    expect(requestHuman(SEED, urgent, "video", NOW).state.decision?.level).toBe("URGENT_MEDICAL");
  });

  it("no care plan template means a clinician, not a self-guided plan", () => {
    const def = clone(SEED);
    def.carePlanTemplates = [];
    expect(run(def, happy).state.decision).toMatchObject({ level: "CLINICIAN", reasonCodes: ["SELF_MANAGEABLE", "NO_CARE_PLAN"] });
  });

  it("a final point with no matching rule chooses a clinician", () => {
    const def = clone(SEED);
    def.decisionPoints[1].rules = def.decisionPoints[1].rules.filter((r) => r.outcome.level !== "AUTONOMOUS");
    expect(run(def, happy).state.decision).toMatchObject({ level: "CLINICIAN", reasonCodes: ["NO_RULE_MATCHED"] });
  });

  it("outcomes carry the checksum, rule ids and a fixed explanation", () => {
    const d = run(SEED, happy).state.decision!;
    expect(d).toMatchObject({ rulesetChecksum: "test", ruleIds: ["auto_general"], carePlanTemplateId: "lbp_calm_move_v0" });
    expect(d.memberExplanation).toBe(SEED.messages.autonomous_plan);
  });

  it("warms up the next clips without exposing conditions", () => {
    expect(candidateNext(SEED, "intro")).toEqual(["red_flags"]);
    expect(candidateNext(SEED, "red_flags")).toEqual(["pain_region"]);
    expect(candidateNext(SEED, "movement_bend")).toEqual([]);
  });

  it("builds the clinician's handover from the answers, with no AI", () => {
    const { state } = run(SEED, { ...happy, function: "fn_unable" });
    const summary = buildClinicianSummary(SEED, state);
    expect(summary.subjective).toContain("How is the pain affecting your daily life? I can't do most of my usual activities");
    expect(summary.objective).toEqual(["Stand up and bend forward gently, only as far as is comfortable. How did it go? I did it comfortably"]);
    expect(summary.assessment[0]).toBe("Rules-based outcome: CLINICIAN (video).");
    expect(summary.reasonCodes).toEqual(["FUNCTION_LIMITED"]);
    expect(summary.pathway).toEqual({ id: "msk-low-back-pain-v0", version: "0.1.0", checksum: "test" });
  });
});

// ── Validation ──────────────────────────────────────────────────────────────────────────────────

describe("validatePathway", () => {
  it("accepts the seed as a draft, and refuses to publish it while TODO_CLINICIAN markers remain", () => {
    expect(validatePathway(SEED)).toMatchObject({ ok: true });
    const publish = validatePathway(SEED, { forPublish: true });
    expect(publish.ok).toBe(false);
    expect(publish.ok ? [] : publish.errors).toContain("The pathway still has TODO_CLINICIAN markers. A clinician must replace them before it can be published.");
  });

  const broken = (mutate: (d: PathwayDefinition) => void) => {
    const d = clone(SEED);
    mutate(d);
    const r = validatePathway(d);
    return r.ok ? [] : r.errors;
  };

  it("explains structural problems in plain words", () => {
    expect(broken((d) => (d.transitions[2].default = "nowhere"))).toContain('Node "pain_region" goes to "nowhere", which doesn\'t exist.');
    expect(broken((d) => (d.transitions = d.transitions.filter((t) => t.from !== "severity")))).toContain('Node "severity" has no transition (a dead end).');
    expect(broken((d) => d.nodes.push({ ...clone(d.nodes[3]), id: "orphan" }) && d.transitions.push({ from: "orphan", rules: [], default: "severity" }))).toContain(
      'Node "orphan" can\'t be reached from the start.'
    );
    expect(broken((d) => (d.transitions[4].default = "pain_region"))).toContain('Node "pain_region" is part of a loop: set maxIterations on its transition, or remove the loop.');
    expect(broken((d) => (d.decisionPoints[0].continueTo = undefined))).toContain('Gate "screening" needs continueTo (where members go when it doesn\'t stop them).');
    expect(broken((d) => (d.meta.version = "one"))).toEqual(["meta.version: Use a version like 1.0.0."]);
  });

  it("catches unsafe content", () => {
    expect(
      broken((d) => {
        d.decisionPoints.forEach((p) => (p.rules = p.rules.filter((r) => r.outcome.level !== "URGENT_MEDICAL" || p.id === "screening")));
        d.decisionPoints[0].rules[0].when = { op: "hasFlag", flag: "RF_TRAUMA" };
      })
    ).toContain('Red-flag option "red_flags.rf_cauda" isn\'t caught by any URGENT_MEDICAL rule (check hasFlag "RF_CAUDA").');
    expect(broken((d) => (d.nodes[1].script = "word ".repeat(41)))).toContain('Node "red_flags": the script is 41 words (40 at most).');
    expect(broken((d) => (d.nodes[2].prompt = "Hi {name}, where is your pain?"))).toContain('Node "pain_region" still has a placeholder like {name}.');
    const gaps = broken((d) => (d.decisionPoints[1].rules = d.decisionPoints[1].rules.filter((r) => r.outcome.level !== "AUTONOMOUS")));
    expect(gaps[0]).toMatch(/^No rule matches these answers at the final decision: /);
  });

  it("checks exercises against the library when given", () => {
    const r = validatePathway(SEED, { exerciseIds: new Set(["glute-bridge"]) });
    expect(r.ok ? [] : r.errors).toContain('Care plan "lbp_calm_move_v0" uses "knee-rolling", which isn\'t in the exercise library.');
  });

  it("hashes the same definition the same way whatever the key order", async () => {
    // The same definition with every object's keys in reverse order
    const reverseKeys = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(reverseKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).reverse().map((k) => [k, reverseKeys((v as Record<string, unknown>)[k])])) : v;
    const reordered = reverseKeys(SEED);
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(SEED));
    expect(canonicalJson({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe('{"a":[2,{"c":4,"d":3}],"b":1}');
    expect(await pathwayChecksum(reordered)).toBe(await pathwayChecksum(SEED));
    const changed = clone(SEED);
    changed.messages.clinician_review += "!";
    expect(await pathwayChecksum(changed)).not.toBe(await pathwayChecksum(SEED));
  });
});

// ── Properties (fast-check) ─────────────────────────────────────────────────────────────────────

/** A random answer for a node: usually valid, sometimes junk. */
function answerArb(def: PathwayDefinition, nodeId: string): fc.Arbitrary<Answer> {
  const node = def.nodes.find((n) => n.id === nodeId)!;
  const junk = fc.oneof(fc.constant("junk"), fc.integer({ min: -5, max: 20 }), fc.constant(false), fc.constant([] as string[]));
  const ids = node.options.map((o) => o.id);
  let valid: fc.Arbitrary<Answer>;
  switch (node.kind) {
    case "multi_select":
      valid = fc.subarray(ids, { minLength: 1 });
      break;
    case "scale":
    case "number":
      valid = fc.integer({ min: node.min ?? 0, max: node.max ?? 10 });
      break;
    case "info":
    case "consent":
      valid = fc.constant(true);
      break;
    default:
      valid = fc.constantFrom(...ids);
  }
  return fc.oneof({ weight: 9, arbitrary: valid }, { weight: 1, arbitrary: junk });
}

type Step = { kind: "answer"; seed: number } | { kind: "human"; mode: "video" | "home" | "in_person" };

function simulate(def: PathwayDefinition, age: number, safeMode: boolean, steps: Step[], pick: (nodeId: string, seed: number) => Answer) {
  const started = startSession(def, { age, safeMode, rulesetChecksum: "prop", nowIso: NOW });
  let state = started.state;
  const events: EngineEvent[] = [...started.events];
  let urgentChosen = false;
  for (const step of steps) {
    if (state.decision) break;
    if (step.kind === "human") {
      const r = requestHuman(def, state, step.mode, NOW);
      state = r.state;
      events.push(...r.events);
      continue;
    }
    const nodeId = state.currentNodeId!;
    const answer = pick(nodeId, step.seed);
    const node = def.nodes.find((n) => n.id === nodeId)!;
    const chosen = Array.isArray(answer) ? answer : [answer];
    if (node.options.some((o) => o.tags.includes("urgent") && chosen.includes(o.id))) urgentChosen = true;
    const r = submitAnswer(def, state, nodeId, answer, NOW);
    state = r.state;
    events.push(...r.events);
  }
  return { state, events, urgentChosen };
}

describe("properties", () => {
  const stepArb = fc.oneof(
    { weight: 12, arbitrary: fc.record({ kind: fc.constant("answer" as const), seed: fc.nat() }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant("human" as const), mode: fc.constantFrom("video" as const, "home" as const, "in_person" as const) }) }
  );
  // Answers derived deterministically from a seed, so a run can be repeated exactly
  const answersFor = (seedBase: number) => {
    const cache = new Map<string, Answer[]>();
    return (nodeId: string, seed: number) => {
      if (!cache.has(nodeId)) cache.set(nodeId, fc.sample(answerArb(SEED, nodeId), { numRuns: 25, seed: seedBase + nodeId.length }));
      const list = cache.get(nodeId)!;
      return list[seed % list.length];
    };
  };

  it("10,000 random sequences never throw, always end, and an urgent answer never ends AUTONOMOUS", () => {
    fc.assert(
      fc.property(fc.integer({ min: 10, max: 95 }), fc.boolean(), fc.array(stepArb, { minLength: 1, maxLength: 20 }), fc.nat(), (age, safeMode, steps, seedBase) => {
        const { state, urgentChosen } = simulate(SEED, age, safeMode, steps, answersFor(seedBase));
        if (urgentChosen) expect(state.decision?.level).toBe("URGENT_MEDICAL");
        if (state.decision?.level === "AUTONOMOUS") {
          expect(safeMode).toBe(false);
          expect(state.flags).toEqual([]);
          expect(age).toBeGreaterThanOrEqual(SEED.meta.minAge);
          expect(age).toBeLessThanOrEqual(SEED.meta.maxAge);
        }
        // It always ends within the number of questions (each answered at most once)
        expect(state.history.length).toBeLessThanOrEqual(SEED.nodes.length);
      }),
      { numRuns: 10_000 }
    );
  });

  it("the same inputs give the same outcome, and replaying the events rebuilds the state", () => {
    fc.assert(
      fc.property(fc.integer({ min: 18, max: 80 }), fc.boolean(), fc.array(stepArb, { minLength: 1, maxLength: 20 }), fc.nat(), (age, safeMode, steps, seedBase) => {
        const a = simulate(SEED, age, safeMode, steps, answersFor(seedBase));
        const b = simulate(SEED, age, safeMode, steps, answersFor(seedBase));
        expect(b.state).toEqual(a.state);
        expect(replay(SEED, a.events, "prop")).toEqual(a.state);
      }),
      { numRuns: 1000 }
    );
  });
});
