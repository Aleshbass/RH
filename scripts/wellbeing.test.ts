/**
 * Checks for Joy Wellbeing's rules (no Convex, no network):
 *   npx tsx scripts/wellbeing.test.ts
 * Who may get it, when the next message is due, segments, picking signed-off content, screening
 * outcomes, weather triggers and the starter drafts.
 */
import assert from "node:assert/strict";
import { audienceFrom, CARE_LINK_LOOKBACK_MS } from "../convex/helpers/wellbeingRules";
import { clampTime, inQuietWindow, nextSendAt, sendDays, weekKey } from "../lib/wellbeing/schedule";
import { contentFits, contentLive, fillText, pickContent, segmentMatches } from "../lib/wellbeing/pick";
import { programmeAllowed, screeningOutcome, validQuestions, type ScreeningQuestion } from "../lib/wellbeing/screening";
import { cellFor, fillWeather, weatherTrigger } from "../convex/helpers/wellbeingRules";
import { aqiFromPm25, dailyFromForecast } from "../lib/weather/provider";
import { STARTER_CONTENT, STARTER_SCREENING } from "../lib/wellbeing/contentSeed";
import { messageCost, modeAllows, DEFAULT_SETTINGS } from "../convex/helpers/wellbeingRules";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const NOW = Date.parse("2026-12-16T09:00:00Z"); // Wednesday, 10:00 in Lagos
const DAY = 86_400_000;
const rel = (over: Record<string, unknown>) => ({
  _id: "r" as any, _creationTime: 0, patientId: "p" as any, physiotherapistId: "ph" as any,
  status: "active", isPrimaryPhysiotherapist: true, startDate: NOW - 30 * DAY, ...over,
}) as any;
const rec = (relationships: any[], over: Record<string, unknown> = {}, booking = false) => ({
  user: { clerkId: "joy-whatsapp:abc", clinicId: undefined, ...over } as any,
  relationships,
  hasRehabifyBooking: booking,
});

console.log("Audience");
test("a Joy user with no care is a prospect", () => {
  const r = audienceFrom([rec([])], NOW);
  assert.equal(r.audience, "prospect");
  assert.ok(r.eligible && r.canProgrammes && !r.inCare);
});
test("a Rehabify booking makes a direct patient", () => {
  assert.equal(audienceFrom([rec([], {}, true)], NOW).audience, "direct_patient");
});
test("Rehabify Care in treatment: eligible, everyday only", () => {
  const r = audienceFrom([rec([rel({ source: "joy_whatsapp" })])], NOW);
  assert.equal(r.audience, "direct_patient");
  assert.ok(r.eligible && r.inCare && !r.canProgrammes);
});
test("finished Rehabify Care: programmes allowed again", () => {
  const r = audienceFrom([rec([rel({ source: "marketplace", status: "inactive", endDate: NOW - 10 * DAY })])], NOW);
  assert.ok(r.eligible && !r.inCare && r.canProgrammes);
});
test("any clinic link wins, even after a direct booking", () => {
  const r = audienceFrom([rec([], {}, true), rec([rel({ clinicId: "c1", source: "clinic_direct" })], { clerkId: "clinic_patient_x" })], NOW);
  assert.equal(r.audience, "clinic");
  assert.equal(r.eligible, false);
});
test("a clinic link that ended 11 months ago still counts; 13 months doesn't", () => {
  const ended = (ms: number) => rec([rel({ clinicId: "c1", status: "inactive", endDate: NOW - ms })]);
  assert.equal(audienceFrom([ended(CARE_LINK_LOOKBACK_MS - 30 * DAY)], NOW).eligible, false);
  assert.equal(audienceFrom([ended(CARE_LINK_LOOKBACK_MS + 30 * DAY)], NOW).eligible, true);
});
test("an independent physio's own patient is excluded", () => {
  const r = audienceFrom([rec([rel({ source: "existing_patient" })])], NOW);
  assert.equal(r.audience, "independent");
  assert.equal(r.eligible, false);
});
test("a clinic record (clinicId or placeholder) is excluded", () => {
  assert.equal(audienceFrom([rec([], { clinicId: "c1" })], NOW).audience, "clinic");
  assert.equal(audienceFrom([rec([], { clerkId: "clinic_patient_1" })], NOW).audience, "clinic");
});

