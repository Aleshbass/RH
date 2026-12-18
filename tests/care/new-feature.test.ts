import { describe, expect, it } from "vitest";
import { isNewFeature, NEW_FEATURE_MS } from "../../lib/newFeature";

describe('"New" tags', () => {
  const since = "2026-12-18T00:00:00Z";
  const t = Date.parse(since);

  it("show for 72 hours after a feature goes live, then stop", () => {
    expect(NEW_FEATURE_MS).toBe(72 * 3_600_000);
    expect(isNewFeature(since, t)).toBe(true);
    expect(isNewFeature(since, t + NEW_FEATURE_MS - 1)).toBe(true);
    expect(isNewFeature(since, t + NEW_FEATURE_MS)).toBe(false);
  });

  it("don't show before the go-live time, or without a readable date", () => {
    expect(isNewFeature(since, t - 1)).toBe(false);
    expect(isNewFeature(undefined, t)).toBe(false);
    expect(isNewFeature("not a date", t)).toBe(false);
  });
});
