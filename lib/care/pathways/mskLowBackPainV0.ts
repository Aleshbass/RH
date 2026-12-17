/**
 * SEED PATHWAY: msk-low-back-pain-v0 (draft). NOT FOR USE WITH REAL MEMBERS. NEEDS CLINICAL SIGN-OFF.
 *
 * A skeleton that proves the engine (build prompt P6). Every clinical choice here is a placeholder
 * marked TODO_CLINICIAN for the clinical lead to replace: red-flag wording and grading, the rules
 * and the one numeric threshold, the age range, the care plan dosing (copied from the draft
 * self-guided low back programme, phase 1) and every member message. validatePathway refuses to
 * publish while any TODO_CLINICIAN marker remains.
 */
import type { PathwayDefinition } from "../engine/schema";

const RED_FLAGS = ["RF_TRAUMA", "RF_CAUDA", "RF_BILATERAL_WEAKNESS", "RF_SYSTEMIC", "RF_CANCER", "RF_NIGHT_PAIN", "RF_CARDIORESP", "RF_DVT"];
const anyRedFlag = { op: "or" as const, args: RED_FLAGS.map((flag) => ({ op: "hasFlag" as const, flag })) };

export const MSK_LOW_BACK_PAIN_V0: PathwayDefinition = {
  meta: {
    id: "msk-low-back-pain-v0",
    slug: "msk-low-back-pain",
    title: "Low back pain (draft)",
    version: "0.1.0",
    defaultLocale: "en",
    minAge: 18,
    maxAge: 80,
    intendedUse: "NOT FOR USE WITH REAL MEMBERS. NEEDS CLINICAL SIGN-OFF. Adults with low back pain without red flags.",
    exclusions: ["TODO_CLINICIAN: confirm the age range and exclusions (pregnancy, recent surgery, etc.)"],
    clinicalOwner: "TODO_CLINICIAN",
    startNodeId: "intro",
  },
  nodes: [
    {
      id: "intro",
      stage: "screening",
      kind: "info",
      prompt: "Hello, I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over.",
      script:
        "Hello, I'm Joy, Rehabify's AI guide. I'm not a physiotherapist or a doctor. If you need a person, a licensed Rehabify physiotherapist will take over. This check takes about ten minutes.",
      options: [],
      required: true,
    },
    {
      id: "red_flags",
      stage: "screening",
      kind: "multi_select",
      prompt: "Do any of these apply to you right now? Tick all that apply.",
      script: "First, a few safety questions. Please tick anything on the screen that applies to you right now. If none of them do, tick None of these.",
      transcript: "TODO_CLINICIAN: confirm each red flag's wording, and whether each one is urgent or a same-day clinician review.",
      required: true,
      options: [
        { id: "rf_trauma", label: "A bad fall, crash or injury in the last few weeks", value: "rf_trauma", tags: ["urgent"], setsFlags: ["RF_TRAUMA"] },
        { id: "rf_cauda", label: "New problems controlling your bladder or bowels, or numbness around your groin or bottom", value: "rf_cauda", tags: ["urgent"], setsFlags: ["RF_CAUDA"] },
        { id: "rf_weakness", label: "Weakness in both legs that is getting worse", value: "rf_weakness", tags: ["urgent"], setsFlags: ["RF_BILATERAL_WEAKNESS"] },
        { id: "rf_fever", label: "Fever, or feeling generally unwell", value: "rf_fever", tags: ["urgent"], setsFlags: ["RF_SYSTEMIC"] },
        { id: "rf_cancer", label: "Weight loss you can't explain, or a history of cancer", value: "rf_cancer", tags: ["urgent"], setsFlags: ["RF_CANCER"] },
        { id: "rf_night", label: "Constant, severe pain at night that doesn't ease", value: "rf_night", tags: ["urgent"], setsFlags: ["RF_NIGHT_PAIN"] },
        { id: "rf_chest", label: "Chest pain or trouble breathing", value: "rf_chest", tags: ["urgent"], setsFlags: ["RF_CARDIORESP"] },
        { id: "rf_calf", label: "A swollen, painful calf", value: "rf_calf", tags: ["urgent"], setsFlags: ["RF_DVT"] },
        { id: "none", label: "None of these", value: "none", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "pain_region",
      stage: "assessment",
      kind: "body_region",
      prompt: "Where is your pain?",
      script: "Thank you. Now, where is your pain? Choose the picture or words that fit best.",
      required: true,
      options: [
        { id: "back_only", label: "Lower back only", value: "back_only", tags: [], setsFlags: [] },
        { id: "back_buttock", label: "Lower back and buttock or thigh", value: "back_buttock", tags: [], setsFlags: [] },
        { id: "below_knee", label: "Down the leg, below the knee", value: "below_knee", tags: [], setsFlags: [] },
        { id: "elsewhere", label: "Somewhere else", value: "elsewhere", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "duration",
      stage: "assessment",
      kind: "single_select",
      prompt: "How long have you had this pain?",
      script: "How long have you had this pain?",
      required: true,
      options: [
        { id: "lt6w", label: "Less than 6 weeks", value: "lt6w", tags: [], setsFlags: [] },
        { id: "w6_12", label: "6 to 12 weeks", value: "w6_12", tags: [], setsFlags: [] },
        { id: "gt12w", label: "More than 12 weeks", value: "gt12w", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "severity",
      stage: "assessment",
      kind: "scale",
      prompt: "On a scale of 0 to 10, how bad is your pain today? 0 is no pain, 10 is the worst you can imagine.",
      script: "On a scale of zero to ten, where zero is no pain and ten is the worst pain you can imagine, how bad is your pain today?",
      required: true,
      min: 0,
      max: 10,
      options: [],
    },
    {
      id: "function",
      stage: "assessment",
      kind: "single_select",
      prompt: "How is the pain affecting your daily life?",
      script: "How is the pain affecting your daily life, like work, chores or sleep?",
      required: true,
      options: [
        { id: "fn_ok", label: "I can do my usual activities", value: "fn_ok", tags: [], setsFlags: [] },
        { id: "fn_some", label: "I can do most things, with some difficulty", value: "fn_some", tags: [], setsFlags: [] },
        { id: "fn_unable", label: "I can't do most of my usual activities", value: "fn_unable", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "leg_symptoms",
      stage: "assessment",
      kind: "multi_select",
      prompt: "Do you have any of these in a leg? Tick all that apply.",
      script: "Do you have any of these in one of your legs? Tick all that apply, or None of these.",
      required: true,
      options: [
        { id: "leg_pins", label: "Pins and needles", value: "leg_pins", tags: ["neuro"], setsFlags: [] },
        { id: "leg_numb", label: "Numbness", value: "leg_numb", tags: ["neuro"], setsFlags: [] },
        { id: "leg_weak", label: "Weakness in one leg", value: "leg_weak", tags: ["neuro"], setsFlags: [] },
        { id: "none", label: "None of these", value: "none", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "movement_bend",
      stage: "movement",
      kind: "movement_check",
      prompt: "Stand up and bend forward gently, only as far as is comfortable. How did it go?",
      script: "Next, a simple movement. Stand up and bend forward gently, only as far as is comfortable. If anything hurts sharply, stop. How did it go?",
      required: true,
      options: [
        { id: "mv_easy", label: "I did it comfortably", value: "mv_easy", tags: [], setsFlags: [] },
        { id: "mv_pain", label: "I did it, but it hurt", value: "mv_pain", tags: [], setsFlags: [] },
        { id: "mv_cannot", label: "I couldn't do it", value: "mv_cannot", tags: [], setsFlags: [] },
      ],
    },
    {
      id: "followup_pain",
      stage: "followup",
      kind: "scale",
      prompt: "How bad is your pain today, from 0 to 10?",
      script: "Hello again. This is your check-in. On a scale of zero to ten, how bad is your pain today?",
      required: true,
      min: 0,
      max: 10,
      options: [],
    },
    {
      id: "followup_flags",
      stage: "followup",
      kind: "multi_select",
      prompt: "Since we last spoke, have any of these started?",
      script: "Since we last spoke, has anything on the screen started? Tick all that apply, or None of these.",
      required: true,
      options: [
        { id: "fu_cauda", label: "Problems controlling your bladder or bowels, or numbness around your groin", value: "fu_cauda", tags: ["urgent"], setsFlags: ["FU_RED_FLAG"] },
        { id: "fu_weakness", label: "New or worse weakness in your legs", value: "fu_weakness", tags: ["urgent"], setsFlags: ["FU_RED_FLAG"] },
        { id: "none", label: "None of these", value: "none", tags: [], setsFlags: [] },
      ],
    },
  ],
  transitions: [
    { from: "intro", rules: [], default: "red_flags" },
    { from: "red_flags", rules: [], default: "decision:screening" },
    { from: "pain_region", rules: [], default: "duration" },
    { from: "duration", rules: [], default: "severity" },
    { from: "severity", rules: [], default: "function" },
    { from: "function", rules: [], default: "leg_symptoms" },
    { from: "leg_symptoms", rules: [], default: "movement_bend" },
    { from: "movement_bend", rules: [], default: "decision:final" },
    { from: "followup_pain", rules: [], default: "followup_flags" },
    { from: "followup_flags", rules: [], default: "decision:final" },
  ],
  decisionPoints: [
    {
      id: "screening",
      after: "screening",
      final: false,
      continueTo: "pain_region",
      requires: [],
      rules: [
        {
          id: "screen_red_flag",
          priority: 1,
          when: anyRedFlag,
          outcome: { level: "URGENT_MEDICAL", reasonCodes: ["RED_FLAG"], memberMessageId: "urgent_red_flag" },
          note: "TODO_CLINICIAN: confirm",
        },
      ],
    },
    {
      id: "final",
      after: "assessment",
      final: true,
      requires: ["pain_region", "duration", "severity", "function", "leg_symptoms", "movement_bend"],
      rules: [
        { id: "final_red_flag", priority: 1, when: anyRedFlag, outcome: { level: "URGENT_MEDICAL", reasonCodes: ["RED_FLAG"], memberMessageId: "urgent_red_flag" } },
        {
          id: "clin_below_knee",
          priority: 10,
          when: { op: "eq", left: { answer: "pain_region" }, right: { const: "below_knee" } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["LEG_PAIN_BELOW_KNEE"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: confirm",
        },
        {
          id: "clin_elsewhere",
          priority: 11,
          when: { op: "eq", left: { answer: "pain_region" }, right: { const: "elsewhere" } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["OUTSIDE_PATHWAY"], memberMessageId: "clinician_review" },
        },
        {
          id: "clin_neuro",
          priority: 12,
          when: { op: "gte", left: { count: "neuro" }, right: { const: 1 } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["NEURO_SYMPTOMS"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: confirm",
        },
        {
          id: "clin_function",
          priority: 13,
          when: { op: "eq", left: { answer: "function" }, right: { const: "fn_unable" } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["FUNCTION_LIMITED"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: confirm",
        },
        {
          id: "clin_movement",
          priority: 14,
          when: { op: "eq", left: { answer: "movement_bend" }, right: { const: "mv_cannot" } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["MOVEMENT_LIMITED"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: confirm",
        },
        {
          id: "clin_duration",
          priority: 15,
          when: { op: "eq", left: { answer: "duration" }, right: { const: "gt12w" } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["PERSISTENT_PAIN"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: confirm",
        },
        {
          id: "clin_severity",
          priority: 16,
          when: { op: "gte", left: { answer: "severity" }, right: { const: 8 } },
          outcome: { level: "CLINICIAN", mode: "video", reasonCodes: ["HIGH_PAIN"], memberMessageId: "clinician_review" },
          note: "TODO_CLINICIAN: the threshold 8 is a placeholder; set the real one",
        },
        {
          id: "auto_general",
          priority: 50,
          when: {
            op: "and",
            args: [
              { op: "in", left: { answer: "pain_region" }, values: ["back_only", "back_buttock"] },
              { op: "in", left: { answer: "duration" }, values: ["lt6w", "w6_12"] },
              { op: "in", left: { answer: "function" }, values: ["fn_ok", "fn_some"] },
              { op: "in", left: { answer: "movement_bend" }, values: ["mv_easy", "mv_pain"] },
              { op: "eq", left: { count: "neuro" }, right: { const: 0 } },
            ],
          },
          outcome: { level: "AUTONOMOUS", reasonCodes: ["SELF_MANAGEABLE"], memberMessageId: "autonomous_plan" },
          note: "TODO_CLINICIAN: confirm",
        },
      ],
    },
  ],
  carePlanTemplates: [
    {
      id: "lbp_calm_move_v0",
      when: { op: "true" },
      exercises: [
        { exerciseId: "knee-rolling", sets: 1, reps: 10, frequencyPerDay: 2 },
        { exerciseId: "pelvic-rocking", sets: 1, reps: 10, frequencyPerDay: 2 },
        { exerciseId: "cat-camel", sets: 1, reps: 10, frequencyPerDay: 2 },
        { exerciseId: "childs-pose", sets: 1, reps: 3, holdSec: 20, frequencyPerDay: 1 },
        { exerciseId: "glute-bridge", sets: 2, reps: 8, frequencyPerDay: 1 },
      ],
      weeks: 2,
      reviewDay: 14,
      followUps: [
        { day: 2, nodeId: "followup_pain" },
        { day: 7, nodeId: "followup_pain" },
        { day: 14, nodeId: "followup_pain" },
      ],
      note: "TODO_CLINICIAN: dosing copied from the draft self-guided low back programme (phase 1); confirm",
    },
  ],
  followUpRules: [
    {
      id: "fu_new_red_flag",
      kind: "new_red_flag",
      when: { op: "hasFlag", flag: "FU_RED_FLAG" },
      outcome: { level: "URGENT_MEDICAL", reasonCodes: ["NEW_RED_FLAG"] },
    },
    {
      id: "fu_worse",
      kind: "deterioration",
      when: { op: "gt", left: { answer: "followup_pain" }, right: { answer: "severity" } },
      outcome: { level: "CLINICIAN", reasonCodes: ["PAIN_WORSE"] },
      note: "TODO_CLINICIAN: set the margin (any increase is a placeholder)",
    },
  ],
  messages: {
    urgent_red_flag:
      "Some of your answers mean you need medical help now. Call Rehabify on 0806 152 5811, or go to the nearest hospital emergency department. A Rehabify clinician has been told.",
    clinician_review: "Thank you. A Rehabify physiotherapist should look at this with you. They'll contact you soon, usually within one working day.",
    autonomous_plan: "Thank you. Your answers show you can start a guided exercise plan today. Joy will check in with you on how it's going.",
    _review: "TODO_CLINICIAN: approve every message above",
  },
};