console.log("Schedule");
test("default 3 a week: Monday, Wednesday, Friday", () => assert.deepEqual(sendDays(undefined), [1, 3, 5]));
test("next slot today when the time hasn't passed", () => {
  const at = nextSendAt({ sendTime: "12:00", frequency: "daily" }, { start: "08:00", end: "20:00" }, NOW);
  assert.equal(new Date(at).toISOString(), "2026-12-16T11:00:00.000Z");
});
test("weekly goes to next Monday", () => {
  const at = nextSendAt({ sendTime: "08:00", frequency: "weekly" }, { start: "08:00", end: "20:00" }, NOW);
  assert.equal(new Date(at).toISOString(), "2026-12-21T07:00:00.000Z");
});
test("times outside the allowed hours move to the start", () => {
  assert.equal(clampTime("06:00", "08:00", "20:00"), "08:00");
  assert.equal(clampTime("21:00", "08:00", "20:00"), "08:00");
  assert.equal(clampTime("18:00", "08:00", "20:00"), "18:00");
});
test("quiet window uses local time", () => {
  assert.ok(inQuietWindow(NOW, "Africa/Lagos", { start: "08:00", end: "20:00" }));
  assert.ok(!inQuietWindow(Date.parse("2026-12-16T20:30:00Z"), "Africa/Lagos", { start: "08:00", end: "20:00" }));
});
test("week key is the Monday", () => assert.equal(weekKey(NOW, "Africa/Lagos"), "2026-12-14"));

console.log("Segments and content");
const profile = { audience: "prospect", city: "Lagos", dayPattern: "sitting", workSetting: "indoors", activityLevel: "low", supportTypes: ["movement", "hydration", "checkins"] };
const item = (over: Record<string, unknown>) => ({ id: "x", topic: "movement", status: "approved", version: 2, signedOffVersion: 2, ...over }) as any;
test("segments: every set rule must match", () => {
  assert.ok(segmentMatches({ cities: ["lagos"], dayPattern: ["sitting"] }, profile));
  assert.ok(!segmentMatches({ cities: ["Abuja"] }, profile));
  assert.ok(segmentMatches({}, profile));
  assert.ok(segmentMatches({ supportTypes: ["sleep", "hydration"] }, profile));
});
test("only content signed off at its current version is live", () => {
  assert.ok(contentLive(item({})));
  assert.ok(!contentLive(item({ signedOffVersion: 1 })));
  assert.ok(!contentLive(item({ status: "draft" })));
});
test("content must suit the person's topics, tags and screening", () => {
  assert.ok(contentFits(item({ topic: "sitting", tags: ["sitting"] }), profile));
  assert.ok(!contentFits(item({ topic: "sleep" }), profile));
  assert.ok(!contentFits(item({ topic: "movement", tags: ["manual"] }), profile));
  assert.ok(!contentFits(item({ topic: "movement", contraindications: ["pregnancy"] }), profile, ["pregnancy"]));
});
test("picking avoids recent items and least-heard topics win", () => {
  const items = [item({ id: "a", topic: "movement" }), item({ id: "b", topic: "hydration" }), item({ id: "c", topic: "movement" })];
  assert.equal(pickContent(items, profile, { recentIds: [], recentTopics: ["movement"], seed: 7 })?.id, "b");
  assert.equal(pickContent(items, profile, { recentIds: ["a", "b", "c"], recentTopics: [], seed: 1 }), null);
});
test("placeholders are filled, unknown ones removed", () => {
  assert.equal(fillText("Hi {name} in {city}{x}", { name: "Ada", city: null }), "Hi Ada in your area");
});

console.log("Screening");
const qs = STARTER_SCREENING.questions as ScreeningQuestion[];
const all = (answer: string) => Object.fromEntries(qs.map((q) => [q.key, answer]));
test("starter questions are valid", () => assert.ok(validQuestions(qs)));
test("all no: pass", () => assert.equal(screeningOutcome(qs, all("no")).outcome, "pass"));
test("chest pain: urgent", () => assert.equal(screeningOutcome(qs, { ...all("no"), chest: "yes" }).outcome, "urgent"));
test("pregnancy: restrict with tags", () => {
  const r = screeningOutcome(qs, { ...all("no"), pregnant: "yes" });
  assert.equal(r.outcome, "restrict");
  assert.ok(r.restrictTags.includes("pregnancy"));
  assert.ok(!programmeAllowed({ contraindications: ["pregnancy"] }, r));
  assert.ok(programmeAllowed({ contraindications: [] }, r));
});
test("an unanswered question is never a pass", () => {
  const partial = { ...all("no") };
  delete (partial as Record<string, string>).joint;
  assert.equal(screeningOutcome(qs, partial).outcome, "refer");
});
test("refer blocks every programme", () => assert.ok(!programmeAllowed({}, { outcome: "refer" })));

