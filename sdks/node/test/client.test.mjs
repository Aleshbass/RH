import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, afterEach, describe, test } from "node:test";
import Rehabify, {
  APIConnectionError,
  APIError,
  APITimeoutError,
  AuthenticationError,
  ConfigurationError,
  ConflictError,
  InvalidRequestError,
  NotFoundError,
  PermissionError,
  RateLimitError,
  RehabifyError,
  VERSION,
} from "../dist/esm/index.js";
import { LIVE_KEY, TEST_KEY, UUID_V4, referral, script, send, sendError, startServer } from "./helpers.mjs";

let server;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

function client(extra = {}) {
  return new Rehabify(TEST_KEY, { baseUrl: server.url, retryInitialDelay: 1, retryMaxDelay: 5, ...extra });
}

const createParams = {
  partner_reference: "QUICKSTART-001",
  patient: { first_name: "Adeola", phone: "+2348000000003" },
  consent: { granted: true },
};

describe("configuration", () => {
  test("rejects publishable keys", () => {
    assert.throws(() => new Rehabify("pk_test_" + "a".repeat(40)), (err) => {
      assert.ok(err instanceof ConfigurationError);
      assert.ok(err instanceof RehabifyError);
      assert.match(err.message, /Publishable keys/);
      return true;
    });
  });

  test("rejects missing, empty and malformed keys", () => {
    for (const bad of [undefined, null, "", "   "]) {
      assert.throws(() => new Rehabify(bad), (err) => err instanceof ConfigurationError && /No API key provided/.test(err.message));
    }
    assert.throws(() => new Rehabify("whsec_" + "a".repeat(40)), /webhook signing secret/);
    assert.throws(() => new Rehabify("sk_test_abc def"), /whitespace/);
    assert.throws(() => new Rehabify("rk_test_abc"), /start with sk_test_/);
    assert.throws(() => new Rehabify(42), /must be a string/);
  });

  test("derives the environment from the key", () => {
    assert.equal(new Rehabify(TEST_KEY).environment, "sandbox");
    assert.equal(new Rehabify(LIVE_KEY).environment, "live");
  });

  test("validates numeric options", () => {
    assert.throws(() => new Rehabify(TEST_KEY, { timeout: 0 }), ConfigurationError);
    assert.throws(() => new Rehabify(TEST_KEY, { maxNetworkRetries: -1 }), ConfigurationError);
    assert.throws(() => new Rehabify(TEST_KEY, { baseUrl: "api.example.com" }), ConfigurationError);
  });

  test("VERSION matches package.json", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.equal(VERSION, pkg.version);
    assert.equal(Rehabify.VERSION, pkg.version);
  });
});

