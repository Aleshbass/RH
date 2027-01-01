/**
 * Learn study tools: who sees which cards, spacing, the exam plan, mock exams, recaps and the 3D
 * anatomy switch (convex/learnStudy.ts).
 */
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { EXERCISE_CATALOG } from "../../convex/exerciseLibraryCatalog";
import { clipIdFor } from "../../convex/exerciseLibraryContent";
import { newTest, seedUser, type TestConvex } from "./setup";

const q = (name: string) => makeFunctionReference<"query", any, any>(`learnStudy:${name}`);
const m = (name: string) => makeFunctionReference<"mutation", any, any>(`learnStudy:${name}`);
const DAY = 86_400_000;
const START = Date.UTC(2027, 0, 10, 9);

let t: TestConvex;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  t = newTest();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const as = (id: string) => t.withIdentity({ subject: id, email: `${id}@example.com`, emailVerified: true });

async function world(cards = 6, questions = 0) {
  const admin = await seedUser(t, "admin", { role: "admin" });
  const student = await seedUser(t, "student", { role: "physiotherapist" });
  await t.run((ctx) => ctx.db.patch(student, { email: "student@example.com" }));
  await seedUser(t, "other", { role: "patient" });
  const ids = await t.run(async (ctx) => {
    const now = Date.now();
    const courseId = await ctx.db.insert("learnVideoCourses", {
      title: "Ankle", summary: "Ankles", benefits: [], status: "published", order: 1, learnerCount: 0, access: "free", createdBy: admin, createdAt: now, updatedAt: now,
    });
    const lessonId = await ctx.db.insert("learnVideoLessons", { courseId, title: "Sprains", order: 1, createdAt: now, updatedAt: now } as any);
    await ctx.db.insert("learnCourseEnrollments", { courseId, userId: student, email: "student@example.com", track: "free", amountKobo: 0, currency: "NGN", status: "active", createdAt: now, updatedAt: now });
    const cardIds: Id<"learnCards">[] = [];
    for (let i = 0; i < cards; i++) {
      cardIds.push(await ctx.db.insert("learnCards", {
        courseId, lessonId, front: `Question ${i}`, back: `Answer ${i}`, skill: "knowledge", status: "approved", source: "manual", createdBy: admin, createdAt: now + i, updatedAt: now,
      }));
    }
    const draft = await ctx.db.insert("learnCards", { courseId, lessonId, front: "Unchecked", back: "Wrong", skill: "knowledge", status: "draft", source: "ai", createdBy: admin, createdAt: now, updatedAt: now });
    for (let i = 0; i < questions; i++) {
      await ctx.db.insert("learnQuestions", {
        courseId, lessonId, kind: "mcq", prompt: `Which one is ${i}?`, options: ["a", "b", "c", "d"], answer: 0, skill: "knowledge", status: "approved", source: "manual", createdBy: admin, createdAt: now, updatedAt: now,
      } as any);
    }
    return { courseId, lessonId, cardIds, draft };
  });
  return { admin, student, ...ids };
}

describe("cards", () => {
  it("shows learners approved cards only, and nothing to people without the course", async () => {
    const w = await world();
    const deck = await as("student").query(q("studyDeck"), { lessonId: w.lessonId });
    expect(deck.state).toBe("ok");
    expect(deck.cards.map((c: any) => c.front)).not.toContain("Unchecked");
    expect(deck.cards).toHaveLength(6);
    expect((await t.query(q("studyDeck"), { lessonId: w.lessonId })).state).toBe("signed_out");
    await expect(as("student").mutation(m("markCard"), { cardId: w.draft, knew: true })).rejects.toThrow("isn't available");
  });

  it("moves a card up only when it's due, and back to the start on a miss", async () => {
    const w = await world();
    const mark = (knew: boolean) => as("student").mutation(m("markCard"), { cardId: w.cardIds[0], knew });
    expect((await mark(true)).mastery).toBe("familiar");
    expect((await mark(true)).mastery).toBe("familiar"); // early: no move
    const box = () => t.run(async (ctx) => (await ctx.db.query("learnCardProgress").first())!.box);
    expect(await box()).toBe(2);
    vi.setSystemTime(START + 4 * DAY);
    await mark(true);
    expect(await box()).toBe(3);
    await mark(false);
    expect(await box()).toBe(1);
    const days = await t.run((ctx) => ctx.db.query("learnStudyDays").collect());
    expect(days.map((d) => [d.newCards, d.reviews])).toEqual([[1, 0], [0, 1]]);
  });
});

