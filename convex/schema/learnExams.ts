import { defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Rehabify Learn exams, AI help and revision (Dec 2026). Functions in convex/learnExams.ts (exams,
 * certificates, revision, skills) and convex/learnExamAi.ts (transcripts, AI drafts, AI marking,
 * the lesson tutor). Rules in lib/learn/exams.ts; skills in lib/learn/skills.ts.
 *
 * Every question an AI drafts stays a draft until a course editor approves it: learners only ever
 * see approved questions.
 */
const rubricPoint = v.object({ id: v.string(), point: v.string(), marks: v.number() });

export const learnExamTables = {
  // The question bank. `lessonId` unset = the course's final-exam bank; lesson questions are also
  // drawn into the final exam.
  learnQuestions: defineTable({
    courseId: v.id("learnVideoCourses"),
    lessonId: v.optional(v.id("learnVideoLessons")),
    kind: v.union(v.literal("mcq"), v.literal("written")),
    // A short patient case read before the question (case-based questions)
    scenario: v.optional(v.string()),
    prompt: v.string(),
    options: v.array(v.string()), // multiple choice; empty for written
    answer: v.number(), // index of the right option; -1 for written
    explanation: v.optional(v.string()),
    // Written questions: the marking guide (each point earns its marks) and a model answer
    rubric: v.optional(v.array(rubricPoint)),
    modelAnswer: v.optional(v.string()),
    skill: v.string(), // lib/learn/skills.ts
    status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")),
    source: v.union(v.literal("manual"), v.literal("ai")),
    // Where in the lesson video the answer is taught (AI drafts from the transcript)
    sourceSec: v.optional(v.number()),
    createdBy: v.id("users"),
    approvedBy: v.optional(v.id("users")),
    approvedAt: v.optional(v.number()),
    // How learners do on it (admins spot unfair questions)
    seen: v.optional(v.number()),
    correct: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_course", ["courseId", "status"])
    .index("by_lesson", ["lessonId", "status"]),

  // One sitting: a lesson check, a final exam, a revision round or an exam pack.
  learnQuizAttempts: defineTable({
    userId: v.id("users"),
    kind: v.union(v.literal("lesson"), v.literal("final"), v.literal("revision"), v.literal("pack"), v.literal("mock")),
    courseId: v.optional(v.id("learnVideoCourses")),
    lessonId: v.optional(v.id("learnVideoLessons")),
    packId: v.optional(v.id("learnExamPacks")),
    items: v.array(
      v.object({
        questionId: v.id("learnQuestions"),
        order: v.array(v.number()), // the shuffled option order shown (indices into options)
        choice: v.optional(v.number()), // the stored option index chosen
        text: v.optional(v.string()), // a written answer
        maxMarks: v.number(),
        marks: v.optional(v.number()),
        correct: v.optional(v.boolean()),
        hits: v.optional(v.array(v.string())), // marking-guide points met
        feedback: v.optional(v.string()),
      })
    ),
    // open → (written answers) marking → marked
    status: v.union(v.literal("open"), v.literal("marking"), v.literal("marked")),
    passMark: v.number(),
    startedAt: v.number(),
    deadlineAt: v.optional(v.number()),
    submittedAt: v.optional(v.number()),
    markedAt: v.optional(v.number()),
    scorePct: v.optional(v.number()),
    passed: v.optional(v.boolean()),
    // An admin trying the exam: no points, stats or revision
    preview: v.optional(v.boolean()),
    // AI marking didn't work: the attempt waits in Admin › Learn › Marking for a person
    markingError: v.optional(v.string()),
    // The learner asks a person to re-mark the written answers
    appealStatus: v.optional(v.union(v.literal("open"), v.literal("upheld"), v.literal("changed"))),
    appeal: v.optional(
      v.object({
        reason: v.string(),
        at: v.number(),
        reviewerId: v.optional(v.id("users")),
        reviewedAt: v.optional(v.number()),
        note: v.optional(v.string()),
      })
    ),
    aiUsage: v.optional(v.object({ calls: v.number(), input: v.number(), output: v.number() })),
  })
    .index("by_user_kind", ["userId", "kind", "startedAt"])
    .index("by_user_course", ["userId", "courseId", "kind"])
    .index("by_user_lesson", ["userId", "lessonId"])
    .index("by_course", ["courseId", "kind", "startedAt"])
    .index("by_pack", ["packId", "startedAt"])
    .index("by_status", ["status", "submittedAt"])
    .index("by_appeal", ["appealStatus", "submittedAt"]),

  // A certificate for passing a video course's final exam. Codes share the RHL- format and the
  // /learn/verify page with the MSK Specialist Program certificates (learnRegistrations).
  learnCourseCertificates: defineTable({
    userId: v.id("users"),
    courseId: v.id("learnVideoCourses"),
    attemptId: v.id("learnQuizAttempts"),
    code: v.string(),
    name: v.string(),
    courseTitle: v.string(),
    scorePct: v.number(),
    issuedAt: v.number(),
    revokedAt: v.optional(v.number()),
  })
    .index("by_code", ["code"])
    .index("by_user", ["userId", "issuedAt"])
    .index("by_user_course", ["userId", "courseId"]),

  // Revision: a question the learner got wrong comes back on a Leitner schedule (lib/learn/exams.ts).
  learnReviewItems: defineTable({
    userId: v.id("users"),
    questionId: v.id("learnQuestions"),
    courseId: v.id("learnVideoCourses"),
    skill: v.string(),
    box: v.number(),
    dueAt: v.number(),
    lapses: v.number(),
    retired: v.boolean(), // learnt: right in the last box
    updatedAt: v.number(),
  })
    .index("by_user_due", ["userId", "retired", "dueAt"])
    .index("by_user_question", ["userId", "questionId"]),

  // The skills chart: right answers and case scores per learner per skill.
  learnSkillStats: defineTable({
    userId: v.id("users"),
    skill: v.string(),
    // Exam and revision questions
    correct: v.number(),
    total: v.number(),
    // Talking-simulation skill scores (0–100 each), summed
    simSum: v.number(),
    simCount: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_skill", ["userId", "skill"]),

  // A lesson's words, with times, for AI question drafts and the lesson tutor. Pasted or uploaded by
  // the instructor, transcribed from a YouTube lesson, or from a protected lesson's audio track.
  learnLessonTranscripts: defineTable({
    lessonId: v.id("learnVideoLessons"),
    courseId: v.id("learnVideoCourses"),
    segments: v.array(v.object({ s: v.number(), t: v.string() })), // s = seconds (-1 untimed)
    source: v.union(v.literal("manual"), v.literal("youtube"), v.literal("audio")),
    status: v.union(v.literal("ready"), v.literal("working"), v.literal("failed")),
    error: v.optional(v.string()),
    chars: v.number(),
    updatedBy: v.optional(v.id("users")),
    updatedAt: v.number(),
  }).index("by_lesson", ["lessonId"]),

  // The lesson tutor: one conversation per learner per lesson (kept 12 months).
  learnTutorChats: defineTable({
    userId: v.id("users"),
    lessonId: v.id("learnVideoLessons"),
    courseId: v.id("learnVideoCourses"),
    messages: v.array(
      v.object({
        role: v.union(v.literal("learner"), v.literal("tutor")),
        text: v.string(),
        cites: v.optional(v.array(v.number())), // seconds in the lesson video
        at: v.number(),
      })
    ),
    pendingAt: v.optional(v.number()),
    calls: v.number(),
    inputTokens: v.number(),
    outputTokens: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_lesson", ["userId", "lessonId"])
    .index("by_updated", ["updatedAt"]),

  // Exam packs for schools (Dec 2026): a set exam drawn from approved questions across courses,
  // open to a school or a group until a closing date. Results show on the school dashboard.
  learnExamPacks: defineTable({
    title: v.string(),
    description: v.optional(v.string()),
    courseIds: v.array(v.id("learnVideoCourses")),
    skills: v.optional(v.array(v.string())), // only these skills (empty = all)
    size: v.number(),
    writtenCount: v.number(),
    passMark: v.number(),
    timeLimitMin: v.number(),
    // Who may sit it
    schoolId: v.optional(v.id("learnSchools")),
    groupId: v.optional(v.id("learnGroups")),
    opensAt: v.number(),
    closesAt: v.number(),
    status: v.union(v.literal("draft"), v.literal("open"), v.literal("archived")),
    // When the school's learners were told it's open (once)
    notifiedAt: v.optional(v.number()),
    createdBy: v.id("users"),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_school", ["schoolId", "status"])
    .index("by_group", ["groupId", "status"])
    .index("by_status", ["status", "closesAt"]),
};
