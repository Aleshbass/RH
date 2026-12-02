#!/usr/bin/env node
/**
 * Builds the Postman collection and sandbox environment from public/openapi.json:
 *   public/postman/rehabify-partner-api.postman_collection.json
 *   public/postman/rehabify-sandbox.postman_environment.json
 *
 * Run after changing the OpenAPI document:  node scripts/partner-api/build-postman.mjs
 * Output is deterministic (ids are hashes), so tests/partner-api/contract.test.mjs can check
 * the committed files match the spec.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const id = (seed) => {
  const h = crypto.createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

/** Postman variable for a path parameter, by name. */
const PATH_VARS = { id: "{{referral_id}}", public_code: "{{public_code}}" };

function resolveParam(spec, p) {
  if (!p.$ref) return p;
  return p.$ref.split("/").slice(1).reduce((o, k) => o[k], spec);
}

function exampleBody(op) {
  const c = op.requestBody?.content?.["application/json"];
  if (!c) return null;
  if (c.example) return c.example;
  if (c.examples) return Object.values(c.examples)[0]?.value ?? null;
  return null;
}

function authFor(op, spec) {
  const security = op.security ?? spec.security;
  if (Array.isArray(security) && security.length === 0) return { type: "noauth" };
  if (security?.some((s) => "publishableKey" in s)) {
    return { type: "bearer", bearer: [{ key: "token", value: "{{publishable_key}}", type: "string" }] };
  }
  return null; // inherit the collection's secret key
}

function requestItem(spec, pathName, method, op) {
  const params = (op.parameters ?? []).map((p) => resolveParam(spec, p));
  const pathSegments = pathName
    .split("/")
    .filter(Boolean)
    .map((seg) => (seg.startsWith("{") ? `:${seg.slice(1, -1)}` : seg));
  const pathVars = params
    .filter((p) => p.in === "path")
    .map((p) => ({ key: p.name, value: PATH_VARS[p.name] ?? (p.name === "id" && pathName.includes("referral-links") ? "{{link_id}}" : `{{${p.name}}}`), description: p.description ?? "" }));
  // referral-links/{id} takes a link id, not a referral id
  for (const v of pathVars) if (v.key === "id" && pathName.startsWith("/partners/referral-links")) v.value = "{{link_id}}";
  const query = params
    .filter((p) => p.in === "query")
    .map((p) => ({ key: p.name, value: p.name === "limit" ? "25" : p.name === "key" ? "{{publishable_key}}" : "", disabled: p.name !== "limit", description: p.description ?? "" }));
  const headers = params
    .filter((p) => p.in === "header" && p.name !== "Idempotency-Key")
    .map((p) => ({ key: p.name, value: "", disabled: true, description: p.description ?? "" }));
  const body = exampleBody(op);
  if (body) headers.unshift({ key: "Content-Type", value: "application/json" });
  const enabledQuery = query.filter((q) => !q.disabled);
  const raw = `{{baseUrl}}/${pathSegments.join("/")}${enabledQuery.length ? `?${enabledQuery.map((q) => `${q.key}=${q.value}`).join("&")}` : ""}`;
  const request = {
    method: method.toUpperCase(),
    header: headers,
    url: { raw, host: ["{{baseUrl}}"], path: pathSegments, ...(query.length ? { query } : {}), ...(pathVars.length ? { variable: pathVars } : {}) },
    description: [op.description ?? "", op.deprecated ? "\n\n**Deprecated.**" : "", `\n\nDocs: https://docs.physioaroundme.com`].join(""),
  };
  if (body) request.body = { mode: "raw", raw: JSON.stringify(body, null, 2), options: { raw: { language: "json" } } };
  const auth = authFor(op, spec);
  if (auth) request.auth = auth;

  const item = { id: id(`${method} ${pathName}`), name: `${op.summary}${op.deprecated ? " (deprecated)" : ""}`, request };
  // Save ids from create calls so the follow-up requests work straight away
  const saves = {
    createReferral: "if (pm.response.code === 201) { const r = pm.response.json(); pm.environment.set('referral_id', r.tracking_code || r.id); }",
    createReferralLink: "if (pm.response.code === 201) { const l = pm.response.json(); pm.environment.set('link_id', l.id); pm.environment.set('public_code', l.public_code); }",
  };
  if (saves[op.operationId]) item.event = [{ listen: "test", script: { type: "text/javascript", exec: [saves[op.operationId]] } }];
  return item;
}