describe("the exam plan", () => {
  it("sets today's cards, ticks them off and offers a mock from the third day", async () => {
    const w = await world(20, 24);
    const s = as("student");
    await expect(s.mutation(m("savePlan"), { title: "Finals", examDate: "2027-01-10", minutesPerDay: 30, courseIds: [w.courseId] })).rejects.toThrow("after today");
    await s.mutation(m("savePlan"), { title: "Finals", examDate: "2027-01-20", minutesPerDay: 30, courseIds: [w.courseId] });
    let home = await s.query(q("studyHome"), {});
    const task = home.plan.tasks.find((x: any) => x.kind === "cards");
    expect(home.plan.daysLeft).toBe(10);
    expect(task.fresh).toBeGreaterThan(0);
    const deck = await s.query(q("studyDeck"), {});
    expect(deck.cards).toHaveLength(task.target);
    for (const c of deck.cards) await s.mutation(m("markCard"), { cardId: c.id, knew: true });
    home = await s.query(q("studyHome"), {});
    expect(home.plan.complete).toBe(true);
    expect((await s.query(q("studyDeck"), {})).cards).toHaveLength(0);

    vi.setSystemTime(START + 2 * DAY);
    expect((await s.query(q("studyHome"), {})).plan.tasks.some((x: any) => x.kind === "mock")).toBe(true);
    const id = await s.mutation(m("startMock"), {});
    const attempt = await t.run((ctx) => ctx.db.get(id as Id<"learnQuizAttempts">));
    expect(attempt).toMatchObject({ kind: "mock", status: "open" });
    expect(attempt!.items).toHaveLength(20);
    expect(await s.mutation(m("startMock"), {})).toBe(id); // the open one again
  });

  it("runs on a student's own notes when no course is picked", async () => {
    const w = await world();
    const s = as("student");
    await s.mutation(m("savePlan"), { title: "Finals", examDate: "2027-01-20", minutesPerDay: 30, courseIds: [] });
    expect((await s.query(q("studyHome"), {})).plan).toMatchObject({ unseenCards: 0, setId: null });
    const done = { status: "ready" as const, at: START };
    const setId = await t.run((ctx) =>
      ctx.db.insert("learnStudySets", {
        userId: w.student, title: "Ankle lecture", from: "paste", createdAt: START, updatedAt: START,
        cards: { ...done, items: [0, 1, 2].map((i) => ({ id: `c${i}`, front: `Q${i}`, back: `A${i}` })) }, quiz: { ...done, items: [] }, notes: done,
      } as any)
    );
    expect((await as("other").query(q("studyHome"), {})).plan).toBeNull();
    let plan = (await s.query(q("studyHome"), {})).plan;
    expect(plan).toMatchObject({ unseenCards: 3, setId });
    const target = plan.tasks.find((x: any) => x.kind === "cards").target;
    const mark = makeFunctionReference<"mutation", any, any>("learnSets:markCard");
    for (let i = 0; i < target; i++) await s.mutation(mark, { setId, cardId: `c${i}`, knew: true });
    const home = await s.query(q("studyHome"), {});
    expect(home.streak).toBe(1);
    expect(home.plan.complete).toBe(true);
  });

  it("offers a clinical case only once one is published", async () => {
    const w = await world(4);
    const s = as("student");
    await s.mutation(m("savePlan"), { title: "Finals", examDate: "2027-01-20", minutesPerDay: 90, courseIds: [w.courseId] });
    const hasCase = async () => {
      for (let d = 0; d < 7; d++) {
        vi.setSystemTime(START + d * DAY);
        if ((await s.query(q("studyHome"), {})).plan.tasks.some((x: any) => x.kind === "case")) return true;
      }
      return false;
    };
    const now = Date.now();
    const base = { version: 1, definition: {}, plays: 0, completions: 0, passes: 0, scoreSum: 0, createdAt: now, updatedAt: now };
    const id = await t.run((ctx) => ctx.db.insert("learnSimCases", { ...base, slug: "ankle", title: "Ankle", order: 1 }));
    expect(await hasCase()).toBe(false);
    await t.run((ctx) => ctx.db.patch(id, { published: { version: 1, at: now, by: w.admin } }));
    expect(await hasCase()).toBe(true);
  });

  it("belongs to one learner", async () => {
    const w = await world();
    await as("student").mutation(m("savePlan"), { title: "Finals", examDate: "2027-02-01", minutesPerDay: 15, courseIds: [w.courseId] });
    expect((await as("other").query(q("studyHome"), {})).plan).toBeNull();
    await as("student").mutation(m("endPlan"), {});
    expect((await as("student").query(q("studyHome"), {})).plan).toBeNull();
  });
});

