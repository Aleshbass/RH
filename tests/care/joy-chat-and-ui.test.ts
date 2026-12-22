/**
 * Joy's fixed WhatsApp rules for Care members (lib/care/joyChat.ts) and the member screens' own
 * words in each language (lib/care/i18n/ui.ts).
 */
import { describe, expect, it } from "vitest";
import { ASK_CLINICIAN_REPLY, decideJoyReply, URGENT_REPLY } from "../../lib/care/joyChat";
import { stageLabel, t, UI } from "../../lib/care/i18n/ui";

describe("Joy's replies to Care members", () => {
  it("sends urgent words to the urgent reply and an urgent case", () => {
    for (const text of ["I can't control my urine since morning", "My both legs are numb and weak", "numbness around my groin", "I have chest pain"]) {
      expect(decideJoyReply(text)).toMatchObject({ topic: "urgent", reply: URGENT_REPLY, openCase: "urgent" });
    }
  });

  it("never answers symptoms or medicines itself: it asks a physiotherapist", () => {
    for (const text of ["My back pain is worse today", "Can I take panadol?", "e dey pain me well well", "Should I stop if it hurts?", "ciwon baya"]) {
      expect(decideJoyReply(text)).toMatchObject({ topic: "clinical", reply: ASK_CLINICIAN_REPLY, openCase: "high" });
    }
  });

  it("asks for a person when the member wants one", () => {
    expect(decideJoyReply("I want to talk to a real person")).toMatchObject({ topic: "talk_to_person", openCase: "high" });
    expect(decideJoyReply("please call me")).toMatchObject({ topic: "talk_to_person", openCase: "high" });
  });

  it("answers plan questions from the approved list, without a case", () => {
    expect(decideJoyReply("Where is my exercise plan?")).toMatchObject({ topic: "faq_plan", openCase: null });
    expect(decideJoyReply("When is the next check-in?")).toMatchObject({ topic: "faq_checkins", openCase: null });
    expect(decideJoyReply("I missed yesterday's exercises")).toMatchObject({ topic: "faq_missed", openCase: null });
    expect(decideJoyReply("Do I have to pay for this?")).toMatchObject({ topic: "faq_cost", openCase: null });
    expect(decideJoyReply("Can my HMO see my answers?")).toMatchObject({ topic: "faq_privacy", openCase: null });
    expect(decideJoyReply("Thank you")).toMatchObject({ topic: "thanks", openCase: null });
    expect(decideJoyReply("LINK")).toMatchObject({ topic: "resend_link", openCase: null });
  });

  it("anything it doesn't understand goes to a physiotherapist (fails safe)", () => {
    expect(decideJoyReply("asdf qwerty")).toMatchObject({ topic: "unknown", reply: ASK_CLINICIAN_REPLY, openCase: "high" });
  });

  it("urgent beats a plan question in the same message", () => {
    expect(decideJoyReply("About my plan: I can't control my bladder")).toMatchObject({ topic: "urgent" });
  });
});

describe("member screen words", () => {
  it("has every text in Pidgin, Yorùbá, Igbo and Hausa, with the same {placeholders}", () => {
    for (const [key, entry] of Object.entries(UI) as [string, Record<string, string>][]) {
      const vars = (entry.en.match(/\{\w+\}/g) ?? []).sort();
      for (const locale of ["pcm", "yo", "ig", "ha"]) {
        expect(entry[locale], `${key}.${locale}`).toBeTruthy();
        expect((entry[locale].match(/\{\w+\}/g) ?? []).sort(), `${key}.${locale} placeholders`).toEqual(vars);
      }
    }
  });

  it("keeps the Rehabify emergency line in every language, never 112", () => {
    for (const key of ["notice6", "callRehabify"] as const) {
      for (const locale of ["en", "pcm", "yo", "ig", "ha"]) {
        expect(t(locale, key)).toContain("0806 152 5811");
        expect(t(locale, key)).not.toContain("112");
      }
    }
  });

  it("fills placeholders and falls back to English", () => {
    expect(t("yo", "step", { n: 2, total: 4 })).toBe("Ìgbésẹ̀ 2 nínú 4");
    expect(t("xx", "start")).toBe("Start");
    expect(t(null, "continue")).toBe("Continue");
    expect(stageLabel("ha", "About your pain")).toBe("Game da ciwonku");
    expect(stageLabel("ha", "Something new")).toBe("Something new");
  });
});
