/**
 * Rehabify Learn exams (Dec 2026): lesson checks, course final exams, course certificates,
 * revision and the skills chart. Rules in lib/learn/exams.ts; tables in schema/learnExams.ts.
 * The AI parts (question drafts, marking written answers, the lesson tutor, transcripts) are in
 * learnExamAi.ts.
 *
 * - Learners only ever see approved questions. The right answers never leave the server until the
 *   attempt is marked (and, for a final exam, only once it's passed or the tries are used up).
 * - Option order is shuffled per attempt; the browser sends the shown position and the server
 *   maps it back.
 * - Written case answers go to the AI marker (against the physio's marking guide). If that fails,
 *   or the learner appeals, a person marks them in Admin › Learn › Marking.
 */
import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getViewer } from "./helpers/partnerAccess";
import { isPlatformAdminUser } from "./helpers/learnAccess";
import { awardLearnPoints } from "./helpers/learnPoints";
import { insertNotification } from "./helpers/pushNotify";
import { courseEditor, courseLessons, newCertificateCode, videoLearnerFor, videoProgressRow } from "./learn";
import {
  DEADLINE_GRACE_MS,
  LESSON_CHECK_PASS,
  RETRY_AFTER_MS,
  drawQuestions,
  examSettings,
  nextReview,
  optionOrder,
  questionMax,
  rubricMarks,
  rubricMax,
  scorePct,
  seedFrom,
  seededRandom,
  type ExamSettings,
} from "../lib/learn/exams";
import { LEARN_SKILLS, isLearnSkill } from "../lib/learn/skills";
import { lagosDay } from "../lib/learn/points";

type Ctx = QueryCtx | MutationCtx;
type Attempt = Doc<"learnQuizAttempts">;
type Item = Attempt["items"][number];
type Question = Doc<"learnQuestions">;

const LEARN_URL = (process.env.LEARN_PUBLIC_URL ?? "https://learn.physioaroundme.com").replace(/\/+$/, "");
const APPEAL_DAYS = 14;
const REVISION_ROUND = 10;
const MAX_WRITTEN_CHARS = 3000;

const clean = (value: string | undefined | null, max: number) =>
  (value ?? "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);

async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const user = (await getViewer(ctx))?.user;
  if (!user || user.deletedAt) throw new ConvexError("Please sign in to continue.");
  return user;
}

/** The learner taking a course's exams (must be able to watch the course). */
async function courseLearner(ctx: Ctx, courseId: Id<"learnVideoCourses">) {
  const course = await ctx.db.get(courseId);
  const learner = await videoLearnerFor(ctx, course);
  if (!course || !learner) throw new ConvexError("You don't have this course yet.");
  if (!learner.userId) throw new ConvexError("Please sign in again to take this exam.");
  if (course.status !== "published" && !learner.isAdmin) throw new ConvexError("This course isn't available.");
  return { course, learner, userId: learner.userId };
}

async function approvedForCourse(ctx: Ctx, courseId: Id<"learnVideoCourses">) {
  return await ctx.db
    .query("learnQuestions")
    .withIndex("by_course", (q) => q.eq("courseId", courseId).eq("status", "approved"))
    .take(1500);
}

async function approvedForLesson(ctx: Ctx, lessonId: Id<"learnVideoLessons">) {
  return await ctx.db
    .query("learnQuestions")
    .withIndex("by_lesson", (q) => q.eq("lessonId", lessonId).eq("status", "approved"))
    .take(300);
}

async function userCourseAttempts(ctx: Ctx, userId: Id<"users">, courseId: Id<"learnVideoCourses">) {
  return await ctx.db
    .query("learnQuizAttempts")
    .withIndex("by_user_course", (q) => q.eq("userId", userId).eq("courseId", courseId))
    .take(500);
}

/** Questions this learner has already been asked (a new draw prefers fresh ones). */
function seenIn(attempts: Attempt[]): Set<string> {
  const seen = new Set<string>();
  for (const a of attempts) for (const i of a.items) seen.add(i.questionId);
  return seen;
}

const poolEntry = (q: Question) => ({ id: q._id as string, skill: q.skill, group: (q.lessonId as string | undefined) ?? "final" });

function newItems(questions: Map<string, Question>, ids: string[], random: () => number): Item[] {
  return ids.map((id) => {
    const q = questions.get(id)!;
    return {
      questionId: q._id,
      order: q.kind === "mcq" ? optionOrder(q.options.length, random) : [],
      maxMarks: questionMax(q),
    };
  });
}

function finalTries(attempts: Attempt[]) {
  return attempts.filter((a) => a.kind === "final" && !a.preview).sort((a, b) => a.startedAt - b.startedAt);
}

/** Whether a timed attempt still takes answers. */
const stillOpen = (a: Attempt, now: number) => a.status === "open" && (!a.deadlineAt || now <= a.deadlineAt + DEADLINE_GRACE_MS);

// ─────────────────────────────────────────────────────────────────────────────
// What the learner sees on a course: lesson checks, the final exam, the certificate
// ─────────────────────────────────────────────────────────────────────────────

