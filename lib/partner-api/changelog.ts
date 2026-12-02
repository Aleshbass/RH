/**
 * Partner API changelog — the single source for the docs page (/docs/changelog), the RSS feed
 * (docs.physioaroundme.com/changelog.xml) and the JSON feed (GET /v1/changelog).
 *
 * Add an entry for every change a partner could notice: new endpoints or fields, behaviour
 * changes, deprecations, removals, fixes to documented behaviour and security changes.
 * Newest first. `id` is permanent (it is the RSS guid and the page anchor).
 * `text` may use `backticks` for code and [label](/docs/...) links.
 * tests/partner-api/contract.test.mjs checks the shape and order.
 */
export type ChangeKind = "added" | "changed" | "deprecated" | "removed" | "fixed" | "security";

export interface ChangelogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  summary: string;
  /** True only if an existing integration could break. Breaking changes follow the versioning policy. */
  breaking: boolean;
  changes: Array<{ kind: ChangeKind; text: string }>;
}

export const API_CHANGELOG: ChangelogEntry[] = [
  {
    id: "2026-12-02-developer-platform",
    date: "2026-12-02",
    title: "Self-serve sandbox, website widget, SDKs and a status page",
    summary:
      "Sign up and get a sandbox key straight away, embed a referral form with a publishable key, use the official Node.js and Python SDKs, and follow uptime at status.physioaroundme.com.",
    breaking: false,
    changes: [
      { kind: "added", text: "Self-serve sandbox: `sk_test_` keys, sandbox webhooks and sandbox links work as soon as your organisation signs up. Live access still needs approval. See [Authentication](/docs/getting-started/authentication)." },
      { kind: "added", text: "Publishable keys (`pk_test_…`, `pk_live_…`) with allowed origins, for code that runs in a browser. See [Embed widget](/docs/sdks-widgets/embed-widget)." },
      { kind: "added", text: "Embeddable referral widget at `https://physioaroundme.com/widget/v1.js`, and the `POST /v1/widget/leads` and `GET /v1/widget/config` endpoints behind it." },
      { kind: "added", text: "`@rehabify/react` component package. See [React components](/docs/sdks-widgets/react-component)." },
      { kind: "added", text: "Official server SDKs for [Node.js](/docs/sdks-widgets/node) and [Python](/docs/sdks-widgets/python), with retries, idempotency keys, pagination and webhook verification built in." },
      { kind: "added", text: "`GET /v1/health` (no key needed) and the public status page at status.physioaroundme.com, with `GET /v1/status` and an RSS feed of incidents. See [Status & uptime](/docs/getting-started/status)." },
      { kind: "added", text: "`source` on the referral object: `api`, `portal`, `referral_link`, `widget` or `doctor`." },
      { kind: "added", text: "`X-Rehabify-Api-Version: v1` header on every response." },
      { kind: "added", text: "Postman collection and environment, generated from the OpenAPI document. See [Postman & OpenAPI](/docs/api-reference/postman)." },
      { kind: "added", text: "This changelog, its [RSS feed](https://docs.physioaroundme.com/changelog.xml), and the [versioning and deprecation policy](/docs/getting-started/versioning)." },
      { kind: "fixed", text: "The OpenAPI document now describes every public endpoint, including `GET /partners/providers/search` and `POST /public/referral-links/{public_code}/click`." },
      { kind: "fixed", text: "Requests to `api.physioaroundme.com` lost their query string, so `limit`, `cursor` and list filters were ignored there (they worked on `physioaroundme.com/api/v1`). They now work on both hosts." },
      { kind: "fixed", text: "Authenticated requests could fail with `503 service_unavailable` because of a configuration error between our API and its database. Fixed; `GET /v1/health` now watches for it." },
      { kind: "fixed", text: "`Idempotency-Key` is now honoured on `POST /partners/eligibility` and both sandbox endpoints, and `GET /partners/commissions` with a `status` filter no longer skips entries between pages." },
    ],
  },
  {
    id: "2026-11-02-joy-number",
    date: "2026-11-02",
    title: "New WhatsApp number for Joy",
    summary: "WhatsApp intake links now open a chat with Joy on +234 812 261 5453.",
    breaking: false,
    changes: [
      { kind: "changed", text: "`links.whatsapp_intake_url` on referrals and `whatsapp_intake_url` on leads now point to +234 812 261 5453. Links you stored earlier keep working." },
    ],
  },
  {
    id: "2026-10-13-v1-ga",
    date: "2026-10-13",
    title: "Partner API v1 is generally available",
    summary:
      "Separate sandbox and live environments, hashed keys, signed and retried webhooks, idempotent writes and a single error format. Webhook payloads carry api_version 2026-10-01.",
    breaking: true,
    changes: [
      { kind: "security", text: "All API keys and webhook signing secrets issued before 13 October 2026 were revoked. Keys are now stored only as hashes and shown once." },
      { kind: "added", text: "Sandbox (`sk_test_`) and live (`sk_live_`) keys with fully separate data and webhook endpoints. Live access is granted through the go-live review." },
      { kind: "added", text: "`Idempotency-Key` on every `POST`, one error format with `request_id` and `doc_url`, and `X-RateLimit-*` headers." },
      { kind: "added", text: "Signed webhooks (`X-Rehabify-Signature: t=…,v1=…`) delivered at least once, with 9 attempts over about 2 days and manual resend from the portal. Payload `api_version` is `2026-10-01`." },
      { kind: "added", text: "Sandbox tools: magic phone numbers, `POST /sandbox/referrals/{id}/advance` and `POST /sandbox/trigger-webhook`." },
      { kind: "added", text: "Progress reports (JSON and PDF), providers and provider search, eligibility (sandbox preview), commercial terms and the commission ledger." },
      { kind: "added", text: "Referral links API and the public lead endpoint for no-code referral pages." },
    ],
  },
  {
    id: "2026-09-17-beta",
    date: "2026-09-17",
    title: "Partner API beta",
    summary: "First version of the referrals, sessions and referral links API, the Partner Portal and webhooks.",
    breaking: false,
    changes: [
      { kind: "added", text: "Referrals, sessions and referral links endpoints, the Partner Portal, webhooks and sandbox phone scenarios (beta)." },
    ],
  },
];

export const CHANGE_KIND_LABEL: Record<ChangeKind, string> = {
  added: "Added",
  changed: "Changed",
  deprecated: "Deprecated",
  removed: "Removed",
  fixed: "Fixed",
  security: "Security",
};

/** Plain text (for RSS and JSON): drops backticks, keeps link labels. */
export function changeTextPlain(text: string): string {
  return text.replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");
}

/** Absolute URL for a docs link used inside changelog text. */
export function changelogLinkHref(href: string): string {
  if (/^https?:\/\//.test(href)) return href;
  return `https://docs.physioaroundme.com${href.replace(/^\/docs/, "")}`;
}
