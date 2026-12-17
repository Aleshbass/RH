/**
 * Rehabify Care pathway definition format (build prompt P6). A pathway is data: nodes (questions),
 * transitions between them, decision points with rules, care plan templates, follow-up rules and
 * clinician-approved member messages. Validated with zod; the engine (engine.ts) runs it.
 * How a physio authors one: docs/rehabify-care/06-engine.md.
 */
import { z } from "zod";

export const LEVELS = ["URGENT_MEDICAL", "CLINICIAN", "AUTONOMOUS"] as const;
export type Level = (typeof LEVELS)[number];
/** Most severe first: the engine always picks the most severe matching rule. */
export const SEVERITY: Record<Level, number> = { URGENT_MEDICAL: 3, CLINICIAN: 2, AUTONOMOUS: 1 };

export const MODES = ["video", "in_person", "home", "urgent_medical"] as const;
export type Mode = (typeof MODES)[number];

// ── Expressions: a JSON tree, evaluated by a small safe evaluator (never eval) ─────────────────

export type Literal = string | number | boolean;
export type ValueRef = { answer: string } | { count: string } | { const: Literal } | { age: true };
export type Expr =
  | { op: "true" }
  | { op: "false" }
  | { op: "and" | "or"; args: Expr[] }
  | { op: "not"; arg: Expr }
  | { op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte"; left: ValueRef; right: ValueRef }
  | { op: "in"; left: ValueRef; values: Literal[] }
  | { op: "hasFlag"; flag: string }
  | { op: "isMissing"; node: string };

const literal = z.union([z.string(), z.number(), z.boolean()]);
const valueRef: z.ZodType<ValueRef> = z.union([
  z.object({ answer: z.string() }).strict(),
  z.object({ count: z.string() }).strict(),
  z.object({ const: literal }).strict(),
  z.object({ age: z.literal(true) }).strict(),
]);
export const exprSchema: z.ZodType<Expr> = z.lazy(() =>
  z.union([
    z.object({ op: z.literal("true") }).strict(),
    z.object({ op: z.literal("false") }).strict(),
    z.object({ op: z.enum(["and", "or"]), args: z.array(exprSchema).min(1) }).strict(),
    z.object({ op: z.literal("not"), arg: exprSchema }).strict(),
    z.object({ op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte"]), left: valueRef, right: valueRef }).strict(),
    z.object({ op: z.literal("in"), left: valueRef, values: z.array(literal).min(1) }).strict(),
    z.object({ op: z.literal("hasFlag"), flag: z.string().min(1) }).strict(),
    z.object({ op: z.literal("isMissing"), node: z.string().min(1) }).strict(),
  ])
);

// ── Definition ──────────────────────────────────────────────────────────────────────────────────

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, "Use lower-case letters, digits and _ (start with a letter).");

export const optionSchema = z
  .object({
    id,
    label: z.string().min(1),
    value: literal,
    /** "urgent" ends the check in URGENT_MEDICAL straight away (built into the engine) */
    tags: z.array(z.string()).default([]),
    setsFlags: z.array(z.string()).default([]),
  })
  .strict();

export const NODE_KINDS = ["single_select", "multi_select", "yes_no", "scale", "number", "body_region", "movement_check", "info", "consent"] as const;

export const nodeSchema = z
  .object({
    id,
    stage: z.enum(["screening", "assessment", "movement", "result", "followup"]),
    kind: z.enum(NODE_KINDS),
    /** On-screen text (always shown, so a muted viewer loses nothing) */
    prompt: z.string().min(1),
    /** What Joy says in the clip: 40 words or fewer */
    script: z.string().optional(),
    options: z.array(optionSchema).default([]),
    required: z.boolean().default(true),
    /** For scale and number */
    min: z.number().optional(),
    max: z.number().optional(),
    /** Show the question before the clip ends (seconds) */
    showQuestionAtSec: z.number().optional(),
    transcript: z.string().optional(),
  })
  .strict();

/** `to` is a node id, or "decision:<decision point id>". */
export const transitionSchema = z
  .object({
    from: id,
    rules: z.array(z.object({ when: exprSchema, to: z.string() }).strict()).default([]),
    default: z.string(),
    /** Allows this transition inside a cycle, at most this many times */
    maxIterations: z.number().int().positive().optional(),
  })
  .strict();

export const decisionRuleSchema = z
  .object({
    id: z.string().min(1),
    /** Lower runs first among rules of the same level */
    priority: z.number().int(),
    when: exprSchema,
    outcome: z
      .object({
        level: z.enum(LEVELS),
        mode: z.enum(MODES).optional(),
        reasonCodes: z.array(z.string()).min(1),
        memberMessageId: z.string().min(1),
      })
      .strict(),
    note: z.string().optional(),
  })
  .strict();

/**
 * A gate (final: false) can only stop the check (URGENT_MEDICAL or CLINICIAN); when nothing matches
 * the member carries on to `continueTo`. The final point decides; when nothing matches there, the
 * engine chooses CLINICIAN (fail safe).
 */
export const decisionPointSchema = z
  .object({
    id,
    after: z.enum(["screening", "assessment"]),
    final: z.boolean(),
    continueTo: z.string().optional(),
    /** Answers that must exist before deciding; missing ones send the member to a clinician */
    requires: z.array(z.string()).default([]),
    rules: z.array(decisionRuleSchema).min(1),
  })
  .strict();

export const carePlanTemplateSchema = z
  .object({
    id,
    when: exprSchema,
    exercises: z
      .array(
        z
          .object({
            exerciseId: z.string().min(1), // exercise library slug
            sets: z.number().int().positive(),
            reps: z.number().int().positive().optional(),
            tempo: z.string().optional(),
            holdSec: z.number().positive().optional(),
            frequencyPerDay: z.number().positive(),
          })
          .strict()
      )
      .min(1),
    weeks: z.number().int().positive(),
    reviewDay: z.number().int().positive(),
    followUps: z.array(z.object({ day: z.number().int().positive(), nodeId: z.string() }).strict()).default([]),
    note: z.string().optional(),
  })
  .strict();

export const followUpRuleSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["deterioration", "no_improvement", "missed_check_ins", "new_red_flag"]),
    when: exprSchema,
    outcome: z.object({ level: z.enum(["URGENT_MEDICAL", "CLINICIAN"]), reasonCodes: z.array(z.string()).min(1) }).strict(),
    note: z.string().optional(),
  })
  .strict();