export const courseExamState = query({
  args: { courseId: v.id("learnVideoCourses") },
  handler: async (ctx, args) => {
    const course = await ctx.db.get(args.courseId);
    const learner = await videoLearnerFor(ctx, course);
    if (!course || !learner) return null;
    const settings = examSettings(course.exam);
    const lessons = await courseLessons(ctx, course._id);
    const progress = await videoProgressRow(ctx, learner.email, course._id);
    const done = new Set<string>(progress?.completedLessonIds ?? []);
    const approved = await approvedForCourse(ctx, course._id);
    const attempts = learner.userId ? await userCourseAttempts(ctx, learner.userId, course._id) : [];
    const now = Date.now();

    const mcqByLesson = new Map<string, number>();
    for (const q of approved) if (q.lessonId && q.kind === "mcq") mcqByLesson.set(q.lessonId, (mcqByLesson.get(q.lessonId) ?? 0) + 1);
    const lessonChecks = lessons.map((l) => {
      const mine = attempts.filter((a) => a.kind === "lesson" && a.lessonId === l._id && a.status === "marked");
      return {
        lessonId: l._id,
        questions: settings.lessonChecks ? Math.min(settings.lessonCheckSize, mcqByLesson.get(l._id) ?? 0) : 0,
        passed: mine.some((a) => a.passed),
        bestPct: mine.reduce<number | null>((b, a) => (a.scorePct !== undefined && (b === null || a.scorePct > b) ? a.scorePct : b), null),
      };
    });

    const mcqPool = approved.filter((q) => q.kind === "mcq").length;
    const writtenPool = approved.filter((q) => q.kind === "written").length;
    const tries = finalTries(attempts);
    const open = [...tries].reverse().find((a) => stillOpen(a, now)) ?? null;
    const marking = tries.find((a) => a.status === "marking") ?? null;
    const marked = tries.filter((a) => a.status === "marked");
    const passedTry = marked.filter((a) => a.passed).sort((a, b) => (b.scorePct ?? 0) - (a.scorePct ?? 0))[0] ?? null;
    const lastFail = [...marked].reverse().find((a) => !a.passed) ?? null;
    const used = tries.length;
    const nextTryAt = !passedTry && lastFail && used < settings.maxAttempts ? (lastFail.submittedAt ?? lastFail.startedAt) + RETRY_AFTER_MS : null;
    const allDone = lessons.length > 0 && lessons.every((l) => done.has(l._id));
    const certificate = learner.userId
      ? await ctx.db
          .query("learnCourseCertificates")
          .withIndex("by_user_course", (q) => q.eq("userId", learner.userId!).eq("courseId", course._id))
          .first()
      : null;

    return {
      settings: {
        lessonChecks: settings.lessonChecks,
        passMark: settings.passMark,
        timeLimitMin: settings.timeLimitMin,
        maxAttempts: settings.maxAttempts,
        certificate: settings.certificate,
      },
      lessonChecks,
      final: settings.finalEnabled
        ? {
            ready: mcqPool >= Math.min(5, settings.finalSize),
            questions: Math.min(settings.finalSize, mcqPool) + Math.min(settings.writtenCount, writtenPool),
            written: Math.min(settings.writtenCount, writtenPool),
            unlocked: allDone || learner.isAdmin,
            lessonsLeft: lessons.filter((l) => !done.has(l._id)).length,
            attemptsUsed: used,
            attemptsLeft: Math.max(0, settings.maxAttempts - used),
            nextTryAt: nextTryAt && nextTryAt > now ? nextTryAt : null,
            openAttemptId: open?._id ?? null,
            markingAttemptId: marking?._id ?? null,
            passed: Boolean(passedTry),
            bestPct: marked.reduce<number | null>((b, a) => (a.scorePct !== undefined && (b === null || a.scorePct > b) ? a.scorePct : b), null),
            lastAttemptId: marked[marked.length - 1]?._id ?? null,
          }
        : null,
      certificate:
        certificate && !certificate.revokedAt
          ? { code: certificate.code, name: certificate.name, issuedAt: certificate.issuedAt, scorePct: certificate.scorePct }
          : null,
      canClaim: Boolean(settings.certificate && passedTry && !certificate),
    };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Starting
// ─────────────────────────────────────────────────────────────────────────────

/** A short check after a lesson (multiple choice, instant answers, retake any time). */
export const startLessonCheck = mutation({
  args: { lessonId: v.id("learnVideoLessons") },
  handler: async (ctx, args) => {
    const lesson = await ctx.db.get(args.lessonId);
    if (!lesson) throw new ConvexError("This lesson isn't available.");
    const { course, learner, userId } = await courseLearner(ctx, lesson.courseId);
    const settings = examSettings(course.exam);
    if (!settings.lessonChecks && !learner.isAdmin) throw new ConvexError("This course has no lesson checks.");
    const now = Date.now();
    const previous = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_user_lesson", (q) => q.eq("userId", userId).eq("lessonId", lesson._id))
      .take(100);
    const open = previous.find((a) => a.kind === "lesson" && a.status === "open" && now - a.startedAt < 60 * 60 * 1000);
    if (open) return open._id;
    const pool = (await approvedForLesson(ctx, lesson._id)).filter((q) => q.kind === "mcq");
    if (pool.length === 0) throw new ConvexError("There's no check for this lesson yet.");
    const random = seededRandom(seedFrom(`${userId}:${lesson._id}:${now}`));
    const ids = drawQuestions(pool.map(poolEntry), settings.lessonCheckSize, random, seenIn(previous));
    return await ctx.db.insert("learnQuizAttempts", {
      userId,
      kind: "lesson",
      courseId: course._id,
      lessonId: lesson._id,
      items: newItems(new Map(pool.map((q) => [q._id as string, q])), ids, random),
      status: "open",
      passMark: LESSON_CHECK_PASS,
      startedAt: now,
      preview: learner.isAdmin || undefined,
    });
  },
});

/** The course's final exam: unlocked once every lesson is done; limited tries, 24 hours apart. */
export const startFinalExam = mutation({
  args: { courseId: v.id("learnVideoCourses") },
  handler: async (ctx, args) => {
    const { course, learner, userId } = await courseLearner(ctx, args.courseId);
    const settings = examSettings(course.exam);
    if (!settings.finalEnabled) throw new ConvexError("This course has no final exam.");
    const now = Date.now();
    const attempts = await userCourseAttempts(ctx, userId, course._id);
    const tries = finalTries(attempts);
    const open = [...attempts].reverse().find((a) => a.kind === "final" && stillOpen(a, now));
    if (open) return open._id;
    if (!learner.isAdmin) {
      const lessons = await courseLessons(ctx, course._id);
      const done = new Set<string>((await videoProgressRow(ctx, learner.email, course._id))?.completedLessonIds ?? []);
      const left = lessons.filter((l) => !done.has(l._id)).length;
      if (left > 0) throw new ConvexError(`Finish the course first: ${left} ${left === 1 ? "lesson" : "lessons"} to go.`);
      if (tries.some((a) => a.passed)) throw new ConvexError("You've already passed this exam.");
      if (tries.some((a) => a.status === "marking")) throw new ConvexError("Your last try is still being marked.");
      if (tries.length >= settings.maxAttempts) throw new ConvexError("You've used all your tries. Ask the Rehabify team if you need another.");
      const last = tries[tries.length - 1];
      if (last && (last.submittedAt ?? last.startedAt) + RETRY_AFTER_MS > now) {
        throw new ConvexError("You can try again 24 hours after your last try. Use the time to revise what you missed.");
      }
    }
    const approved = await approvedForCourse(ctx, course._id);
    const mcq = approved.filter((q) => q.kind === "mcq");
    const written = approved.filter((q) => q.kind === "written");
    if (mcq.length < Math.min(5, settings.finalSize)) throw new ConvexError("This exam isn't ready yet. Check back soon.");
    const random = seededRandom(seedFrom(`${userId}:${course._id}:final:${now}`));
    const seen = seenIn(attempts.filter((a) => a.kind === "final"));
    const ids = [
      ...drawQuestions(mcq.map(poolEntry), settings.finalSize, random, seen),
      // Written case questions come last, after the multiple choice
      ...drawQuestions(written.map(poolEntry), settings.writtenCount, random, seen),
    ];
    const deadlineAt = settings.timeLimitMin > 0 ? now + settings.timeLimitMin * 60_000 : undefined;
    const attemptId = await ctx.db.insert("learnQuizAttempts", {
      userId,
      kind: "final",
      courseId: course._id,
      items: newItems(new Map(approved.map((q) => [q._id as string, q])), ids, random),
      status: "open",
      passMark: settings.passMark,
      startedAt: now,
      deadlineAt,
      preview: learner.isAdmin || undefined,
    });
    if (deadlineAt) await ctx.scheduler.runAt(deadlineAt + DEADLINE_GRACE_MS, internal.learnExams.autoSubmit, { attemptId });
    return attemptId;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Taking it
// ─────────────────────────────────────────────────────────────────────────────

async function ownAttempt(ctx: Ctx, attemptId: Id<"learnQuizAttempts">) {
  const user = await requireUser(ctx);
  const attempt = await ctx.db.get(attemptId);
  if (!attempt || attempt.userId !== user._id) throw new ConvexError("This exam isn't yours.");
  return { user, attempt };
}

/** Whether a marked attempt may show the right answers (a final exam: once passed or out of tries). */
async function mayReveal(ctx: Ctx, attempt: Attempt) {
  if (attempt.status !== "marked") return false;
  if (attempt.kind !== "final" || attempt.passed || attempt.preview) return true;
  const course = attempt.courseId ? await ctx.db.get(attempt.courseId) : null;
  const settings = examSettings(course?.exam);
  const tries = finalTries(await userCourseAttempts(ctx, attempt.userId, attempt.courseId!));
  return tries.length >= settings.maxAttempts;
}

function skillBreakdown(rows: { skill: string; marks: number; maxMarks: number }[]) {
  const map = new Map<string, { got: number; max: number }>();
  for (const r of rows) {
    const s = map.get(r.skill) ?? { got: 0, max: 0 };
    s.got += Math.min(r.maxMarks, Math.max(0, r.marks));
    s.max += r.maxMarks;
    map.set(r.skill, s);
  }
  return LEARN_SKILLS.filter((s) => map.has(s.id)).map((s) => ({ skill: s.id, label: s.label, ...map.get(s.id)! }));
}

export const attemptView = query({
  args: { attemptId: v.id("learnQuizAttempts") },
  handler: async (ctx, args) => {
    const user = (await getViewer(ctx))?.user;
    const attempt = await ctx.db.get(args.attemptId);
    if (!user || !attempt || attempt.userId !== user._id) return null;
    const reveal = await mayReveal(ctx, attempt);
    const course = attempt.courseId ? await ctx.db.get(attempt.courseId) : null;
    const lesson = attempt.lessonId ? await ctx.db.get(attempt.lessonId) : null;
    const pack = attempt.packId ? await ctx.db.get(attempt.packId) : null;
    const marked = attempt.status === "marked";
    const items = [];
    const skills: { skill: string; marks: number; maxMarks: number }[] = [];
    for (const [index, item] of attempt.items.entries()) {
      const q = await ctx.db.get(item.questionId);
      if (!q) continue;
      const shownChoice = item.choice !== undefined ? item.order.indexOf(item.choice) : -1;
      if (marked) skills.push({ skill: q.skill, marks: item.marks ?? 0, maxMarks: item.maxMarks });
      items.push({
        index,
        kind: q.kind,
        skill: q.skill,
        scenario: q.scenario ?? null,
        prompt: q.prompt,
        options: item.order.map((i) => q.options[i] ?? ""),
        choice: shownChoice >= 0 ? shownChoice : null,
        text: item.text ?? null,
        maxMarks: item.maxMarks,
        // After marking
        marks: marked ? (item.marks ?? 0) : null,
        correct: marked ? (item.correct ?? false) : null,
        feedback: marked ? (item.feedback ?? null) : null,
        answer: reveal && q.kind === "mcq" ? item.order.indexOf(q.answer) : null,
        explanation: reveal ? (q.explanation ?? null) : null,
        rubric:
          marked && q.kind === "written"
            ? (q.rubric ?? []).map((r) => ({ point: reveal ? r.point : null, marks: r.marks, hit: (item.hits ?? []).includes(r.id) }))
            : null,
        modelAnswer: reveal ? (q.modelAnswer ?? null) : null,
        // Where the lesson teaches it (a link back into the video)
        lessonId: q.lessonId ?? null,
        sourceSec: q.sourceSec ?? null,
      });
    }
    return {
      id: attempt._id,
      kind: attempt.kind,
      status: attempt.status,
      title:
        attempt.kind === "lesson"
          ? `Lesson check: ${lesson?.title ?? "lesson"}`
          : attempt.kind === "final"
            ? `Final exam: ${course?.title ?? "course"}`
            : attempt.kind === "pack"
              ? (pack?.title ?? "Exam")
              : attempt.kind === "mock"
                ? "Mock exam"
                : "Revision",
      courseId: attempt.courseId ?? null,
      courseTitle: course?.title ?? null,
      lessonId: attempt.lessonId ?? null,
      passMark: attempt.passMark,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt ?? null,
      submittedAt: attempt.submittedAt ?? null,
      scorePct: attempt.scorePct ?? null,
      passed: attempt.passed ?? null,
      reveal,
      markingError: Boolean(attempt.markingError),
      items,
      skills: marked ? skillBreakdown(skills) : [],
      appeal: attempt.appeal
        ? { status: attempt.appealStatus ?? "open", reason: attempt.appeal.reason, note: attempt.appeal.note ?? null, at: attempt.appeal.at }
        : null,
      canAppeal:
        marked &&
        !attempt.appeal &&
        // Written answers only (multiple choice has one right answer)
        attempt.items.some((i) => i.order.length === 0 && Boolean(i.text?.trim())) &&
        Date.now() - (attempt.markedAt ?? attempt.startedAt) < APPEAL_DAYS * 86_400_000,
    };
  },
});

/** Saves one answer while the attempt is open (the browser saves as the learner goes). */
export const saveAnswer = mutation({
  args: { attemptId: v.id("learnQuizAttempts"), index: v.number(), choice: v.optional(v.number()), text: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { attempt } = await ownAttempt(ctx, args.attemptId);
    if (!stillOpen(attempt, Date.now())) throw new ConvexError("This exam has closed.");
    const item = attempt.items[args.index];
    if (!item) throw new ConvexError("That question isn't in this exam.");
    const items = [...attempt.items];
    if (args.choice !== undefined) {
      const stored = item.order[args.choice];
      if (stored === undefined) throw new ConvexError("Pick one of the answers.");
      items[args.index] = { ...item, choice: stored };
    } else if (args.text !== undefined) {
      items[args.index] = { ...item, text: clean(args.text, MAX_WRITTEN_CHARS) };
    }
    await ctx.db.patch(attempt._id, { items });
    return null;
  },
});

export const submitAttempt = mutation({
  args: { attemptId: v.id("learnQuizAttempts") },
  handler: async (ctx, args) => {
    const { attempt } = await ownAttempt(ctx, args.attemptId);
    if (attempt.status !== "open") return { status: attempt.status };
    return await submit(ctx, attempt);
  },
});

/** A timed exam's clock ran out: hand in what was saved. */
export const autoSubmit = internalMutation({
  args: { attemptId: v.id("learnQuizAttempts") },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (attempt?.status === "open") await submit(ctx, attempt);
    return null;
  },
});

async function submit(ctx: MutationCtx, attempt: Attempt) {
  const now = Date.now();
  const items: Item[] = [];
  let written = false;
  for (const item of attempt.items) {
    const q = await ctx.db.get(item.questionId);
    if (!q) {
      items.push({ ...item, marks: 0, correct: false });
      continue;
    }
    if (q.kind === "mcq") {
      const correct = item.choice === q.answer;
      items.push({ ...item, marks: correct ? 1 : 0, correct });
    } else if (!item.text?.trim()) {
      // Nothing written: no marks, nothing for the marker to read
      items.push({ ...item, marks: 0, correct: false, hits: [], feedback: "No answer was given." });
    } else {
      written = true;
      items.push(item);
    }
  }
  if (written) {
    await ctx.db.patch(attempt._id, { items, status: "marking", submittedAt: now });
    await ctx.scheduler.runAfter(0, internal.learnExamAi.markAttempt, { attemptId: attempt._id });
    return { status: "marking" as const };
  }
  await ctx.db.patch(attempt._id, { submittedAt: now });
  const result = await finalize(ctx, { ...attempt, submittedAt: now }, items);
  return { status: "marked" as const, ...result };
}

/**
 * Marks the attempt done: score, pass, question stats, the skills chart, revision and points.
 * Called once every item has its marks.
 */
async function finalize(ctx: MutationCtx, attempt: Attempt, items: Item[]) {
  const now = Date.now();
  const pct = scorePct(items.map((i) => ({ marks: i.marks ?? 0, maxMarks: i.maxMarks })));
  const passed = attempt.kind === "revision" ? true : pct >= attempt.passMark;
  const withCorrect = items.map((i) => ({ ...i, correct: i.correct ?? (i.marks ?? 0) >= Math.ceil(i.maxMarks * 0.6) }));
  await ctx.db.patch(attempt._id, { items: withCorrect, status: "marked", markedAt: now, scorePct: pct, passed, markingError: undefined });
  if (attempt.preview) return { scorePct: pct, passed };

  for (const item of withCorrect) {
    const q = await ctx.db.get(item.questionId);
    if (!q) continue;
    await ctx.db.patch(q._id, { seen: (q.seen ?? 0) + 1, correct: (q.correct ?? 0) + (item.correct ? 1 : 0) });
    await bumpSkill(ctx, attempt.userId, q.skill, Boolean(item.correct));
    await updateRevision(ctx, attempt, q, Boolean(item.correct), now);
  }

  if (attempt.kind === "lesson" && passed && attempt.lessonId) {
    const lesson = await ctx.db.get(attempt.lessonId);
    await awardLearnPoints(ctx, {
      userId: attempt.userId,
      reason: "quiz",
      key: `quiz:${attempt.userId}:${attempt.lessonId}`,
      label: `Passed the check: ${lesson?.title ?? "a lesson"}`,
    });
  } else if (attempt.kind === "final" && passed && attempt.courseId) {
    const course = await ctx.db.get(attempt.courseId);
    await awardLearnPoints(ctx, {
      userId: attempt.userId,
      reason: "exam",
      key: `exam:${attempt.userId}:${attempt.courseId}`,
      label: `Passed the final exam: ${course?.title ?? "a course"}`,
    });
    await insertNotification(ctx, {
      userId: attempt.userId,
      type: "learn_exam_passed",
      priority: "low",
      status: "pending",
      payload: {
        title: `You passed: ${course?.title ?? "your final exam"}`,
        body: course && examSettings(course.exam).certificate ? `${pct}%. Claim your certificate on the course page.` : `${pct}%. Well done.`,
        link: `${LEARN_URL}/exams/${attempt._id}`,
      },
      createdAt: now,
    });
  } else if (attempt.kind === "pack" && passed && attempt.packId) {
    const pack = await ctx.db.get(attempt.packId);
    await awardLearnPoints(ctx, { userId: attempt.userId, reason: "exam", key: `pack:${attempt.userId}:${attempt.packId}`, label: `Passed: ${pack?.title ?? "an exam"}` });
  } else if (attempt.kind === "revision") {
    await awardLearnPoints(ctx, { userId: attempt.userId, reason: "revision", key: `revision:${attempt.userId}:${lagosDay(now)}` });
  }
  return { scorePct: pct, passed };
}

async function bumpSkill(ctx: MutationCtx, userId: Id<"users">, skill: string, correct: boolean) {
  const id = isLearnSkill(skill) ? skill : "knowledge";
  const row = await ctx.db
    .query("learnSkillStats")
    .withIndex("by_user_skill", (q) => q.eq("userId", userId).eq("skill", id))
    .unique();
  const now = Date.now();
  if (row) await ctx.db.patch(row._id, { correct: row.correct + (correct ? 1 : 0), total: row.total + 1, updatedAt: now });
  else await ctx.db.insert("learnSkillStats", { userId, skill: id, correct: correct ? 1 : 0, total: 1, simSum: 0, simCount: 0, updatedAt: now });
}

/** The talking simulations' skill scores (0–100) feed the same chart (learnSims.ts on finish). */
export async function recordSimSkills(ctx: MutationCtx, userId: Id<"users">, scores: Record<string, number | undefined>) {
  const now = Date.now();
  for (const [skill, value] of Object.entries(scores)) {
    if (typeof value !== "number" || !Number.isFinite(value) || !isLearnSkill(skill)) continue;
    const score = Math.max(0, Math.min(100, Math.round(value)));
    const row = await ctx.db
      .query("learnSkillStats")
      .withIndex("by_user_skill", (q) => q.eq("userId", userId).eq("skill", skill))
      .unique();
    if (row) await ctx.db.patch(row._id, { simSum: row.simSum + score, simCount: row.simCount + 1, updatedAt: now });
    else await ctx.db.insert("learnSkillStats", { userId, skill, correct: 0, total: 0, simSum: score, simCount: 1, updatedAt: now });
  }
}

/** Wrong answers come back for revision; revision answers move the question between boxes. */
async function updateRevision(ctx: MutationCtx, attempt: Pick<Attempt, "userId" | "kind">, q: Question, correct: boolean, now: number) {
  if (q.kind !== "mcq") return; // written answers aren't revised one-tap
  const row = await ctx.db
    .query("learnReviewItems")
    .withIndex("by_user_question", (x) => x.eq("userId", attempt.userId).eq("questionId", q._id))
    .unique();
  if (attempt.kind === "revision") {
    if (!row) return;
    const next = nextReview(row.box, correct, now);
    await ctx.db.patch(row._id, { box: next.box, dueAt: next.dueAt, retired: next.retired, lapses: row.lapses + (correct ? 0 : 1), updatedAt: now });
    return;
  }
  if (correct) return;
  const first = nextReview(1, false, now);
  if (row) await ctx.db.patch(row._id, { box: 1, dueAt: first.dueAt, retired: false, lapses: row.lapses + 1, updatedAt: now });
  else
    await ctx.db.insert("learnReviewItems", {
      userId: attempt.userId,
      questionId: q._id,
      courseId: q.courseId,
      skill: q.skill,
      box: 1,
      dueAt: first.dueAt,
      lapses: 1,
      retired: false,
      updatedAt: now,
    });
}

/** One practice answer (learnStudy.answerPractice): counts towards the skill, and a miss joins revision. */
export async function recordPracticeAnswer(ctx: MutationCtx, userId: Id<"users">, q: Question, correct: boolean) {
  await bumpSkill(ctx, userId, q.skill, correct);
  await updateRevision(ctx, { userId, kind: "lesson" }, q, correct, Date.now());
}

// ─────────────────────────────────────────────────────────────────────────────
// AI marking (learnExamAi.markAttempt) hands back here
// ─────────────────────────────────────────────────────────────────────────────

/** The written answers to mark, with each question's marking guide. */
export const markingWork = internalQuery({
  args: { attemptId: v.id("learnQuizAttempts") },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.status !== "marking") return null;
    const work = [];
    for (const [index, item] of attempt.items.entries()) {
      if (item.marks !== undefined) continue;
      const q = await ctx.db.get(item.questionId);
      if (!q || q.kind !== "written") continue;
      work.push({
        index,
        scenario: q.scenario ?? "",
        prompt: q.prompt,
        rubric: q.rubric ?? [],
        modelAnswer: q.modelAnswer ?? "",
        answer: item.text ?? "",
      });
    }
    return { work, userId: attempt.userId };
  },
});

export const applyAiMarks = internalMutation({
  args: {
    attemptId: v.id("learnQuizAttempts"),
    results: v.array(v.object({ index: v.number(), hits: v.array(v.string()), feedback: v.string() })),
    usage: v.object({ calls: v.number(), input: v.number(), output: v.number() }),
  },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt || attempt.status !== "marking") return null;
    const items = [...attempt.items];
    for (const r of args.results) {
      const item = items[r.index];
      if (!item) continue;
      const q = await ctx.db.get(item.questionId);
      const rubric = q?.rubric ?? [];
      const valid = r.hits.filter((id) => rubric.some((p) => p.id === id));
      items[r.index] = { ...item, hits: valid, marks: rubricMarks(rubric, valid), feedback: clean(r.feedback, 800) };
    }
    const prior = attempt.aiUsage ?? { calls: 0, input: 0, output: 0 };
    await ctx.db.patch(attempt._id, {
      aiUsage: { calls: prior.calls + args.usage.calls, input: prior.input + args.usage.input, output: prior.output + args.usage.output },
    });
    if (items.some((i) => i.marks === undefined)) {
      await ctx.db.patch(attempt._id, { items, markingError: "Some answers couldn't be marked automatically." });
      return null;
    }
    await finalize(ctx, attempt, items);
    return null;
  },
});

export const markingFailed = internalMutation({
  args: { attemptId: v.id("learnQuizAttempts"), error: v.string() },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (attempt?.status === "marking") await ctx.db.patch(attempt._id, { markingError: clean(args.error, 300) });
    return null;
  },
});