describe("requests", () => {
  test("sends auth, user agent, client version and JSON headers", async () => {
    server = await startServer((req, res) => send(res, 201, referral()));
    const rehabify = client({ appInfo: { name: "acme-hmo", version: "2.1.0", url: "https://acme.example" } });
    const created = await rehabify.referrals.create(createParams);
    const [req] = server.requests;
    assert.equal(req.method, "POST");
    assert.equal(req.path, "/v1/partners/referrals");
    assert.equal(req.headers.authorization, `Bearer ${TEST_KEY}`);
    assert.equal(req.headers["content-type"], "application/json");
    assert.equal(req.headers["x-rehabify-client-version"], `rehabify-node/${VERSION}`);
    assert.match(req.headers["user-agent"], new RegExp(`^rehabify-node/${VERSION} node/\\d+\\.\\d+\\.\\d+ acme-hmo/2\\.1\\.0 \\(https://acme\\.example\\)$`));
    assert.deepEqual(req.json, createParams);
    assert.equal(created.tracking_code, "RHB-4829173655");
    assert.equal(created.source, "api");
  });

  test("exposes response metadata without polluting JSON", async () => {
    server = await startServer((req, res) => send(res, 200, referral(), { "Idempotent-Replayed": "true" }));
    const result = await client().referrals.retrieve("RHB-4829173655");
    assert.match(result.lastResponse.requestId, /^req_test_/);
    assert.equal(result.lastResponse.environment, "sandbox");
    assert.equal(result.lastResponse.apiVersion, "v1");
    assert.equal(result.lastResponse.statusCode, 200);
    assert.equal(result.lastResponse.idempotentReplayed, true);
    assert.deepEqual(result.lastResponse.rateLimit, { limit: 10, remaining: 9, reset: 1791884113 });
    assert.equal(result.lastResponse.attempts, 1);
    assert.equal(JSON.stringify(result).includes("lastResponse"), false);
  });

  test("URL-encodes identifiers in the path", async () => {
    server = await startServer((req, res) => send(res, 200, referral()));
    await client().referrals.retrieve("HMO/REF 2026#1");
    assert.equal(server.requests[0].path, "/v1/partners/referrals/HMO%2FREF%202026%231");
    await assert.rejects(() => client().referrals.retrieve(""), TypeError);
  });

  test("serialises query parameters and dates", async () => {
    server = await startServer((req, res) => send(res, 200, { object: "list", data: [], has_more: false, next_cursor: null }));
    await client().referrals.list({
      limit: 50,
      status: "in_treatment",
      created_after: new Date("2026-10-01T00:00:00.000Z"),
      partner_reference: undefined,
    });
    assert.deepEqual(server.requests[0].query, { limit: "50", status: "in_treatment", created_after: "2026-10-01T00:00:00.000Z" });
    await client().sessions.list({ referral_id: "RHB-4829173655", from: "2026-10-01T00:00:00.000Z", to: new Date("2026-11-01T00:00:00Z") });
    assert.deepEqual(server.requests[1].query, {
      referral_id: "RHB-4829173655",
      from: "2026-10-01T00:00:00.000Z",
      to: "2026-11-01T00:00:00.000Z",
    });
  });

  test("covers every endpoint with the right method and path", async () => {
    const list = { object: "list", data: [], has_more: false, next_cursor: null };
    server = await startServer((req, res) => {
      if (req.path.endsWith("/pdf")) {
        res.writeHead(200, { "Content-Type": "application/pdf", "X-Request-Id": "req_pdf" });
        return res.end("%PDF-1.3\n");
      }
      if (req.path === "/v1/health") return send(res, 200, { object: "health", status: "ok", time: "2026-12-02T00:00:00.000Z", version: "v1", latency_ms: 12 });
      return send(res, req.method === "POST" ? 201 : 200, req.method === "GET" && !/\/(referrals|reports)\/|commercial/.test(req.path) ? list : { object: "x" });
    });
    const rh = client();
    await rh.referrals.create(createParams);
    await rh.referrals.list();
    await rh.referrals.retrieve("RHB-1");
    await rh.sessions.list();
    await rh.reports.retrieve("RHB-1");
    await rh.reports.pdf("RHB-1");
    await rh.providers.list({ city: "Lagos", mode: "in_person" });
    await rh.providers.search({ specialty: "Sports" });
    await rh.referralLinks.create();
    await rh.referralLinks.list({ limit: 10 });
    await rh.referralLinks.update("link_1", { status: "inactive" });
    await rh.commercial.retrieve();
    await rh.commissions.list({ billing_period: "2026-10" });
    await rh.eligibility.check({ member_id: "WH-123", requested_sessions: 6 });
    await rh.sandbox.advanceReferral("RHB-1", "booked");
    await rh.sandbox.triggerWebhook({ type: "referral.booked", referral_id: "RHB-1" });
    const health = await rh.health();
    assert.equal(health.latency_ms, 12);
    assert.deepEqual(
      server.requests.map((r) => `${r.method} ${r.path}`),
      [
        "POST /v1/partners/referrals",
        "GET /v1/partners/referrals",
        "GET /v1/partners/referrals/RHB-1",
        "GET /v1/partners/sessions",
        "GET /v1/partners/reports/RHB-1",
        "GET /v1/partners/reports/RHB-1/pdf",
        "GET /v1/partners/providers",
        "GET /v1/partners/providers/search",
        "POST /v1/partners/referral-links",
        "GET /v1/partners/referral-links",
        "PATCH /v1/partners/referral-links/link_1",
        "GET /v1/partners/commercial",
        "GET /v1/partners/commissions",
        "POST /v1/partners/eligibility",
        "POST /v1/sandbox/referrals/RHB-1/advance",
        "POST /v1/sandbox/trigger-webhook",
        "GET /v1/health",
      ]
    );
    const byPath = (method, path) => server.requests.find((r) => r.method === method && r.path === path);
    assert.deepEqual(byPath("POST", "/v1/partners/referral-links").json, {});
    assert.deepEqual(byPath("PATCH", "/v1/partners/referral-links/link_1").json, { status: "inactive" });
    assert.equal(byPath("PATCH", "/v1/partners/referral-links/link_1").headers["idempotency-key"], undefined);
    assert.deepEqual(byPath("POST", "/v1/sandbox/referrals/RHB-1/advance").json, { status: "booked" });
    assert.deepEqual(byPath("POST", "/v1/sandbox/trigger-webhook").json, { type: "referral.booked", referral_id: "RHB-1" });
    assert.equal(byPath("GET", "/v1/health").headers.authorization, undefined, "health is unauthenticated");
  });

  test("health() returns a degraded status (HTTP 503) instead of throwing, without retrying", async () => {
    server = await startServer((req, res) =>
      send(res, 503, { object: "health", status: "degraded", time: "2026-12-02T00:00:00.000Z", version: "v1", latency_ms: 5004 })
    );
    const health = await client().health();
    assert.equal(health.status, "degraded");
    assert.equal(health.lastResponse.statusCode, 503);
    assert.equal(server.requests.length, 1);
  });

  test("health() still throws on a non-JSON 503 (after retries)", async () => {
    server = await startServer((req, res) => send(res, 503, "<html>Service Unavailable</html>", { "Content-Type": "text/html" }));
    await assert.rejects(() => client().health(), APIError);
    assert.equal(server.requests.length, 3);
  });

  test("an error body on 503 is never treated as health", async () => {
    server = await startServer((req, res) => sendError(res, 503, "api_error", "service_unavailable", "down"));
    await assert.rejects(() => client({ maxNetworkRetries: 0 }).health(), (err) => err.code === "service_unavailable");
  });

  test("on('request'/'response') reports each attempt", async () => {
    server = await startServer(script((req, res) => sendError(res, 503, "api_error", "service_unavailable", "down"), (req, res) => send(res, 200, referral())));
    const seen = [];
    const rh = client();
    const onResponse = (e) => seen.push(`${e.attempt}:${e.status}`);
    rh.on("response", onResponse);
    await rh.referrals.retrieve("RHB-1");
    rh.off("response", onResponse);
    await rh.referrals.retrieve("RHB-1");
    assert.deepEqual(seen, ["1:503", "2:200"]);
  });
});

