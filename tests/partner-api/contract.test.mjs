/**
 * Partner API contract checks (run in CI: pnpm test:api). They fail when the routes, the OpenAPI
 * document, the docs, the Postman collection, the error-code reference or the changelog drift apart.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPostman, OUTPUT, serialize } from "../../scripts/partner-api/build-postman.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const spec = JSON.parse(read("public/openapi.json"));

/** Public, documented route trees under app/api/v1 (Joy and admin routes are internal). */
const PUBLIC_TREES = ["partners", "sandbox", "public", "widget", "health", "status", "changelog"];
/** Routes that are deliberately not API operations. */
const NOT_OPERATIONS = new Set([
  "/partners/{}", // catch-all 404 for unknown partner paths
  "/changelog/rss", // RSS feed (docs.physioaroundme.com/changelog.xml)
  "/status/feed", // RSS feed (status.physioaroundme.com/feed.xml)
]);
const METHODS = ["GET", "POST", "PATCH", "PUT", "DELETE"];

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name === "route.ts") out.push(full);
  }
  return out;
}

const norm = (p) => p.replace(/\{[^}]+\}/g, "{}");

function routeOperations() {
  const ops = new Set();
  for (const tree of PUBLIC_TREES) {
    for (const file of walk(path.join(root, "app/api/v1", tree))) {
      const rel = path.relative(path.join(root, "app/api/v1"), path.dirname(file)).split(path.sep).join("/");
      const apiPath = norm(`/${rel}`.replace(/\[\.\.\.[^\]]+\]/g, "{}").replace(/\[[^\]]+\]/g, "{}"));
      if (NOT_OPERATIONS.has(apiPath)) continue;
      const src = fs.readFileSync(file, "utf8");
      for (const m of METHODS) {
        if (new RegExp(`export (async )?function ${m}\\b|export const ${m}\\b`).test(src)) ops.add(`${m} ${apiPath}`);
      }
    }
  }
  return ops;
}

function specOperations() {
  const ops = new Set();
  for (const [p, item] of Object.entries(spec.paths)) {
    for (const m of Object.keys(item)) if (METHODS.includes(m.toUpperCase())) ops.add(`${m.toUpperCase()} ${norm(p)}`);
  }
  return ops;
}

test("every public route is in the OpenAPI document", () => {
  const missing = [...routeOperations()].filter((op) => !specOperations().has(op));
  assert.deepEqual(missing, [], `Routes missing from public/openapi.json: ${missing.join(", ")}`);
});

test("every OpenAPI operation has a route", () => {
  const routes = routeOperations();
  const orphans = [...specOperations()].filter((op) => !routes.has(op));
  assert.deepEqual(orphans, [], `Operations with no route handler: ${orphans.join(", ")}`);
});

test("the OpenAPI document is internally consistent", () => {
  const problems = [];
  const resolve = (ref) => ref.split("/").slice(1).reduce((o, k) => (o == null ? undefined : o[k]), spec);
  const visit = (node, where) => {
    if (Array.isArray(node)) return node.forEach((n, i) => visit(n, `${where}[${i}]`));
    if (!node || typeof node !== "object") return;
    if (typeof node.$ref === "string" && resolve(node.$ref) === undefined) problems.push(`${where}: unresolved ${node.$ref}`);
    for (const [k, v] of Object.entries(node)) visit(v, `${where}.${k}`);
  };
  visit(spec, "#");
  const tags = new Set(spec.tags.map((t) => t.name));
  const ids = new Set();
  for (const [p, item] of Object.entries(spec.paths)) {
    for (const [m, op] of Object.entries(item)) {
      const where = `${m.toUpperCase()} ${p}`;
      if (!op.operationId) problems.push(`${where}: no operationId`);
      else if (ids.has(op.operationId)) problems.push(`${where}: duplicate operationId ${op.operationId}`);
      else ids.add(op.operationId);
      if (!op.summary) problems.push(`${where}: no summary`);
      if (!op.responses || Object.keys(op.responses).length === 0) problems.push(`${where}: no responses`);
      for (const t of op.tags ?? []) if (!tags.has(t)) problems.push(`${where}: undeclared tag ${t}`);
      const declared = new Set((op.parameters ?? []).map((x) => (x.$ref ? resolve(x.$ref) : x)).filter((x) => x?.in === "path").map((x) => x.name));
      for (const [, name] of p.matchAll(/\{([^}]+)\}/g)) if (!declared.has(name)) problems.push(`${where}: path parameter {${name}} not declared`);
    }
  }
  assert.deepEqual(problems, []);
});

