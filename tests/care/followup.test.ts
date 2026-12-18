/** Follow-up rules (P10): evaluated by the engine, deterministic, failing safe to a clinician. */
import { describe, expect, it } from "vitest";
import { evaluateFollowUp, pathwayDefinitionSchema, replay, type EngineState } from "../../lib/care/engine";
import { MSK_LOW_BACK_PAIN_V0 } from "../../lib/care/pathways/mskLowBackPainV0";

const def = pathwayDefinitionSchema.parse(MSK_LOW_BACK_PAIN_V0);
const at = "2026-12-17T10:00:00.000Z";
const baseline: EngineState = replay(
  def,
  [
    { type: "started", at, age: 40, safeMode: false },
    { type: "answer", at, nodeId: "intro", answer: true },
    { type: "answer", at, nodeId: "red_flags", answer: ["none"] },
    { type: "answer", at, nodeId: "pain_region", answer: "back_only" },
    { type: "answer", at, nodeId: "duration", answer: "lt6w" },
    { type: "answer", at, nodeId: "severity", answer: 5 },
  ],
  "c"
);

describe("evaluateFollowUp", () => {
  it("is ok when pain is the same or better and nothing new started", () => {
    expect(evaluateFollowUp(def, baseline, { followup_pain: 5, followup_flags: ["none"] }).level).toBe("ok");
    expect(evaluateFollowUp(def, baseline, { followup_pain: 2, followup_flags: ["none"] }).level).toBe("ok");
  });

  it("sends worse pain to a clinician, by the pathway's rule", () => {
    expect(evaluateFollowUp(def, baseline, { followup_pain: 6, followup_flags: ["none"] })).toEqual({ level: "CLINICIAN", reasonCodes: ["PAIN_WORSE"], ruleIds: ["fu_worse"] });
  });

  it("makes any red-flag answer urgent, whatever the pain", () => {
    const r = evaluateFollowUp(def, baseline, { followup_pain: 1, followup_flags: ["fu_weakness"] });
    expect(r.level).toBe("URGENT_MEDICAL");
    expect(r.reasonCodes).toContain("NEW_RED_FLAG");
    expect(r.reasonCodes).toContain("RED_FLAG:fu_weakness");
  });

  it("fails safe to a clinician on an invalid answer", () => {
    expect(evaluateFollowUp(def, baseline, { followup_pain: 14 }).level).toBe("CLINICIAN");
    expect(evaluateFollowUp(def, baseline, { severity: 2 }).level).toBe("CLINICIAN");
    expect(evaluateFollowUp(def, baseline, { followup_flags: ["made_up"] }).level).toBe("CLINICIAN");
  });

  it("gives the same result every time", () => {
    const answers = { followup_pain: 7, followup_flags: ["none"] };
    expect(evaluateFollowUp(def, baseline, answers)).toEqual(evaluateFollowUp(def, baseline, answers));
  });
});
