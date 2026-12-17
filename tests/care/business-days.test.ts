import { describe, expect, it } from "vitest";
import { businessDaysBetween, reviewSla } from "../../lib/care/businessDays";

// Times in Lagos (UTC+1): build them in UTC
const lagos = (iso: string) => Date.parse(`${iso}+01:00`);

describe("business days", () => {
  it("counts weekdays only", () => {
    // Monday 14 Dec 2026 → Monday 21 Dec 2026 = 5 business days
    expect(businessDaysBetween(lagos("2026-12-14T09:00:00"), lagos("2026-12-21T09:00:00"))).toBe(5);
    // Friday → Monday = 1
    expect(businessDaysBetween(lagos("2026-12-18T16:00:00"), lagos("2026-12-21T08:00:00"))).toBe(1);
    // Saturday → Sunday = 0
    expect(businessDaysBetween(lagos("2026-12-19T10:00:00"), lagos("2026-12-20T10:00:00"))).toBe(0);
    // Same day, and time going backwards
    expect(businessDaysBetween(lagos("2026-12-14T09:00:00"), lagos("2026-12-14T17:00:00"))).toBe(0);
    expect(businessDaysBetween(lagos("2026-12-15T09:00:00"), lagos("2026-12-14T09:00:00"))).toBe(0);
  });

  it("uses the Lagos calendar day, not UTC", () => {
    // 23:30 UTC on Sunday is already 00:30 Monday in Lagos
    expect(businessDaysBetween(Date.parse("2026-12-18T12:00:00Z"), Date.parse("2026-12-20T23:30:00Z"))).toBe(1);
  });

  it("marks the review as due on the last day, overdue after", () => {
    const applied = lagos("2026-12-14T09:00:00"); // Monday
    expect(reviewSla(applied, lagos("2026-12-17T09:00:00"), 5).state).toBe("ok");
    expect(reviewSla(applied, lagos("2026-12-21T09:00:00"), 5)).toEqual({ age: 5, state: "due_soon" });
    expect(reviewSla(applied, lagos("2026-12-22T09:00:00"), 5)).toEqual({ age: 6, state: "overdue" });
  });
});
