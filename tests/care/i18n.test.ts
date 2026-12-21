/** Rehabify Care in Nigerian languages: complete translations, ids untouched, and the mp3 reader. */
import { describe, expect, it } from "vitest";
import { pathwayDefinitionSchema } from "../../lib/care/engine";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";
import { localizeNodeView, outcomeMessage, scriptFor, translationFor, TRANSLATED_LOCALES } from "../../lib/care/i18n/translations";
import { toNodeView } from "../../lib/care/session/view";
import { mp3Seconds } from "../../lib/care/clips/audio";

const def = pathwayDefinitionSchema.parse(MSK_LOW_BACK_PAIN_V0);

describe("translations of the low back pain pathway", () => {
  for (const locale of TRANSLATED_LOCALES) {
    it(`${locale}: every question, script and answer is translated, with the same ids`, () => {
      const t = translationFor(def.meta.id, locale)!;
      expect(t).toBeTruthy();
      expect(t.review).toBe("needs_native_review");
      for (const node of def.nodes) {
        const text = t.nodes[node.id];
        expect(text, `${locale} ${node.id}`).toBeTruthy();
        expect(text.prompt.trim().length).toBeGreaterThan(3);
        if (node.script) expect(text.script?.trim().length, `${locale} ${node.id} script`).toBeGreaterThan(3);
        const ids = node.options.map((o) => o.id).sort();
        expect(Object.keys(text.options ?? {}).sort(), `${locale} ${node.id} options`).toEqual(ids);
      }
      for (const level of ["AUTONOMOUS", "CLINICIAN", "URGENT_MEDICAL"] as const) expect(t.messages[level].length).toBeGreaterThan(20);
      // The urgent message keeps Rehabify's number exactly
      expect(t.messages.URGENT_MEDICAL).toContain("0806 152 5811");
    });
  }

  it("localizes labels but never ids, and falls back to English", () => {
    const node = def.nodes.find((n) => n.id === "red_flags")!;
    const yo = localizeNodeView(toNodeView(node), def.meta.id, "yo");
    expect(yo.options.map((o) => o.id)).toEqual(node.options.map((o) => o.id));
    expect(yo.prompt).not.toBe(node.prompt);
    expect(localizeNodeView(toNodeView(node), def.meta.id, "en")).toEqual(toNodeView(node));
    expect(localizeNodeView(toNodeView(node), "another-pathway", "yo")).toEqual(toNodeView(node));
  });

  it("gives a script per language for clips, and the result messages", () => {
    expect(scriptFor(def.meta.id, "en", "intro", "Hello")).toBe("Hello");
    expect(scriptFor(def.meta.id, "ha", "intro", "Hello")).toMatch(/Joy/);
    expect(scriptFor(def.meta.id, "ha", "made_up_node", "Hello")).toBeNull();
    expect(outcomeMessage(def.meta.id, "pcm", "CLINICIAN")).toMatch(/physiotherapist/);
    expect(outcomeMessage(def.meta.id, "en", "CLINICIAN")).toBeNull();
  });

  it("keeps the AI disclosure in every intro", () => {
    for (const locale of TRANSLATED_LOCALES) expect(scriptFor(def.meta.id, locale, "intro", "")).toMatch(/AI/);
  });
});

describe("mp3Seconds", () => {
  function cbrFrame(bitrateIndex: number) {
    // MPEG1 layer III, 44.1 kHz, no padding, stereo: 0xFF 0xFB
    return [0xff, 0xfb, (bitrateIndex << 4) | 0x00, 0x00];
  }
  it("reads a constant bit rate from the first frame, after an ID3 tag", () => {
    const id3 = [0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 10, ...new Array(10).fill(0)];
    const frame = cbrFrame(9); // 128 kbps
    const body = new Uint8Array(id3.length + 160_000);
    body.set(id3, 0);
    body.set(frame, id3.length);
    expect(mp3Seconds(body)).toBeCloseTo(10, 0);
  });

  it("uses the Xing frame count when there is one", () => {
    const bytes = new Uint8Array(2000);
    bytes.set(cbrFrame(9), 0);
    const x = 4 + 32;
    bytes.set([0x58, 0x69, 0x6e, 0x67], x); // "Xing"
    bytes.set([0, 0, 0, 1], x + 4); // frames flag
    bytes.set([0, 0, 0x01, 0x80], x + 8); // 384 frames
    expect(mp3Seconds(bytes)).toBeCloseTo((384 * 1152) / 44100, 2);
  });

  it("returns null for something that isn't mp3", () => {
    expect(mp3Seconds(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
  });
});
