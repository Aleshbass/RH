/**
 * What uses AI at Rehabify, by feature and by area, and what each model costs (Admin › AI usage).
 * Shared by Convex (aiUsage.ts, helpers/aiMeter.ts) and the admin page, so keep it free of imports.
 *
 * Adding an AI feature: add it here, then pass `{ ctx, feature }` to callLlmJson or recordAi.
 */

export type AiArea = "joy" | "learn" | "scribe" | "outreach" | "clips" | "content";

/** Fixed order: each area keeps its colour on the charts whatever is filtered. */
export const AI_AREAS: { key: AiArea; label: string }[] = [
  { key: "joy", label: "Joy on WhatsApp" },
  { key: "learn", label: "Learn" },
  { key: "scribe", label: "Rehabify Scribe" },
  { key: "outreach", label: "Outreach" },
  { key: "clips", label: "Care clips" },
  { key: "content", label: "Blog and nudges" },
];

export const AI_FEATURES = {
  joy_chat: { label: "Joy: chat replies", area: "joy" },
  joy_translate: { label: "Joy: translating messages", area: "joy" },
  joy_memory: { label: "Joy: patient memory", area: "joy" },
  joy_listen: { label: "Joy: voice notes received", area: "joy" },
  joy_voice: { label: "Joy: voice replies", area: "joy" },
  learn_patient: { label: "Learn: simulated patient", area: "learn" },
  learn_voice: { label: "Learn: patient voice and mic", area: "learn" },
  learn_tutor: { label: "Learn: lesson tutor", area: "learn" },
  learn_marking: { label: "Learn: exam marking", area: "learn" },
  learn_authoring: { label: "Learn: questions and chapters", area: "learn" },
  learn_recaps: { label: "Learn: podcasts and raised hands", area: "learn" },
  learn_cards_voice: { label: "Learn: flashcards read out", area: "learn" },
  learn_sets: { label: "Learn: students' own study sets", area: "learn" },
  learn_talk: { label: "Learn: live calls with Gama", area: "learn" },
  learn_transcripts: { label: "Learn: lesson transcripts", area: "learn" },
  scribe_notes: { label: "Scribe: writing notes", area: "scribe" },
  scribe_listen: { label: "Scribe: listening", area: "scribe" },
  clinic_outreach: { label: "Clinic outreach search", area: "outreach" },
  employer_outreach: { label: "Employer outreach search", area: "outreach" },
  care_clips: { label: "Care clips", area: "clips" },
  blog: { label: "Blog assistant", area: "content" },
  nudges: { label: "Physio nudges", area: "content" },
} as const satisfies Record<string, { label: string; area: AiArea }>;

export type AiFeature = keyof typeof AI_FEATURES;
export const isAiFeature = (key: string): key is AiFeature => Object.prototype.hasOwnProperty.call(AI_FEATURES, key);

/** What kind of AI work: words, web search, speech to text, text to speech, video */
export type AiKind = "text" | "search" | "listen" | "speak" | "video";
export const AI_KINDS: AiKind[] = ["text", "search", "listen", "speak", "video"];

export type AiProvider = "openai" | "gemini" | "elevenlabs" | "heygen" | "yarngpt" | "openrouter";
export const AI_PROVIDERS: Record<AiProvider, string> = {
  openai: "OpenAI",
  gemini: "Google Gemini",
  elevenlabs: "ElevenLabs",
  heygen: "HeyGen",
  yarngpt: "YarnGPT",
  openrouter: "OpenRouter",
};
export const isAiProvider = (key: string): key is AiProvider => Object.prototype.hasOwnProperty.call(AI_PROVIDERS, key);

type Price = {
  /** US dollars per million tokens */
  input?: number;
  cached?: number;
  output?: number;
  /** US dollars per thousand characters spoken */
  per1kChars?: number;
  /** US dollars per second of audio or video */
  perSecond?: number;
  /** US dollars per web search */
  perSearch?: number;
};

/** Google's prices for this model double on 1 January 2027 (their pricing page, read 25 Dec 2026). */
const GEMINI_RISE = Date.UTC(2027, 0, 1);

/**
 * List prices, from each provider's own pricing page on 25 Dec 2026. Longest matching name wins, so
 * dated versions ("gpt-5.4-mini-2026-03-17") are priced like the model. A model that isn't here is
 * counted but not priced, and the admin page says so.
 */
function priceOf(provider: string, model: string, at: number): Price | null {
  const m = model.toLowerCase();
  if (provider === "openai") {
    if (m.startsWith("gpt-6.1-terra")) return { input: 1, cached: 0.05, output: 5, perSearch: 0.01 };
    if (m.startsWith("gpt-5.4-mini")) return { input: 0.75, cached: 0.075, output: 4.5, perSearch: 0.01 };
    if (m.startsWith("gpt-5-mini")) return { input: 0.25, cached: 0.025, output: 2, perSearch: 0.01 };
    if (m.startsWith("gpt-4.1-mini")) return { input: 0.4, cached: 0.1, output: 1.6, perSearch: 0.01 };
    if (m.startsWith("gpt-4o-mini-transcribe")) return { perSecond: 0.003 / 60 };
    if (m.startsWith("gpt-4o-transcribe") || m.startsWith("whisper")) return { perSecond: 0.006 / 60 };
    return null;
  }
  if (provider === "gemini" && m.startsWith("gemini-3.6-flash")) return at < GEMINI_RISE ? { input: 0.75, output: 3.75 } : { input: 1.5, output: 7.5 };
  if (provider === "elevenlabs") return m.startsWith("scribe") ? { perSecond: 0.2 / 3600 } : { per1kChars: 0.08 };
  return null;
}

export type AiAmounts = {
  inputTokens?: number;
  /** The part of inputTokens the provider had already seen (cheaper) */
  cachedTokens?: number;
  outputTokens?: number;
  characters?: number;
  seconds?: number;
  searches?: number;
};

/** The estimated cost in US dollars, or null when we don't have a price for this work. */
export function aiCostUsd(provider: string, model: string, amounts: AiAmounts, at: number): number | null {
  const p = priceOf(provider, model, at);
  if (!p) return null;
  let usd = 0;
  const add = (amount: number | undefined, rate: number | undefined) => {
    if (!amount) return true;
    if (rate === undefined) return false;
    usd += amount * rate;
    return true;
  };
  const input = amounts.inputTokens ?? 0;
  const cached = Math.min(input, amounts.cachedTokens ?? 0);
  const known = [
    add(input - cached, p.input === undefined ? undefined : p.input / 1e6),
    add(cached, (p.cached ?? p.input) === undefined ? undefined : (p.cached ?? p.input)! / 1e6),
    add(amounts.outputTokens, p.output === undefined ? undefined : p.output / 1e6),
    add(amounts.characters, p.per1kChars === undefined ? undefined : p.per1kChars / 1000),
    add(amounts.seconds, p.perSecond),
    add(amounts.searches, p.perSearch),
  ];
  return known.every(Boolean) ? usd : null;
}

/** Days are Lagos days ("2026-12-25"), like the other admin figures. */
export const aiDay = (ms: number) => new Date(ms + 60 * 60 * 1000).toISOString().slice(0, 10);
