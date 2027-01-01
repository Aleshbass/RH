/**
 * A learner's own study sets (convex/learnSets.ts): private, limited, made in parts, gone when
 * deleted. Also the instant practice quiz in learnStudy.ts.
 */
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { erasePersonalData } from "../../convex/users";
import { newTest, seedUser, type TestConvex } from "./setup";

const q = (name: string) => makeFunctionReference<"query", any, any>(name);
const m = (name: string) => makeFunctionReference<"mutation", any, any>(name);
const a = (name: string) => makeFunctionReference<"action", any, any>(name);
const NOTES = "Lateral ankle sprain. The ATFL is injured first when the foot rolls in. Use the Ottawa rules before anything else, then start moving early. ".repeat(3);

let t: TestConvex;
let sent: any[];
let broken: string | null;
let short: boolean;
beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.UTC(2027, 0, 10, 9));
  vi.stubEnv("LLM_PROVIDER", "openai");
  vi.stubEnv("OPENAI_API_KEY", "test");
  vi.stubEnv("ELEVENLABS_API_KEY", "");
  sent = [];
  broken = null;
  short = false;
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    const system: string = body.messages[0].content;
    if (broken && system.includes(broken)) return new Response("no", { status: 500 });
    const out = system.includes("fill-in-the-blank")
      ? { blanks: [{ text: "The ___ goes first.", answer: "ATFL", also: ["anterior talofibular ligament"] }, { text: "No blank here", answer: "x" }, { text: "The ATFL is the ___.", answer: "ATFL" }] }
      : system.includes("written exam questions")
        ? { written: [{ prompt: "Why start early?", points: ["Less stiffness", "Back to sport sooner"] }, { prompt: "Only one point", points: ["x"] }] }
      : system.includes("short lesson in")
        ? { lesson: [1, 2, 3].map((n) => ({ heading: `Step ${n}`, say: `Idea ${n}`, key: "Remember", prompt: `Check ${n}?`, options: ["Right", "Wrong", "No"], answer: 0, why: "Because." })) }
      : system.includes("one mark each")
        ? { marks: short ? [true] : [true, false], feedback: "Good start. Add the return to sport." }
      : system.includes("flashcards")
      ? { cards: [{ front: "Which ligament goes first?", back: "The ATFL." }, { front: "", back: "dropped" }, { front: "What comes before rehab?", back: "The Ottawa rules." }] }
      : system.includes("multiple-choice")
        ? {
            questions: [
              { prompt: "Which goes first?", options: ["ATFL", "CFL", "PTFL", "Deltoid"], answer: 0, why: "It is the weakest." },
              { prompt: "Bad: two the same", options: ["A", "A", "B", "C"], answer: 0, why: "" },
              { prompt: "Bad: no such answer", options: ["A", "B", "C", "D"], answer: 7, why: "" },
            ],
          }
        : system.includes("study notes")
          ? { title: "Ankle sprains", summary: "Short.", sections: [{ heading: "First", points: ["Ottawa"] }], check: [], ask: ["Why?"] }
          : system.includes("clean plain text")
            ? { text: "The words in the photo" }
            : { answer: "Because it is tight when the foot points down." };
    return Response.json({ choices: [{ message: { content: JSON.stringify(out) }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
  });
  t = newTest();
  await seedUser(t, "ada", { role: "physiotherapist" });
  await seedUser(t, "bola", { role: "physiotherapist" });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const as = (id: string) => t.withIdentity({ subject: id, email: `${id}@example.com`, emailVerified: true });
const settle = () => t.finishAllScheduledFunctions(vi.runAllTimers);
const make = async () => {
  const id = await as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
  await settle();
  return id as Id<"learnStudySets">;
};

describe("a learner's own study set", () => {
  it("fills in cards, quiz and notes, and drops anything malformed", async () => {
    const id = await make();
    const set = await as("ada").query(q("learnSets:get"), { setId: id });
    expect(set.title).toBe("Ankle sprains");
    expect(set.cards).toMatchObject({ state: "ready" });
    expect(set.cards.items).toHaveLength(2);
    expect(set.quiz.items).toHaveLength(1);
    // Moved about, still pointing at the right one
    expect(set.quiz.items[0].options[set.quiz.items[0].answer]).toBe("ATFL");
    expect(set.notes.sections[0].points).toEqual(["Ottawa"]);
  });

  it("belongs to one person", async () => {
    const id = await make();
    const other = as("bola");
    expect(await other.query(q("learnSets:get"), { setId: id })).toBeNull();
    expect(await other.query(q("learnSets:mine"), {})).toEqual([]);
    await expect(other.mutation(m("learnSets:markCard"), { setId: id, cardId: "c0", knew: true })).rejects.toThrow("isn't here");
    await expect(other.action(a("learnSets:ask"), { setId: id, question: "What is in here?" })).rejects.toThrow("isn't here");
    await other.mutation(m("learnSets:remove"), { setId: id });
    expect(await as("ada").query(q("learnSets:get"), { setId: id })).not.toBeNull();
    expect(await t.query(q("learnSets:get"), { setId: id })).toBeNull();
  });

  it("keeps the parts that worked, and makes a failed one again", async () => {
    broken = "multiple-choice";
    const id = await make();
    let set = await as("ada").query(q("learnSets:get"), { setId: id });
    expect([set.cards.state, set.quiz.state, set.notes.state]).toEqual(["ready", "failed", "ready"]);
    broken = null;
    await as("ada").mutation(m("learnSets:retryPart"), { setId: id, part: "quiz" });
    await settle();
    set = await as("ada").query(q("learnSets:get"), { setId: id });
    expect(set.quiz.state).toBe("ready");
  });

  it("makes the lesson, blanks and written test only when asked, and keeps the good ones", async () => {
    const id = await make();
    const get = () => as("ada").query(q("learnSets:get"), { setId: id });
    expect([(await get()).lesson.state, (await get()).gaps.state, (await get()).written.state]).toEqual([null, null, null]);
    const before = sent.length;
    for (const part of ["lesson", "gaps", "written"]) await as("ada").mutation(m("learnSets:retryPart"), { setId: id, part });
    await settle();
    // Asking again doesn't pay for it twice
    await as("ada").mutation(m("learnSets:retryPart"), { setId: id, part: "gaps" });
    await settle();
    expect(sent.length - before).toBe(3);
    const set = await get();
    expect(set.gaps.items).toHaveLength(1);
    expect(set.lesson.steps).toHaveLength(3);
    for (const s of set.lesson.steps) expect(s.options[s.answer]).toBe("Right");
    // The points to hit aren't sent before marking
    expect(set.written.items).toEqual([{ id: "w0", prompt: "Why start early?", marks: 2 }]);
    await as("ada").mutation(m("learnSets:saveLessonStep"), { setId: id, reached: 2 });
    await as("ada").mutation(m("learnSets:saveLessonStep"), { setId: id, reached: 9 });
    await as("ada").mutation(m("learnSets:saveQuizScore"), { setId: id, right: 1, test: "written" });
    await as("ada").mutation(m("learnSets:saveQuizScore"), { setId: id, right: 1, test: "gaps" });
    const after = await get();
    expect([after.lesson.reached, after.written.best, after.gaps.best, after.quiz.best]).toEqual([2, 50, 100, null]);
  });

  it("marks a written answer point by point, for its owner only, and never half a marking", async () => {
    const id = await make();
    await as("ada").mutation(m("learnSets:retryPart"), { setId: id, part: "written" });
    await settle();
    const mark = (who: string, answer: string) => as(who).action(a("learnSets:markWritten"), { setId: id, itemId: "w0", answer });
    expect((await mark("ada", "It stops the ankle getting stiff.")).points.map((p: any) => p.got)).toEqual([true, false]);
    await expect(mark("ada", "Dunno")).rejects.toThrow("sentence or two");
    await expect(mark("bola", "It stops the ankle getting stiff.")).rejects.toThrow("isn't here");
    short = true;
    await expect(mark("ada", "It stops the ankle getting stiff.")).rejects.toThrow("couldn't mark");
  });

  it("spaces cards: up when known and due, back to the start on a miss", async () => {
    const id = await make();
    const mark = (knew: boolean) => as("ada").mutation(m("learnSets:markCard"), { setId: id, cardId: "c0", knew });
    expect(await mark(true)).toEqual({ mastery: "familiar" });
    const due = (await as("ada").query(q("learnSets:get"), { setId: id })).cards.items[0].dueAt;
    await mark(true); // not due yet: stays where it is
    expect((await as("ada").query(q("learnSets:get"), { setId: id })).cards.items[0].dueAt).toBe(due);
    expect(await mark(false)).toEqual({ mastery: "learning" });
  });

  it("deletes everything, by hand or with the account", async () => {
    const left = () => t.run(async (ctx) => [(await ctx.db.query("learnStudySets").collect()).length, (await ctx.db.query("learnSetSources").collect()).length]);
    await as("ada").mutation(m("learnSets:remove"), { setId: await make() });
    expect(await left()).toEqual([0, 0]);
    await make();
    const userId = await t.run(async (ctx) => (await ctx.db.query("learnStudySets").first())!.userId);
    await t.run(async (ctx) => erasePersonalData(ctx as any, (await ctx.db.get(userId))!, "self_service"));
    await settle();
    expect(await left()).toEqual([0, 0]);
  });

  it("limits sets a day and refuses scraps", async () => {
    await expect(as("ada").mutation(m("learnSets:create"), { text: "Too short", from: "paste" })).rejects.toThrow("too short");
    await expect(t.mutation(m("learnSets:create"), { text: NOTES, from: "paste" })).rejects.toThrow("sign in");
    for (let i = 0; i < 5; i++) await as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" });
    await expect(as("ada").mutation(m("learnSets:create"), { text: NOTES, from: "paste" })).rejects.toThrow("today's 5");
  });

  it("reads a photo without storing it, and only the kinds it can read", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    expect(await as("ada").action(a("learnSets:readFile"), { bytes, type: "image/jpeg", name: "page.jpg" })).toEqual({ text: "The words in the photo" });
    expect(sent[0].messages[1].content[1].image_url.url).toBe("data:image/jpeg;base64,AQIDBA==");
    await as("ada").action(a("learnSets:readFile"), { bytes, type: "application/pdf", name: "slides" });
    expect(sent[1].messages[1].content[1]).toEqual({ type: "file", file: { filename: "slides.pdf", file_data: "data:application/pdf;base64,AQIDBA==" } });
    await expect(as("ada").action(a("learnSets:readFile"), { bytes, type: "text/html", name: "x" })).rejects.toThrow("Upload a PDF");
    await expect(t.action(a("learnSets:readFile"), { bytes, type: "image/png", name: "x" })).rejects.toThrow("sign in");
  });

  it("answers about a 3D structure only once the leg is open", async () => {
    const ask = () => as("ada").action(a("learnSets:askStructure"), { structureId: "talus", question: "Why does it matter?" });
    await expect(ask()).rejects.toThrow("isn't available yet");
    await seedUser(t, "admin", { role: "admin" });
    await as("admin").mutation(m("learnStudy:adminSetAnatomyLive"), { live: true });
    expect((await ask()).answer).toContain("foot points down");
    const patient = () => as("ada").action(a("learnSets:askStructure"), { structureId: "atfl", caseId: "ankle-sprain", question: "Why not a fracture?" });
    await expect(patient()).rejects.toThrow("aren't available");
    await as("admin").mutation(m("learnStudy:adminSetCasesLive"), { live: true, area: "leg" });
    expect((await patient()).answer).toBeTruthy();
    await expect(as("ada").action(a("learnSets:askStructure"), { structureId: "spleen", question: "Why?" })).rejects.toThrow("isn't in the model");
  });
});

describe("cards read out", () => {
  let spoken: string[];
  beforeEach(() => {
    spoken = [];
    vi.stubEnv("ELEVENLABS_API_KEY", "test");
    const openai = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init: any) => {
      if (!String(url).includes("elevenlabs")) return openai(url, init);
      spoken.push(JSON.parse(init.body).text);
      return new Response(new Uint8Array(2000));
    });
  });
  const left = () => t.run(async (ctx) => [(await ctx.db.query("learnSpokenLines").collect()).length, (await ctx.db.system.query("_storage").collect()).length]);
  const read = (who: string, from: any, side = "front") => as(who).action(a("learnVoice:readCard"), { from, side });

  it("speaks a line once, only for its owner, and deletes it with the set", async () => {
    const setId = await make();
    const from = { setId, itemId: "c0" };
    const first = await read("ada", from);
    expect(first.url).toBeTruthy();
    await read("ada", from);
    expect(spoken).toEqual(["Which ligament goes first?"]);
    await read("ada", from, "back");
    expect(spoken).toHaveLength(2);
    await expect(read("bola", from)).rejects.toThrow("isn't here");
    await expect(t.action(a("learnVoice:readCard"), { from, side: "front" })).rejects.toThrow("sign in");
    expect(await left()).toEqual([2, 2]);
    await as("ada").mutation(m("learnSets:remove"), { setId });
    expect(await left()).toEqual([0, 0]);
  });

  it("reads 3D cards only once the model is open, and shares the recording", async () => {
    await expect(read("ada", { structureId: "talus" })).rejects.toThrow("isn't here");
    await seedUser(t, "admin", { role: "admin" });
    await as("admin").mutation(m("learnStudy:adminSetAnatomyLive"), { live: true });
    await read("ada", { structureId: "talus" });
    await read("bola", { structureId: "talus" });
    expect(spoken).toHaveLength(1);
  });
});

