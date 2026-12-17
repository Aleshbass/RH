/**
 * The Rehabify Care rules engine (build prompt P6): pure and deterministic. No I/O, no clock (time
 * is passed in), no randomness, no AI. The same definition and answers always give the same result.
 *
 * Safety rules built in (a pathway can't author them away):
 *  1. An option tagged "urgent" ends the check in URGENT_MEDICAL immediately.
 *  2. URGENT_MEDICAL > CLINICIAN > AUTONOMOUS: the most severe matching rule wins; ties go by priority.
 *  3. No matching rule at the final point, a missing required answer, an unknown node, an invalid
 *     answer, a loop past its limit, a dead end or any thrown error: CLINICIAN, with a reason code.
 *  4. A member asking for a person: CLINICIAN, in the mode they chose.
 *  5. Age outside the pathway's range: CLINICIAN.
 *  6. Safe mode (careSafeMode): every non-urgent outcome becomes CLINICIAN.
 *  7. Every outcome carries reason codes, rule ids, the ruleset checksum and a fixed explanation.
 * AUTONOMOUS without a matching care plan template also becomes CLINICIAN.
 */
import { SEVERITY, type CarePlanTemplate, type DecisionPoint, type Expr, type Level, type Literal, type Mode, type PathwayDefinition, type PathwayNode, type ValueRef } from "./schema";

export type Answer = string | string[] | number | boolean;

export type Decision = {
  level: Level;
  mode: Mode | null;
  reasonCodes: string[];
  ruleIds: string[];
  rulesetChecksum: string;
  memberExplanation: string;
  decisionPointId: string | null;
  carePlanTemplateId: string | null;
};

export type EngineState = {
  pathwayId: string;
  version: string;
  rulesetChecksum: string;
  currentNodeId: string | null;
  answers: Record<string, Answer>;
  flags: string[];
  tagCounts: Record<string, number>;
  history: string[];
  iterations: Record<string, number>;
  age: number | null;
  safeMode: boolean;
  decision: Decision | null;
};

export type EngineEvent =
  | { type: "started"; at: string; age: number | null; safeMode: boolean }
  | { type: "answer"; at: string; nodeId: string; answer: Answer }
  | { type: "human_requested"; at: string; mode: Mode }
  | { type: "decided"; at: string; decision: Decision };

export type StartContext = { age: number | null; safeMode: boolean; rulesetChecksum: string; nowIso: string };

export type Next = { kind: "node"; nodeId: string } | { kind: "decision"; decision: Decision };

const DEFAULT_EXPLANATIONS: Record<Level, string> = {
  URGENT_MEDICAL: "Some of your answers mean you need urgent medical help. Please follow the steps on this screen now.",
  CLINICIAN: "A Rehabify physiotherapist should look at this with you. They will contact you soon.",
  AUTONOMOUS: "Your answers show you can start a guided exercise plan today, with check-ins from Joy.",
};

// ── Expressions ─────────────────────────────────────────────────────────────────────────────────

function optionValues(def: PathwayDefinition, node: PathwayNode | undefined, answer: Answer | undefined): Literal | Literal[] | undefined {
  if (answer === undefined || !node) return undefined;
  if (node.kind === "multi_select") {
    const ids = Array.isArray(answer) ? answer : [];
    return ids.map((oid) => node.options.find((o) => o.id === oid)?.value).filter((v): v is Literal => v !== undefined);
  }
  if (node.options.length && typeof answer === "string") return node.options.find((o) => o.id === answer)?.value;
  if (Array.isArray(answer)) return undefined;
  return answer;
}

function resolve(def: PathwayDefinition, state: EngineState, ref: ValueRef): Literal | Literal[] | undefined {
  if ("const" in ref) return ref.const;
  if ("age" in ref) return state.age ?? undefined;
  if ("count" in ref) return state.tagCounts[ref.count] ?? 0;
  const node = def.nodes.find((n) => n.id === ref.answer);
  return optionValues(def, node, state.answers[ref.answer]);
}

function compare(op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte", a: Literal | Literal[] | undefined, b: Literal | Literal[] | undefined): boolean {
  if (a === undefined || b === undefined || Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    // A multi-select matches eq when any chosen value matches
    if (op === "eq") return a.includes(b);
    if (op === "neq") return !a.includes(b);
    return false;
  }
  switch (op) {
    case "eq":
      return a === b;
    case "neq":
      return a !== b;
    case "gt":
      return typeof a === "number" && typeof b === "number" && a > b;
    case "gte":
      return typeof a === "number" && typeof b === "number" && a >= b;
    case "lt":
      return typeof a === "number" && typeof b === "number" && a < b;
    case "lte":
      return typeof a === "number" && typeof b === "number" && a <= b;
  }
}

