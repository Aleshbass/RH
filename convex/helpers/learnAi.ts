/**
 * Speech to text for Learn lesson transcripts (learnExamAi.ts), plain fetch (Convex default runtime).
 *
 *  - YouTube lessons: Gemini watches the public YouTube video (LEARN_TRANSCRIBE_GEMINI_MODEL, default
 *    gemini-3.6-flash; needs GEMINI_API_KEY).
 *  - Protected lessons: the audio track the encoder made (R2, presigned) goes to OpenAI whisper-1,
 *    which returns timed segments (needs OPENAI_API_KEY). Limit 25 MB, about 100 minutes.
 *
 * Lesson audio isn't patient data, but as everywhere nothing sent or received is logged, and errors
 * never include the provider's response body.
 */
import { ConvexError } from "convex/values";
import { recordAi, type AiTrack } from "./aiMeter";
import { mergeSegments, type TranscriptSegment } from "../../lib/learn/exams";

const TIMEOUT_MS = 280_000;
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

async function fetchWithTimeout(url: string, init: RequestInit, ms = TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new ConvexError("We couldn't reach the transcription service. Try again.");
  } finally {
    clearTimeout(timer);
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readJson(res: Response, name: string): Promise<any> {
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) throw new ConvexError(`${name} rejected the API key. Check the key set on Convex.`);
    if (res.status === 413) throw new ConvexError("This lesson's audio is too long to transcribe in one go. Paste the transcript instead.");
    if (res.status === 429) throw new ConvexError(`${name} is busy or out of credit. Try again later.`);
    throw new ConvexError(`${name} couldn't transcribe this (HTTP ${res.status}). Try again, or paste the transcript.`);
  }
  try {
    return await res.json();
  } catch {
    throw new ConvexError(`${name} sent back something we couldn't read. Try again.`);
  }
}

function cleanSegments(raw: unknown): TranscriptSegment[] {
  if (!Array.isArray(raw)) return [];
  const out: TranscriptSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const start = Number(r.s ?? r.start ?? r.startSec);
    const text = typeof r.t === "string" ? r.t : typeof r.text === "string" ? r.text : "";
    const t = text.replace(/\s+/g, " ").trim();
    if (!t) continue;
    out.push({ s: Number.isFinite(start) && start >= 0 ? Math.round(start * 10) / 10 : -1, t: t.slice(0, 2000) });
  }
  // Times must only go forward
  for (let i = 1; i < out.length; i++) if (out[i].s >= 0 && out[i - 1].s >= 0 && out[i].s < out[i - 1].s) out[i].s = out[i - 1].s;
  return mergeSegments(out);
}

/** A public YouTube lesson, transcribed by Gemini with times. */
export async function transcribeYoutube(videoId: string, track: AiTrack): Promise<TranscriptSegment[]> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new ConvexError("YouTube transcripts need GEMINI_API_KEY on Convex. Paste the transcript instead.");
  const model = process.env.LEARN_TRANSCRIBE_GEMINI_MODEL?.trim() || "gemini-3.6-flash";
  const res = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            { fileData: { fileUri: `https://www.youtube.com/watch?v=${videoId}` } },
            {
              text:
                "Transcribe everything said in this video, word for word, in the language spoken. " +
                'Return JSON only: {"segments":[{"s":<start time in seconds>,"t":"<what was said>"}]}, ' +
                "one segment per 10 to 30 seconds of speech, in order. Leave out music and silence.",
            },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json", maxOutputTokens: 60_000, mediaResolution: "MEDIA_RESOLUTION_LOW" },
    }),
  });
  const data = await readJson(res, "Gemini").catch(async (err) => {
    await recordAi(track, { provider: "gemini", model, kind: "listen", failed: true });
    throw err;
  });
  const used = data?.usageMetadata;
  await recordAi(track, {
    provider: "gemini",
    model,
    kind: "listen",
    inputTokens: Number(used?.promptTokenCount) || 0,
    outputTokens: (Number(used?.candidatesTokenCount) || 0) + (Number(used?.thoughtsTokenCount) || 0),
  });
  const candidate = data?.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") throw new ConvexError("This video is too long to transcribe in one go. Paste the transcript instead.");
  const parts: unknown[] = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
  const text = parts.map((p) => (typeof (p as { text?: unknown })?.text === "string" ? (p as { text: string }).text : "")).join("");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ConvexError("Gemini's transcript couldn't be read. Try again, or paste the transcript.");
  }
  const segments = cleanSegments((parsed as { segments?: unknown })?.segments);
  if (segments.length === 0) throw new ConvexError("No speech was found in this video.");
  return segments;
}

/** A protected lesson's audio track (a short-lived R2 link), transcribed by whisper-1 with times. */
export async function transcribeAudioUrl(url: string, prompt: string, track: AiTrack): Promise<TranscriptSegment[]> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new ConvexError("Transcripts need OPENAI_API_KEY on Convex. Paste the transcript instead.");
  const audio = await fetchWithTimeout(url, { method: "GET" }, 120_000);
  if (!audio.ok) throw new ConvexError("The lesson's audio couldn't be read. Try again.");
  const bytes = await audio.arrayBuffer();
  if (bytes.byteLength > MAX_AUDIO_BYTES) throw new ConvexError("This lesson is too long to transcribe in one go (over about 100 minutes). Paste the transcript instead.");
  const model = process.env.LEARN_TRANSCRIBE_MODEL?.trim() || "whisper-1";
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "audio/mpeg" }), "lesson.mp3");
  form.append("model", model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "segment");
  form.append("prompt", prompt.slice(0, 800));
  const res = await fetchWithTimeout("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  const data = await readJson(res, "OpenAI").catch(async (err) => {
    await recordAi(track, { provider: "openai", model, kind: "listen", failed: true });
    throw err;
  });
  const lastEnd = Array.isArray(data?.segments) ? data.segments[data.segments.length - 1]?.end : 0;
  await recordAi(track, { provider: "openai", model, kind: "listen", seconds: Number(data?.duration ?? lastEnd) || 0 });
  const segments = Array.isArray(data?.segments)
    ? cleanSegments(data.segments.map((s: { start?: number; text?: string }) => ({ s: s.start, t: s.text })))
    : typeof data?.text === "string"
      ? [{ s: -1, t: data.text.trim() }]
      : [];
  if (segments.length === 0) throw new ConvexError("No speech was found in this lesson.");
  return segments;
}