console.log("Weather");
const day = { date: "2026-12-16", tMaxC: 36, tMinC: 25, feelsMaxC: 43, rainMm: 2, rainChance: 20, uvMax: 9 };
const th = DEFAULT_SETTINGS.weather;
test("heat over the threshold is an alert", () => assert.equal(weatherTrigger(day, {}, ["heat"], th), "heat"));
test("no alert: a briefing only for 'weather'", () => {
  const mild = { ...day, feelsMaxC: 30 };
  assert.equal(weatherTrigger(mild, {}, ["weather"], th), "briefing");
  assert.equal(weatherTrigger(mild, {}, ["heat"], th), null);
});
test("heavy rain and poor air", () => {
  assert.equal(weatherTrigger({ ...day, feelsMaxC: 30, rainMm: 45 }, {}, ["weather"], th), "rain");
  assert.equal(weatherTrigger({ ...day, feelsMaxC: 30 }, { aqi: 180 }, ["weather"], th), "air");
});
test("weather placeholders", () => assert.equal(fillWeather("{t_min}-{t_max} feels {feels_like}", day, {}), "25-36 feels 43"));
test("PM2.5 to US AQI", () => {
  assert.equal(aqiFromPm25(0), 0);
  assert.equal(aqiFromPm25(35.4), 100);
  assert.equal(aqiFromPm25(55.5), 151);
});
test("free 3-hour forecast folds into local days", () => {
  // Lagos is UTC+1: 23:00 UTC on the 16th is 00:00 on the 17th
  const at = (iso: string) => Date.parse(iso) / 1000;
  const days = dailyFromForecast([
    { dt: at("2026-12-16T09:00:00Z"), main: { temp: 30, feels_like: 33, temp_min: 29, temp_max: 31 }, pop: 0.1 },
    { dt: at("2026-12-16T12:00:00Z"), main: { temp: 34, feels_like: 42, temp_min: 33, temp_max: 35 }, pop: 0.6, rain: { "3h": 4.5 } },
    { dt: at("2026-12-16T15:00:00Z"), main: { temp: 32, feels_like: 38, temp_min: 31, temp_max: 33 }, rain: { "3h": 2 } },
    { dt: at("2026-12-16T23:00:00Z"), main: { temp: 25, feels_like: 26, temp_min: 24, temp_max: 25 } },
  ], 3600);
  assert.equal(days.length, 2);
  assert.deepEqual(days[0], { date: "2026-12-16", tMaxC: 35, tMinC: 29, feelsMaxC: 42, rainMm: 6.5, rainChance: 60, uvMax: 0 });
  assert.equal(days[1].date, "2026-12-17");
});
test("grid cell from a pin or a known city", () => {
  assert.equal(cellFor({ lat: 6.4541, lng: 3.3947 })?.cell, "6.5,3.4");
  assert.ok(cellFor({ city: "Lagos" }));
  assert.equal(cellFor({ city: "Atlantis" }), null);
});

console.log("Settings and drafts");
test("Test mode lets only listed numbers in", () => {
  const s = { ...DEFAULT_SETTINGS, mode: "test" as const, testPhones: ["+2348000000001"] };
  assert.ok(modeAllows(s, "08000000001"));
  assert.ok(!modeAllows(s, "+2348000000002"));
  assert.ok(!modeAllows({ ...DEFAULT_SETTINGS }, "+2348000000001"));
});
test("rate card: marketing costs, free-form is free", () => {
  assert.ok(messageCost(DEFAULT_SETTINGS, "NG", "marketing") > 0.04);
  assert.equal(messageCost(DEFAULT_SETTINGS, "NG", "service"), 0);
});
test("starter drafts: unique keys, WhatsApp-sized, emergency line is Rehabify's", () => {
  const keys = new Set(STARTER_CONTENT.map((c) => c.seedKey));
  assert.equal(keys.size, STARTER_CONTENT.length);
  for (const c of STARTER_CONTENT) {
    assert.ok(c.body.length < 1000, c.seedKey);
    assert.ok(!/\b112\b/.test(c.body), c.seedKey);
    for (const b of c.buttons ?? []) assert.ok(b.title.length <= 20, c.seedKey);
  }
});

console.log(`\n${passed} passed`);
