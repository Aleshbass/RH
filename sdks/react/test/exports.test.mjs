import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

test("CommonJS build exports the public API", () => {
  const mod = require("../dist/cjs/index.cjs");
  assert.equal(typeof mod.RehabifyReferralWidget, "function");
  assert.equal(typeof mod.useRehabifyWidget, "function");
  assert.equal(typeof mod.loadRehabifyWidget, "function");
  assert.equal(mod.WIDGET_SCRIPT_SRC, "https://physioaroundme.com/widget/v1.js");
});

test("ESM build exports the public API", async () => {
  const mod = await import("../dist/esm/index.js");
  assert.equal(typeof mod.RehabifyReferralWidget, "function");
  assert.equal(typeof mod.useRehabifyWidget, "function");
});

test("loadRehabifyWidget refuses to run on the server", async () => {
  const { loadRehabifyWidget } = await import("../dist/esm/index.js");
  await assert.rejects(loadRehabifyWidget(), /browser only/);
});