/** Evaluates an expression tree. Missing answers never match a comparison (use isMissing). */
export function evaluate(def: PathwayDefinition, state: EngineState, expr: Expr, depth = 0): boolean {
  if (depth > 50) throw new Error("Expression too deep");
  switch (expr.op) {
    case "true":
      return true;
    case "false":
      return false;
    case "and":
      return expr.args.every((e) => evaluate(def, state, e, depth + 1));
    case "or":
      return expr.args.some((e) => evaluate(def, state, e, depth + 1));
    case "not":
      return !evaluate(def, state, expr.arg, depth + 1);
    case "hasFlag":
      return state.flags.includes(expr.flag);
    case "isMissing":
      return state.answers[expr.node] === undefined;
    case "in": {
      const v = resolve(def, state, expr.left);
      if (v === undefined) return false;
      return Array.isArray(v) ? v.some((x) => expr.values.includes(x)) : expr.values.includes(v);
    }
    default:
      return compare(expr.op, resolve(def, state, expr.left), resolve(def, state, expr.right));
  }
}

// ── Decisions ───────────────────────────────────────────────────────────────────────────────────

function decision(
  def: PathwayDefinition,
  state: EngineState,
  level: Level,
  opts: { mode?: Mode | null; reasonCodes: string[]; ruleIds?: string[]; messageId?: string; pointId?: string | null }
): Decision {
  let finalLevel = level;
  let reasonCodes = [...opts.reasonCodes];
  let mode: Mode | null = opts.mode ?? null;
  let carePlanTemplateId: string | null = null;
  if (finalLevel === "AUTONOMOUS") {
    if (state.safeMode) {
      finalLevel = "CLINICIAN";
      reasonCodes = [...reasonCodes, "SAFE_MODE"];
    } else {
      const template = selectCarePlan(def, state);
      if (!template) {
        finalLevel = "CLINICIAN";
        reasonCodes = [...reasonCodes, "NO_CARE_PLAN"];
      } else carePlanTemplateId = template.id;
    }
  }
  if (finalLevel === "URGENT_MEDICAL") mode = "urgent_medical";
  if (finalLevel === "CLINICIAN" && (!mode || mode === "urgent_medical")) mode = "video";
  if (finalLevel === "AUTONOMOUS") mode = null;
  const message = finalLevel === level && opts.messageId ? def.messages[opts.messageId] : undefined;
  return {
    level: finalLevel,
    mode,
    reasonCodes: [...new Set(reasonCodes)],
    ruleIds: opts.ruleIds ?? [],
    rulesetChecksum: state.rulesetChecksum,
    memberExplanation: message ?? DEFAULT_EXPLANATIONS[finalLevel],
    decisionPointId: opts.pointId ?? null,
    carePlanTemplateId,
  };
}

/** The first care plan template whose condition matches. */
export function selectCarePlan(def: PathwayDefinition, state: EngineState): CarePlanTemplate | null {
  for (const t of def.carePlanTemplates) {
    try {
      if (evaluate(def, state, t.when)) return t;
    } catch {
      return null;
    }
  }
  return null;
}

function ageOutOfRange(def: PathwayDefinition, state: EngineState) {
  return state.age === null || state.age < def.meta.minAge || state.age > def.meta.maxAge;
}

/**
 * Evaluates a decision point. Returns a decision, or null when a gate (final: false) lets the
 * member carry on.
 */
