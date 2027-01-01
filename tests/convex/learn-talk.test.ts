/** Live calls with Gama: paying for minutes, giving back what wasn't used, hanging up (convex/learnTalk.ts). */
import { makeFunctionReference } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyParts, captionLine, clock, TALK, talkInstructions, talkMinutes, talkRefund, talkTools } from "../../lib/learn/talk";
import { newTest, seedUser, type TestConvex } from "./setup";

const ref = <T extends "query" | "mutation" | "action">(name: string) => makeFunctionReference<T, any, any>(`learnTalk:${name}`);
const NOTES = "The ATFL is injured most often. The calcaneofibular ligament is next. Rule out a fracture of the fibula first. The ATFL is tested with the anterior drawer. ".repeat(2);
const OFFER = "v=0\r\no=- 1 1 IN IP4 0.0.0.0";

describe("rules", () => {
  it("buys only the minutes they can pay for", () => {
    expect(talkMinutes(65, false)).toBe(5);
    expect(talkMinutes(8, false)).toBe(2);
    expect(talkMinutes(5, false)).toBe(0);
    expect(talkMinutes(500, true)).toBe(15);
    expect(talkMinutes(Infinity, true)).toBe(15);
    expect(talkRefund(5, 0)).toBe(15);
    expect(talkRefund(5, 61_000)).toBe(9);
    expect(talkRefund(5, 9 * 60_000)).toBe(0);
  });

  it("finds the parts of the body in the notes, most mentioned first", () => {
    const ids = bodyParts(NOTES).map((s) => s.id);
    expect(ids[0]).toBe("atfl");
    expect(ids).toContain("fibula");
    expect(bodyParts("Communication skills and consent in clinic.")).toEqual([]);
  });

  it("only offers the 3D body when there's something to show", () => {
    const names = (parts: any[]) => talkTools([], parts).map((t) => t.name);
    expect(names([])).toEqual(["write_board", "ask_choice", "end_call"]);
    expect(names([{ id: "atfl" }])).toContain("show_body");
    expect(talkInstructions({ firstName: "Ada", title: "Ankle", notes: NOTES, sections: [], parts: [], minutes: 5 })).toContain("You cannot show pictures");
  });

  it("keeps the spoken word in the line on screen", () => {
    const words = "one two three four five six seven eight nine".split(" ");
    expect(captionLine(words, 8)).toEqual({ words: ["eight", "nine"], on: 1 });
    expect(captionLine([], 3)).toEqual({ words: [], on: -1 });
    expect(clock(245_000)).toBe("4:05");
  });
});