describe("editors", () => {
  it("only editors see and approve drafts; a studied card is retired, not deleted", async () => {
    const w = await world();
    await expect(as("student").query(q("adminCourseStudy"), { courseId: w.courseId })).rejects.toThrow();
    await expect(as("student").mutation(m("adminSetCards"), { courseId: w.courseId, cardIds: [w.draft], status: "approved" })).rejects.toThrow();
    expect(await as("admin").mutation(m("adminSetCards"), { courseId: w.courseId, cardIds: [w.draft], status: "approved" })).toBe(1);
    await as("student").mutation(m("markCard"), { cardId: w.draft, knew: false });
    await as("admin").mutation(m("adminDeleteCard"), { cardId: w.draft });
    await as("admin").mutation(m("adminDeleteCard"), { cardId: w.cardIds[1] });
    expect((await t.run((ctx) => ctx.db.get(w.draft)))?.status).toBe("retired");
    expect(await t.run((ctx) => ctx.db.get(w.cardIds[1]))).toBeNull();
  });

  it("a recap can't go live before it's recorded, and changing the script takes it down", async () => {
    const w = await world();
    const admin = as("admin");
    await admin.mutation(m("adminSaveRecap"), { lessonId: w.lessonId, text: "Ada: Hello.\nTobi: Hello to you." });
    await expect(admin.mutation(m("adminSetRecapLive"), { lessonId: w.lessonId, live: true })).rejects.toThrow("recording");
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("learnRecaps").first())!;
      await ctx.db.patch(row._id, { status: "ready", storageId: await ctx.storage.store(new Blob(["x"])), starts: [0, 1], durationSec: 2 });
    });
    expect((await as("student").query(q("lessonStudy"), { lessonId: w.lessonId })).recap).toBeNull();
    await admin.mutation(m("adminSetRecapLive"), { lessonId: w.lessonId, live: true });
    expect((await as("student").query(q("lessonStudy"), { lessonId: w.lessonId })).recap.turns).toHaveLength(2);
    await admin.mutation(m("adminSaveRecap"), { lessonId: w.lessonId, text: "Ada: Changed.\nTobi: Yes." });
    expect((await as("student").query(q("lessonStudy"), { lessonId: w.lessonId })).recap).toBeNull();
  });
});

