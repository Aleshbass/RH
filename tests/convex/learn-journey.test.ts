/** Journeys: who can open one, and progress read from the simulation (convex/learnJourney.ts). */
import { makeFunctionReference } from "convex/server";
import { beforeEach, describe, expect, it } from "vitest";
import { SIM_CASES } from "../../content/sim-cases";
import { applyChoice, consultStart, startState } from "../../lib/learn/simulation/engine";
import { newTest, seedUser, type TestConvex } from "./setup";

const get = makeFunctionReference<"query", any, any>("learnJourney:journey");
const m = (name: string) => makeFunctionReference<"mutation", any, any>(name);
const ankle = SIM_CASES.find((c) => c.slug === "ankle-sprain-after-football")!;
const ID = "ankle-sprain";

let t: TestConvex;
let admin: any;
let student: any;
const as = (id: string) => t.withIdentity({ subject: id, email: `${id}@example.com`, emailVerified: true });
const view = (who: string) => as(who).query(get, { id: ID });

beforeEach(async () => {
  t = newTest();
  admin = await seedUser(t, "admin", { role: "admin" });
  student = await seedUser(t, "student", { role: "physiotherapist" });
  await t.run(async (ctx: any) => {
    await ctx.db.patch(student, { email: "student@example.com" });
    const at = Date.now();
    // Learn membership comes from a course the student joined
    const courseId = await ctx.db.insert("learnVideoCourses", { title: "Ankle", summary: "", benefits: [], status: "published", order: 1, learnerCount: 0, access: "free", createdBy: admin, createdAt: at, updatedAt: at });
    await ctx.db.insert("learnCourseEnrollments", { courseId, userId: student, email: "student@example.com", track: "free", amountKobo: 0, currency: "NGN", status: "active", createdAt: at, updatedAt: at });
    await ctx.db.insert("learnSimCases", { slug: ankle.slug, title: ankle.title, order: 1, version: 1, definition: ankle, plays: 0, completions: 0, passes: 0, scoreSum: 0, createdAt: at, updatedAt: at });
    await ctx.db.insert("learnSimVersions", { slug: ankle.slug, version: 1, definition: ankle, createdAt: at });
  });
});

const publish = () =>
  t.run(async (ctx: any) => {
    const row = await ctx.db.query("learnSimCases").first();
    await ctx.db.patch(row._id, { published: { version: 1, at: Date.now(), by: admin } });
  });
async function open() {
  await as("admin").mutation(m("learnStudy:adminSetAnatomyLive"), { live: true, area: "leg" });
  await as("admin").mutation(m("learnStudy:adminSetCasesLive"), { live: true, area: "leg" });
}

describe("a patient journey", () => {
  it("opens for students only when the patients and the simulation both are", async () => {
    expect(await view("student")).toBeNull();
    expect((await view("admin")).team).toBe(true);
    await open();
    expect(await view("student")).toBeNull();
    await publish();
    expect(await view("student")).toMatchObject({ team: false, signedIn: true, toured: false, stage: null });
    expect(await t.query(get, { id: ID })).toMatchObject({ signedIn: false });
    expect(await as("student").query(get, { id: "nobody" })).toBeNull();
    await as("admin").mutation(m("learnStudy:adminSetAnatomyLive"), { live: false, area: "leg" });
    expect(await view("student")).toBeNull();
    await expect(as("student").mutation(m("learnJourney:markToured"), { id: ID })).rejects.toThrow("isn't available");
  });

  it("follows one learner from the tour to the two weeks after", async () => {
    await open();
    await publish();
    await as("student").mutation(m("learnJourney:markToured"), { id: ID });
    await as("student").mutation(m("learnStudy:markCase"), { caseId: ID, solved: true });
    expect(await view("student")).toMatchObject({ toured: true, solved: true, attemptId: null });

    let state = startState(ankle, 0);
    const row = (patch: object) => ({ userId: student, caseSlug: ankle.slug, version: 1, preview: false, mode: "consult", startedAt: Date.now(), ...patch });
    const attemptId = await t.run((ctx: any) => ctx.db.insert("learnSimAttempts", row({ status: "active", state, consult: { ...consultStart(ankle), stage: "programme" } })));
    expect(await view("student")).toMatchObject({ attemptId, stage: "programme", result: null });

    for (const id of ankle.expertPath) state = applyChoice(ankle, state, id, 0);
    await t.run((ctx: any) => ctx.db.patch(attemptId, { status: "finished", scorePct: 80, state, consult: { ...consultStart(ankle), stage: "done" } }));
    const done = await view("student");
    expect(done).toMatchObject({ stage: "done", follow: null, result: { pct: 80, skills: { history: 100 } } });
    expect(done.result.ending.outcome).toBe("good");

    // Playing again, or a patient who walked out, doesn't undo a finished visit
    await t.run((ctx: any) => ctx.db.insert("learnSimAttempts", row({ status: "finished", state, consult: { ...consultStart(ankle), stage: "done", walkedOut: true } })));
    expect((await view("student")).attemptId).toBe(attemptId);
    await as("student").mutation(m("learnSimFollowup:startFollowUp"), { attemptId });
    expect((await view("student")).follow).toMatchObject({ done: false, waiting: false });
    // Someone else's progress never shows
    expect(await view("admin")).toMatchObject({ toured: false, attemptId: null });
  });
});
