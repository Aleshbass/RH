/** YarnGPT client (lib/care/clips/vendors.ts): streaming first, the job route as a fallback. */
import { describe, expect, it } from "vitest";
import { yarnSpeak } from "../../lib/care/clips/vendors";

const MP3 = new Uint8Array(5000).fill(7);
type Call = { url: string; method: string; body?: string };

function fake(opts: { streamFails?: boolean; jobStatus?: "completed" | "failed" }) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : undefined });
    if (url.endsWith("/tts/prepare")) {
      return opts.streamFails ? new Response("down", { status: 503 }) : Response.json({ ticket: "t", stream_url: "/api/v1/tts/stream/t" });
    }
    if (url.includes("/tts/stream/")) return new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });
    if (url.endsWith("/tts")) return Response.json({ job_id: "job1", status: "queued" }, { status: 202 });
    if (url.includes("/status/job1")) {
      return Response.json(opts.jobStatus === "failed" ? { status: "failed", user_message: "storage rejected the generated audio" } : { status: "completed", audio_url: "https://files.example/a.mp3" });
    }
    if (url === "https://files.example/a.mp3") return new Response(MP3);
    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;
  return { f, calls };
}
const noWait = async () => undefined;

describe("yarnSpeak", () => {
  it("streams the audio with our text as written and Adaora's voice", async () => {
    const { f, calls } = fake({});
    const bytes = await yarnSpeak(f, "key", "Ẹ n lẹ́ o", { idempotencyKey: "k", sleep: noWait });
    expect(bytes.length).toBe(MP3.length);
    expect(calls.map((c) => c.url.replace("https://api.yarngpt.ai", ""))).toEqual(["/api/v1/tts/prepare", "/api/v1/tts/stream/t"]);
    expect(JSON.parse(calls[0].body!)).toEqual({ text: "Ẹ n lẹ́ o", voice: "adaora", output_format: "mp3" });
  });

  it("falls back to the job route when streaming is down", async () => {
    const { f, calls } = fake({ streamFails: true, jobStatus: "completed" });
    const bytes = await yarnSpeak(f, "key", "Hello", { idempotencyKey: "k", sleep: noWait });
    expect(bytes.length).toBe(MP3.length);
    expect(calls.some((c) => c.url.endsWith("/tts") && c.method === "POST")).toBe(true);
  });

  it("reports YarnGPT's own failure plainly", async () => {
    const { f } = fake({ streamFails: true, jobStatus: "failed" });
    await expect(yarnSpeak(f, "key", "Hello", { idempotencyKey: "k", sleep: noWait })).rejects.toThrow(/storage rejected/);
  });
});
