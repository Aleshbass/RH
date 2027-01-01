import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Learn study tools (Dec 2026): flashcards, the exam-date plan, audio recaps and the 3D
 * anatomy games. Functions in convex/learnStudy.ts; rules in lib/learn/study.ts.
 *
 * Cards and recaps an AI drafts stay drafts until a course editor approves them.
 */
const partStatus = v.union(v.literal("making"), v.literal("ready"), v.literal("failed"));

export const learnStudyTables = {
  learnCards: defineTable({
    courseId: v.id("learnVideoCourses"),
    lessonId: v.id("learnVideoLessons"),
    // A one or two sentence patient before the question (case cards)
    scenario: v.optional(v.string()),
    front: v.string(),
    back: v.string(),
    skill: v.string(), // lib/learn/skills.ts
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")),
    source: v.union(v.literal("manual"), v.literal("ai")),
    // Where in the lesson video it's taught
    sourceSec: v.optional(v.number()),
    createdBy: v.id("users"),
    approvedBy: v.optional(v.id("users")),
    approvedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_course", ["courseId", "status"])
    .index("by_lesson", ["lessonId", "status"]),

  learnCardProgress: defineTable({
    userId: v.id("users"),
    cardId: v.id("learnCards"),
    courseId: v.id("learnVideoCourses"),
    box: v.number(),
    dueAt: v.number(),
    lapses: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_card", ["userId", "cardId"])
    .index("by_user_course", ["userId", "courseId"])
    .index("by_card", ["cardId"]),

  // "My exam is on…": one active plan per learner
  learnStudyPlans: defineTable({
    userId: v.id("users"),
    title: v.string(),
    courseIds: v.array(v.id("learnVideoCourses")),
    examDate: v.string(), // YYYY-MM-DD
    startDay: v.string(),
    minutesPerDay: v.number(),
    status: v.union(v.literal("active"), v.literal("ended")),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user_status", ["userId", "status"]),

  // What a learner did on a day (Lagos time), counted as they study
  learnStudyDays: defineTable({
    userId: v.id("users"),
    day: v.string(),
    newCards: v.number(),
    reviews: v.number(),
  }).index("by_user_day", ["userId", "day"]),

  // A lesson's audio recap: a two-voice script, approved by an editor, then spoken
  learnRecaps: defineTable({
    lessonId: v.id("learnVideoLessons"),
    courseId: v.id("learnVideoCourses"),
    turns: v.array(v.object({ who: v.union(v.literal("a"), v.literal("b")), text: v.string() })),
    // draft (script only) → making (being spoken) → ready (audio to check) → live
    status: v.union(v.literal("draft"), v.literal("making"), v.literal("ready"), v.literal("live"), v.literal("failed")),
    storageId: v.optional(v.id("_storage")),
    starts: v.optional(v.array(v.number())), // seconds each turn starts
    durationSec: v.optional(v.number()),
    error: v.optional(v.string()),
    approvedBy: v.optional(v.id("users")),
    updatedBy: v.id("users"),
    updatedAt: v.number(),
  }).index("by_lesson", ["lessonId"]),

  // A live call with Gama about a study set: its minutes and when to hang up, never what was said (learnTalk.ts)
  learnTalks: defineTable({
    userId: v.id("users"),
    setId: v.id("learnStudySets"),
    minutes: v.number(), // paid for
    status: v.union(v.literal("opening"), v.literal("live"), v.literal("ended")),
    callId: v.optional(v.string()), // OpenAI's id, to hang up with
    startedAt: v.number(),
    endsAt: v.optional(v.number()),
    seenAt: v.number(), // the page's last check-in
    endedAt: v.optional(v.number()),
  }).index("by_user", ["userId"]),

  // A learner's own study set, made from their notes. Private; nobody has checked it (learnSets.ts)
  learnStudySets: defineTable({
    userId: v.id("users"),
    title: v.string(),
    renamed: v.optional(v.boolean()),
    from: v.union(v.literal("paste"), v.literal("file"), v.literal("voice")),
    cards: v.object({
      status: partStatus,
      at: v.number(), // when this part's job started
      items: v.array(v.object({ id: v.string(), front: v.string(), back: v.string(), box: v.optional(v.number()), dueAt: v.optional(v.number()) })),
    }),
    quiz: v.object({
      status: partStatus,
      at: v.number(),
      best: v.optional(v.number()),
      items: v.array(v.object({ id: v.string(), prompt: v.string(), options: v.array(v.string()), answer: v.number(), why: v.string() })),
    }),
    notes: v.object({
      status: partStatus,
      at: v.number(),
      summary: v.optional(v.string()),
      sections: v.optional(v.array(v.object({ heading: v.string(), points: v.array(v.string()) }))),
      // Things in their notes that look wrong or incomplete
      check: v.optional(v.array(v.string())),
      ask: v.optional(v.array(v.string())),
    }),
    // Made when the learner first opens them: a lesson in steps, fill in the blanks, a written test
    lesson: v.optional(
      v.object({
        status: partStatus,
        at: v.number(),
        reached: v.optional(v.number()), // steps finished
        steps: v.array(v.object({ id: v.string(), heading: v.string(), say: v.string(), key: v.string(), prompt: v.string(), options: v.array(v.string()), answer: v.number(), why: v.string() })),
      })
    ),
    gaps: v.optional(
      v.object({
        status: partStatus,
        at: v.number(),
        best: v.optional(v.number()),
        // text has one ___ where the answer goes
        items: v.array(v.object({ id: v.string(), text: v.string(), answer: v.string(), also: v.array(v.string()) })),
      })
    ),
    written: v.optional(
      v.object({
        status: partStatus,
        at: v.number(),
        best: v.optional(v.number()),
        // One mark a point. The learner's answers aren't kept
        items: v.array(v.object({ id: v.string(), prompt: v.string(), points: v.array(v.string()) })),
      })
    ),
    recap: v.optional(
      v.object({
        status: partStatus,
        at: v.number(),
        turns: v.optional(v.array(v.object({ who: v.union(v.literal("a"), v.literal("b")), text: v.string() }))),
        storageId: v.optional(v.id("_storage")),
        starts: v.optional(v.array(v.number())),
        durationSec: v.optional(v.number()),
      })
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  // The text a set was made from (apart from the set, so lists stay light)
  learnSetSources: defineTable({ setId: v.id("learnStudySets"), text: v.string() }).index("by_set", ["setId"]),

  // Card sides already spoken (learnVoice.ts). setId: from a learner's own set, deleted with it
  learnSpokenLines: defineTable({ text: v.string(), setId: v.optional(v.id("learnStudySets")), storageId: v.id("_storage") }).index("by_set_text", ["setId", "text"]),

  // 3D anatomy: how well a learner knows each structure (ids in lib/learn/anatomy)
  learnAnatomyProgress: defineTable({
    userId: v.id("users"),
    structureId: v.string(),
    box: v.number(),
    dueAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_structure", ["userId", "structureId"]),
};