describe("idempotency and retries", () => {
  test("generates a UUID v4 Idempotency-Key and reuses it across retries", async () => {
    server = await startServer(
      script(
        (req, res) => sendError(res, 500, "api_error", "internal_error", "boom"),
        (req, res) => req.socket.destroy(),
        (req, res) => send(res, 201, referral())
      )
    );
    const created = await client().referrals.create(createParams);
    const keys = server.requests.map((r) => r.headers["idempotency-key"]);
    assert.equal(keys.length, 3);
    assert.match(keys[0], UUID_V4);
    assert.ok(keys.every((k) => k === keys[0]), "same key on every attempt");
    assert.equal(created.lastResponse.idempotencyKey, keys[0]);
    assert.equal(created.lastResponse.attempts, 3);
  });

  test("uses a caller-supplied Idempotency-Key and a fresh key per call", async () => {
    server = await startServer((req, res) => send(res, 201, referral()));
    const rh = client();
    await rh.referrals.create(createParams, { idempotencyKey: "my-key-123" });
    await rh.referrals.create(createParams);
    await rh.referrals.create(createParams);
    assert.equal(server.requests[0].headers["idempotency-key"], "my-key-123");
    assert.notEqual(server.requests[1].headers["idempotency-key"], server.requests[2].headers["idempotency-key"]);
  });

  test("GET requests carry no Idempotency-Key", async () => {
    server = await startServer((req, res) => send(res, 200, referral()));
    await client().referrals.retrieve("RHB-1");
    assert.equal(server.requests[0].headers["idempotency-key"], undefined);
  });

  for (const status of [500, 502, 503, 504]) {
    test(`retries ${status}`, async () => {
      server = await startServer(script((req, res) => send(res, status, "<html>bad gateway</html>", { "Content-Type": "text/html" }), (req, res) => send(res, 200, referral())));
      const result = await client().referrals.retrieve("RHB-1");
      assert.equal(result.lastResponse.attempts, 2);
    });
  }

  test("gives up after maxNetworkRetries and throws the last error", async () => {
    server = await startServer((req, res) => sendError(res, 503, "api_error", "service_unavailable", "Temporary outage"));
    await assert.rejects(() => client({ maxNetworkRetries: 3 }).referrals.retrieve("RHB-1"), (err) => {
      assert.ok(err instanceof APIError);
      assert.equal(err.code, "service_unavailable");
      return true;
    });
    assert.equal(server.requests.length, 4);
  });

  test("maxNetworkRetries: 0 (client or per request) disables retries", async () => {
    server = await startServer((req, res) => sendError(res, 500, "api_error", "internal_error", "boom"));
    await assert.rejects(() => client({ maxNetworkRetries: 0 }).referrals.retrieve("RHB-1"), APIError);
    assert.equal(server.requests.length, 1);
    await assert.rejects(() => client().referrals.retrieve("RHB-1", { maxNetworkRetries: 0 }), APIError);
    assert.equal(server.requests.length, 2);
  });

  test("never retries other 4xx or 501", async () => {
    const cases = [
      [400, "invalid_request_error", "invalid_parameter", InvalidRequestError],
      [401, "authentication_error", "invalid_api_key", AuthenticationError],
      [403, "permission_error", "sandbox_only", PermissionError],
      [404, "not_found_error", "referral_not_found", NotFoundError],
      [409, "conflict_error", "duplicate_partner_reference", ConflictError],
      [410, "invalid_request_error", "link_inactive", InvalidRequestError],
      [422, "invalid_request_error", "validation_error", InvalidRequestError],
      [501, "api_error", "feature_not_available", APIError],
    ];
    for (const [status, type, code, ErrorClass] of cases) {
      server = await startServer((req, res) => sendError(res, status, type, code, `${code} happened`));
      await assert.rejects(() => client().referrals.create(createParams), ErrorClass, `${status} → ${ErrorClass.name}`);
      assert.equal(server.requests.length, 1, `${status} must not be retried`);
      await server.close();
      server = undefined;
    }
  });

  test("retries 409 idempotency_request_in_progress with the same key", async () => {
    server = await startServer(
      script(
        (req, res) => sendError(res, 409, "conflict_error", "idempotency_request_in_progress", "still running"),
        (req, res) => send(res, 201, referral(), { "Idempotent-Replayed": "true" })
      )
    );
    const created = await client().referrals.create(createParams);
    assert.equal(server.requests.length, 2);
    assert.equal(server.requests[0].headers["idempotency-key"], server.requests[1].headers["idempotency-key"]);
    assert.equal(created.lastResponse.idempotentReplayed, true);
  });

  test("honours Retry-After on 429", async () => {
    server = await startServer(
      script(
        (req, res) => sendError(res, 429, "rate_limit_error", "rate_limit_exceeded", "slow down", {}, { "Retry-After": "1" }),
        (req, res) => send(res, 200, referral())
      )
    );
    const started = Date.now();
    await client().referrals.retrieve("RHB-1");
    const elapsed = Date.now() - started;
    assert.equal(server.requests.length, 2);
    assert.ok(elapsed >= 950, `waited ${elapsed} ms, expected about 1000 ms`);
  });

  test("does not sit on a long Retry-After lockout", async () => {
    server = await startServer((req, res) =>
      sendError(res, 429, "rate_limit_error", "rate_limit_exceeded", "Too many failed authentication attempts", {}, { "Retry-After": "600" })
    );
    await assert.rejects(() => client().referrals.retrieve("RHB-1"), (err) => {
      assert.ok(err instanceof RateLimitError);
      assert.equal(err.retryAfter, 600);
      return true;
    });
    assert.equal(server.requests.length, 1);
  });

  test("network errors are retried, then raised as APIConnectionError", async () => {
    server = await startServer((req) => req.socket.destroy());
    await assert.rejects(() => client({ maxNetworkRetries: 2 }).referrals.retrieve("RHB-1"), (err) => {
      assert.ok(err instanceof APIConnectionError);
      assert.ok(!(err instanceof APITimeoutError));
      assert.ok(err.cause, "keeps the underlying error");
      return true;
    });
    assert.equal(server.requests.length, 3);
  });

  test("timeouts raise APITimeoutError", async () => {
    server = await startServer(async (req, res) => {
      await new Promise((r) => setTimeout(r, 400));
      if (!res.destroyed) send(res, 200, referral());
    });
    await assert.rejects(() => client({ timeout: 50, maxNetworkRetries: 1 }).referrals.retrieve("RHB-1"), (err) => {
      assert.ok(err instanceof APITimeoutError);
      assert.ok(err instanceof APIConnectionError);
      assert.match(err.message, /timed out after 50 ms/);
      return true;
    });
    assert.equal(server.requests.length, 2);
  });

  test("an AbortSignal cancels the request without retrying", async () => {
    server = await startServer(async (req, res) => {
      await new Promise((r) => setTimeout(r, 300));
      if (!res.destroyed) send(res, 200, referral());
    });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    await assert.rejects(() => client().referrals.retrieve("RHB-1", { signal: controller.signal }), (err) => err.name === "AbortError");
    assert.equal(server.requests.length, 1);
  });
});

