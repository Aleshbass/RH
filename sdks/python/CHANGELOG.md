# Changelog

All notable changes to the `rehabify` Python package are documented here. This project follows [Semantic Versioning](https://semver.org).

## 1.0.0 (2026-12-02)

First release, for the Rehabify Partner API v1.

- `Rehabify` client for every partner endpoint: referrals (create, list, retrieve), sessions, progress reports (JSON and PDF), providers (list and search), referral links (create, list, update), commercial terms, commissions, eligibility (sandbox preview), sandbox helpers (advance a referral, trigger a webhook) and `health()`.
- Automatic retries with exponential backoff and full jitter for network errors, timeouts, `409 idempotency_request_in_progress`, `429` (honours `Retry-After`) and `500`/`502`/`503`/`504`.
- Automatic `Idempotency-Key` (UUID v4) on every `POST`, reused across retries; pass your own with `idempotency_key=`.
- Typed errors: `InvalidRequestError`, `AuthenticationError`, `PermissionError` (alias `PermissionDeniedError`), `NotFoundError`, `ConflictError`, `RateLimitError`, `APIError`, `APIConnectionError`, `APITimeoutError`, `SignatureVerificationError`, `ConfigurationError`.
- Auto-pagination with `list_auto_paging()` and `ListObject.auto_paging_iter()`.
- Webhook helpers: `Webhook.construct_event`, `WebhookSignature.verify_header`, `Webhook.generate_test_header`, with multiple `v1` signatures and secret rotation.
- `last_response` metadata (request id, environment, API version, rate limit, idempotency) on every result.
- Typed response objects (dicts with attribute access) and `TypedDict` parameters; ships `py.typed`. Standard library only. Python 3.8+.