export function evaluateDecisionPoint(def: PathwayDefinition, state: EngineState, pointId: string): Decision | null {
  const point: DecisionPoint | undefined = def.decisionPoints.find((p) => p.id === pointId);
  if (!point) return decision(def, state, "CLINICIAN", { reasonCodes: ["UNKNOWN_DECISION_POINT"], pointId });
  const matching = point.rules.filter((r) => evaluate(def, state, r.when));
  matching.sort((a, b) => SEVERITY[b.outcome.level] - SEVERITY[a.outcome.level] || a.priority - b.priority || a.id.localeCompare(b.id));
  const top = matching[0];
  if (top?.outcome.level === "URGENT_MEDICAL") {
    return decision(def, state, "URGENT_MEDICAL", { reasonCodes: top.outcome.reasonCodes, ruleIds: [top.id], messageId: top.outcome.memberMessageId, pointId });
  }
  if (point.final) {
    const missing = point.requires.filter((n) => state.answers[n] === undefined);
    if (missing.length) return decision(def, state, "CLINICIAN", { reasonCodes: ["MISSING_REQUIRED"], pointId });
    if (ageOutOfRange(def, state)) return decision(def, state, "CLINICIAN", { reasonCodes: ["AGE_OUT_OF_RANGE"], pointId });
  }
  if (!top) {
    if (point.final) return decision(def, state, "CLINICIAN", { reasonCodes: ["NO_RULE_MATCHED"], pointId });
    return null;
  }
  if (!point.final && top.outcome.level === "AUTONOMOUS") return null; // gates never decide AUTONOMOUS
  // Every matching rule at the winning level tells the clinician why (the top one sets the message)
  const sameLevel = matching.filter((r) => r.outcome.level === top.outcome.level);
  return decision(def, state, top.outcome.level, {
    mode: top.outcome.mode ?? null,
    reasonCodes: sameLevel.flatMap((r) => r.outcome.reasonCodes),
    ruleIds: sameLevel.map((r) => r.id),
    messageId: top.outcome.memberMessageId,
    pointId,
  });
}

// ── Running a session ───────────────────────────────────────────────────────────────────────────

export function startSession(def: PathwayDefinition, ctx: StartContext): { state: EngineState; next: Next; events: EngineEvent[] } {
  const state: EngineState = {
    pathwayId: def.meta.id,
    version: def.meta.version,
    rulesetChecksum: ctx.rulesetChecksum,
    currentNodeId: def.meta.startNodeId,
    answers: {},
    flags: [],
    tagCounts: {},
    history: [],
    iterations: {},
    age: ctx.age,
    safeMode: ctx.safeMode,
    decision: null,
  };
  const events: EngineEvent[] = [{ type: "started", at: ctx.nowIso, age: ctx.age, safeMode: ctx.safeMode }];
  if (ageOutOfRange(def, state)) return finish(state, decision(def, state, "CLINICIAN", { reasonCodes: ["AGE_OUT_OF_RANGE"] }), events, ctx.nowIso);
  if (!def.nodes.some((n) => n.id === def.meta.startNodeId)) {
    return finish(state, decision(def, state, "CLINICIAN", { reasonCodes: ["UNKNOWN_NODE"] }), events, ctx.nowIso);
  }
  return { state, next: { kind: "node", nodeId: def.meta.startNodeId }, events };
}

function finish(state: EngineState, d: Decision, events: EngineEvent[], nowIso: string) {
  const next: EngineState = { ...state, currentNodeId: null, decision: d };
  return { state: next, next: { kind: "decision" as const, decision: d }, events: [...events, { type: "decided" as const, at: nowIso, decision: d }] };
}

export function nextNode(def: PathwayDefinition, state: EngineState): Next {
  if (state.decision) return { kind: "decision", decision: state.decision };
  return { kind: "node", nodeId: state.currentNodeId ?? def.meta.startNodeId };
}

function validAnswer(node: PathwayNode, answer: Answer): boolean {
  const optionIds = new Set(node.options.map((o) => o.id));
  switch (node.kind) {
    case "single_select":
    case "yes_no":
    case "body_region":
    case "movement_check":
      return typeof answer === "string" && optionIds.has(answer);
    case "multi_select":
      return Array.isArray(answer) && answer.length > 0 && new Set(answer).size === answer.length && answer.every((a) => typeof a === "string" && optionIds.has(a));
    case "scale":
    case "number":
      return (
        typeof answer === "number" &&
        Number.isFinite(answer) &&
        (node.min === undefined || answer >= node.min) &&
        (node.max === undefined || answer <= node.max) &&
        (node.kind === "number" || Number.isInteger(answer))
      );
    case "info":
    case "consent":
      return answer === true;
  }
}

/**
 * Records one answer and moves on. The server runs this (members' browsers never decide the next
 * step). Anything unexpected ends in CLINICIAN; it never throws.
 */