describe("practice questions", () => {
  it("never sends the answers, leaves out exam-only questions, and brings a miss back", async () => {
    const ids = await t.run(async (ctx) => {
      const now = Date.now();
      const user = (await ctx.db.query("users").first())!;
      const courseId = await ctx.db.insert("learnVideoCourses", { title: "Ankle", summary: "Ankles", benefits: [], status: "published", order: 1, learnerCount: 0, access: "free", createdBy: user._id, createdAt: now, updatedAt: now });
      const lessonId = await ctx.db.insert("learnVideoLessons", { courseId, title: "Sprains", order: 1, createdAt: now, updatedAt: now } as any);
      await ctx.db.insert("learnCourseEnrollments", { courseId, userId: user._id, email: "ada@example.com", track: "free", amountKobo: 0, currency: "NGN", status: "active", createdAt: now, updatedAt: now });
      const add = (lesson: boolean) =>
        ctx.db.insert("learnQuestions", { courseId, ...(lesson ? { lessonId } : {}), kind: "mcq", prompt: "Which?", options: ["a", "b", "c", "d"], answer: 2, explanation: "Because.", skill: "safety", status: "approved", source: "manual", createdBy: user._id, createdAt: now, updatedAt: now } as any);
      return { lessonId, inLesson: await add(true), examOnly: await add(false) };
    });
    const quiz = await as("ada").query(q("learnStudy:practiceQuiz"), { lessonId: ids.lessonId, seed: 1 });
    expect(quiz.questions.map((x: any) => x.id)).toEqual([ids.inLesson]);
    expect(JSON.stringify(quiz)).not.toMatch(/answer|Because/);
    expect((await as("ada").query(q("learnStudy:practiceQuiz"), { skill: "safety", seed: 1 })).questions).toHaveLength(1);
    expect(await as("bola").query(q("learnStudy:practiceQuiz"), { lessonId: ids.lessonId, seed: 1 })).toEqual({ state: "no_access" });

    await expect(as("ada").mutation(m("learnStudy:answerPractice"), { questionId: ids.examOnly, choice: 0 })).rejects.toThrow("isn't available");
    expect(await as("ada").mutation(m("learnStudy:answerPractice"), { questionId: ids.inLesson, choice: 0 })).toEqual({ answer: 2, why: "Because." });
    const review = await t.run((ctx) => ctx.db.query("learnReviewItems").collect());
    expect(review).toMatchObject([{ questionId: ids.inLesson, box: 1, retired: false }]);
  });
});
