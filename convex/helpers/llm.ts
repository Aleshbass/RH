/**
 * One small door to a large language model, used by the AI scribe (convex/scribe.ts).
 *
 * The provider and model come from Convex environment variables, so they can be switched
 * without a code change (`npx convex env set ...`):
 *   LLM_PROVIDER   "openai" (default) or "gemini"
 *   LLM_MODEL      the model name; when empty, DEFAULT_MODELS below
 *   OPENAI_API_KEY / GEMINI_API_KEY
 * Speech to text is always OpenAI (OPENAI_TRANSCRIBE_MODEL): live through a short-lived key the
 * browser uses directly, or one short recording at a time as a fallback.
 *
 * Prompts carry clinical text, so nothing sent or received is ever logged, and error messages
 * never include the provider's response body. Plain fetch, so it runs in Convex's default runtime.
 */
import { ConvexError } from "convex/values";
import { recordAi, type AiCall, type AiTrack } from "./aiMeter";

export type LlmProvider = "openai" | "gemini";

/**
 * The OpenAI model used unless an environment variable names another (also outreach.ts, nudges.ts).
 * It replaced gpt-5-mini, which OpenAI switched off on 11 December 2026.
 */
export const OPENAI_DEFAULT_MODEL = "gpt-6.1-terra";

const DEFAULT_MODELS: Record<LlmProvider, string> = {
  openai: OPENAI_DEFAULT_MODEL,
  gemini: "gemini-3.6-flash",
};

/** A full note from a long session can take a while; past this the request is given up. */
const TIMEOUT_MS = 120_000;

export function llmConfig(): { provider: LlmProvider; model: string } {
  const raw = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase() || "openai";
  if (raw !== "openai" && raw !== "gemini") {
    throw new ConvexError(`LLM_PROVIDER must be "openai" or "gemini" (it is "${raw}").`);
  }
  const provider = raw as LlmProvider;
  return { provider, model: process.env.LLM_MODEL?.trim() || DEFAULT_MODELS[provider] };
}

export type JsonRequest = {
  /** The rules the model follows */
  system: string;
  /** The material to work on */
  user: string;
  /** Room for the answer (and, on reasoning models, the thinking before it) */
  maxOutputTokens?: number;
  /** A public https image for the model to look at (blog alt text). OpenAI only; Gemini gets the text alone. */
  imageUrl?: string;
  /** Files for the model to read: PDFs and photos (a learner's notes) */
  attachments?: { name: string; type: string; base64: string }[];
  /** Another provider and model than the default (the Learn simulated patient has its own, simLlmConfig) */
  config?: { provider: LlmProvider; model: string };
  /** OpenAI reasoning effort for this call (else LLM_REASONING_EFFORT, else "low") */
  reasoningEffort?: string;
};

/**
 * The Learn simulated patient's model (convex/learnSimConsult.ts): SIM_LLM_PROVIDER and SIM_LLM_MODEL,
 * else the same as everything else. Kept separate so the patient can run on a faster or stronger
 * model than the scribe without touching it.
 */
export function simLlmConfig(): { provider: LlmProvider; model: string } {
  const raw = (process.env.SIM_LLM_PROVIDER ?? "").trim().toLowerCase();
  if (raw !== "openai" && raw !== "gemini") return llmConfig();
  return { provider: raw, model: process.env.SIM_LLM_MODEL?.trim() || DEFAULT_MODELS[raw] };
}

/** Whether a provider's key is set on this deployment (no call made). */
export function llmKeyPresent(provider: LlmProvider): boolean {
  return Boolean((provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY)?.trim());
}

export type JsonReply = { text: string; provider: LlmProvider; model: string; usage: { input: number; output: number } };

/**
 * Asks the model for a single JSON object and returns its raw text, to be parsed by the caller.
 * `track` says which feature asked and for whom, so it is counted on Admin › AI usage; an answer that
 * was cut short is counted too, since it is still paid for.
 */
export async function callLlmJson(req: JsonRequest, track: AiTrack): Promise<JsonReply> {
  const { provider, model } = req.config ?? llmConfig();
  const spent: Spent = { input: 0, cached: 0, output: 0 };
  let failure: unknown = null;
  try {
    const text = provider === "gemini" ? await callGemini(model, req, spent) : await callOpenAi(model, req, spent);
    return { text, provider, model, usage: { input: spent.input, output: spent.output } };
  } catch (err) {
    failure = err ?? new Error("failed");
    throw err;
  } finally {
    await recordAi(track, {
      provider,
      model,
      kind: "text",
      inputTokens: spent.input,
      cachedTokens: spent.cached,
      outputTokens: spent.output,
      ...failed(failure),
    });
  }
}

/** Tokens used, filled in as soon as the provider answers (so a cut-short answer still counts). */
type Spent = { input: number; cached: number; output: number };

