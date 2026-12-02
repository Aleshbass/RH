/**
 * Publishable-key origin rules (convex/partnerWidget.ts): the security boundary for the widget.
 * Loads the module with its Convex imports stubbed out, then checks normalisation and matching.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript");

function loadWidgetModule() {
  const src = fs.readFileSync(path.join(root, "convex/partnerWidget.ts"), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const stub = new Proxy(function () {}, { get: (_t, k) => (k === "__esModule" ? false : stub), apply: () => stub });
  const mod = { exports: {} };
  new Function("require", "module", "exports", js)(() => stub, mod, mod.exports);
  return mod.exports;
}

const { normalizeAllowedOrigin: normalize, originAllowed: allowed, PUBLISHABLE_KEY_PATTERN } = loadWidgetModule();

test("allowed origins are normalised and validated", () => {
  assert.deepEqual(normalize("https://www.Example.com/", "live"), { ok: true, origin: "https://www.example.com" });
  assert.deepEqual(normalize("https://*.example.com", "live"), { ok: true, origin: "https://*.example.com" });
  assert.deepEqual(normalize("http://localhost:3000", "sandbox"), { ok: true, origin: "http://localhost:3000" });
  for (const bad of ["http://example.com", "http://localhost:3000", "https://example.com/path", "https://*.com", "example.com", "https://intranet"]) {
    assert.equal(normalize(bad, "live").ok, false, bad);
  }
});

test("origins match exactly or by subdomain wildcard", () => {
  const list = ["https://www.example.com", "https://*.clinic.ng"];
  assert.equal(allowed("https://www.example.com", list, "live"), true);
  assert.equal(allowed("https://a.clinic.ng", list, "live"), true);
  assert.equal(allowed("https://a.b.clinic.ng", list, "live"), true);
  for (const bad of ["https://example.com", "http://www.example.com", "https://clinic.ng", "https://evilclinic.ng", "https://clinic.ng.evil.com"]) {
    assert.equal(allowed(bad, list, "live"), false, bad);
  }
});

test("live keys need an origin; sandbox keys without a list work anywhere", () => {
  assert.equal(allowed(null, ["https://www.example.com"], "live"), false);
  assert.equal(allowed("https://anything.io", [], "live"), false);
  assert.equal(allowed(null, [], "sandbox"), true);
  assert.equal(allowed("https://anything.io", [], "sandbox"), true);
  assert.equal(allowed("https://partners.physioaroundme.com", ["https://www.example.com"], "live"), true, "portal preview");
});

test("publishable key format", () => {
  assert.match("pk_test_" + "a".repeat(32), PUBLISHABLE_KEY_PATTERN);
  assert.match("pk_live_" + "A1".repeat(16), PUBLISHABLE_KEY_PATTERN);
  assert.doesNotMatch("sk_test_" + "a".repeat(32), PUBLISHABLE_KEY_PATTERN);
  assert.doesNotMatch("pk_test_short", PUBLISHABLE_KEY_PATTERN);
});
