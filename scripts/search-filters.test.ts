/**
 * Find a Physio filters (no Convex, no network): npx tsx scripts/search-filters.test.ts
 */
import assert from "node:assert/strict";
import { fitsAvailability, languageOptions, speaks } from "../convex/helpers/searchFilters";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const weekdays9to5 = [1, 2, 3, 4, 5].map((d) => ({ dayOfWeek: d, isAvailable: true, slots: [{ start: "09:00", end: "17:00" }] }));

test("availability comes from the weekly hours", () => {
  assert.equal(fitsAvailability(weekdays9to5, "morning"), true);
  assert.equal(fitsAvailability(weekdays9to5, "evening"), false, "ending at 17:00 isn't an evening");
  assert.equal(fitsAvailability(weekdays9to5, "weekend"), false);
  const late = [...weekdays9to5, { dayOfWeek: 6, isAvailable: true, slots: [{ start: "14:00", end: "19:30" }] }];
  assert.equal(fitsAvailability(late, "evening"), true);
  assert.equal(fitsAvailability(late, "weekend"), true);
  assert.equal(fitsAvailability([{ dayOfWeek: 0, isAvailable: false, slots: [{ start: "09:00", end: "12:00" }] }], "weekend"), false, "a day switched off");
  assert.equal(fitsAvailability(weekdays9to5, "this_week"), true, "unknown values don't filter");
  assert.equal(fitsAvailability(undefined, undefined), true);
});

test("language matching ignores case and extra words", () => {
  assert.equal(speaks(["English", "Yoruba (fluent)"], "yoruba"), true);
  assert.equal(speaks(["English"], "Igbo"), false);
  assert.equal(speaks(undefined, ""), true);
});

test("language options are tidy, unique and A–Z", () => {
  assert.deepEqual(languageOptions([["english", " Yoruba "], ["English", "hausa"], undefined, ["x"]]), ["English", "Hausa", "Yoruba"]);
});

console.log(`\n${passed} checks passed`);
