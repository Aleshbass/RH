/**
 * Timed captions for Joy's clips (build prompt P8): built from ElevenLabs' character timings, so the
 * caption on screen follows what Joy is saying, a phrase at a time. Captions always show the real
 * script words, even when the audio used a respelling from the pronunciation list. Pure.
 */

export type Alignment = {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
};

export type TimedWord = { w: string; s: number; e: number };
/** One caption on screen: start and end in seconds, and the text. */
export type Cue = { s: number; e: number; t: string };

const MAX_CUE_WORDS = 7;
const MAX_CUE_CHARS = 42;
const round = (n: number) => Math.round(n * 1000) / 1000;

/** The words of the spoken text with when each starts and ends. */
export function wordsFromAlignment(a: Alignment): TimedWord[] {
  const out: TimedWord[] = [];
  let cur: TimedWord | null = null;
  a.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) out.push(cur);
      cur = null;
      return;
    }
    const s = a.character_start_times_seconds[i] ?? 0;
    const e = a.character_end_times_seconds[i] ?? s;
    if (!cur) cur = { w: ch, s, e };
    else {
      cur.w += ch;
      cur.e = e;
    }
  });
  if (cur) out.push(cur);
  return out;
}

/**
 * Puts the script's own words on the spoken timings. The spoken text has the same number of words
 * (respellings are one word each); if it somehow doesn't, the timings are spread evenly instead.
 */
export function timeScriptWords(script: string, spoken: TimedWord[], totalSeconds?: number): TimedWord[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  if (spoken.length === words.length) return words.map((w, i) => ({ w, s: spoken[i].s, e: spoken[i].e }));
  const end = totalSeconds ?? spoken[spoken.length - 1]?.e ?? words.length * 0.4;
  const step = end / Math.max(1, words.length);
  return words.map((w, i) => ({ w, s: round(i * step), e: round((i + 1) * step) }));
}

/** Groups timed words into short captions, breaking at sentence ends and, when long, at commas. */
export function cuesFromWords(words: TimedWord[]): Cue[] {
  const cues: Cue[] = [];
  let group: TimedWord[] = [];
  const flush = () => {
    if (!group.length) return;
    cues.push({ s: round(group[0].s), e: round(group[group.length - 1].e), t: group.map((x) => x.w).join(" ") });
    group = [];
  };
  for (const word of words) {
    const text = [...group, word].map((x) => x.w).join(" ");
    if (group.length && (group.length >= MAX_CUE_WORDS || text.length > MAX_CUE_CHARS)) flush();
    group.push(word);
    if (/[.!?]["')]?$/.test(word.w)) flush();
    else if (/[,;:]$/.test(word.w) && group.length >= 4) flush();
  }
  flush();
  // No gaps between captions inside a sentence: each one stays up until the next starts
  for (let i = 0; i < cues.length - 1; i++) if (cues[i + 1].s - cues[i].e < 0.6) cues[i].e = cues[i + 1].s;
  return cues;
}

function vttTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const p = (n: number, l = 2) => String(n).padStart(l, "0");
  return `${p(h)}:${p(m)}:${p(s)}.${p(r, 3)}`;
}

/** WebVTT for the video host's caption track. */
export function toWebVtt(cues: Cue[]): string {
  return `WEBVTT\n\n${cues.map((c, i) => `${i + 1}\n${vttTime(c.s)} --> ${vttTime(c.e)}\n${c.t}`).join("\n\n")}\n`;
}

/** The caption showing at a moment of the clip (null between sentences). */
export function cueAt(cues: Cue[], t: number): Cue | null {
  return cues.find((c) => t >= c.s && t < c.e) ?? null;
}