describe("3D anatomy", () => {
  it("is hidden from students until an administrator turns it on", async () => {
    await world();
    expect((await as("student").query(q("anatomyState"), {})).open).toBeNull();
    expect((await as("admin").query(q("anatomyState"), {})).open).toBe("preview");
    await expect(as("student").mutation(m("markStructure"), { structureId: "femur", knew: true })).rejects.toThrow("isn't available");
    await expect(as("student").mutation(m("adminSetAnatomyLive"), { live: true })).rejects.toThrow("administrators");
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: true });
    await as("student").mutation(m("markStructure"), { structureId: "femur", knew: true });
    await expect(as("student").mutation(m("markStructure"), { structureId: "nose", knew: true })).rejects.toThrow("isn't in the model");
    expect((await as("student").query(q("anatomyState"), {})).known).toEqual({ femur: "familiar" });
  });

  it("opens one area at a time, and a shared part with either of its areas", async () => {
    await world();
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: true, area: "shoulder" });
    const student = await as("student").query(q("anatomyState"), {});
    expect([student.open, student.areas, student.team]).toEqual(["live", ["shoulder"], false]);
    await as("student").mutation(m("markStructure"), { structureId: "humerus", knew: true });
    await expect(as("student").mutation(m("markStructure"), { structureId: "femur", knew: true })).rejects.toThrow("isn't available");
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: true, area: "arm" });
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: false, area: "shoulder" });
    expect((await as("student").query(q("anatomyState"), {})).areas).toEqual(["arm"]);
    await as("student").mutation(m("markStructure"), { structureId: "humerus", knew: true });
    await expect(as("admin").mutation(m("adminSetAnatomyLive"), { live: true, area: "nose" })).rejects.toThrow("isn't in the model");
  });

  it("keeps the patients hidden until they're checked too", async () => {
    await world();
    const solve = () => as("student").mutation(m("markCase"), { caseId: "ankle-sprain", solved: true });
    await expect(as("admin").mutation(m("adminSetCasesLive"), { live: true, area: "leg" })).rejects.toThrow("first");
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: true });
    await expect(solve()).rejects.toThrow("aren't available");
    await as("admin").mutation(m("markCase"), { caseId: "ankle-sprain", solved: false });
    await expect(as("student").mutation(m("adminSetCasesLive"), { live: true, area: "leg" })).rejects.toThrow("administrators");
    await as("admin").mutation(m("adminSetCasesLive"), { live: true, area: "leg" });
    await solve();
    await expect(as("student").mutation(m("markCase"), { caseId: "tennis-elbow", solved: true })).rejects.toThrow("aren't available");
    await expect(as("student").mutation(m("markCase"), { caseId: "flu", solved: true })).rejects.toThrow("isn't here");
    const state = await as("student").query(q("anatomyState"), {});
    expect([state.cases, state.known]).toEqual([["leg"], { "case:ankle-sprain": "familiar" }]);
    // Hiding the body part hides its patients
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: false });
    await expect(solve()).rejects.toThrow("aren't available");
  });

  it("plays a patient's exercises for a learner: only that patient's, only signed-off ones", async () => {
    vi.stubEnv("EXERCISE_ASSET_MASTER_KEY", btoa("a pretend key for the tests only!"));
    await world();
    await t.run(async (ctx) => {
      for (const [slug, status] of [["ankle-circles", "approved"], ["calf-raise", "draft"], ["pendulum", "approved"]]) {
        await ctx.db.insert("exercises", {
          name: slug, description: "", instructions: [], bodyParts: [], targetMuscles: [], conditions: [], equipmentNeeded: [], difficultyLevel: "beginner", defaultSets: 1, defaultReps: 1, defaultFrequency: "Once a day", isPublic: true,
          animationSlug: slug, animationStatus: status, sided: slug !== "calf-raise",
        } as any);
      }
    });
    const grant = makeFunctionReference<"mutation", any, any>("exerciseLibrary:requestViewerGrant");
    const clipIds = [clipIdFor("ankle-circles", true, "L"), clipIdFor("calf-raise", false, null), clipIdFor("pendulum", true, "L")];
    const ask = (who: any, caseId = "ankle-sprain") => who.mutation(grant, { version: EXERCISE_CATALOG.version, clipIds, solve: caseId });
    await expect(ask(t)).rejects.toThrow("Join free");
    await expect(ask(as("other"))).rejects.toThrow("aren't available");
    await as("admin").mutation(m("adminSetAnatomyLive"), { live: true });
    await as("admin").mutation(m("adminSetCasesLive"), { live: true, area: "leg" });
    const got = await ask(as("other"));
    expect(Object.keys(got.clips)).toEqual([clipIds[0]]);
    expect(got.denied).toEqual(clipIds.slice(1));
    await expect(ask(as("other"), "acl-tear")).rejects.toThrow("plan");
  });

  it("opens parts from the CLI, patients only where the part is open", async () => {
    await world();
    const open = makeFunctionReference<"mutation", any, any>("learnStudy:setOpenAreas");
    await expect(t.mutation(open as any, { areas: ["leg"], cases: ["arm"] })).rejects.toThrow("open too");
    await expect(t.mutation(open as any, { areas: ["nose"], cases: [] })).rejects.toThrow("isn't in the model");
    const all = ["head", "shoulder", "arm", "spine", "leg"];
    const done = await t.mutation(open as any, { areas: all, cases: all });
    expect(done.before).toEqual({ areas: [], cases: [] });
    const seen = await as("student").query(q("anatomyState"), {});
    expect([[...seen.areas].sort(), [...seen.cases].sort(), seen.team]).toEqual([[...all].sort(), [...all].sort(), false]);
  });
});
