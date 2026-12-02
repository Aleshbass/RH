import { ConfigurationError } from "./errors.js";
import * as errors from "./errors.js";
import { HttpClient, withResponse, type EventHandlers, type FetchFunction, type RequestEvent, type ResponseEvent } from "./http.js";
import { Referrals } from "./resources/referrals.js";
import { Commercial, Commissions, Eligibility, Providers, ReferralLinks, Reports, Sandbox, Sessions } from "./resources/other.js";
import type { Environment, Health, RequestOptions, WithResponse } from "./types.js";
import { DEFAULT_BASE_URL, VERSION } from "./version.js";
import { webhooks } from "./webhooks.js";

export interface AppInfo {
  /** Your integration's name, e.g. `acme-hmo-portal`. Added to the User-Agent. */
  name: string;
  version?: string;
  url?: string;
}

export interface RehabifyConfig {
  /** API base URL. Default `https://api.physioaroundme.com/v1`. */
  baseUrl?: string;
  /** Request timeout in milliseconds. Default 30,000. */
  timeout?: number;
  /** Retries for network errors, 409 `idempotency_request_in_progress`, 429 and 5xx. Default 2. */
  maxNetworkRetries?: number;
  /** A `fetch` implementation. Default: the global `fetch` (Node 18+). */
  fetch?: FetchFunction;
  /** Identifies your integration in the User-Agent header. */
  appInfo?: AppInfo;
  /** Headers sent with every request. */
  headers?: Record<string, string>;
  /** First retry delay cap in milliseconds (exponential backoff with full jitter). Default 500. */
  retryInitialDelay?: number;
  /** Maximum retry delay in milliseconds. Default 8,000. */
  retryMaxDelay?: number;
  /** A 429 whose `Retry-After` is longer than this (seconds) is thrown instead of retried. Default 60. */
  maxRetryAfter?: number;
}

const KEY_PREFIX = /^sk_(test|live)_/;

function validateApiKey(apiKey: unknown): string {
  if (apiKey === undefined || apiKey === null || (typeof apiKey === "string" && apiKey.trim() === "")) {
    throw new ConfigurationError({
      message:
        "No API key provided. Pass your secret key: new Rehabify(process.env.REHABIFY_API_KEY). " +
        "Create keys in the Partner Portal under Developers → API keys.",
    });
  }
  if (typeof apiKey !== "string") {
    throw new ConfigurationError({ message: `The API key must be a string, got ${typeof apiKey}.` });
  }
  if (apiKey.startsWith("pk_")) {
    throw new ConfigurationError({
      message:
        "Publishable keys (pk_…) are for the website widget and can't call the partner API. " +
        "Use a secret key (sk_test_… or sk_live_…) with @rehabify/node, and only on your server.",
    });
  }
  if (apiKey.startsWith("whsec_")) {
    throw new ConfigurationError({
      message: "That is a webhook signing secret (whsec_…), not an API key. Pass it to Rehabify.webhooks.constructEvent instead.",
    });
  }
  if (/\s/.test(apiKey)) {
    throw new ConfigurationError({ message: "The API key contains whitespace. Check for a stray space or newline when it was copied." });
  }
  if (!KEY_PREFIX.test(apiKey)) {
    throw new ConfigurationError({ message: "Invalid API key: secret keys start with sk_test_ (sandbox) or sk_live_ (live)." });
  }
  return apiKey;
}

function positive(value: number | undefined, name: string, fallback: number, allowZero = false): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) {
    throw new ConfigurationError({ message: `${name} must be a ${allowZero ? "non-negative" : "positive"} number.` });
  }
  return value;
}

function userAgent(appInfo?: AppInfo): string {
  const runtime = typeof process !== "undefined" && process.versions?.node ? `node/${process.versions.node}` : "node/unknown";
  let ua = `rehabify-node/${VERSION} ${runtime}`;
  if (appInfo?.name) {
    ua += ` ${appInfo.name}${appInfo.version ? `/${appInfo.version}` : ""}${appInfo.url ? ` (${appInfo.url})` : ""}`;
  }
  return ua;
}

/**
 * The Rehabify Partner API client.
 *
 * ```ts
 * import Rehabify from "@rehabify/node";
 * const rehabify = new Rehabify(process.env.REHABIFY_API_KEY);
 * const referral = await rehabify.referrals.create({ … });
 * ```
 */
