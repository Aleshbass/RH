/**
 * Joy's pronunciation list (docs/rehabify-care/04-avatar-voice-scripts.md A3). A word Adeola says
 * wrongly gets a respelling that's sent to the voice instead; captions always keep the real
 * spelling. Each respelling must be ONE word (hyphens are fine) so captions line up with the audio.
 *
 * Checked 18 Dec 2026 with speech-to-text on the intro line: "Rehabify" and "physiotherapist" come
 * out right as written, so the list starts empty. Add entries when the reviewer or the automatic
 * speech check finds a word said wrongly. Changing the list changes every clip's hash, so affected
 * clips are made again.
 */

export type Pronunciation = { word: string; say: string; note?: string };

export const PRONUNCIATIONS: Pronunciation[] = [];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text sent to the voice: the script with respellings applied (whole words, any case). */
export function textForSpeech(script: string, list: Pronunciation[] = PRONUNCIATIONS): string {
  let out = script;
  for (const p of list) {
    if (/\s/.test(p.say)) throw new Error(`Respelling for "${p.word}" must be one word.`);
    out = out.replace(new RegExp(`\\b${escape(p.word)}\\b`, "gi"), p.say);
  }
  return out;
}

/** Part of every clip's hash: a change to the list means new audio. */
export function pronunciationVersion(list: Pronunciation[] = PRONUNCIATIONS): string {
  return list.map((p) => `${p.word.toLowerCase()}=${p.say}`).sort().join("|") || "none";
}
