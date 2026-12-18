/**
 * The automatic "did Joy say exactly this?" check (build prompt P8, A5 point 1): the generated audio
 * is transcribed and compared word by word with the approved script, so a mispronounced
 * "Rehabify" or a skipped word is caught before anyone reviews the clip. Pure.
 */

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", forty: "40", fifty: "50", hundred: "100",
};

/** Lower case, no punctuation, numbers as digits, so "Ten," and "10" compare equal. */
export function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, " ")
    .replace(/-/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean)
    .map((w) => NUMBER_WORDS[w] ?? w);
}

export type SpeechCheck = {
  /** Share of the script's words heard as written (0–1) */
  match: number;
  /** Script words that were missed or heard differently */
  missed: string[];
  /** Words heard that aren't in the script */
  extra: string[];
  ok: boolean;
};

export const SPEECH_MATCH_OK = 0.95;

/** Word-level edit alignment between what should be said and what was heard. */
export function checkSpeech(script: string, heard: string): SpeechCheck {
  const a = normalizeWords(script);
  const b = normalizeWords(heard);
  const n = a.length, m = b.length;
  const d: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  const missed: string[] = [];
  const extra: string[] = [];
  let i = n, j = m, matched = 0;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) {
      matched++;
      i--;
      j--;
    } else if (i > 0 && j > 0 && d[i][j] === d[i - 1][j - 1] + 1) {
      missed.unshift(a[i - 1]);
      extra.unshift(b[j - 1]);
      i--;
      j--;
    } else if (i > 0 && d[i][j] === d[i - 1][j] + 1) {
      missed.unshift(a[i - 1]);
      i--;
    } else {
      extra.unshift(b[j - 1]);
      j--;
    }
  }
  const match = n === 0 ? 0 : matched / n;
  return { match: Math.round(match * 1000) / 1000, missed, extra, ok: match >= SPEECH_MATCH_OK && n > 0 };
}
