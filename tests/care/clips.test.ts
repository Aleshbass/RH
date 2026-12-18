import { describe, expect, it } from "vitest";
import { AI_DISCLOSURE_LINE, hasLintErrors, lintScript } from "../../lib/care/clips/lint";
import { cueAt, cuesFromWords, timeScriptWords, toWebVtt, wordsFromAlignment, type Alignment } from "../../lib/care/clips/captions";
import { checkSpeech, normalizeWords } from "../../lib/care/clips/speechCheck";
import { pronunciationVersion, textForSpeech } from "../../lib/care/clips/pronunciation";
import { allChecksTicked, QA_CHECKS } from "../../lib/care/clips/qa";
import {
  clipHash,
  elevenSpeak,
  estimateClip,
  heygenCreateVideo,
  heygenGetVideo,
  isAllowedVideoSource,
  cloudinaryUpload,
  cloudinaryUrls,
  streamCopy,
  streamUrls,
  VendorError,
  verifyHeygenSignature,
  verifyStreamSignature,
} from "../../lib/care/clips/vendors";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";

const errors = (s: string, intro = false) => lintScript(s, { isIntro: intro }).filter((i) => i.level === "error").map((i) => i.message);

/** Character timings for a phrase: each character takes 0.05 s, spaces included. */
function alignmentFor(text: string): Alignment {
  const characters = [...text];
  return {
    characters,
    character_start_times_seconds: characters.map((_, i) => i * 0.05),
    character_end_times_seconds: characters.map((_, i) => i * 0.05 + 0.05),
  };
}