const OUT_OF_CREDIT = "out of credit";
function failed(err: unknown): Pick<AiCall, "failed" | "outOfCredit"> {
  if (!err) return {};
  const message = err instanceof ConvexError && typeof err.data === "string" ? err.data : "";
  return { failed: true, ...(message.includes(` is ${OUT_OF_CREDIT}.`) ? { outOfCredit: true } : {}) };
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

async function callOpenAi(model: string, req: JsonRequest, spent: Spent): Promise<string> {
  const res = await postWithTimeout("https://api.openai.com/v1/chat/completions", {
    headers: { Authorization: `Bearer ${openAiKey()}` },
    body: {
      model,
      messages: [
        { role: "system", content: req.system },
        {
          role: "user",
          content: req.attachments?.length
            ? [
                { type: "text", text: req.user },
                ...req.attachments.map((f) =>
                  f.type === "application/pdf"
                    ? { type: "file", file: { filename: f.name.toLowerCase().endsWith(".pdf") ? f.name : `${f.name}.pdf`, file_data: `data:application/pdf;base64,${f.base64}` } }
                    : { type: "image_url", image_url: { url: `data:${f.type};base64,${f.base64}`, detail: "high" } }
                ),
              ]
            : req.imageUrl
            ? [
                { type: "text", text: req.user },
                { type: "image_url", image_url: { url: req.imageUrl, detail: "low" } },
              ]
            : req.user,
        },
      ],
      response_format: { type: "json_object" },
      max_completion_tokens: req.maxOutputTokens ?? 16_000,
      ...reasoningEffort(model, req.reasoningEffort),
      // Don't keep this conversation in OpenAI's stored completions
      store: false,
    },
  });
  const data = await readJson(res, "OpenAI");
  spent.input = num(data?.usage?.prompt_tokens);
  spent.cached = num(data?.usage?.prompt_tokens_details?.cached_tokens);
  spent.output = num(data?.usage?.completion_tokens);
  const choice = data?.choices?.[0];
  if (choice?.finish_reason === "length") {
    throw new ConvexError("The AI ran out of room writing the note. Try again, or split a very long session.");
  }
  const text = choice?.message?.content;
  if (typeof text !== "string" || !text.trim()) throw new ConvexError("The AI sent back an empty draft. Try again.");
  return text;
}

/**
 * OpenAI's reasoning models (gpt-5 and later, o1, o3, o4...) think before answering; "low" is quicker and
 * enough for a note. LLM_REASONING_EFFORT overrides it. Other models don't take the setting.
 * "minimal" only exists on the first gpt-5 models; later ones call it "none".
 */
function reasoningEffort(model: string, override?: string): { reasoning_effort?: string } {
  if (!/^(gpt-[5-9]|o\d)/i.test(model)) return {};
  const effort = override?.trim() || process.env.LLM_REASONING_EFFORT?.trim() || "low";
  return { reasoning_effort: effort === "minimal" && /^gpt-(5\.|[6-9])/i.test(model) ? "none" : effort };
}

async function callGemini(model: string, req: JsonRequest, spent: Spent): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new ConvexError("Rehabify Scribe isn't set up yet: GEMINI_API_KEY is missing on Convex.");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const res = await postWithTimeout(url, {
    headers: { "x-goog-api-key": key },
    body: {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts: [{ text: req.user }, ...(req.attachments ?? []).map((f) => ({ inlineData: { mimeType: f.type, data: f.base64 } }))] }],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: req.maxOutputTokens ?? 16_000 },
    },
  });
  const data = await readJson(res, "Gemini");
  spent.input = num(data?.usageMetadata?.promptTokenCount);
  spent.cached = num(data?.usageMetadata?.cachedContentTokenCount);
  // Thinking is billed as output
  spent.output = num(data?.usageMetadata?.candidatesTokenCount) + num(data?.usageMetadata?.thoughtsTokenCount);
  const candidate = data?.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new ConvexError("The AI ran out of room writing the note. Try again, or split a very long session.");
  }
  const parts: unknown[] = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts.map((p) => (typeof (p as { text?: unknown })?.text === "string" ? (p as { text: string }).text : "")).join("");
  if (!text.trim()) throw new ConvexError("The AI sent back an empty draft. Try again.");
  return text;
}

// ─────────────────────────────────────────────────────────────────────────────
// Speech to text (OpenAI only)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The transcription model, OPENAI_TRANSCRIBE_MODEL (default gpt-4o-transcribe). It must be one
 * that works with server-side voice detection: gpt-4o-transcribe or gpt-4o-mini-transcribe.
 */
export function transcribeModel(): string {
  return process.env.OPENAI_TRANSCRIBE_MODEL?.trim() || "gpt-4o-transcribe";
}

function openAiKey(): string {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new ConvexError("Rehabify Scribe isn't set up yet: OPENAI_API_KEY is missing on Convex.");
  return key;
}

export type RealtimeSecret = { value: string; expiresAt: number; model: string };

