# rehabify

The official Python SDK for the [Rehabify Partner API](https://docs.physioaroundme.com) (v1).

- Typed resources for referrals, sessions, progress reports, providers, referral links, commercial terms, commissions, eligibility and the sandbox.
- Automatic retries with exponential backoff, and an `Idempotency-Key` on every `POST` that stays the same across retries.
- Typed errors, auto-pagination and webhook signature verification.
- Standard library only (no dependencies). Python 3.8 or later. Ships type hints (`py.typed`).

## Install

```bash
pip install https://physioaroundme.com/sdk/rehabify-1.0.0-py3-none-any.whl
```

The package will be published to PyPI as `rehabify` later. Then you can run `pip install rehabify`. Your code doesn't change.

## Quickstart

Create a sandbox key in the [Partner Portal](https://partners.physioaroundme.com) under **Developers → API keys**, and keep it in an environment variable:

```bash
export REHABIFY_API_KEY="sk_test_..."
```

```python
import os

from rehabify import Rehabify

client = Rehabify(os.environ["REHABIFY_API_KEY"])

# +2348000000003 is a sandbox magic number: it moves through a full care journey in about 35 seconds.
referral = client.referrals.create(
    partner_reference="QUICKSTART-001",
    patient={"first_name": "Adeola", "last_name": "Balogun", "phone": "+2348000000003"},
    clinical={"condition": "Lower back pain", "recommended_sessions": 6},
    consent={"granted": True, "method": "electronic"},
)
print(referral.tracking_code, referral.status, referral.links.whatsapp_intake_url)

# Read it back by id, tracking code or your partner_reference
again = client.referrals.retrieve("QUICKSTART-001")
print(again.status)

# List referrals, newest first, across every page
for r in client.referrals.list_auto_paging(status="in_treatment", limit=50):
    print(r.tracking_code, r.sessions.completed, "/", r.sessions.total)
```

Results are `dict` subclasses, so `referral["tracking_code"]`, `referral.tracking_code` and `json.dumps(referral)` all work.

API keys are server-side secrets. Never use them in a browser or mobile app. The client refuses publishable `pk_` keys.

## Methods

| Method | Endpoint |
| :--- | :--- |
| `referrals.create(*, patient, consent, partner_reference=, clinical=, care=, billing_mode=, metadata=, idempotency_key=)` | `POST /partners/referrals` |
| `referrals.list(*, limit=, cursor=, status=, partner_reference=, created_after=, created_before=)` | `GET /partners/referrals` |
| `referrals.list_auto_paging(...)` | Every page of `referrals.list` |
| `referrals.retrieve(id)` | `GET /partners/referrals/{id}` |
| `sessions.list(*, referral_id=, status=, from_=, to=, limit=)` | `GET /partners/sessions` (single page) |
| `reports.retrieve(id)` | `GET /partners/reports/{id}` |
| `reports.pdf(id)` | `GET /partners/reports/{id}/pdf`, returns `bytes` |
| `providers.list(*, city=, state=, specialty=, mode=, limit=)` | `GET /partners/providers` (single page) |
| `providers.search(...)` | `GET /partners/providers/search` (same filters as `list`) |
| `referral_links.create(*, campaign_name=, service_scope=, default_care_mode=, expires_at=, idempotency_key=)` | `POST /partners/referral-links` |
| `referral_links.list(*, limit=, cursor=)` / `list_auto_paging(...)` | `GET /partners/referral-links` |
| `referral_links.update(id, *, status)` | `PATCH /partners/referral-links/{id}` |
| `commercial.retrieve()` | `GET /partners/commercial` |
| `commissions.list(*, status=, billing_period=, limit=, cursor=)` / `list_auto_paging(...)` | `GET /partners/commissions` |
| `eligibility.check(*, member_id, hmo_code=, requested_sessions=)` | `POST /partners/eligibility` (sandbox preview) |
| `sandbox.advance_referral(id, status)` | `POST /sandbox/referrals/{id}/advance` |
| `sandbox.trigger_webhook(type, *, referral_id=)` | `POST /sandbox/trigger-webhook` |
| `health()` | `GET /health` (no API key sent) |
| `rehabify.Webhook.construct_event(payload, sig_header, secret)` | Verify and parse a webhook |

Every method also takes `request_options={"timeout": ..., "max_network_retries": ..., "headers": {...}}`. Field names are exactly the API's. See the [API reference](https://docs.physioaroundme.com/api-reference) for every field. `from_` is sent as the `from` query parameter.

## Pagination

```python
# One page
page = client.referrals.list(limit=25)
print(len(page.data), page.has_more, page.next_cursor)

# Every page (fetched lazily)
for referral in page.auto_paging_iter():
    ...

# Or directly
total = sum(c.net_payable_kobo for c in client.commissions.list_auto_paging(billing_period="2026-10", status="approved"))
```

Referrals, referral links and commissions use cursors. Sessions and providers return a single page (`next_cursor` is always `None`). If `has_more` is `True` there, narrow your filters.

Timestamps you send (`created_after`, `from_`, `to`, `expires_at`, `consent["captured_at"]`) can be ISO-8601 strings or `datetime` objects. Naive datetimes are treated as UTC.

## Errors

Every error derives from `rehabify.RehabifyError`:

| Class | When |
| :--- | :--- |
| `InvalidRequestError` | 400, 410, 422: fix the request |
| `AuthenticationError` | 401: missing, unknown or revoked key |
| `PermissionError` (alias `PermissionDeniedError`) | 403: `partner_inactive`, `production_access_required`, `sandbox_only` |
| `NotFoundError` | 404 |
| `ConflictError` | 409, with `existing` on `duplicate_partner_reference` |
| `RateLimitError` | 429, with `retry_after` in seconds |
| `APIError` | 5xx, including 501 `feature_not_available` |
| `APIConnectionError` | No response: DNS, TCP, TLS or a dropped connection |
| `APITimeoutError` | The request timed out (a subclass of `APIConnectionError`) |
| `SignatureVerificationError` | A webhook signature didn't verify |
| `ConfigurationError` | The client was set up wrongly, for example with a `pk_` key (also a `ValueError`) |

Each API error has `status`, `type`, `code`, `message`, `param`, `request_id`, `doc_url`, `headers`, `http_body` and `json_body`.

```python
import rehabify

try:
    client.referrals.create(**params)
except rehabify.ConflictError as err:
    if err.code == "duplicate_partner_reference":
        existing = client.referrals.retrieve(err.existing["id"])
except rehabify.InvalidRequestError as err:
    print(f"{err.code} on {err.param}: {err.message} (request {err.request_id})")
```

Branch on `err.code`, not on the message. Log `err.request_id` and quote it to support.

## Retries

The client retries, with exponential backoff and full jitter:

- network errors and timeouts
- `409 idempotency_request_in_progress`
- `429`, waiting at least `Retry-After` (a `Retry-After` over 60 seconds is raised straight away)
- `500`, `502`, `503` and `504`

It never retries other `4xx` responses or `501`. The default is 2 retries:

```python
client = Rehabify(os.environ["REHABIFY_API_KEY"], max_network_retries=4)
client.referrals.retrieve("RHB-4829173655", request_options={"max_network_retries": 0})
```

## Idempotency

Every `POST` gets an `Idempotency-Key` (a UUID v4). The same key is sent on every retry of that call, so a retried request never creates a duplicate. Each new call gets a new key.

To make a create safe across process restarts, generate the key yourself, store it with your pending record, and pass it in:

```python
import uuid

key = pending.idempotency_key or str(uuid.uuid4())  # save it with the pending record
referral = client.referrals.create(idempotency_key=key, **params)
print(referral.last_response.idempotent_replayed)  # True when Rehabify replayed an earlier response
```

Use a new key whenever the request body changes. Reusing a key with a different body returns `422 idempotency_key_reused`.

## Webhooks

Verify every delivery against the **raw** request body with your environment's `whsec_` secret. `construct_event` checks the `X-Rehabify-Signature` header (constant-time comparison, any of several `v1` values, timestamp within 300 seconds) and returns the parsed event. It raises `SignatureVerificationError` otherwise.

### Flask

```python
import os

from flask import Flask, abort, request
import rehabify

app = Flask(__name__)
SECRET = os.environ["REHABIFY_WEBHOOK_SECRET"]  # whsec_... for this environment


@app.post("/webhooks/rehabify")
def rehabify_webhook():
    try:
        event = rehabify.Webhook.construct_event(request.get_data(), request.headers.get("X-Rehabify-Signature"), SECRET)
    except rehabify.SignatureVerificationError:
        abort(400)
    if event.type == "referral.booked":
        print("Booked", event.data.referral.tracking_code)
    return "", 200
```

### FastAPI

```python
import os

from fastapi import FastAPI, HTTPException, Request
import rehabify

app = FastAPI()
SECRET = os.environ["REHABIFY_WEBHOOK_SECRET"]


@app.post("/webhooks/rehabify")
async def rehabify_webhook(request: Request):
    raw_body = await request.body()  # raw bytes: don't declare a Pydantic body model here
    try:
        event = rehabify.Webhook.construct_event(raw_body, request.headers.get("x-rehabify-signature"), SECRET)
    except rehabify.SignatureVerificationError:
        raise HTTPException(status_code=400, detail="invalid signature")
    # Deduplicate on event.id, order by event.data.sequence, then queue the work.
    return {"received": True}
```

### Django

```python
import os

from django.http import HttpResponse, HttpResponseBadRequest
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
import rehabify

SECRET = os.environ["REHABIFY_WEBHOOK_SECRET"]


@csrf_exempt
@require_POST
def rehabify_webhook(request):
    try:
        event = rehabify.Webhook.construct_event(request.body, request.headers.get("X-Rehabify-Signature"), SECRET)
    except rehabify.SignatureVerificationError:
        return HttpResponseBadRequest("invalid signature")
    print("Verified", event.id, event.type)
    return HttpResponse(status=200)
```

While you rotate the secret, pass both: `construct_event(body, header, [new_secret, old_secret])`.

### Testing your handler

```python
import json

payload = json.dumps({"id": "evt_test_1", "object": "event", "type": "ping", "data": {"message": "hi", "referral": {}}})
header = rehabify.Webhook.generate_test_header(payload, "whsec_test")
# POST payload to your handler with the X-Rehabify-Signature header
```

In sandbox you can also have Rehabify send a real signed event:

```python
client.sandbox.trigger_webhook("referral.booked", referral_id=referral.id)
client.sandbox.advance_referral(referral.id, "booked")
```

## Response metadata

Every returned object (and every page, and the PDF bytes) has `last_response`:

```python
referral = client.referrals.retrieve("RHB-4829173655")
meta = referral.last_response
meta.request_id           # "req_5f2c9a1b7d3e4f60a1b2c3d4"
meta.environment          # "sandbox" or "live"
meta.api_version          # "v1"
meta.rate_limit.remaining
meta.idempotent_replayed  # POST only
meta.attempts             # 1 when no retry was needed
```

`last_response` is an attribute, not a key, so it isn't part of `json.dumps(referral)`.

## Progress report PDF

```python
pdf = client.reports.pdf("RHB-4829173655")
pdf.save(pdf.filename or "report.pdf")  # pdf is bytes, with .filename and .content_type
```

## Configuration

```python
client = Rehabify(
    os.environ["REHABIFY_API_KEY"],
    base_url="https://api.physioaroundme.com/v1",  # or https://physioaroundme.com/api/v1
    timeout=30.0,              # seconds, per attempt
    max_network_retries=2,
    app_info={"name": "acme-hmo-portal", "version": "3.2.0", "url": "https://acme.example"},  # added to the User-Agent
    default_headers={},        # sent with every request
    http_client=None,          # a custom transport (subclass rehabify.HTTPClient)
)
```

| Option | Default | |
| :--- | :--- | :--- |
| `base_url` | `https://api.physioaroundme.com/v1` | |
| `timeout` | `30.0` | Seconds, per attempt |
| `max_network_retries` | `2` | |
| `http_client` | `UrllibHTTPClient()` | Honours `HTTPS_PROXY` |
| `app_info` | none | Identifies your integration in the `User-Agent` |
| `default_headers` | `{}` | Extra headers on every request |
| `retry_initial_delay` / `retry_max_delay` | `0.5` / `8.0` | Backoff bounds in seconds |
| `max_retry_after` | `60.0` | Seconds. A longer `Retry-After` is raised, not waited for |

The client sends `Authorization: Bearer <key>`, `User-Agent: rehabify-python/1.0.0 python/<version>` and `X-Rehabify-Client-Version: rehabify-python/1.0.0`. `client.environment` is `"sandbox"` or `"live"`, from the key prefix.

The client is synchronous and thread-safe. In async frameworks, call it from a worker thread (for example `await asyncio.to_thread(client.referrals.retrieve, "RHB-...")`). Webhook verification is pure CPU work and safe to call anywhere.

## Typing

Response classes live in `rehabify.types` (`Referral`, `Session`, `Report`, `Provider`, `ReferralLink`, `CommercialTerms`, `Commission`, `EligibilityResult`, `WebhookEvent`, ...) and declare every documented field, so editors and type checkers know `referral.patient.phone` is `Optional[str]`. Request parameters are `TypedDict`s (`PatientParams`, `ClinicalParams`, `CareParams`, `ConsentParams`).

## Versioning

This SDK follows [Semantic Versioning](https://semver.org). Version 1.x targets the v1 API (`https://api.physioaroundme.com/v1`). New API fields and endpoints arrive in minor releases. Breaking changes only come with a new major version. See [CHANGELOG.md](https://github.com/Aleshbass/RH/blob/main/sdks/python/CHANGELOG.md).

## Support

Email [partners@physioaroundme.com](mailto:partners@physioaroundme.com) with the `request_id` of the failing call.

## License

MIT