export function buildPostman(spec) {
  const folders = new Map(spec.tags.map((t) => [t.name, { id: id(`folder ${t.name}`), name: t.name, description: t.description ?? "", item: [] }]));
  for (const [pathName, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (!["get", "post", "patch", "put", "delete"].includes(method)) continue;
      const tag = op.tags?.[0] ?? "Other";
      if (!folders.has(tag)) folders.set(tag, { id: id(`folder ${tag}`), name: tag, item: [] });
      folders.get(tag).item.push(requestItem(spec, pathName, method, op));
    }
  }
  const collection = {
    info: {
      _postman_id: id("rehabify-partner-api"),
      name: "Rehabify Partner API",
      description:
        "Generated from https://api.physioaroundme.com/v1/openapi.json. Import the sandbox environment too, then set `secret_key` (sk_test_…) and, for the Widget folder, `publishable_key` (pk_test_…). POST requests get a fresh Idempotency-Key automatically. Create referral saves `referral_id`; Create referral link saves `link_id` and `public_code`.",
      version: spec.info.version,
      schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
    },
    auth: { type: "bearer", bearer: [{ key: "token", value: "{{secret_key}}", type: "string" }] },
    event: [
      {
        listen: "prerequest",
        script: {
          type: "text/javascript",
          exec: [
            "// A new Idempotency-Key for every authenticated POST (safe retries; see Conventions)",
            "if (pm.request.method === 'POST' && pm.request.auth && pm.request.auth.type !== 'noauth' && !pm.request.headers.has('Idempotency-Key')) {",
            "  pm.request.headers.add({ key: 'Idempotency-Key', value: pm.variables.replaceIn('{{$guid}}') });",
            "}",
          ],
        },
      },
    ],
    variable: [{ key: "baseUrl", value: spec.servers[0].url, type: "string" }],
    item: [...folders.values()].filter((f) => f.item.length > 0),
  };
  const environment = {
    id: id("rehabify-sandbox-environment"),
    name: "Rehabify sandbox",
    values: [
      { key: "baseUrl", value: spec.servers[0].url, type: "default", enabled: true },
      { key: "secret_key", value: "sk_test_replace_me", type: "secret", enabled: true },
      { key: "publishable_key", value: "pk_test_replace_me", type: "default", enabled: true },
      { key: "referral_id", value: "", type: "default", enabled: true },
      { key: "link_id", value: "", type: "default", enabled: true },
      { key: "public_code", value: "", type: "default", enabled: true },
    ],
    _postman_variable_scope: "environment",
  };
  return { collection, environment };
}

export const OUTPUT = {
  collection: path.join(root, "public/postman/rehabify-partner-api.postman_collection.json"),
  environment: path.join(root, "public/postman/rehabify-sandbox.postman_environment.json"),
};

export function serialize(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const spec = JSON.parse(fs.readFileSync(path.join(root, "public/openapi.json"), "utf8"));
  const { collection, environment } = buildPostman(spec);
  fs.mkdirSync(path.dirname(OUTPUT.collection), { recursive: true });
  fs.writeFileSync(OUTPUT.collection, serialize(collection));
  fs.writeFileSync(OUTPUT.environment, serialize(environment));
  const count = collection.item.reduce((n, f) => n + f.item.length, 0);
  console.log(`Wrote ${count} requests to ${path.relative(root, OUTPUT.collection)} and the sandbox environment.`);
}
