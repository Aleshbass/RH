/**
 * Follow-up check-ins (build prompt P10): the pathway's follow-up rules, evaluated by the engine
 * against the member's original answers plus the check-in's answers. Pure and deterministic, like
 * the rest of the engine; no LLM ever decides.
 *
 * - A red-flag answer (an option tagged "urgent") is URGENT_MEDICAL whatever the rules say.
 * - The most severe matching rule wins; ties go to the first rule in the pathway.
 * - An invalid answer or a broken rule fails safe to CLINICIAN.
 */
import { evaluate, type Answer, type EngineState } from "./engine";
import type { PathwayDefinition, PathwayNode } from "./schema";

export type FollowUpResult = {
  level: "ok" | "CLINICIAN" | "URGENT_MEDICAL";
  reasonCodes: string[];
  ruleIds: string[];
};

/** The answers a check-in may hold: the pathway's follow-up nodes only. */
export function followUpNodes(def: PathwayDefinition): PathwayNode[] {
  return def.nodes.filter((n) => n.stage === "followup");
}

function validFollowUpAnswer(node: PathwayNode, answer: Answer): boolean {
  switch (node.kind) {
    case "scale":
    case "number": {
      if (typeof answer !== "number" || !Number.isFinite(answer)) return false;
      const min = node.min ?? 0;
      const max = node.max ?? 10;
      return answer >= min && answer <= max;
    }
    case "multi_select":
      return Array.isArray(answer) && answer.every((a) => node.options.some((o) => o.id === a));
    case "single_select":
    case "body_region":
    case "movement_check":
      return typeof answer === "string" && node.options.some((o) => o.id === answer);
    case "yes_no":
      return typeof answer === "boolean" || answer === "yes" || answer === "no";
    default:
      return false;
  }
}

/**
 * Evaluates one check-in. `baseline` is the member's state at the end of their first check (its
 * answers, flags and tag counts), so rules can compare, e.g. today's pain with the first pain score.
 */
export function evaluateFollowUp(def: PathwayDefinition, baseline: EngineState, answers: Record<string, Answer>): FollowUpResult {
  const nodes = followUpNodes(def);
  const flags = new Set(baseline.flags);
  const tagCounts = { ...baseline.tagCounts };
  const urgentOptions: string[] = [];
  for (const [nodeId, answer] of Object.entries(answers)) {
    const node = nodes.find((n) => n.id === nodeId);
    if (!node || !validFollowUpAnswer(node, answer)) return { level: "CLINICIAN", reasonCodes: ["INVALID_ANSWER"], ruleIds: [] };
    const chosen = node.kind === "multi_select" ? (answer as string[]) : typeof answer === "string" ? [answer] : [];
    for (const o of node.options.filter((opt) => chosen.includes(opt.id))) {
      for (const f of o.setsFlags) flags.add(f);
      for (const t of o.tags) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
      if (o.tags.includes("urgent")) urgentOptions.push(o.id);
    }
  }
  const state: EngineState = { ...baseline, answers: { ...baseline.answers, ...answers }, flags: [...flags].sort(), tagCounts };

  const matched: { level: "CLINICIAN" | "URGENT_MEDICAL"; reasonCodes: string[]; id: string }[] = [];
  for (const rule of def.followUpRules) {
    try {
      if (evaluate(def, state, rule.when)) matched.push({ level: rule.outcome.level, reasonCodes: rule.outcome.reasonCodes, id: rule.id });
    } catch {
      return { level: "CLINICIAN", reasonCodes: ["RULE_ERROR"], ruleIds: [rule.id] };
    }
  }
  if (urgentOptions.length) {
    const urgentRules = matched.filter((m) => m.level === "URGENT_MEDICAL");
    return {
      level: "URGENT_MEDICAL",
      reasonCodes: [...new Set([...urgentRules.flatMap((m) => m.reasonCodes), ...urgentOptions.map((o) => `RED_FLAG:${o}`)])],
      ruleIds: urgentRules.map((m) => m.id),
    };
  }
  const worst = matched.find((m) => m.level === "URGENT_MEDICAL") ?? matched.find((m) => m.level === "CLINICIAN");
  if (!worst) return { level: "ok", reasonCodes: [], ruleIds: [] };
  const same = matched.filter((m) => m.level === worst.level);
  return { level: worst.level, reasonCodes: [...new Set(same.flatMap((m) => m.reasonCodes))], ruleIds: same.map((m) => m.id) };
}
