import { describe, expect, it } from "vitest";
import { formatRehabifyId, parseRehabifyId } from "../../convex/helpers/rehabifyIdFormat";
import { allocateRehabifyId } from "../../convex/helpers/rehabifyIds";
import { newTest } from "./setup";

describe("Rehabify Care IDs", () => {
  it("formats the new prefixes", () => {
    expect(formatRehabifyId("organisation", 100001)).toBe("RH-O-100001");
    expect(formatRehabifyId("application", 100001)).toBe("RH-APP-100001");
    expect(formatRehabifyId("case", 100001)).toBe("RH-CASE-100001");
  });

  it("parses new and old prefixes without mixing them up", () => {
    expect(parseRehabifyId("rh-case-100002")).toEqual({ kind: "case", value: "RH-CASE-100002" });
    expect(parseRehabifyId("RHAPP100003")).toEqual({ kind: "application", value: "RH-APP-100003" });
    expect(parseRehabifyId("RH O 100004")).toEqual({ kind: "organisation", value: "RH-O-100004" });
    expect(parseRehabifyId("RH-CL-100005")).toEqual({ kind: "clinic", value: "RH-CL-100005" });
    expect(parseRehabifyId("RH-C-100006")).toEqual({ kind: "staff", value: "RH-C-100006" });
    expect(parseRehabifyId("RH-P-100007")).toEqual({ kind: "patient", value: "RH-P-100007" });
    expect(parseRehabifyId("RH-X-100001")).toBeNull();
    expect(parseRehabifyId("RH-CASE-12")).toBeNull();
  });

  it("hands out sequential numbers per kind, starting at 100001", async () => {
    const t = newTest();
    const ids = await t.run(async (ctx) => [
      await allocateRehabifyId(ctx, "organisation"),
      await allocateRehabifyId(ctx, "organisation"),
      await allocateRehabifyId(ctx, "case"),
      await allocateRehabifyId(ctx, "application"),
      await allocateRehabifyId(ctx, "case"),
    ]);
    expect(ids).toEqual(["RH-O-100001", "RH-O-100002", "RH-CASE-100001", "RH-APP-100001", "RH-CASE-100002"]);
  });

  it("numbers carry no meaning: the digits are only the counter", async () => {
    const t = newTest();
    const first = await t.run((ctx) => allocateRehabifyId(ctx, "case"));
    const digits = first.replace("RH-CASE-", "");
    expect(digits).toBe("100001");
    expect(digits).toMatch(/^\d{6}$/);
  });
});