export class Rehabify {
  /** SDK version. */
  static readonly VERSION = VERSION;
  /** Webhook signature helpers (no client needed). */
  static readonly webhooks = webhooks;
  /** All error classes, e.g. `Rehabify.errors.RateLimitError`. */
  static readonly errors = errors;

  /** Webhook signature helpers (same as `Rehabify.webhooks`). */
  readonly webhooks = webhooks;
  readonly referrals: Referrals;
  readonly sessions: Sessions;
  readonly reports: Reports;
  readonly providers: Providers;
  readonly referralLinks: ReferralLinks;
  readonly commercial: Commercial;
  readonly commissions: Commissions;
  readonly eligibility: Eligibility;
  /** Sandbox-only helpers. */
  readonly sandbox: Sandbox;

  /** `sandbox` for `sk_test_` keys, `live` for `sk_live_` keys. */
  readonly environment: Environment;
  /** The base URL requests are sent to. */
  readonly baseUrl: string;

  private readonly http: HttpClient;
  private readonly handlers: EventHandlers = { request: new Set(), response: new Set() };

  constructor(apiKey: string | undefined, config: RehabifyConfig = {}) {
    const key = validateApiKey(apiKey);
    const fetchImpl = config.fetch ?? (typeof fetch === "function" ? (fetch as unknown as FetchFunction) : undefined);
    if (!fetchImpl) {
      throw new ConfigurationError({ message: "No global fetch found. Use Node.js 18 or later, or pass config.fetch." });
    }
    const baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(baseUrl)) {
      throw new ConfigurationError({ message: `baseUrl must be an absolute http(s) URL, got "${config.baseUrl}".` });
    }
    const maxNetworkRetries = positive(config.maxNetworkRetries, "maxNetworkRetries", 2, true);

    this.environment = key.startsWith("sk_live_") ? "live" : "sandbox";
    this.baseUrl = baseUrl;
    this.http = new HttpClient(
      {
        apiKey: key,
        baseUrl,
        timeout: positive(config.timeout, "timeout", 30_000),
        maxNetworkRetries: Math.floor(maxNetworkRetries),
        retryInitialDelay: positive(config.retryInitialDelay, "retryInitialDelay", 500, true),
        retryMaxDelay: positive(config.retryMaxDelay, "retryMaxDelay", 8_000, true),
        maxRetryAfter: positive(config.maxRetryAfter, "maxRetryAfter", 60, true),
        fetch: fetchImpl,
        userAgent: userAgent(config.appInfo),
        clientVersion: `rehabify-node/${VERSION}`,
        defaultHeaders: { ...(config.headers ?? {}) },
      },
      this.handlers
    );

    this.referrals = new Referrals(this.http);
    this.sessions = new Sessions(this.http);
    this.reports = new Reports(this.http);
    this.providers = new Providers(this.http);
    this.referralLinks = new ReferralLinks(this.http);
    this.commercial = new Commercial(this.http);
    this.commissions = new Commissions(this.http);
    this.eligibility = new Eligibility(this.http);
    this.sandbox = new Sandbox(this.http);
  }

  /**
   * Checks that the API is up (`GET /health`). Unauthenticated: your key isn't sent.
   * Resolves with `status: "degraded"` (HTTP 503) instead of throwing when the API answers but a dependency is down.
   */
  async health(options?: RequestOptions): Promise<WithResponse<Health>> {
    const result = await this.http.request({ method: "GET", path: "/health", authenticated: false, acceptStatuses: [503] }, options);
    return withResponse(result.json as Health, result.meta);
  }

  /** Subscribes to every HTTP attempt (`request`) or response (`response`), e.g. for logging. */
  on(event: "request", handler: (event: RequestEvent) => void): this;
  on(event: "response", handler: (event: ResponseEvent) => void): this;
  on(event: "request" | "response", handler: ((event: RequestEvent) => void) | ((event: ResponseEvent) => void)): this {
    (this.handlers[event] as Set<typeof handler>).add(handler);
    return this;
  }

  /** Removes a handler added with `on`. */
  off(event: "request", handler: (event: RequestEvent) => void): this;
  off(event: "response", handler: (event: ResponseEvent) => void): this;
  off(event: "request" | "response", handler: ((event: RequestEvent) => void) | ((event: ResponseEvent) => void)): this {
    (this.handlers[event] as Set<typeof handler>).delete(handler);
    return this;
  }
}
