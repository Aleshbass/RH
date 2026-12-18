/**
 * Checks a pathway before it can be published (build prompt P6), with readable errors a physio can
 * act on, and the checksum that freezes a published version.
 */
import { pathwayDefinitionSchema, type Expr, type PathwayDefinition } from "./schema";
import { lintScript } from "../clips/lint";
import { evaluateDecisionPoint, startSession, type EngineState } from "./engine";

export const MAX_SCRIPT_WORDS = 40;

export type ValidationResult = { ok: true; definition: PathwayDefinition; warnings: string[] } | { ok: false; errors: string[]; warnings: string[] };

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function flagsIn(expr: Expr, out: Set<string>) {
  if (expr.op === "hasFlag") out.add(expr.flag);
  if (expr.op === "and" || expr.op === "or") expr.args.forEach((e) => flagsIn(e, out));
  if (expr.op === "not") flagsIn(expr.arg, out);
  return out;
}

/**
 * Structure, safety and coverage checks. `forPublish` also refuses any TODO_CLINICIAN marker left in
 * the definition, and checks exercise slugs when `exerciseIds` is given.
 */
export function validatePathway(input: unknown, opts: { forPublish?: boolean; exerciseIds?: Set<string> } = {}): ValidationResult {
  const warnings: string[] = [];
  const parsed = pathwayDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, warnings, errors: parsed.error.issues.slice(0, 30).map((i) => `${i.path.join(".") || "pathway"}: ${i.message}`) };
  }
  const def = parsed.data;
  const errors: string[] = [];
  const nodeIds = new Set(def.nodes.map((n) => n.id));
  const pointIds = new Set(def.decisionPoints.map((p) => p.id));

  // Unique ids
  const dup = (ids: string[]) => ids.filter((x, i) => ids.indexOf(x) !== i);
  for (const d of dup(def.nodes.map((n) => n.id))) errors.push(`Two nodes share the id "${d}".`);
  for (const d of dup(def.decisionPoints.map((p) => p.id))) errors.push(`Two decision points share the id "${d}".`);
  for (const d of dup(def.transitions.map((t) => t.from))) errors.push(`Node "${d}" has more than one transition; put all its rules in one.`);
  for (const n of def.nodes) for (const d of dup(n.options.map((o) => o.id))) errors.push(`Node "${n.id}" has two options with the id "${d}".`);
  if (!nodeIds.has(def.meta.startNodeId)) errors.push(`The start node "${def.meta.startNodeId}" doesn't exist.`);

  const targetOk = (to: string) => (to.startsWith("decision:") ? pointIds.has(to.slice(9)) : nodeIds.has(to));
  for (const t of def.transitions) {
    if (!nodeIds.has(t.from)) errors.push(`A transition starts from "${t.from}", which isn't a node.`);
    for (const to of [...t.rules.map((r) => r.to), t.default]) if (!targetOk(to)) errors.push(`Node "${t.from}" goes to "${to}", which doesn't exist.`);
  }
  for (const p of def.decisionPoints) {
    if (!p.final && !p.continueTo) errors.push(`Gate "${p.id}" needs continueTo (where members go when it doesn't stop them).`);
    if (p.continueTo && !nodeIds.has(p.continueTo)) errors.push(`Gate "${p.id}" continues to "${p.continueTo}", which isn't a node.`);
    for (const r of p.rules) if (!def.messages[r.outcome.memberMessageId]) errors.push(`Rule "${r.id}" uses message "${r.outcome.memberMessageId}", which isn't in messages.`);
    if (!p.final && p.rules.some((r) => r.outcome.level === "AUTONOMOUS")) errors.push(`Gate "${p.id}" can't decide AUTONOMOUS; only the final decision point can.`);
    for (const n of p.requires) if (!nodeIds.has(n)) errors.push(`Decision point "${p.id}" requires "${n}", which isn't a node.`);
  }
  if (!def.decisionPoints.some((p) => p.final)) errors.push("There's no final decision point.");

  // Every node except a final step needs a way on (no dead ends)
  for (const n of def.nodes) if (!def.transitions.some((t) => t.from === n.id)) errors.push(`Node "${n.id}" has no transition (a dead end).`);
  for (const n of def.nodes) {
    if (["single_select", "multi_select", "yes_no", "body_region", "movement_check"].includes(n.kind) && n.options.length < 2) {
      errors.push(`Node "${n.id}" needs at least two options.`);
    }
    if ((n.kind === "scale" || n.kind === "number") && (n.min === undefined || n.max === undefined || n.min >= n.max)) errors.push(`Node "${n.id}" needs min and max (min below max).`);
  }

  // Reachable from the start
  const edges = new Map<string, string[]>();
  for (const t of def.transitions) {
    edges.set(
      t.from,
      [...t.rules.map((r) => r.to), t.default].map((to) => (to.startsWith("decision:") ? def.decisionPoints.find((p) => p.id === to.slice(9))?.continueTo ?? "" : to)).filter(Boolean)
    );
  }
  const seen = new Set<string>();
  const stack = [def.meta.startNodeId];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id) || !nodeIds.has(id)) continue;
    seen.add(id);
    stack.push(...(edges.get(id) ?? []));
  }
  for (const n of def.nodes) if (!seen.has(n.id) && n.stage !== "followup") errors.push(`Node "${n.id}" can't be reached from the start.`);

  // Cycles only where every transition in them allows repeats
  const onPath = new Set<string>();
  const done = new Set<string>();
  const visit = (id: string): void => {
    if (done.has(id)) return;
    if (onPath.has(id)) {
      const t = def.transitions.find((x) => x.from === id);
      if (!t?.maxIterations) errors.push(`Node "${id}" is part of a loop: set maxIterations on its transition, or remove the loop.`);
      return;
    }
    onPath.add(id);
    for (const nxt of edges.get(id) ?? []) visit(nxt);
    onPath.delete(id);
    done.add(id);
  };
  visit(def.meta.startNodeId);

  // Every red-flag option sets a flag that an URGENT_MEDICAL rule checks
  const urgentFlags = new Set<string>();
  for (const p of def.decisionPoints) for (const r of p.rules) if (r.outcome.level === "URGENT_MEDICAL") flagsIn(r.when, urgentFlags);
  for (const r of def.followUpRules) if (r.outcome.level === "URGENT_MEDICAL") flagsIn(r.when, urgentFlags);
  for (const n of def.nodes) {
    for (const o of n.options) {
      if (!o.tags.includes("urgent")) continue;
      if (!o.setsFlags.length) errors.push(`Red-flag option "${n.id}.${o.id}" must set a flag.`);
      else if (!o.setsFlags.some((f) => urgentFlags.has(f))) errors.push(`Red-flag option "${n.id}.${o.id}" isn't caught by any URGENT_MEDICAL rule (check hasFlag "${o.setsFlags[0]}").`);
    }
  }

  // Scripts: 40 words or fewer, no placeholders; to publish, the full clip-script rules (P8 linter)
  for (const n of def.nodes) {
    if (n.script && wordCount(n.script) > MAX_SCRIPT_WORDS) errors.push(`Node "${n.id}": the script is ${wordCount(n.script)} words (40 at most).`);
    if (/\{\{|\}\}|\{[a-z_]+\}/i.test(`${n.prompt} ${n.script ?? ""}`)) errors.push(`Node "${n.id}" still has a placeholder like {name}.`);
    if (opts.forPublish && n.script) {
      for (const issue of lintScript(n.script, { isIntro: n.id === def.meta.startNodeId })) {
        if (issue.level === "error") errors.push(`Node "${n.id}" script: ${issue.message}`);
        else warnings.push(`Node "${n.id}" script: ${issue.message}`);
      }
    }
  }

  // Coverage: every combination of answers reaches some rule at the final point
  if (!errors.length) {
    const uncovered = coverageGaps(def);
    for (const g of uncovered.slice(0, 5)) errors.push(`No rule matches these answers at the final decision: ${g}.`);
    if (uncovered.length > 5) errors.push(`…and ${uncovered.length - 5} more combinations with no matching rule.`);
  }

  for (const t of def.carePlanTemplates) {
    for (const e of t.exercises) if (opts.exerciseIds && !opts.exerciseIds.has(e.exerciseId)) errors.push(`Care plan "${t.id}" uses "${e.exerciseId}", which isn't in the exercise library.`);
    if (t.reviewDay > t.weeks * 7) warnings.push(`Care plan "${t.id}" reviews on day ${t.reviewDay}, after the plan ends.`);
  }

  if (opts.forPublish && JSON.stringify(input).includes("TODO_CLINICIAN")) {
    errors.push("The pathway still has TODO_CLINICIAN markers. A clinician must replace them before it can be published.");
  }
  return errors.length ? { ok: false, errors, warnings } : { ok: true, definition: def, warnings };
}

