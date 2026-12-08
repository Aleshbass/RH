/**
 * Checks for the self-guided programme rules and content (no Convex, no network):
 *   npx tsx scripts/self-guided.test.ts
 * When a check-in moves the exercises up, holds them, finishes, or stops for a physio; and that
 * every exercise in the programmes is in the 3D library.
 */
import assert from "node:assert/strict";
import { checkInWindow, decideCheckIn, phaseDueFor, weekOf, DAY_MS, type CheckInState } from "../convex/helpers/selfGuidedRules";
import { GENERAL_CHECKS, SELF_GUIDED_PROGRAMMES, phaseForWeek } from "../convex/selfGuidedData";
import { LIBRARY } from "../convex/exerciseLibraryContent";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const state = (over: Partial<CheckInState> = {}): CheckInState => ({
  daysIn: 7,
  phase: 1,
  phaseCount: 3,
  weeks: 6,
  baselinePain: 5,
  previous: [],
  ...over,
});

console.log("Self-guided rules");

test("weeks and phases", () => {
  assert.equal(weekOf(0), 1);
  assert.equal(weekOf(6), 1);
  assert.equal(weekOf(7), 2);
  assert.equal(weekOf(14), 3);
  assert.equal(phaseDueFor(13, 3), 1);
  assert.equal(phaseDueFor(14, 3), 2);
  assert.equal(phaseDueFor(28, 3), 3);
  assert.equal(phaseDueFor(60, 3), 3);
});

test("pain 7 or more stops", () => {
  const d = decideCheckIn(state(), { pain: 7, change: "same", adherence: "most" });
  assert.equal(d.action, "stop");
});

test("pain up 2 from the start stops", () => {
  const d = decideCheckIn(state({ baselinePain: 3 }), { pain: 5, change: "same", adherence: "most" });
  assert.equal(d.action, "stop");
  const ok = decideCheckIn(state({ baselinePain: 3 }), { pain: 4, change: "same", adherence: "most" });
  assert.equal(ok.action, "continue");
});

test("worse two weeks running stops", () => {
  const d = decideCheckIn(state({ previous: [{ pain: 5, change: "worse" }] }), { pain: 5, change: "worse", adherence: "most" });
  assert.equal(d.action, "stop");
});

test("no better by the third check-in stops; lower pain or 'better' carries on", () => {
  const prev = [
    { pain: 5, change: "same" as const },
    { pain: 5, change: "same" as const },
  ];
  assert.equal(decideCheckIn(state({ daysIn: 21, phase: 2, previous: prev }), { pain: 5, change: "same", adherence: "most" }).action, "stop");
  assert.equal(decideCheckIn(state({ daysIn: 21, phase: 2, previous: prev }), { pain: 4, change: "same", adherence: "most" }).action, "continue");
  assert.equal(decideCheckIn(state({ daysIn: 21, phase: 2, previous: prev }), { pain: 5, change: "better", adherence: "most" }).action, "continue");
  // Low pain staying low is fine
  assert.equal(
    decideCheckIn(state({ daysIn: 21, phase: 2, baselinePain: 2, previous: prev }), { pain: 2, change: "same", adherence: "most" }).action,
    "continue"
  );
});

test("moves up at week 3 when it's going well", () => {
  const d = decideCheckIn(state({ daysIn: 14, previous: [{ pain: 4, change: "better" }] }), { pain: 4, change: "better", adherence: "most" });
  assert.deepEqual(d, { action: "continue", phase: 2, movedUp: true });
});

test("holds the phase when they hardly did them, or pain is above the start", () => {
  const few = decideCheckIn(state({ daysIn: 14, previous: [{ pain: 4, change: "better" }] }), { pain: 4, change: "better", adherence: "few" });
  assert.deepEqual(few, { action: "continue", phase: 1, movedUp: false, held: "adherence" });
  const up = decideCheckIn(state({ daysIn: 14, baselinePain: 4, previous: [{ pain: 4, change: "same" }] }), { pain: 5, change: "same", adherence: "most" });
  assert.deepEqual(up, { action: "continue", phase: 1, movedUp: false, held: "not_better" });
});

test("before week 3 it stays on phase 1", () => {
  const d = decideCheckIn(state({ daysIn: 8 }), { pain: 3, change: "better", adherence: "most" });
  assert.deepEqual(d, { action: "continue", phase: 1, movedUp: false });
});

test("finishes after 6 weeks", () => {
  const prev = [1, 2, 3, 4, 5].map(() => ({ pain: 3, change: "better" as const }));
  const d = decideCheckIn(state({ daysIn: 42, phase: 3, previous: prev }), { pain: 2, change: "better", adherence: "most" });
  assert.equal(d.action, "complete");
});

test("check-in opens after 6 days, overdue after 7", () => {
  const start = 1_000_000;
  assert.equal(checkInWindow(start, start + 5 * DAY_MS).open, false);
  assert.equal(checkInWindow(start, start + 6 * DAY_MS).open, true);
  assert.equal(checkInWindow(start, start + 6 * DAY_MS).overdue, false);
  assert.equal(checkInWindow(start, start + 7 * DAY_MS).overdue, true);
});

console.log("Self-guided content");

test("every exercise is in the 3D library", () => {
  const slugs = new Set(LIBRARY.map((entry) => entry.slug));
  for (const programme of SELF_GUIDED_PROGRAMMES) {
    for (const phase of programme.phases) {
      for (const item of phase.items) assert.ok(slugs.has(item.slug), `${programme.key}: ${item.slug} isn't in the library`);
    }
  }
});

test("three 2-week phases covering weeks 1 to 6, sensible doses", () => {
  for (const programme of SELF_GUIDED_PROGRAMMES) {
    assert.deepEqual(programme.phases.map((p) => p.weeks), [[1, 2], [3, 4], [5, 6]]);
    assert.equal(phaseForWeek(programme, 4), 2);
    for (const phase of programme.phases) {
      assert.ok(phase.items.length >= 4 && phase.items.length <= 6, `${programme.key}: ${phase.items.length} exercises`);
      for (const item of phase.items) {
        assert.ok(item.sets >= 1 && item.sets <= 3 && item.reps >= 1 && item.reps <= 20, `${item.slug} dose`);
      }
    }
  }
});

test("safety question ids are unique", () => {
  const ids = [...GENERAL_CHECKS.map((c) => c.id), ...SELF_GUIDED_PROGRAMMES.flatMap((p) => p.extraChecks.map((c) => c.id))];
  assert.equal(new Set(ids).size, ids.length);
});

console.log(`\n${passed} checks passed`);
