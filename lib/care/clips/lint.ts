/**
 * The script linter for Joy's clips (build prompt P8; rules in docs/rehabify-care/04-avatar-voice-scripts.md
 * A4). Runs when a script is saved, in Clip Studio, and inside validatePathway. Pure.
 *
 * Errors block generation and publishing; warnings are shown to the reviewer.
 */

export const MAX_SCRIPT_WORDS = 40;

/** The AI disclosure line the intro clip says word for word ([LEGAL REVIEW]). */
export const AI_DISCLOSURE_LINE =
  "I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over.";

// Never said by Joy: diagnosis, promises of outcome, or claiming to be a clinician
const BANNED: { re: RegExp; why: string }[] = [
  { re: /\bdiagnos(e|es|ed|is|ing)\b/i, why: '"diagnose": Joy never diagnoses' },
  // "You have sciatica" is a diagnosis; "Do you have any pain?" or "if you have…" is a question
  { re: /(?<!\b(?:do|if|when|whether|unless|where)\s)\byou(?:'ve| have) (?:got |a |an )?(?!any\b|to\b|been\b|had\b|ever\b|[a-z]+(?:ed|en)\b)[a-z]/i, why: '"you have …": sounds like a diagnosis' },
  { re: /\bguarantee(d|s)?\b/i, why: '"guarantee": no promises of outcome' },
  { re: /\bcure(s|d)?\b/i, why: '"cure": no promises of outcome' },
  { re: /\bI(?:'m| am) (?:a |your )?(?:physiotherapist|physio|doctor|nurse|clinician)\b/i, why: "Joy must never claim to be a clinician" },
  { re: /\b(?:definitely|certainly) (?:get|be) better\b/i, why: "no promises of outcome" },
];

export type LintIssue = { level: "error" | "warning"; message: string };

export function scriptWords(script: string): string[] {
  return script.trim().split(/\s+/).filter(Boolean);
}

/** Questions in the script; a sentence ending "?" counts. */
function questionCount(script: string): number {
  return (script.match(/\?/g) ?? []).length;
}

/**
 * Lints one script. `isIntro`: the pathway's first clip, which must carry the AI disclosure line.
 */
export function lintScript(script: string, opts: { isIntro?: boolean } = {}): LintIssue[] {
  const issues: LintIssue[] = [];
  const text = script.trim();
  if (!text) return [{ level: "error", message: "The script is empty." }];
  const words = scriptWords(text).length;
  if (words > MAX_SCRIPT_WORDS) issues.push({ level: "error", message: `${words} words: keep it to ${MAX_SCRIPT_WORDS} or fewer.` });
  if (/TODO_CLINICIAN|TODO\b/.test(text)) issues.push({ level: "error", message: "Still has a TODO: the clinical lead writes this line." });
  if (/\{\{|\}\}|\{[a-z_]+\}|\[[A-Z_ ]+\]/i.test(text)) issues.push({ level: "error", message: "Has a placeholder like {name}: scripts are the same for every member." });
  if (/\d/.test(text)) issues.push({ level: "error", message: 'Spell numbers out for speech ("zero to ten", not "0-10").' });
  for (const b of BANNED) if (b.re.test(text)) issues.push({ level: "error", message: `Not allowed: ${b.why}.` });
  if (/https?:\/\/|www\.|@\w/.test(text)) issues.push({ level: "error", message: "No links, emails or handles in a spoken script." });
  const q = questionCount(text);
  if (q > 1) issues.push({ level: "error", message: `${q} questions: ask one at most.` });
  if (q === 1 && !/\?\s*$/.test(text)) issues.push({ level: "warning", message: "Put the question last, so the member answers straight after it." });
  if (opts.isIntro && !text.includes(AI_DISCLOSURE_LINE)) {
    issues.push({ level: "error", message: "The first clip must say the AI disclosure line word for word." });
  }
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const longest = Math.max(...sentences.map((s) => scriptWords(s).length));
  if (longest > 22) issues.push({ level: "warning", message: "A sentence is over 22 words: shorter sentences are easier to follow." });
  if (/\b(e\.g\.|i\.e\.|etc\.?|&)/i.test(text)) issues.push({ level: "warning", message: "Write abbreviations out: they read badly aloud." });
  return issues;
}

export const hasLintErrors = (issues: LintIssue[]) => issues.some((i) => i.level === "error");