describe("calls", () => {
  let t: TestConvex;
  let setId: any;
  let calls: { url: string; body: any }[];
  let pickUp = true;
  const as = (id: string) => t.withIdentity({ subject: id, email: `${id}@example.com`, emailVerified: true });
  const used = async () => (await t.run((ctx: any) => ctx.db.query("learnFreeUse").collect())).reduce((n: number, r: any) => n + r.used, 0);
  const talks = () => t.run((ctx: any) => ctx.db.query("learnTalks").collect());
  const after = async (ms: number) => {
    vi.advanceTimersByTime(ms);
    await t.finishInProgressScheduledFunctions();
  };
  const hangups = () => calls.filter((c) => c.url.endsWith("/hangup")).length;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 10, 9));
    vi.stubEnv("OPENAI_API_KEY", "test");
    calls = [];
    pickUp = true;
    vi.stubGlobal("fetch", async (url: string, init?: any) => {
      calls.push({ url, body: init?.body });
      if (url.endsWith("/hangup")) return new Response("{}");
      return pickUp ? new Response("v=0\r\nanswer", { status: 201, headers: { Location: "/v1/realtime/calls/rtc_abc123" } }) : new Response("busy", { status: 500 });
    });
    t = newTest();
    const ada = await seedUser(t, "ada", { role: "patient" });
    await seedUser(t, "other", { role: "patient" });
    setId = await t.run(async (ctx: any) => {
      const part = { status: "ready", at: 1, items: [] };
      const id = await ctx.db.insert("learnStudySets", {
        userId: ada, title: "Ankle", from: "paste", createdAt: 1, updatedAt: 1, cards: part, quiz: part,
        notes: { status: "ready", at: 1, sections: [{ heading: "Ligaments", points: ["ATFL first"] }] },
      });
      await ctx.db.insert("learnSetSources", { setId: id, text: NOTES });
      return id;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("opens a call, never shows the key, and gives back the minutes not used", async () => {
    const call = await as("ada").action(ref("start"), { setId, offer: OFFER });
    expect(call).toMatchObject({ answer: "v=0\r\nanswer", minutes: 5, sections: [{ heading: "Ligaments", points: ["ATFL first"] }] });
    expect(JSON.stringify(call)).not.toContain("rtc_");
    const session = JSON.parse(calls[0].body.get("session"));
    // No area has been opened to students yet, so Gama isn't offered the 3D body
    expect(session.tools.map((x: any) => x.name)).toEqual(["show_notes", "write_board", "ask_choice", "end_call"]);
    expect(await used()).toBe(5 * TALK.creditsPerMinute);
    await after(50_000);
    expect(await as("ada").mutation(ref("beat"), { talkId: call.talkId })).toBe(true);
    await after(40_000);
    await as("other").mutation(ref("end"), { talkId: call.talkId });
    expect((await talks())[0].status).toBe("live");
    await as("ada").mutation(ref("end"), { talkId: call.talkId });
    await as("ada").mutation(ref("end"), { talkId: call.talkId });
    await after(10);
    expect(await used()).toBe(2 * TALK.creditsPerMinute);
    expect(hangups()).toBe(1);
  });

  it("gives everything back when it doesn't open, and won't open someone else's set", async () => {
    pickUp = false;
    await expect(as("ada").action(ref("start"), { setId, offer: OFFER })).rejects.toThrow("couldn't pick up");
    expect(await used()).toBe(0);
    await expect(as("other").action(ref("start"), { setId, offer: OFFER })).rejects.toThrow("isn't here");
    await expect(t.action(ref("start"), { setId, offer: OFFER })).rejects.toThrow("sign in");
  });

  it("hangs up when the time is over, even if the page keeps checking in", async () => {
    const call = await as("ada").action(ref("start"), { setId, offer: OFFER });
    for (let i = 0; i < 13 && hangups() === 0; i++) {
      await as("ada").mutation(ref("beat"), { talkId: call.talkId });
      await after(30_000);
      await after(1);
    }
    expect(hangups()).toBe(1);
    expect(await used()).toBe(5 * TALK.creditsPerMinute);
    expect(await as("ada").mutation(ref("beat"), { talkId: call.talkId })).toBe(false);
  });

  it("hangs up when the page has gone, and only counts about the time it was there", async () => {
    await as("ada").action(ref("start"), { setId, offer: OFFER });
    for (let i = 0; i < 5 && hangups() === 0; i++) {
      await after(30_000);
      await after(1);
    }
    expect(hangups()).toBe(1);
    expect(await used()).toBe(TALK.creditsPerMinute);
  });

  it("one call at a time, and not without enough AI left", async () => {
    await as("ada").action(ref("start"), { setId, offer: OFFER });
    await as("ada").action(ref("start"), { setId, offer: OFFER });
    await after(10);
    expect((await talks()).filter((x: any) => x.status === "live")).toHaveLength(1);
    await t.run(async (ctx: any) => {
      const row = await ctx.db.query("learnFreeUse").first();
      await ctx.db.patch(row._id, { used: 62 });
      for (const x of await ctx.db.query("learnTalks").collect()) await ctx.db.patch(x._id, { status: "ended" });
    });
    await expect(as("ada").action(ref("start"), { setId, offer: OFFER })).rejects.toThrow("free AI left");
  });
});