describe("errors", () => {
  test("maps every documented field", async () => {
    server = await startServer((req, res) =>
      sendError(res, 422, "invalid_request_error", "validation_error", "patient.phone must be a valid phone number.", { param: "patient.phone" })
    );
    await assert.rejects(() => client().referrals.create(createParams), (err) => {
      assert.ok(err instanceof InvalidRequestError);
      assert.equal(err.name, "InvalidRequestError");
      assert.equal(err.status, 422);
      assert.equal(err.statusCode, 422);
      assert.equal(err.type, "invalid_request_error");
      assert.equal(err.code, "validation_error");
      assert.equal(err.param, "patient.phone");
      assert.equal(err.message, "patient.phone must be a valid phone number.");
      assert.equal(err.requestId, "req_err_422_validation_error");
      assert.equal(err.docUrl, "https://docs.physioaroundme.com/getting-started/errors#validation_error");
      assert.equal(err.environment, "sandbox");
      assert.equal(err.headers["x-request-id"], "req_err_422_validation_error");
      assert.equal(err.raw.error.code, "validation_error");
      assert.match(err.rawBody, /"validation_error"/);
      return true;
    });
  });

  test("duplicate_partner_reference exposes existing", async () => {
    const existing = { id: "jd7f3k2m9x1q8w4e5r6t7y8u9i0o1p2a", tracking_code: "RHB-4829173655" };
    server = await startServer((req, res) =>
      sendError(res, 409, "conflict_error", "duplicate_partner_reference", "already exists", { existing })
    );
    await assert.rejects(() => client().referrals.create(createParams), (err) => {
      assert.ok(err instanceof ConflictError);
      assert.deepEqual(err.existing, existing);
      return true;
    });
  });

  test("non-JSON error bodies still map by status, with the request id from the header", async () => {
    server = await startServer((req, res) => send(res, 404, "Not Found", { "Content-Type": "text/plain", "X-Request-Id": "req_plain" }));
    await assert.rejects(() => client().referrals.retrieve("RHB-1"), (err) => {
      assert.ok(err instanceof NotFoundError);
      assert.equal(err.requestId, "req_plain");
      assert.equal(err.code, undefined);
      assert.match(err.message, /HTTP 404/);
      return true;
    });
  });

  test("invalid JSON on success raises APIError", async () => {
    server = await startServer((req, res) => send(res, 200, "{not json"));
    await assert.rejects(() => client().referrals.retrieve("RHB-1"), (err) => err instanceof APIError && /Invalid JSON/.test(err.message));
  });

  test("Rehabify.errors exposes the classes", () => {
    assert.equal(Rehabify.errors.RateLimitError, RateLimitError);
    assert.equal(Rehabify.errors.SignatureVerificationError.name, "SignatureVerificationError");
  });
});

describe("reports.pdf", () => {
  test("returns the PDF bytes as a Buffer", async () => {
    const pdf = Buffer.from("%PDF-1.3\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n", "latin1");
    server = await startServer((req, res) => {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="rehabify-report-RHB-4829173655.pdf"',
        "Content-Length": String(pdf.length),
        "X-Request-Id": "req_pdf_1",
        "X-Rehabify-Environment": "sandbox",
      });
      res.end(pdf);
    });
    const file = await client().reports.pdf("RHB-4829173655");
    assert.ok(Buffer.isBuffer(file));
    assert.ok(file.equals(pdf), "bytes are unchanged");
    assert.equal(file.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(file.filename, "rehabify-report-RHB-4829173655.pdf");
    assert.equal(file.lastResponse.requestId, "req_pdf_1");
    assert.match(server.requests[0].headers.accept, /application\/pdf/);
  });

  test("maps a JSON error from the PDF endpoint", async () => {
    server = await startServer((req, res) => sendError(res, 404, "not_found_error", "referral_not_found", "No referral"));
    await assert.rejects(() => client().reports.pdf("RHB-0000000000"), NotFoundError);
  });
});

after(async () => {
  await server?.close();
});
