# Changelog

All notable changes to `@rehabify/node` are documented here. This project follows [Semantic Versioning](https://semver.org).

## 1.0.0 (2026-12-02)

First release, for the Rehabify Partner API v1.

- `Rehabify` client for every partner endpoint: referrals (create, list, retrieve), sessions, progress reports (JSON and PDF), providers (list and search), referral links (create, list, update), commercial terms, commissions, eligibility (sandbox preview), sandbox helpers (advance a referral, trigger a webhook) and `health()`.
- Automatic retries with exponential backoff and full jitter for network errors, timeouts, `409 idempotency_request_in_progress`, `429` (honours `Retry-After`) and `500`/`502`/`503`/`504`.
- Automatic `Idempotency-Key` (UUID v4) on every `POST`, reused across retries; pass your own with `{ idempotencyKey }`.
- Typed errors: `InvalidRequestError`, `AuthenticationError`, `PermissionError`, `NotFoundError`, `ConflictError`, `RateLimitError`, `APIError`, `APIConnectionError`, `APITimeoutError`, `SignatureVerificationError`, `ConfigurationError`.
- Auto-pagination with `for await`, `autoPagingEach` and `autoPagingToArray`.
- Webhook helpers: `constructEvent`, `verifyHeader`, `generateTestHeader`, with multiple `v1` signatures and secret rotation.
- `lastResponse` metadata (request id, environment, API version, rate limit, idempotency) on every result.
- TypeScript types for every resource, parameter object and webhook event. ES modules and CommonJS. No runtime dependencies. Node.js 18+.