/** The learner asks a person to re-mark their written answers (once, within 14 days). */
export const appealAttempt = mutation({
  args: { attemptId: v.id("learnQuizAttempts"), reason: v.string() },
  handler: async (ctx, args) => {
    const { attempt, user } = await ownAttempt(ctx, args.attemptId);
    const reason = clean(args.reason, 1000);
    if (reason.length < 10) throw new ConvexError("Tell us briefly why you think it should be re-marked.");
    if (attempt.status !== "marked") throw new ConvexError("You can ask for a re-mark once it's marked.");
    if (attempt.appeal) throw new ConvexError("You've already asked for a re-mark.");
    if (Date.now() - (attempt.markedAt ?? attempt.startedAt) > APPEAL_DAYS * 86_400_000) throw new ConvexError("Re-marks can be asked for within 14 days.");
    await ctx.db.patch(attempt._id, { appeal: { reason, at: Date.now() }, appealStatus: "open" });
    // Tell the course's instructor (admins see the Marking queue)
    const course = attempt.courseId ? await ctx.db.get(attempt.courseId) : null;
    if (course && course.createdBy !== user._id) {
      await insertNotification(ctx, {
        userId: course.createdBy,
        type: "learn_exam_appeal",
        priority: "medium",
        status: "pending",
        payload: { title: "A learner asked for a re-mark", body: `${course.title}: written answer`, link: "/dashboard/admin/learn/marking" },
        createdAt: Date.now(),
      });
    }
    return null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Course certificate
// ─────────────────────────────────────────────────────────────────────────────

export const claimCourseCertificate = mutation({
  args: { courseId: v.id("learnVideoCourses"), name: v.string() },
  handler: async (ctx, args) => {
    const { course, userId } = await courseLearner(ctx, args.courseId);
    if (!examSettings(course.exam).certificate) throw new ConvexError("This course doesn't give a certificate.");
    const existing = await ctx.db
      .query("learnCourseCertificates")
      .withIndex("by_user_course", (q) => q.eq("userId", userId).eq("courseId", course._id))
      .first();
    if (existing && !existing.revokedAt) return existing.code;
    const best = finalTries(await userCourseAttempts(ctx, userId, course._id))
      .filter((a) => a.passed)
      .sort((a, b) => (b.scorePct ?? 0) - (a.scorePct ?? 0))[0];
    if (!best) throw new ConvexError("Pass the final exam first.");
    const name = clean(args.name, 80).replace(/\s+/g, " ");
    if (name.length < 3) throw new ConvexError("Enter your full name as it should appear on the certificate.");
    const code = await newCertificateCode(ctx);
    const now = Date.now();
    await ctx.db.insert("learnCourseCertificates", {
      userId,
      courseId: course._id,
      attemptId: best._id,
      code,
      name,
      courseTitle: course.title,
      scorePct: best.scorePct ?? 0,
      issuedAt: now,
    });
    await awardLearnPoints(ctx, { userId, reason: "certificate", key: `coursecert:${userId}:${course._id}`, label: `Certificate: ${course.title}` });
    return code;
  },
});

/** Everything a learner has earned: course certificates (the portfolio and /progress). */
export const myCertificates = query({
  args: {},
  handler: async (ctx) => {
    const user = (await getViewer(ctx))?.user;
    if (!user) return [];
    const rows = await ctx.db
      .query("learnCourseCertificates")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(100);
    return rows.filter((r) => !r.revokedAt).map((r) => ({ code: r.code, title: r.courseTitle, scorePct: r.scorePct, issuedAt: r.issuedAt, name: r.name }));
  },
});

/** The details a course certificate is drawn with (the course page). */
export const courseCertificateData = query({
  args: { courseId: v.id("learnVideoCourses") },
  handler: async (ctx, args) => {
    const user = (await getViewer(ctx))?.user;
    if (!user) return null;
    const cert = await ctx.db
      .query("learnCourseCertificates")
      .withIndex("by_user_course", (q) => q.eq("userId", user._id).eq("courseId", args.courseId))
      .first();
    if (!cert || cert.revokedAt) return null;
    return { code: cert.code };
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Revision and the skills chart
// ─────────────────────────────────────────────────────────────────────────────

export const revisionState = query({
  args: {},
  handler: async (ctx) => {
    const user = (await getViewer(ctx))?.user;
    if (!user) return null;
    const now = Date.now();
    const active = await ctx.db
      .query("learnReviewItems")
      .withIndex("by_user_due", (q) => q.eq("userId", user._id).eq("retired", false))
      .take(1000);
    const learnt = await ctx.db
      .query("learnReviewItems")
      .withIndex("by_user_due", (q) => q.eq("userId", user._id).eq("retired", true))
      .take(1000);
    const due = active.filter((r) => r.dueAt <= now);
    const upcoming = active.filter((r) => r.dueAt > now).sort((a, b) => a.dueAt - b.dueAt)[0];
    const today = lagosDay(now);
    const didToday = await ctx.db
      .query("learnPointsLedger")
      .withIndex("by_key", (q) => q.eq("key", `revision:${user._id}:${today}`))
      .first();
    return {
      due: due.length,
      waiting: active.length - due.length,
      learnt: learnt.length,
      nextDueAt: upcoming?.dueAt ?? null,
      doneToday: Boolean(didToday),
      boxes: [1, 2, 3, 4, 5].map((box) => active.filter((r) => r.box === box).length),
    };
  },
});

export const startRevision = mutation({
  args: {},
  handler: async (ctx) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    const open = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_user_kind", (q) => q.eq("userId", user._id).eq("kind", "revision"))
      .order("desc")
      .first();
    if (open && open.status === "open" && now - open.startedAt < 6 * 60 * 60 * 1000) return open._id;
    const due = (
      await ctx.db
        .query("learnReviewItems")
        .withIndex("by_user_due", (q) => q.eq("userId", user._id).eq("retired", false).lte("dueAt", now))
        .take(60)
    ).sort((a, b) => a.box - b.box || a.dueAt - b.dueAt);
    const random = seededRandom(seedFrom(`${user._id}:revision:${now}`));
    const items: Item[] = [];
    for (const row of due) {
      if (items.length >= REVISION_ROUND) break;
      const q = await ctx.db.get(row.questionId);
      if (!q || q.status !== "approved" || q.kind !== "mcq") {
        // The question was changed or retired: stop asking it
        await ctx.db.patch(row._id, { retired: true, updatedAt: now });
        continue;
      }
      items.push({ questionId: q._id, order: optionOrder(q.options.length, random), maxMarks: 1 });
    }
    if (items.length === 0) throw new ConvexError("Nothing to revise right now. Questions you miss in checks and exams come back here.");
    return await ctx.db.insert("learnQuizAttempts", {
      userId: user._id,
      kind: "revision",
      items,
      status: "open",
      passMark: 0,
      startedAt: now,
    });
  },
});

/** The learner's skills: exam questions right, and talking-simulation scores, per skill. */
export const mySkills = query({
  args: {},
  handler: async (ctx) => {
    const user = (await getViewer(ctx))?.user;
    if (!user) return null;
    const rows = await ctx.db
      .query("learnSkillStats")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .take(50);
    const bySkill = new Map(rows.map((r) => [r.skill, r]));
    return LEARN_SKILLS.map((s) => {
      const r = bySkill.get(s.id);
      const quiz = r && r.total > 0 ? Math.round((r.correct / r.total) * 100) : null;
      const sim = r && r.simCount > 0 ? Math.round(r.simSum / r.simCount) : null;
      // Both count equally when there are both; otherwise whichever there is
      const score = quiz !== null && sim !== null ? Math.round((quiz + sim) / 2) : (quiz ?? sim);
      return { skill: s.id, label: s.label, short: s.short, score, quiz, sim, questions: r?.total ?? 0, cases: r?.simCount ?? 0 };
    });
  },
});

/** The learner's recent exams (the portfolio and /progress). */
export const myAttempts = query({
  args: {},
  handler: async (ctx) => {
    const user = (await getViewer(ctx))?.user;
    if (!user) return [];
    const out = [];
    for (const kind of ["final", "pack", "lesson"] as const) {
      const rows = await ctx.db
        .query("learnQuizAttempts")
        .withIndex("by_user_kind", (q) => q.eq("userId", user._id).eq("kind", kind))
        .order("desc")
        .take(kind === "lesson" ? 20 : 30);
      for (const a of rows) {
        if (a.status !== "marked" || a.preview) continue;
        const course = a.courseId ? await ctx.db.get(a.courseId) : null;
        const lesson = a.lessonId ? await ctx.db.get(a.lessonId) : null;
        const pack = a.packId ? await ctx.db.get(a.packId) : null;
        out.push({
          id: a._id,
          kind,
          title: kind === "lesson" ? (lesson?.title ?? "Lesson") : kind === "pack" ? (pack?.title ?? "Exam") : (course?.title ?? "Course"),
          courseTitle: course?.title ?? null,
          scorePct: a.scorePct ?? 0,
          passed: Boolean(a.passed),
          at: a.markedAt ?? a.startedAt,
        });
      }
    }
    return out.sort((a, b) => b.at - a.at);
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Course editors: the question bank, exam settings
// ─────────────────────────────────────────────────────────────────────────────

/** Admins, and the instructor who made the course. */
export async function questionEditor(ctx: Ctx, courseId: Id<"learnVideoCourses">) {
  const editor = await courseEditor(ctx);
  const course = await ctx.db.get(courseId);
  if (!course) throw new ConvexError("Course not found.");
  if (!editor.isAdmin && course.createdBy !== editor.user._id) throw new ConvexError("You can only manage questions on your own courses.");
  return { ...editor, course };
}

export const adminCourseQuestions = query({
  args: { courseId: v.id("learnVideoCourses") },
  handler: async (ctx, args) => {
    const { course } = await questionEditor(ctx, args.courseId);
    const lessons = await courseLessons(ctx, course._id);
    const all = [];
    for (const status of ["draft", "approved", "retired"] as const) {
      all.push(
        ...(await ctx.db
          .query("learnQuestions")
          .withIndex("by_course", (q) => q.eq("courseId", course._id).eq("status", status))
          .take(1500))
      );
    }
    const transcripts = [];
    for (const l of lessons) {
      const t = await ctx.db
        .query("learnLessonTranscripts")
        .withIndex("by_lesson", (q) => q.eq("lessonId", l._id))
        .first();
      transcripts.push({
        lessonId: l._id,
        title: l.title,
        hosting: l.youtube ? ("youtube" as const) : l.hls ? ("protected" as const) : ("file" as const),
        transcript: t ? { status: t.status, source: t.source, chars: t.chars, segments: t.segments.length, error: t.error ?? null, updatedAt: t.updatedAt } : null,
      });
    }
    const finals = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_course", (q) => q.eq("courseId", course._id).eq("kind", "final"))
      .take(2000);
    const counted = finals.filter((a) => a.status === "marked" && !a.preview);
    return {
      courseId: course._id,
      title: course.title,
      settings: examSettings(course.exam),
      lessons: transcripts,
      questions: all
        .sort((a, b) => a.createdAt - b.createdAt)
        .map((q) => ({
          id: q._id,
          lessonId: q.lessonId ?? null,
          kind: q.kind,
          scenario: q.scenario ?? "",
          prompt: q.prompt,
          options: q.options,
          answer: q.answer,
          explanation: q.explanation ?? "",
          rubric: q.rubric ?? [],
          modelAnswer: q.modelAnswer ?? "",
          skill: q.skill,
          status: q.status,
          source: q.source,
          sourceSec: q.sourceSec ?? null,
          seen: q.seen ?? 0,
          correctPct: q.seen ? Math.round(((q.correct ?? 0) / q.seen) * 100) : null,
        })),
      stats: {
        sittings: counted.length,
        passRate: counted.length ? Math.round((counted.filter((a) => a.passed).length / counted.length) * 100) : null,
        averagePct: counted.length ? Math.round(counted.reduce((s, a) => s + (a.scorePct ?? 0), 0) / counted.length) : null,
      },
    };
  },
});

const rubricInput = v.array(v.object({ id: v.optional(v.string()), point: v.string(), marks: v.number() }));

/** Checks a question and returns its stored fields. */
export function questionFields(input: {
  kind: "mcq" | "written";
  scenario?: string;
  prompt: string;
  options: string[];
  answer: number;
  explanation?: string;
  rubric?: { id?: string; point: string; marks: number }[];
  modelAnswer?: string;
  skill: string;
}) {
  const prompt = clean(input.prompt, 1200);
  if (prompt.length < 8) throw new ConvexError("Write the question.");
  const scenario = clean(input.scenario, 2500) || undefined;
  const explanation = clean(input.explanation, 1500) || undefined;
  const skill = isLearnSkill(input.skill) ? input.skill : "knowledge";
  if (input.kind === "mcq") {
    const options = input.options.map((o) => clean(o, 400)).filter(Boolean);
    if (options.length < 2 || options.length > 6) throw new ConvexError("A multiple-choice question needs 2 to 6 answers.");
    if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new ConvexError("Two answers are the same.");
    if (!Number.isInteger(input.answer) || input.answer < 0 || input.answer >= options.length) throw new ConvexError("Mark the right answer.");
    return { kind: "mcq" as const, scenario, prompt, options, answer: input.answer, explanation, rubric: undefined, modelAnswer: undefined, skill };
  }
  const rubric = (input.rubric ?? [])
    .map((r, i) => ({ id: clean(r.id, 20) || `p${i + 1}`, point: clean(r.point, 400), marks: Math.round(r.marks) }))
    .filter((r) => r.point);
  if (rubric.length < 1 || rubric.length > 10) throw new ConvexError("A written question needs a marking guide of 1 to 10 points.");
  if (rubric.some((r) => !Number.isFinite(r.marks) || r.marks < 1 || r.marks > 5)) throw new ConvexError("Each marking point is worth 1 to 5 marks.");
  if (new Set(rubric.map((r) => r.id)).size !== rubric.length) throw new ConvexError("Two marking points share an id.");
  if (rubricMax(rubric) > 20) throw new ConvexError("Keep a written question to 20 marks or fewer.");
  return {
    kind: "written" as const,
    scenario,
    prompt,
    options: [] as string[],
    answer: -1,
    explanation,
    rubric,
    modelAnswer: clean(input.modelAnswer, 3000) || undefined,
    skill,
  };
}

export const adminSaveQuestion = mutation({
  args: {
    questionId: v.optional(v.id("learnQuestions")),
    courseId: v.id("learnVideoCourses"),
    lessonId: v.optional(v.id("learnVideoLessons")),
    kind: v.union(v.literal("mcq"), v.literal("written")),
    scenario: v.optional(v.string()),
    prompt: v.string(),
    options: v.array(v.string()),
    answer: v.number(),
    explanation: v.optional(v.string()),
    rubric: v.optional(rubricInput),
    modelAnswer: v.optional(v.string()),
    skill: v.string(),
    approve: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { user, course } = await questionEditor(ctx, args.courseId);
    if (args.lessonId) {
      const lesson = await ctx.db.get(args.lessonId);
      if (!lesson || lesson.courseId !== course._id) throw new ConvexError("That lesson isn't in this course.");
    }
    const fields = questionFields(args);
    const now = Date.now();
    const approval = args.approve ? { status: "approved" as const, approvedBy: user._id, approvedAt: now } : {};
    if (args.questionId) {
      const existing = await ctx.db.get(args.questionId);
      if (!existing || existing.courseId !== course._id) throw new ConvexError("Question not found.");
      await ctx.db.patch(existing._id, { ...fields, lessonId: args.lessonId, ...approval, updatedAt: now });
      return existing._id;
    }
    return await ctx.db.insert("learnQuestions", {
      courseId: course._id,
      lessonId: args.lessonId,
      ...fields,
      status: "draft",
      ...approval,
      source: "manual",
      createdBy: user._id,
      createdAt: now,
      updatedAt: now,
    });
  },
});

export const adminSetQuestionStatus = mutation({
  args: { questionId: v.id("learnQuestions"), status: v.union(v.literal("draft"), v.literal("approved"), v.literal("retired")) },
  handler: async (ctx, args) => {
    const q = await ctx.db.get(args.questionId);
    if (!q) throw new ConvexError("Question not found.");
    const { user } = await questionEditor(ctx, q.courseId);
    const now = Date.now();
    await ctx.db.patch(q._id, {
      status: args.status,
      ...(args.status === "approved" ? { approvedBy: user._id, approvedAt: now } : {}),
      updatedAt: now,
    });
    return null;
  },
});

/** Approves every draft in a course (or one lesson) after the editor has read them. */
export const adminApproveDrafts = mutation({
  args: { courseId: v.id("learnVideoCourses"), lessonId: v.optional(v.id("learnVideoLessons")), questionIds: v.array(v.id("learnQuestions")) },
  handler: async (ctx, args) => {
    const { user, course } = await questionEditor(ctx, args.courseId);
    const now = Date.now();
    let count = 0;
    for (const id of args.questionIds.slice(0, 300)) {
      const q = await ctx.db.get(id);
      if (!q || q.courseId !== course._id || q.status !== "draft") continue;
      if (args.lessonId && q.lessonId !== args.lessonId) continue;
      await ctx.db.patch(q._id, { status: "approved", approvedBy: user._id, approvedAt: now, updatedAt: now });
      count++;
    }
    return count;
  },
});

/** Deletes a question nobody has been asked yet; otherwise it's retired (attempts keep pointing at it). */
export const adminDeleteQuestion = mutation({
  args: { questionId: v.id("learnQuestions") },
  handler: async (ctx, args) => {
    const q = await ctx.db.get(args.questionId);
    if (!q) return null;
    await questionEditor(ctx, q.courseId);
    if ((q.seen ?? 0) > 0) await ctx.db.patch(q._id, { status: "retired", updatedAt: Date.now() });
    else await ctx.db.delete(q._id);
    return null;
  },
});

export const adminSaveExamSettings = mutation({
  args: {
    courseId: v.id("learnVideoCourses"),
    exam: v.object({
      lessonChecks: v.boolean(),
      lessonCheckSize: v.number(),
      finalEnabled: v.boolean(),
      finalSize: v.number(),
      writtenCount: v.number(),
      passMark: v.number(),
      timeLimitMin: v.number(),
      maxAttempts: v.number(),
      certificate: v.boolean(),
    }),
  },
  handler: async (ctx, args) => {
    const { course } = await questionEditor(ctx, args.courseId);
    const exam: ExamSettings = examSettings(args.exam);
    await ctx.db.patch(course._id, { exam, updatedAt: Date.now() });
    return null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Marking queue: answers the AI couldn't mark, and re-mark requests
// ─────────────────────────────────────────────────────────────────────────────

async function canReviewAttempt(ctx: Ctx, attempt: Attempt) {
  if (!attempt.courseId) {
    const user = (await getViewer(ctx))?.user;
    if (!isPlatformAdminUser(user)) throw new ConvexError("Only Rehabify admins mark this.");
    return user!;
  }
  return (await questionEditor(ctx, attempt.courseId)).user;
}

export const adminMarkingQueue = query({
  args: {},
  handler: async (ctx) => {
    const editor = await courseEditor(ctx);
    const now = Date.now();
    const appeals = await ctx.db
      .query("learnQuizAttempts")
      .withIndex("by_appeal", (q) => q.eq("appealStatus", "open"))
      .take(200);
    const waiting = (
      await ctx.db
        .query("learnQuizAttempts")
        .withIndex("by_status", (q) => q.eq("status", "marking"))
        .take(200)
    ).filter((a) => a.markingError || now - (a.submittedAt ?? a.startedAt) > 10 * 60 * 1000);
    const rows = [];
    for (const a of [...appeals, ...waiting]) {
      const course = a.courseId ? await ctx.db.get(a.courseId) : null;
      if (!editor.isAdmin && course?.createdBy !== editor.user._id) continue;
      const learner = await ctx.db.get(a.userId);
      rows.push({
        id: a._id,
        reason: a.appealStatus === "open" ? ("appeal" as const) : ("ai_failed" as const),
        learner: [learner?.firstName, learner?.lastName].filter(Boolean).join(" ").trim() || "Learner",
        courseTitle: course?.title ?? "Exam pack",
        kind: a.kind,
        scorePct: a.scorePct ?? null,
        submittedAt: a.submittedAt ?? a.startedAt,
        appealReason: a.appeal?.reason ?? null,
        error: a.markingError ?? null,
      });
    }
    return rows.sort((a, b) => a.submittedAt - b.submittedAt);
  },
});

export const adminAttemptReview = query({
  args: { attemptId: v.id("learnQuizAttempts") },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt) return null;
    await canReviewAttempt(ctx, attempt);
    const learner = await ctx.db.get(attempt.userId);
    const items = [];
    for (const [index, item] of attempt.items.entries()) {
      const q = await ctx.db.get(item.questionId);
      if (!q || q.kind !== "written") continue;
      items.push({
        index,
        scenario: q.scenario ?? null,
        prompt: q.prompt,
        rubric: (q.rubric ?? []).map((r) => ({ id: r.id, point: r.point, marks: r.marks, hit: (item.hits ?? []).includes(r.id) })),
        modelAnswer: q.modelAnswer ?? null,
        answer: item.text ?? "",
        marks: item.marks ?? null,
        maxMarks: item.maxMarks,
        feedback: item.feedback ?? null,
      });
    }
    return {
      id: attempt._id,
      status: attempt.status,
      learner: [learner?.firstName, learner?.lastName].filter(Boolean).join(" ").trim() || "Learner",
      scorePct: attempt.scorePct ?? null,
      passMark: attempt.passMark,
      passed: attempt.passed ?? null,
      appeal: attempt.appeal ? { reason: attempt.appeal.reason, status: attempt.appealStatus ?? "open" } : null,
      mcq: attempt.items.filter((i) => i.order.length > 0).map((i) => ({ marks: i.marks ?? 0 })),
      items,
    };
  },
});

/** A person marks (or re-marks) the written answers: which guide points were met, and a note. */
export const adminRemark = mutation({
  args: {
    attemptId: v.id("learnQuizAttempts"),
    items: v.array(v.object({ index: v.number(), hits: v.array(v.string()), feedback: v.string() })),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const attempt = await ctx.db.get(args.attemptId);
    if (!attempt) throw new ConvexError("Attempt not found.");
    const reviewer = await canReviewAttempt(ctx, attempt);
    const items = [...attempt.items];
    for (const r of args.items) {
      const item = items[r.index];
      if (!item) continue;
      const q = await ctx.db.get(item.questionId);
      if (!q || q.kind !== "written") continue;
      const rubric = q.rubric ?? [];
      const hits = r.hits.filter((id) => rubric.some((p) => p.id === id));
      items[r.index] = { ...item, hits, marks: rubricMarks(rubric, hits), feedback: clean(r.feedback, 800) || item.feedback };
    }
    if (items.some((i) => i.marks === undefined)) throw new ConvexError("Mark every written answer.");
    const before = attempt.scorePct;
    const wasMarked = attempt.status === "marked";
    const now = Date.now();
    if (wasMarked) {
      // A re-mark: the score changes, stats and revision stay as they were
      const pct = scorePct(items.map((i) => ({ marks: i.marks ?? 0, maxMarks: i.maxMarks })));
      const passed = attempt.kind === "revision" ? true : pct >= attempt.passMark;
      await ctx.db.patch(attempt._id, {
        items: items.map((i) => ({ ...i, correct: (i.marks ?? 0) >= Math.ceil(i.maxMarks * 0.6) })),
        scorePct: pct,
        passed,
        appealStatus: attempt.appealStatus ? (pct === before ? "upheld" : "changed") : undefined,
        appeal: attempt.appeal ? { ...attempt.appeal, reviewerId: reviewer._id, reviewedAt: now, note: clean(args.note, 800) || undefined } : undefined,
      });
      if (passed && !attempt.passed && attempt.kind === "final" && attempt.courseId && !attempt.preview) {
        const course = await ctx.db.get(attempt.courseId);
        await awardLearnPoints(ctx, { userId: attempt.userId, reason: "exam", key: `exam:${attempt.userId}:${attempt.courseId}`, label: `Passed the final exam: ${course?.title ?? "a course"}` });
      }
    } else {
      await finalize(ctx, attempt, items);
    }
    await insertNotification(ctx, {
      userId: attempt.userId,
      type: "learn_exam_marked",
      priority: "low",
      status: "pending",
      payload: {
        title: wasMarked ? "Your re-mark is done" : "Your written answers are marked",
        body: "See your result and the feedback.",
        link: `${LEARN_URL}/exams/${attempt._id}`,
      },
      createdAt: now,
    });
    return null;
  },
});

// ─────────────────────────────────────────────────────────────────────────────
// Exam packs (schools, Dec 2026): one sitting drawn from approved questions across courses
// ─────────────────────────────────────────────────────────────────────────────

/** Starts a learner's sitting of an exam pack (eligibility is checked by the caller, learnSchools.ts). */
export async function startPackAttempt(ctx: MutationCtx, pack: Doc<"learnExamPacks">, userId: Id<"users">) {
  const now = Date.now();
  const pool: Question[] = [];
  for (const courseId of pack.courseIds.slice(0, 20)) pool.push(...(await approvedForCourse(ctx, courseId)));
  const skills = new Set(pack.skills ?? []);
  const fits = (q: Question) => skills.size === 0 || skills.has(q.skill);
  const mcq = pool.filter((q) => q.kind === "mcq" && fits(q));
  const written = pool.filter((q) => q.kind === "written" && fits(q));
  if (mcq.length < Math.min(5, pack.size)) throw new ConvexError("This exam isn't ready yet. Ask your lecturer.");
  const random = seededRandom(seedFrom(`${userId}:${pack._id}:${now}`));
  const ids = [...drawQuestions(mcq.map(poolEntry), pack.size, random), ...drawQuestions(written.map(poolEntry), pack.writtenCount, random)];
  const deadlineAt = pack.timeLimitMin > 0 ? Math.min(now + pack.timeLimitMin * 60_000, pack.closesAt + 60 * 60_000) : undefined;
  const attemptId = await ctx.db.insert("learnQuizAttempts", {
    userId,
    kind: "pack",
    packId: pack._id,
    items: newItems(new Map(pool.map((q) => [q._id as string, q])), ids, random),
    status: "open",
    passMark: pack.passMark,
    startedAt: now,
    deadlineAt,
  });
  if (deadlineAt) await ctx.scheduler.runAt(deadlineAt + DEADLINE_GRACE_MS, internal.learnExams.autoSubmit, { attemptId });
  return attemptId;
}
