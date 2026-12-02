# @rehabify/node

The official Node.js SDK for the [Rehabify Partner API](https://docs.physioaroundme.com) (v1).

- Typed resources for referrals, sessions, progress reports, providers, referral links, commercial terms, commissions, eligibility and the sandbox.
- Automatic retries with exponential backoff, and an `Idempotency-Key` on every `POST` that stays the same across retries.
- Typed errors, auto-pagination and webhook signature verification.
- Zero runtime dependencies. Node.js 18 or later. ES modules and CommonJS. TypeScript types included.

## Install

```bash
npm install https://physioaroundme.com/sdk/rehabify-node-1.0.0.tgz
```

The package will be published to npm as `@rehabify/node` later. Then you can run `npm install @rehabify/node`. Your code doesn't change.

## Quickstart

Create a sandbox key in the [Partner Portal](https://partners.physioaroundme.com) under **Developers → API keys**, and keep it in an environment variable:

```bash
export REHABIFY_API_KEY="sk_test_..."
```

```js
// quickstart.mjs
import Rehabify from "@rehabify/node";

const rehabify = new Rehabify(process.env.REHABIFY_API_KEY);

// +2348000000003 is a sandbox magic number: it moves through a full care journey in about 35 seconds.
const referral = await rehabify.referrals.create({
  partner_reference: "QUICKSTART-001",
  patient: { first_name: "Adeola", last_name: "Balogun", phone: "+2348000000003" },
  clinical: { condition: "Lower back pain", recommended_sessions: 6 },
  consent: { granted: true, method: "electronic" },
});
console.log(referral.tracking_code, referral.status, referral.links.whatsapp_intake_url);

// Read it back by id, tracking code or your partner_reference
const again = await rehabify.referrals.retrieve("QUICKSTART-001");
console.log(again.status);

// List referrals, newest first
for await (const r of rehabify.referrals.list({ status: "in_treatment", limit: 50 })) {
  console.log(r.tracking_code, r.sessions.completed, "/", r.sessions.total);
}
```

CommonJS works too:

```js
const { Rehabify } = require("@rehabify/node");
const rehabify = new Rehabify(process.env.REHABIFY_API_KEY);
```

API keys are server-side secrets. Never use them in a browser or mobile app. The client refuses publishable `pk_` keys.

## Methods

| Method | Endpoint |
| :--- | :--- |
| `referrals.create(params, options?)` | `POST /partners/referrals` |
| `referrals.list(params?, options?)` | `GET /partners/referrals` (cursor-paginated) |
| `referrals.retrieve(id, options?)` | `GET /partners/referrals/{id}` |
| `sessions.list(params?, options?)` | `GET /partners/sessions` (single page) |
| `reports.retrieve(id, options?)` | `GET /partners/reports/{id}` |
| `reports.pdf(id, options?)` | `GET /partners/reports/{id}/pdf`, resolves to a `Buffer` |
| `providers.list(params?, options?)` | `GET /partners/providers` (single page) |
| `providers.search(params?, options?)` | `GET /partners/providers/search` (same filters as `list`) |
| `referralLinks.create(params?, options?)` | `POST /partners/referral-links` |
| `referralLinks.list(params?, options?)` | `GET /partners/referral-links` (cursor-paginated) |
| `referralLinks.update(id, { status }, options?)` | `PATCH /partners/referral-links/{id}` |
| `commercial.retrieve(options?)` | `GET /partners/commercial` |
| `commissions.list(params?, options?)` | `GET /partners/commissions` (cursor-paginated) |
| `eligibility.check(params, options?)` | `POST /partners/eligibility` (sandbox preview) |
| `sandbox.advanceReferral(id, status, options?)` | `POST /sandbox/referrals/{id}/advance` |
| `sandbox.triggerWebhook({ type, referral_id? }, options?)` | `POST /sandbox/trigger-webhook` |
| `health(options?)` | `GET /health` (no API key sent) |
| `Rehabify.webhooks.constructEvent(...)` | Verify and parse a webhook |

Request and response field names are exactly the API's (snake_case). See the [API reference](https://docs.physioaroundme.com/api-reference) for every field.

## Pagination

`list()` methods return a promise for one page that you can also iterate:

```js
// One page
const page = await rehabify.referrals.list({ limit: 25 });
console.log(page.data.length, page.has_more, page.next_cursor);

// Every page (fetched as you go)
for await (const referral of rehabify.referrals.list({ limit: 100, created_after: new Date("2026-10-01") })) {
  // ...
}

// Helpers
const firstThousand = await rehabify.commissions.list({ billing_period: "2026-10" }).autoPagingToArray({ limit: 1000 });
await rehabify.referralLinks.list().autoPagingEach((link) => {
  console.log(link.url, link.stats.clicks);
  // return false to stop early
});
```

Referrals, referral links and commissions use cursors. Sessions and providers return a single page (`next_cursor` is always `null`), so iteration stops after one page. If `has_more` is `true` there, narrow your filters.

Timestamps you send (`created_after`, `from`, `to`, `expires_at`, `consent.captured_at`) can be ISO-8601 strings or `Date` objects.

## Errors

Every error extends `RehabifyError`:

| Class | When |
| :--- | :--- |
| `InvalidRequestError` | 400, 410, 422: fix the request |
| `AuthenticationError` | 401: missing, unknown or revoked key |
| `PermissionError` | 403: `partner_inactive`, `production_access_required`, `sandbox_only` |
| `NotFoundError` | 404 |
| `ConflictError` | 409, with `existing` on `duplicate_partner_reference` |
| `RateLimitError` | 429, with `retryAfter` in seconds |
| `APIError` | 5xx, including 501 `feature_not_available` |
| `APIConnectionError` | No response: DNS, TCP, TLS or connection reset |
| `APITimeoutError` | The request timed out (a subclass of `APIConnectionError`) |
| `SignatureVerificationError` | A webhook signature didn't verify |
| `ConfigurationError` | The client was set up wrongly, for example with a `pk_` key |

Each API error has `status`, `type`, `code`, `message`, `param`, `requestId`, `docUrl`, `headers`, `raw` (parsed JSON) and `rawBody`.

```js
import Rehabify, { ConflictError, InvalidRequestError } from "@rehabify/node";

try {
  await rehabify.referrals.create(params);
} catch (err) {
  if (err instanceof ConflictError && err.code === "duplicate_partner_reference") {
    const existing = await rehabify.referrals.retrieve(err.existing.id);
  } else if (err instanceof InvalidRequestError) {
    console.error(`${err.code} on ${err.param}: ${err.message} (request ${err.requestId})`);
  } else {
    throw err;
  }
}
```

Branch on `err.code`, not on the message. Log `err.requestId` and quote it to support.

## Retries

The client retries, with exponential backoff and full jitter:

- network errors and timeouts
- `409 idempotency_request_in_progress`
- `429`, waiting at least `Retry-After` (a `Retry-After` over 60 seconds is thrown straight away)
- `500`, `502`, `503` and `504`

It never retries other `4xx` responses or `501`. The default is 2 retries. Change it for the client or for one request:

```js
const rehabify = new Rehabify(process.env.REHABIFY_API_KEY, { maxNetworkRetries: 4 });
await rehabify.referrals.retrieve("RHB-4829173655", { maxNetworkRetries: 0 });
```

## Idempotency

Every `POST` gets an `Idempotency-Key` (a UUID v4). The same key is sent on every retry of that call, so a retried request never creates a duplicate. Each new call gets a new key.

To make a create safe across process restarts, generate the key yourself, store it with your pending record, and pass it in:

```js
import { randomUUID } from "node:crypto";

const key = pending.idempotencyKey ?? randomUUID(); // save it with the pending record
const referral = await rehabify.referrals.create(params, { idempotencyKey: key });
console.log(referral.lastResponse.idempotentReplayed); // true when Rehabify replayed an earlier response
```

Use a new key whenever the request body changes. Reusing a key with a different body returns `422 idempotency_key_reused`.

## Webhooks

Verify every delivery against the **raw** request body with your environment's `whsec_` secret. `constructEvent` checks the `X-Rehabify-Signature` header (constant-time comparison, any of several `v1` values, timestamp within 300 seconds) and returns the parsed, typed event. It throws `SignatureVerificationError` otherwise.

### Express

```js
import express from "express";
import Rehabify from "@rehabify/node";

const app = express();

// express.raw() keeps the exact bytes that were signed. Register this route before express.json().
app.post("/webhooks/rehabify", express.raw({ type: "application/json" }), (req, res) => {
  let event;
  try {
    event = Rehabify.webhooks.constructEvent(req.body, req.get("X-Rehabify-Signature"), process.env.REHABIFY_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).send(err.message);
  }

  switch (event.type) {
    case "referral.booked":
      console.log("Booked", event.data.referral.tracking_code, event.data.referral.provider?.name);
      break;
    case "ping":
      console.log(event.data.message);
      break;
    default:
      // Ignore event types you don't handle
  }
  res.sendStatus(200);
});
```

### Next.js (App Router)

```ts
// app/api/webhooks/rehabify/route.ts
import Rehabify from "@rehabify/node";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rawBody = await request.text();
  try {
    const event = Rehabify.webhooks.constructEvent(
      rawBody,
      request.headers.get("x-rehabify-signature"),
      process.env.REHABIFY_WEBHOOK_SECRET!
    );
    // Deduplicate on event.id, order by event.data.sequence, then queue the work.
    console.log("Verified", event.id, event.type);
    return new Response(null, { status: 200 });
  } catch {
    return new Response("invalid signature", { status: 400 });
  }
}
```

While you rotate the secret, pass both: `constructEvent(body, header, [newSecret, oldSecret])`.

### Testing your handler

```js
const payload = JSON.stringify({ id: "evt_test_1", object: "event", type: "ping", api_version: "2026-10-01", created_at: new Date().toISOString(), environment: "sandbox", data: { message: "hi", referral: {} } });
const header = Rehabify.webhooks.generateTestHeader({ payload, secret: "whsec_test" });
// POST payload to your handler with the X-Rehabify-Signature: header
```

In sandbox you can also have Rehabify send a real signed event:

```js
await rehabify.sandbox.triggerWebhook({ type: "referral.booked", referral_id: referral.id });
await rehabify.sandbox.advanceReferral(referral.id, "booked");
```

## Response metadata

Every returned object (and every page, and the PDF `Buffer`) has a non-enumerable `lastResponse`:

```js
const referral = await rehabify.referrals.retrieve("RHB-4829173655");
referral.lastResponse.requestId;          // "req_5f2c9a1b7d3e4f60a1b2c3d4"
referral.lastResponse.environment;        // "sandbox" | "live"
referral.lastResponse.apiVersion;         // "v1"
referral.lastResponse.rateLimit;          // { limit, remaining, reset }
referral.lastResponse.idempotentReplayed; // POST only
referral.lastResponse.attempts;           // 1 when no retry was needed
```

`lastResponse` is not part of `JSON.stringify(referral)`.

To log every request, subscribe to events:

```js
rehabify.on("response", (e) => console.log(e.method, e.path, e.status, e.requestId, `${e.elapsedMs}ms`, `attempt ${e.attempt}`));
```

## Progress report PDF

```js
import { writeFile } from "node:fs/promises";

const pdf = await rehabify.reports.pdf("RHB-4829173655");
await writeFile(pdf.filename ?? "report.pdf", pdf);
```

## Configuration

```js
const rehabify = new Rehabify(process.env.REHABIFY_API_KEY, {
  baseUrl: "https://api.physioaroundme.com/v1", // or https://physioaroundme.com/api/v1
  timeout: 30_000,         // ms, per attempt
  maxNetworkRetries: 2,
  appInfo: { name: "acme-hmo-portal", version: "3.2.0", url: "https://acme.example" }, // added to the User-Agent
  headers: {},             // sent with every request
  fetch: customFetch,      // e.g. for a proxy, or for tests
});
```

| Option | Default | |
| :--- | :--- | :--- |
| `baseUrl` | `https://api.physioaroundme.com/v1` | |
| `timeout` | `30000` | Milliseconds, per attempt |
| `maxNetworkRetries` | `2` | |
| `fetch` | global `fetch` | Any function with the `fetch` signature |
| `appInfo` | none | Identifies your integration in the `User-Agent` |
| `headers` | `{}` | Extra headers on every request |
| `retryInitialDelay` / `retryMaxDelay` | `500` / `8000` | Backoff bounds in milliseconds |
| `maxRetryAfter` | `60` | Seconds. A longer `Retry-After` is thrown, not waited for |

Per-request options (last argument of every method): `idempotencyKey`, `timeout`, `maxNetworkRetries`, `signal` (an `AbortSignal`) and `headers`.

The client sends `Authorization: Bearer <key>`, `User-Agent: rehabify-node/1.0.0 node/<version>` and `X-Rehabify-Client-Version: rehabify-node/1.0.0`. `client.environment` is `"sandbox"` or `"live"`, from the key prefix.

## TypeScript

Types for every resource, parameter object and webhook event ship with the package. `WebhookEvent` is a union you can narrow on `type`:

```ts
import type { Referral, ReferralCreateParams, WebhookEvent } from "@rehabify/node";

function handle(event: WebhookEvent) {
  if (event.type === "ping") return event.data.message;
  return event.data.referral.status; // a referral event
}
```

## Versioning

This SDK follows [Semantic Versioning](https://semver.org). Version 1.x targets the v1 API (`https://api.physioaroundme.com/v1`). New API fields and endpoints arrive in minor releases. Breaking changes only come with a new major version. See [CHANGELOG.md](./CHANGELOG.md).

## Support

Email [partners@physioaroundme.com](mailto:partners@physioaroundme.com) with the `requestId` of the failing call.

## License

MIT