export const pathwayDefinitionSchema = z
  .object({
    meta: z
      .object({
        id: z.string().min(1),
        slug: z.string().regex(/^[a-z0-9-]+$/),
        title: z.string().min(1),
        version: z.string().regex(/^\d+\.\d+\.\d+$/, "Use a version like 1.0.0."),
        defaultLocale: z.string().default("en"),
        minAge: z.number().int().nonnegative(),
        maxAge: z.number().int().positive(),
        intendedUse: z.string().min(1),
        exclusions: z.array(z.string()).default([]),
        clinicalOwner: z.string().min(1),
        startNodeId: z.string().min(1),
      })
      .strict(),
    nodes: z.array(nodeSchema).min(1),
    transitions: z.array(transitionSchema),
    decisionPoints: z.array(decisionPointSchema).min(1),
    carePlanTemplates: z.array(carePlanTemplateSchema).default([]),
    followUpRules: z.array(followUpRuleSchema).default([]),
    /** Member-facing outcome and urgent texts, approved by a clinician */
    messages: z.record(z.string(), z.string()),
  })
  .strict();

export type PathwayOption = z.infer<typeof optionSchema>;
export type PathwayNode = z.infer<typeof nodeSchema>;
export type PathwayTransition = z.infer<typeof transitionSchema>;
export type DecisionRule = z.infer<typeof decisionRuleSchema>;
export type DecisionPoint = z.infer<typeof decisionPointSchema>;
export type CarePlanTemplate = z.infer<typeof carePlanTemplateSchema>;
export type PathwayDefinition = z.infer<typeof pathwayDefinitionSchema>;
