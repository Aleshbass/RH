/**
 * Joy Wellbeing screening before a movement programme (pure; tested in scripts/wellbeing.test.ts).
 * Each answer carries a rule; the most serious one decides:
 *   urgent  → stop: emergency wording, the care team is told (never a programme)
 *   refer   → no programme: offer a physio consultation instead
 *   restrict→ programmes allowed except those whose contraindications match the tags
 *   pass    → any programme
 * Joy never interprets answers itself: only these signed-off rules decide.
 */

export type Rule = "pass" | "restrict" | "refer" | "urgent";
export type ScreeningQuestion = {
  key: string;
  text: string;
  answers: { key: string; label: string; rule: Rule; tags?: string[] }[];
};

const SEVERITY: Record<Rule, number> = { pass: 0, restrict: 1, refer: 2, urgent: 3 };
export const SCREENING_VALID_MS = 182 * 24 * 60 * 60 * 1000; // about 6 months

export function validQuestions(value: unknown): value is ScreeningQuestion[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 20) return false;
  const keys = new Set<string>();
  for (const q of value as ScreeningQuestion[]) {
    if (!q || typeof q.key !== "string" || !/^[a-z0-9_]{1,30}$/.test(q.key) || keys.has(q.key)) return false;
    keys.add(q.key);
    if (typeof q.text !== "string" || !q.text.trim() || q.text.length > 300) return false;
    if (!Array.isArray(q.answers) || q.answers.length < 2 || q.answers.length > 3) return false;
    const answerKeys = new Set<string>();
    for (const a of q.answers) {
      if (!a || typeof a.key !== "string" || !/^[a-z0-9_]{1,20}$/.test(a.key) || answerKeys.has(a.key)) return false;
      answerKeys.add(a.key);
      if (typeof a.label !== "string" || !a.label.trim() || a.label.length > 20) return false;
      if (!(a.rule in SEVERITY)) return false;
      if (a.tags !== undefined && (!Array.isArray(a.tags) || a.tags.some((t) => typeof t !== "string"))) return false;
    }
  }
  return true;
}

export function screeningOutcome(
  questions: ScreeningQuestion[],
  answers: Record<string, string>
): { outcome: Rule; restrictTags: string[]; complete: boolean } {
  let worst: Rule = "pass";
  const tags = new Set<string>();
  let complete = true;
  for (const q of questions) {
    const answer = q.answers.find((a) => a.key === answers[q.key]);
    if (!answer) {
      complete = false;
      continue;
    }
    if (SEVERITY[answer.rule] > SEVERITY[worst]) worst = answer.rule;
    if (answer.rule === "restrict") for (const t of answer.tags ?? []) tags.add(t);
  }
  // An unanswered question can't be assumed fine
  if (!complete && SEVERITY[worst] < SEVERITY.refer) worst = "refer";
  return { outcome: worst, restrictTags: [...tags], complete };
}

/** Whether a programme is open to someone with this screening result. */
export function programmeAllowed(
  programme: { contraindications?: string[] },
  result: { outcome: Rule; restrictTags?: string[] } | null
): boolean {
  if (!result) return false;
  if (result.outcome === "refer" || result.outcome === "urgent") return false;
  return !(programme.contraindications ?? []).some((t) => (result.restrictTags ?? []).includes(t));
}