async function hmacHex(secret: string, data: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

describe("script linter", () => {
  it("passes every script in the seed pathway (warnings allowed)", () => {
    for (const n of MSK_LOW_BACK_PAIN_V0.nodes.filter((x) => x.script)) {
      expect(hasLintErrors(lintScript(n.script!, { isIntro: n.id === MSK_LOW_BACK_PAIN_V0.meta.startNodeId })), n.id).toBe(false);
    }
  });

  it("refuses scripts that break the A4 rules", () => {
    expect(errors(Array.from({ length: 41 }, () => "word").join(" "))).toContainEqual(expect.stringMatching(/41 words/));
    expect(errors("Rate your pain from 0 to 10.")).toContainEqual(expect.stringMatching(/Spell numbers out/));
    expect(errors("Hello {name}, how are you?")).toContainEqual(expect.stringMatching(/placeholder/));
    expect(errors("TODO_CLINICIAN: write this.")).toContainEqual(expect.stringMatching(/TODO/));
    expect(errors("Is it sore? Does it hurt?")).toContainEqual(expect.stringMatching(/2 questions/));
    expect(errors("I'm a physiotherapist and I can help.")).toContainEqual(expect.stringMatching(/clinician/));
    expect(errors("This exercise will cure your back.")).toContainEqual(expect.stringMatching(/cure/));
    expect(errors("We guarantee results.")).toContainEqual(expect.stringMatching(/guarantee/));
    expect(errors("You have sciatica.")).toContainEqual(expect.stringMatching(/diagnosis/));
    expect(errors("Visit www.example.com for more.")).toContainEqual(expect.stringMatching(/links/));
  });

  it("allows questions and statements that only sound close to the banned ones", () => {
    expect(errors("Do you have any of these in one of your legs?")).toEqual([]);
    expect(errors("If you have pain at night, tell us.")).toEqual([]);
    expect(errors("You have finished the safety questions.")).toEqual([]);
    expect(errors("I'm not a physiotherapist or a doctor.")).toEqual([]);
  });

  it("needs the AI disclosure word for word on the first clip", () => {
    expect(errors("Hello, I'm Joy. Let's start.", true)).toContainEqual(expect.stringMatching(/disclosure/));
    expect(errors(`Hello. ${AI_DISCLOSURE_LINE}`, true)).toEqual([]);
  });

  it("warns when the question isn't last", () => {
    const issues = lintScript("Where is your pain? Choose the words that fit best.");
    expect(issues).toContainEqual({ level: "warning", message: expect.stringMatching(/question last/) });
  });
});

describe("timed captions", () => {
  const script = "Hello, I'm Joy. On a scale of zero to ten, where zero is no pain and ten is the worst, how bad is your pain today?";

  it("puts the script's own words on the voice's timings and breaks at sentences", () => {
    const words = wordsFromAlignment(alignmentFor(script));
    expect(words[0]).toEqual({ w: "Hello,", s: 0, e: 0.3 });
    const cues = cuesFromWords(timeScriptWords(script, words));
    expect(cues[0].t).toBe("Hello, I'm Joy.");
    for (const c of cues) {
      expect(c.t.split(" ").length).toBeLessThanOrEqual(7);
      expect(c.e).toBeGreaterThan(c.s);
    }
    expect(cues.map((c) => c.t).join(" ")).toBe(script);
    expect(cueAt(cues, 0.1)?.t).toBe("Hello, I'm Joy.");
  });

  it("keeps the real spelling when the audio used a respelling", () => {
    const spoken = wordsFromAlignment(alignmentFor("Welcome to Ree-ha-bify today."));
    const timed = timeScriptWords("Welcome to Rehabify today.", spoken);
    expect(timed.map((w) => w.w)).toEqual(["Welcome", "to", "Rehabify", "today."]);
    expect(timed[2].s).toBe(spoken[2].s);
  });

  it("spreads the timing evenly if the word counts differ", () => {
    const timed = timeScriptWords("one two three four", [{ w: "x", s: 0, e: 1 }], 4);
    expect(timed.map((w) => w.s)).toEqual([0, 1, 2, 3]);
  });

  it("writes WebVTT", () => {
    const vtt = toWebVtt([{ s: 0, e: 1.5, t: "Hello." }, { s: 61.25, e: 62, t: "Bye." }]);
    expect(vtt).toBe("WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.500\nHello.\n\n2\n00:01:01.250 --> 00:01:02.000\nBye.\n");
  });
});

describe("speech check", () => {
  it("treats ten and 10 the same, and ignores punctuation and case", () => {
    expect(normalizeWords("This check takes about ten minutes.")).toEqual(normalizeWords("this check takes about 10 minutes"));
    const r = checkSpeech("Hello, I'm Joy, Rehabify's AI guide. It takes about ten minutes.", "Hello, I'm Joy, Rehabify's AI guide. It takes about 10 minutes.");
    expect(r).toMatchObject({ match: 1, ok: true, missed: [], extra: [] });
  });

  it("finds a mispronounced or dropped word", () => {
    const r = checkSpeech("A licensed Rehabify physiotherapist will take over.", "A licensed rehab if I physiotherapist will over.");
    expect(r.ok).toBe(false);
    expect(r.missed).toEqual(expect.arrayContaining(["rehabify", "take"]));
    expect(r.extra).toEqual(expect.arrayContaining(["rehab"]));
  });
});

describe("pronunciation list", () => {
  it("respells whole words only, for the voice only", () => {
    const list = [{ word: "Rehabify", say: "Ree-ha-bify" }];
    expect(textForSpeech("Rehabify and Rehabify's guide; rehabifying", list)).toBe("Ree-ha-bify and Ree-ha-bify's guide; rehabifying");
    expect(() => textForSpeech("x", [{ word: "Kano", say: "Kah no" }])).toThrow(/one word/);
    expect(pronunciationVersion([])).toBe("none");
    expect(pronunciationVersion(list)).not.toBe("none");
  });
});

describe("review checks", () => {
  it("needs every A5 check", () => {
    expect(allChecksTicked(QA_CHECKS.map((c) => c.id))).toBe(true);
    expect(allChecksTicked(QA_CHECKS.slice(1).map((c) => c.id))).toBe(false);
    expect(QA_CHECKS).toHaveLength(10);
  });
});

describe("vendors", () => {
  it("only lets HeyGen's own https hosts be fetched into the video host", () => {
    expect(isAllowedVideoSource("https://files2.heygen.ai/aws_pacific/x.mp4?Expires=1")).toBe(true);
    expect(isAllowedVideoSource("https://resource.heygen.com/v.mp4")).toBe(true);
    expect(isAllowedVideoSource("http://files2.heygen.ai/x.mp4")).toBe(false);
    expect(isAllowedVideoSource("https://heygen.ai.evil.example/x.mp4")).toBe(false);
    expect(isAllowedVideoSource("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isAllowedVideoSource("https://user:pass@files2.heygen.ai/x.mp4")).toBe(false);
    expect(isAllowedVideoSource("https://files2.heygen.ai:8443/x.mp4")).toBe(false);
    expect(isAllowedVideoSource("not a url")).toBe(false);
  });

  it("refuses to ask Cloudflare to fetch anything else, without calling it", async () => {
    let called = false;
    const f = (async () => {
      called = true;
      return new Response("{}");
    }) as unknown as typeof fetch;
    await expect(streamCopy(f, "t", "acct", "https://example.com/v.mp4", "n")).rejects.toThrow(/isn't from HeyGen/);
    expect(called).toBe(false);
  });

  it("signs Cloudinary uploads the documented way (sorted params + secret, SHA-1)", async () => {
    let form: FormData | null = null;
    const f = (async (_u: string, init: RequestInit) => {
      form = init.body as FormData;
      return Response.json({ public_id: "rehabify-care/clips/c1", version: 42 });
    }) as unknown as typeof fetch;
    const id = await cloudinaryUpload(f, { cloud: "c", apiKey: "k", apiSecret: "s" }, "https://files2.heygen.ai/v.mp4", "rehabify-care/clips/c1", 1700000000);
    expect(id).toBe("v42/rehabify-care/clips/c1");
    const toSign = "eager=sp_auto/m3u8&eager_async=true&overwrite=true&public_id=rehabify-care/clips/c1&timestamp=1700000000s";
    const expected = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(toSign)))].map((b) => b.toString(16).padStart(2, "0")).join("");
    expect(form!.get("signature")).toBe(expected);
    expect(form!.get("file")).toBe("https://files2.heygen.ai/v.mp4");
    expect(cloudinaryUrls("c", "v42/x").playbackUrl).toBe("https://res.cloudinary.com/c/video/upload/sp_auto/v42/x.m3u8");
  });

  it("explains a full Cloudflare Stream plan plainly", async () => {
    const f = (async () => Response.json({ success: false, errors: [{ code: 10011, message: "Storage capacity exceeded" }] }, { status: 400 })) as unknown as typeof fetch;
    const err = await streamCopy(f, "t", "acct", "https://files2.heygen.ai/v.mp4", "n").catch((e) => e);
    expect(err).toBeInstanceOf(VendorError);
    expect(err.message).toMatch(/buy Stream storage/);
  });

  it("asks HeyGen for a portrait clip that fills the frame, with our audio and a retry-safe key", async () => {
    let sent: { headers: Record<string, string>; body: Record<string, unknown> } | null = null;
    const f = (async (_url: string, init: RequestInit) => {
      sent = { headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) };
      return Response.json({ data: { video_id: "vid_123" } });
    }) as unknown as typeof fetch;
    const id = await heygenCreateVideo(f, "key", { lookId: "look1", audioAssetId: "asset1", engine: "avatar_iv", title: "t", idempotencyKey: "k1", callbackId: "c1" });
    expect(id).toBe("vid_123");
    expect(sent!.body).toMatchObject({ type: "avatar", avatar_id: "look1", audio_asset_id: "asset1", aspect_ratio: "9:16", fit: "cover", resolution: "1080p", engine: { type: "avatar_iv" }, callback_id: "c1" });
    expect(sent!.body).not.toHaveProperty("script");
    expect(sent!.headers["Idempotency-Key"]).toBe("k1");
  });

  it("reads HeyGen's status", async () => {
    const reply = (data: unknown) => (async () => Response.json({ data })) as unknown as typeof fetch;
    expect(await heygenGetVideo(reply({ status: "processing" }), "k", "v")).toEqual({ state: "working" });
    expect(await heygenGetVideo(reply({ status: "completed", video_url: "https://files2.heygen.ai/v.mp4", duration: 15.3 }), "k", "v")).toEqual({ state: "done", videoUrl: "https://files2.heygen.ai/v.mp4", durationSec: 15.3 });
    expect(await heygenGetVideo(reply({ status: "failed", failure_message: "Bad audio" }), "k", "v")).toEqual({ state: "failed", error: "Bad audio" });
  });

  it("turns ElevenLabs' reply into audio bytes and timings, and treats 5xx as worth retrying", async () => {
    const ok = (async () => Response.json({ audio_base64: btoa("ID3abc"), alignment: alignmentFor("Hi there.") })) as unknown as typeof fetch;
    const r = await elevenSpeak(ok, "k", "Hi there.");
    expect(new TextDecoder().decode(r.mp3)).toBe("ID3abc");
    expect(r.seconds).toBeCloseTo(0.45);
    const down = (async () => new Response("busy", { status: 503 })) as unknown as typeof fetch;
    const err = await elevenSpeak(down, "k", "x").catch((e) => e);
    expect(err).toMatchObject({ vendor: "elevenlabs", retryable: true });
  });

  it("checks HeyGen's webhook signature against the raw body", async () => {
    const body = JSON.stringify({ event_type: "avatar_video.success", event_data: { video_id: "v1" } });
    const sig = await hmacHex("whsec", body);
    expect(await verifyHeygenSignature(body, sig, "whsec")).toBe(true);
    expect(await verifyHeygenSignature(body + " ", sig, "whsec")).toBe(false);
    expect(await verifyHeygenSignature(body, sig, "other")).toBe(false);
    expect(await verifyHeygenSignature(body, null, "whsec")).toBe(false);
    expect(await verifyHeygenSignature(body, sig, undefined)).toBe(false);
  });

  it("checks Cloudflare's webhook signature and refuses old ones", async () => {
    const body = JSON.stringify({ uid: "a".repeat(32), readyToStream: true });
    const now = 1_800_000_000;
    const header = `time=${now},sig1=${await hmacHex("cfsec", `${now}.${body}`)}`;
    expect(await verifyStreamSignature(body, header, "cfsec", now + 10)).toBe(true);
    expect(await verifyStreamSignature(body, header, "cfsec", now + 3600)).toBe(false);
    expect(await verifyStreamSignature(`${body}x`, header, "cfsec", now)).toBe(false);
    expect(await verifyStreamSignature(body, "time=1,sig1=00", "cfsec", 1)).toBe(false);
  });

  it("hashes identical clips the same, and any change differently", async () => {
    const base = { script: "Hello there.", lookId: "l", voiceId: "v", locale: "en", aspect: "9:16", engine: "avatar_iv", pronunciation: "none" };
    const h = await clipHash(base);
    expect(await clipHash({ ...base, script: "  Hello   there. " })).toBe(h);
    for (const change of [{ script: "Hello there!" }, { lookId: "l2" }, { voiceId: "v2" }, { locale: "yo" }, { engine: "heygen-avatar-6" }, { pronunciation: "x=y" }]) {
      expect(await clipHash({ ...base, ...change })).not.toBe(h);
    }
  });

  it("estimates time and cost from the words", () => {
    const e = estimateClip(Array.from({ length: 32 }, () => "word").join(" "));
    expect(e.seconds).toBeGreaterThan(14);
    expect(e.seconds).toBeLessThan(17);
    expect(e.usd).toBeCloseTo(e.seconds * 0.038, 1);
    expect(streamUrls("https://customer-abc.cloudflarestream.com/", "uid1")).toEqual({
      playbackUrl: "https://customer-abc.cloudflarestream.com/uid1/manifest/video.m3u8",
      thumbnailUrl: "https://customer-abc.cloudflarestream.com/uid1/thumbnails/thumbnail.jpg?time=1s&height=640",
    });
  });
});