test("every operation is documented in the docs", () => {
  const docs = walkDocs(path.join(root, "content/docs")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const missing = [];
  for (const p of Object.keys(spec.paths)) {
    const pattern = new RegExp(p.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{[^}]+\\?\}/g, "[{:<]?[A-Za-z_]+[}>]?"));
    if (!pattern.test(docs)) missing.push(p);
  }
  assert.deepEqual(missing, [], `Paths not mentioned in content/docs: ${missing.join(", ")}`);
});

function walkDocs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walkDocs(path.join(dir, e.name)) : e.name.endsWith(".mdx") ? [path.join(dir, e.name)] : []));
}

test("the Postman collection matches the OpenAPI document", () => {
  const { collection, environment } = buildPostman(spec);
  const strip = (s) => s.replace(/\r\n/g, "\n");
  assert.equal(strip(fs.readFileSync(OUTPUT.collection, "utf8")), serialize(collection), "Run: node scripts/partner-api/build-postman.mjs");
  assert.equal(strip(fs.readFileSync(OUTPUT.environment, "utf8")), serialize(environment), "Run: node scripts/partner-api/build-postman.mjs");
});

test("every error code the API returns is in the errors reference", () => {
  const sources = [
    ...walkTs(path.join(root, "lib/partner-api")),
    ...PUBLIC_TREES.flatMap((t) => walk(path.join(root, "app/api/v1", t))),
    path.join(root, "convex/helpers/partnerReferralCore.ts"),
    path.join(root, "convex/partnerApi.ts"),
    path.join(root, "convex/partnerWidget.ts"),
  ];
  const codes = new Set();
  const pattern = /(?:apiError\(ctx, \d{3}, |fail\(\d{3}, |widgetFail\(\d{3}, |code: )"([a-z_]+)"/g;
  for (const file of sources) for (const [, code] of fs.readFileSync(file, "utf8").matchAll(pattern)) codes.add(code);
  const errorsDoc = read("content/docs/getting-started/errors.mdx");
  const missing = [...codes].filter((c) => !errorsDoc.includes(`\`${c}\``));
  assert.deepEqual(missing, [], `Add these codes to content/docs/getting-started/errors.mdx: ${missing.join(", ")}`);
});

function walkTs(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".ts")).map((f) => path.join(dir, f));
}

test("the changelog is well formed and newest first", async () => {
  const { API_CHANGELOG } = await import("../../lib/partner-api/changelog.ts");
  assert.ok(API_CHANGELOG.length > 0);
  const kinds = new Set(["added", "changed", "deprecated", "removed", "fixed", "security"]);
  const ids = new Set();
  let previous = "9999-12-31";
  for (const entry of API_CHANGELOG) {
    assert.match(entry.id, /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/, entry.id);
    assert.ok(entry.id.startsWith(entry.date), `${entry.id} should start with its date`);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    ids.add(entry.id);
    assert.ok(entry.date <= previous, `${entry.id} is out of order`);
    previous = entry.date;
    assert.ok(entry.title && entry.summary && entry.changes.length > 0, `${entry.id} needs a title, summary and changes`);
    for (const c of entry.changes) assert.ok(kinds.has(c.kind), `${entry.id}: unknown kind ${c.kind}`);
  }
});

test("the spec version and latest changelog entry move together", async () => {
  const { API_CHANGELOG } = await import("../../lib/partner-api/changelog.ts");
  assert.match(spec.info.version, /^\d+\.\d+\.\d+$/);
  assert.ok(API_CHANGELOG[0].date >= "2026-12-02", "Add a changelog entry when the spec changes");
});

test("the widget script parses and declares its version", () => {
  const src = read("public/widget/v1.js");
  assert.doesNotThrow(() => new Function(src));
  assert.match(src, /var VERSION = "1\.\d+\.\d+";/);
});

test("SDK downloads linked from the docs exist", () => {
  const docs = walkDocs(path.join(root, "content/docs")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
  const files = [...docs.matchAll(/physioaroundme\.com\/sdk\/([A-Za-z0-9._-]+)/g)].map((m) => m[1]);
  const missing = [...new Set(files)].filter((f) => !fs.existsSync(path.join(root, "public/sdk", f)));
  assert.deepEqual(missing, [], `Missing from public/sdk: ${missing.join(", ")}`);
});