export function submitAnswer(
  def: PathwayDefinition,
  state: EngineState,
  nodeId: string,
  answer: Answer,
  nowIso: string
): { state: EngineState; next: Next; events: EngineEvent[]; rejected?: "not_current" } {
  if (state.decision) return { state, next: { kind: "decision", decision: state.decision }, events: [] };
  try {
    const node = def.nodes.find((n) => n.id === nodeId);
    if (!node) return finish(state, decision(def, state, "CLINICIAN", { reasonCodes: ["UNKNOWN_NODE"] }), [], nowIso);
    // A stale tap for an earlier question: nothing changes
    if (nodeId !== state.currentNodeId) return { state, next: nextNode(def, state), events: [], rejected: "not_current" };
    const events: EngineEvent[] = [{ type: "answer", at: nowIso, nodeId, answer }];
    if (!validAnswer(node, answer)) return finish(state, decision(def, state, "CLINICIAN", { reasonCodes: ["INVALID_ANSWER"] }), events, nowIso);

    const chosen = node.kind === "multi_select" ? (answer as string[]) : typeof answer === "string" && node.options.length ? [answer] : [];
    const chosenOptions = node.options.filter((o) => chosen.includes(o.id));
    const flags = new Set(state.flags);
    const tagCounts = { ...state.tagCounts };
    for (const o of chosenOptions) {
      for (const f of o.setsFlags) flags.add(f);
      for (const t of o.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
    }
    const iterations = { ...state.iterations, [nodeId]: (state.iterations[nodeId] ?? 0) + 1 };
    const s: EngineState = {
      ...state,
      answers: { ...state.answers, [nodeId]: answer },
      flags: [...flags].sort(),
      tagCounts,
      history: [...state.history, nodeId],
      iterations,
    };

    // Safety rule 1: a red-flag answer ends the check now
    const urgent = chosenOptions.filter((o) => o.tags.includes("urgent"));
    if (urgent.length) {
      const rule = def.decisionPoints.flatMap((p) => p.rules).find((r) => r.outcome.level === "URGENT_MEDICAL" && evaluate(def, s, r.when));
      return finish(
        s,
        decision(def, s, "URGENT_MEDICAL", {
          reasonCodes: urgent.map((o) => `RED_FLAG:${o.id}`),
          ruleIds: rule ? [rule.id] : [],
          messageId: rule?.outcome.memberMessageId,
        }),
        events,
        nowIso
      );
    }

    const transition = def.transitions.find((t) => t.from === nodeId);
    if (!transition) return finish(s, decision(def, s, "CLINICIAN", { reasonCodes: ["DEAD_END"] }), events, nowIso);
    if (iterations[nodeId] > (transition.maxIterations ?? 1)) {
      return finish(s, decision(def, s, "CLINICIAN", { reasonCodes: ["LOOP_LIMIT"] }), events, nowIso);
    }
    const target = transition.rules.find((r) => evaluate(def, s, r.when))?.to ?? transition.default;
    return goTo(def, s, target, events, nowIso);
  } catch {
    return finish(state, decision(def, state, "CLINICIAN", { reasonCodes: ["ENGINE_ERROR"] }), [], nowIso);
  }
}

function goTo(def: PathwayDefinition, s: EngineState, target: string, events: EngineEvent[], nowIso: string, hops = 0) {
  if (hops > 20) return finish(s, decision(def, s, "CLINICIAN", { reasonCodes: ["LOOP_LIMIT"] }), events, nowIso);
  if (target.startsWith("decision:")) {
    const pointId = target.slice("decision:".length);
    const d = evaluateDecisionPoint(def, s, pointId);
    if (d) return finish(s, d, events, nowIso);
    const point = def.decisionPoints.find((p) => p.id === pointId)!;
    if (!point.continueTo) return finish(s, decision(def, s, "CLINICIAN", { reasonCodes: ["DEAD_END"], pointId }), events, nowIso);
    return goTo(def, s, point.continueTo, events, nowIso, hops + 1);
  }
  if (!def.nodes.some((n) => n.id === target)) return finish(s, decision(def, s, "CLINICIAN", { reasonCodes: ["UNKNOWN_NODE"] }), events, nowIso);
  const next: EngineState = { ...s, currentNodeId: target };
  return { state: next, next: { kind: "node" as const, nodeId: target }, events };
}

/** Safety rule 4: a member asking for a person always reaches a clinician, in the mode they chose. */
export function requestHuman(def: PathwayDefinition, state: EngineState, mode: Mode, nowIso: string) {
  const chosen: Mode = mode === "urgent_medical" ? "video" : mode;
  const events: EngineEvent[] = [{ type: "human_requested", at: nowIso, mode: chosen }];
  // An urgent outcome stays urgent; anything else (even a finished self-guided result) goes to a clinician
  const prior = state.decision;
  if (prior?.level === "URGENT_MEDICAL") return { state, next: { kind: "decision" as const, decision: prior }, events };
  // The clinician still sees why an earlier outcome was reached
  const reasonCodes = [...(prior?.reasonCodes ?? []), "MEMBER_REQUESTED_HUMAN"];
  return finish(state, decision(def, state, "CLINICIAN", { mode: chosen, reasonCodes, ruleIds: prior?.ruleIds ?? [] }), events, nowIso);
}

/** Up to three likely next nodes, for warming up their clips. Node ids only, never the conditions. */
export function candidateNext(def: PathwayDefinition, nodeId: string): string[] {
  const t = def.transitions.find((x) => x.from === nodeId);
  if (!t) return [];
  const out: string[] = [];
  for (const to of [...t.rules.map((r) => r.to), t.default]) {
    let target = to;
    if (target.startsWith("decision:")) target = def.decisionPoints.find((p) => p.id === target.slice(9))?.continueTo ?? "";
    if (target && !out.includes(target) && def.nodes.some((n) => n.id === target)) out.push(target);
  }
  return out.slice(0, 3);
}

/** Rebuilds the state from the event log (Back, audits, "change my last answer"). */
export function replay(def: PathwayDefinition, events: EngineEvent[], rulesetChecksum: string): EngineState {
  const start = events.find((e): e is Extract<EngineEvent, { type: "started" }> => e.type === "started");
  let { state } = startSession(def, { age: start?.age ?? null, safeMode: start?.safeMode ?? false, rulesetChecksum, nowIso: start?.at ?? "" });
  for (const e of events) {
    // A member can ask for a person after an outcome too; answers after an outcome change nothing
    if (e.type === "human_requested") state = requestHuman(def, state, e.mode, e.at).state;
    else if (e.type === "answer" && !state.decision) state = submitAnswer(def, state, e.nodeId, e.answer, e.at).state;
  }
  return state;
}

// ── Handover ────────────────────────────────────────────────────────────────────────────────────

export type ClinicianSummary = {
  subjective: string[];
  objective: string[];
  assessment: string[];
  plan: string[];
  reasonCodes: string[];
  ruleIds: string[];
  pathway: { id: string; version: string; checksum: string };
};

function answerText(node: PathwayNode, answer: Answer): string {
  if (node.kind === "multi_select" && Array.isArray(answer)) return answer.map((a) => node.options.find((o) => o.id === a)?.label ?? a).join("; ");
  if (typeof answer === "string") return node.options.find((o) => o.id === answer)?.label ?? answer;
  if (typeof answer === "number") return node.kind === "scale" ? `${answer} / ${node.max ?? 10}` : String(answer);
  return answer ? "Yes" : "No";
}

/**
 * The structured handover for the clinician (S/O/A/P), built from the answers with fixed
 * templates, never AI. It prefills the SOAP note; the member never repeats their answers.
 */
export function buildClinicianSummary(def: PathwayDefinition, state: EngineState): ClinicianSummary {
  const subjective: string[] = [];
  const objective: string[] = [];
  for (const nodeId of state.history) {
    const node = def.nodes.find((n) => n.id === nodeId);
    const answer = state.answers[nodeId];
    if (!node || answer === undefined || node.kind === "info" || node.kind === "consent") continue;
    const line = `${node.prompt} ${answerText(node, answer)}`;
    if (node.stage === "movement" || node.kind === "movement_check") objective.push(line);
    else subjective.push(line);
  }
  const d = state.decision;
  const assessment = d
    ? [`Rules-based outcome: ${d.level}${d.mode ? ` (${d.mode.replace("_", " ")})` : ""}.`, `Reasons: ${d.reasonCodes.join(", ") || "none"}.`]
    : ["No outcome yet."];
  if (state.age !== null) assessment.push(`Age: ${state.age}.`);
  const plan = !d
    ? []
    : d.level === "URGENT_MEDICAL"
      ? ["Urgent medical escalation: member told to call Rehabify or go to the nearest hospital."]
      : d.level === "CLINICIAN"
        ? [`Clinician review by ${d.mode ?? "video"}. Confirm the answers above with the member before treating.`]
        : [`Self-guided care plan ${d.carePlanTemplateId ?? ""} with Joy check-ins.`.trim()];
  return {
    subjective,
    objective,
    assessment,
    plan,
    reasonCodes: d?.reasonCodes ?? [],
    ruleIds: d?.ruleIds ?? [],
    pathway: { id: def.meta.id, version: def.meta.version, checksum: state.rulesetChecksum },
  };
}