/**
 * Walks every combination of the final decision's answer choices (discrete answers exactly, scales
 * at min, middle and max) and lists the combinations no rule matches. Capped for very large pathways.
 */
function coverageGaps(def: PathwayDefinition): string[] {
  const final = def.decisionPoints.find((p) => p.final)!;
  const relevant = def.nodes.filter((n) => n.stage === "assessment" || n.stage === "movement" || n.stage === "screening");
  const choices = relevant.map((n) => {
    if (n.kind === "multi_select") return n.options.filter((o) => !o.tags.includes("urgent")).map((o) => [o.id] as string[]);
    if (n.kind === "scale" || n.kind === "number") return [n.min!, Math.round((n.min! + n.max!) / 2), n.max!];
    if (n.kind === "info" || n.kind === "consent") return [true];
    return n.options.filter((o) => !o.tags.includes("urgent")).map((o) => o.id);
  });
  const total = choices.reduce((acc, c) => acc * Math.max(c.length, 1), 1);
  if (total > 50_000) return [];
  const gaps: string[] = [];
  const base = startSession(def, { age: def.meta.minAge, safeMode: false, rulesetChecksum: "coverage", nowIso: "" }).state;
  const combo: (string | string[] | number | boolean)[] = [];
  const walk = (i: number) => {
    if (gaps.length > 50) return;
    if (i === relevant.length) {
      const answers: EngineState["answers"] = {};
      relevant.forEach((n, j) => (answers[n.id] = combo[j]));
      const state: EngineState = { ...base, answers };
      const d = evaluateDecisionPoint(def, state, final.id);
      if (d && d.reasonCodes.includes("NO_RULE_MATCHED")) gaps.push(relevant.map((n, j) => `${n.id}=${JSON.stringify(combo[j])}`).join(", "));
      return;
    }
    for (const c of choices[i]) {
      combo[i] = c as never;
      walk(i + 1);
    }
  };
  walk(0);
  return gaps;
}

/** Stable JSON (keys sorted), so the same definition always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>)
      .sort()
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

/** SHA-256 of the canonical definition: the ruleset checksum every outcome carries. */
export async function pathwayChecksum(def: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson(def)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