/**
 * A short-lived key the browser uses to stream one microphone to OpenAI's live transcription
 * (WebRTC), so our own key never leaves the server. The key only opens a transcription session.
 */
export async function createRealtimeTranscriptionSecret(opts: {
  /** Words to expect (clinical terms), and the end of the transcript so far */
  prompt: string;
  /** near_field for a mic close to the speaker, far_field for a phone on the desk, null for call audio */
  noiseReduction: "near_field" | "far_field" | null;
  /** ISO-639-1, when the whole session is in one known language */
  language?: string;
  /** A stable, non-identifying id for the physio (a hash), so OpenAI can spot abuse per user */
  safetyId?: string;
  ttlSeconds?: number;
}): Promise<RealtimeSecret> {
  const model = transcribeModel();
  const res = await postWithTimeout("https://api.openai.com/v1/realtime/client_secrets", {
    headers: {
      Authorization: `Bearer ${openAiKey()}`,
      ...(opts.safetyId ? { "OpenAI-Safety-Identifier": opts.safetyId } : {}),
    },
    body: {
      expires_after: { anchor: "created_at", seconds: opts.ttlSeconds ?? 600 },
      session: {
        type: "transcription",
        audio: {
          input: {
            noise_reduction: opts.noiseReduction ? { type: opts.noiseReduction } : null,
            transcription: { model, prompt: opts.prompt, ...(opts.language ? { language: opts.language } : {}) },
            // A 0.7 s pause ends a turn: 0.5 s cut sentences at commas and the short pieces came back
            // misheard; much longer turns lose more if the link drops (the browser re-transcribes a
            // lost turn from memory, components/physio/notes/scribe/liveTranscriber.ts)
            turn_detection: { type: "server_vad", threshold: 0.5, prefix_padding_ms: 500, silence_duration_ms: 700 },
          },
        },
      },
    },
  });
  const data = await readJson(res, "OpenAI");
  const value = typeof data?.value === "string" ? data.value : typeof data?.client_secret?.value === "string" ? data.client_secret.value : "";
  const expiresAt = Number(data?.expires_at ?? data?.client_secret?.expires_at);
  if (!value) throw new ConvexError("OpenAI didn't start the live transcript. Try again.");
  return { value, expiresAt: Number.isFinite(expiresAt) ? expiresAt * 1000 : Date.now() + 600_000, model };
}

/** Transcribes one short recording (WAV), for when the live connection isn't available. */
/** `track` null: the caller counts the audio itself (the scribe does, as it saves the transcript). */
export async function transcribeAudioChunk(audio: ArrayBuffer, opts: { prompt: string; language?: string }, track: AiTrack | null): Promise<string> {
  // 16 kHz mono 16-bit WAV: 32,000 bytes a second
  const call: AiCall = { provider: "openai", model: transcribeModel(), kind: "listen" };
  try {
    const text = await transcribeWav(audio, opts);
    await recordAi(track, { ...call, seconds: audio.byteLength / 32_000 });
    return text;
  } catch (err) {
    await recordAi(track, { ...call, ...failed(err) });
    throw err;
  }
}

async function transcribeWav(audio: ArrayBuffer, opts: { prompt: string; language?: string }): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "chunk.wav");
  form.append("model", transcribeModel());
  form.append("prompt", opts.prompt);
  form.append("response_format", "json");
  if (opts.language) form.append("language", opts.language);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let res: Response;
  try {
    res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${openAiKey()}` },
      body: form,
      signal: controller.signal,
    });
  } catch {
    throw new ConvexError("We couldn't reach the transcription service. The recording keeps going; it'll retry.");
  } finally {
    clearTimeout(timer);
  }
  const data = await readJson(res, "OpenAI");
  return typeof data?.text === "string" ? data.text.trim() : "";
}

async function postWithTimeout(url: string, opts: { headers: Record<string, string>; body: unknown }): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...opts.headers },
      body: JSON.stringify(opts.body),
      signal: controller.signal,
    });
  } catch {
    throw new ConvexError("We couldn't reach the AI service. Check the connection and try again.");
  } finally {
    clearTimeout(timer);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readJson(res: Response, name: string): Promise<any> {
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ConvexError(`${name} rejected the API key. Check the key set on Convex.`);
    }
    if (res.status === 429) {
      // Only the error's code is read, to tell "no credit left" from "too many at once"
      const code = await res.json().then((d) => d?.error?.code ?? d?.error?.type).catch(() => null);
      if (code === "insufficient_quota") throw new ConvexError(`${name} is ${OUT_OF_CREDIT}. The Rehabify team needs to top it up.`);
      throw new ConvexError(`${name} is busy. Try again in a minute.`);
    }
    throw new ConvexError(`${name} couldn't do that just now (HTTP ${res.status}). Try again.`);
  }
  try {
    return await res.json();
  } catch {
    throw new ConvexError(`${name} sent back something we couldn't read. Try again.`);
  }
}
