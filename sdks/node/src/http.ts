import { randomUUID } from "node:crypto";
import {
  APIConnectionError,
  APIError,
  APITimeoutError,
  RateLimitError,
  RehabifyError,
  errorClassFor,
} from "./errors.js";
import type { Environment, RequestOptions, ResponseMeta } from "./types.js";

/** The subset of `fetch` the SDK uses. Pass your own (for tests or proxies) as `config.fetch`. */
export type FetchFunction = (url: string, init: FetchInit) => Promise<FetchResponse>;

export interface FetchInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
  redirect?: "follow" | "error" | "manual";
}

export interface FetchResponse {
  status: number;
  headers: { forEach(callback: (value: string, key: string) => void): void };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type QueryValue = string | number | boolean | Date | null | undefined;

export interface RequestSpec {
  method: "GET" | "POST" | "PATCH";
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** Send the API key (false only for the public health check). */
  authenticated?: boolean;
  /** `buffer` returns the raw bytes (PDF downloads). */
  responseType?: "json" | "buffer";
  /** Non-2xx statuses whose JSON body is a normal result (the health check's 503 `degraded`). */
  acceptStatuses?: number[];
}

export interface RawResult {
  status: number;
  headers: Record<string, string>;
  json?: unknown;
  buffer?: Buffer;
  meta: ResponseMeta;
}

export interface HttpClientSettings {
  apiKey: string;
  baseUrl: string;
  timeout: number;
  maxNetworkRetries: number;
  retryInitialDelay: number;
  retryMaxDelay: number;
  maxRetryAfter: number;
  fetch: FetchFunction;
  userAgent: string;
  clientVersion: string;
  defaultHeaders: Record<string, string>;
}

export interface RequestEvent {
  method: string;
  path: string;
  url: string;
  attempt: number;
  idempotencyKey: string | null;
}

export interface ResponseEvent extends RequestEvent {
  status: number;
  requestId: string | null;
  elapsedMs: number;
}

export interface EventHandlers {
  request: Set<(event: RequestEvent) => void>;
  response: Set<(event: ResponseEvent) => void>;
}

const RETRYABLE_STATUSES = new Set([500, 502, 503, 504]);

function lowerCaseHeaders(response: FetchResponse): Record<string, string> {
  const headers: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });
  return headers;
}

function toInt(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function buildMeta(status: number, headers: Record<string, string>, idempotencyKey: string | null, attempts: number): ResponseMeta {
  const env = headers["x-rehabify-environment"];
  return {
    requestId: headers["x-request-id"] ?? null,
    environment: env === "sandbox" || env === "live" ? (env as Environment) : null,
    apiVersion: headers["x-rehabify-api-version"] ?? null,
    statusCode: status,
    headers,
    idempotencyKey,
    idempotentReplayed: headers["idempotent-replayed"] === "true",
    rateLimit: {
      limit: toInt(headers["x-ratelimit-limit"]),
      remaining: toInt(headers["x-ratelimit-remaining"]),
      reset: toInt(headers["x-ratelimit-reset"]),
    },
    attempts,
  };
}

/** Parses `Retry-After` (seconds or an HTTP date) into seconds. */
export function parseRetryAfter(value: string | undefined, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (Number.isFinite(date)) return Math.max(0, (date - now) / 1000);
  return undefined;
}

function encodeQuery(query: Record<string, QueryValue> | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.append(key, value instanceof Date ? value.toISOString() : String(value));
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error("The operation was aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new Error("The operation was aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function errorFromResponse(status: number, headers: Record<string, string>, rawBody: string, json: unknown): RehabifyError {
  const body = json && typeof json === "object" ? (json as { error?: Record<string, unknown> }).error : undefined;
  const err = body && typeof body === "object" ? body : undefined;
  const str = (value: unknown) => (typeof value === "string" ? value : undefined);
  const type = str(err?.type);
  const ErrorClass = errorClassFor(status, type);
  const requestId = str(err?.request_id) ?? headers["x-request-id"];
  const snippet = rawBody.trim().slice(0, 200);
  const message =
    str(err?.message) ??
    (snippet ? `Unexpected response from the Rehabify API (HTTP ${status}): ${snippet}` : `Unexpected response from the Rehabify API (HTTP ${status}).`);
  const env = headers["x-rehabify-environment"];
  const existing = err?.existing && typeof err.existing === "object" ? (err.existing as { id: string; tracking_code: string }) : undefined;
  return new ErrorClass({
    message,
    status,
    type: type ?? (status >= 500 ? "api_error" : undefined),
    code: str(err?.code),
    param: str(err?.param),
    requestId,
    docUrl: str(err?.doc_url),
    headers,
    raw: json,
    rawBody,
    environment: env === "sandbox" || env === "live" ? env : undefined,
    existing,
    retryAfter: status === 429 ? parseRetryAfter(headers["retry-after"]) : undefined,
  });
}

/** True when an error response is worth retrying (with the same Idempotency-Key). */
function isRetryableResponse(error: RehabifyError): boolean {
  const status = error.status ?? 0;
  if (status === 429) return true;
  if (RETRYABLE_STATUSES.has(status)) return true;
  // Documented as retryable: another request with the same key is still running.
  if (status === 409 && error.code === "idempotency_request_in_progress") return true;
  return false;
}

/** Sends one logical API request, with timeouts, retries and idempotency. */
export class HttpClient {
  constructor(
    private readonly settings: HttpClientSettings,
    private readonly handlers: EventHandlers
  ) {}

  private backoff(retryNumber: number): number {
    // Exponential backoff with full jitter: random(0, min(max, initial * 2^n)).
    const cap = Math.min(this.settings.retryMaxDelay, this.settings.retryInitialDelay * 2 ** retryNumber);
    return Math.random() * cap;
  }

  async request(spec: RequestSpec, options: RequestOptions = {}): Promise<RawResult> {
    const { settings } = this;
    const url = `${settings.baseUrl}${spec.path}${encodeQuery(spec.query)}`;
    const maxRetries = Math.max(0, Math.floor(options.maxNetworkRetries ?? settings.maxNetworkRetries));
    const timeout = options.timeout ?? settings.timeout;
    const hasBody = spec.method !== "GET";
    const idempotencyKey = spec.method === "POST" ? (options.idempotencyKey ?? randomUUID()) : null;
    const body = hasBody ? JSON.stringify(spec.body ?? {}) : undefined;

    const headers: Record<string, string> = {
      Accept: spec.responseType === "buffer" ? "application/pdf, application/json" : "application/json",
      "User-Agent": settings.userAgent,
      "X-Rehabify-Client-Version": settings.clientVersion,
      ...settings.defaultHeaders,
    };
    if (spec.authenticated !== false) headers.Authorization = `Bearer ${settings.apiKey}`;
    if (hasBody) headers["Content-Type"] = "application/json";
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    Object.assign(headers, options.headers ?? {});

    for (let attempt = 1; ; attempt++) {
      const retriesLeft = maxRetries - (attempt - 1);
      const event: RequestEvent = { method: spec.method, path: spec.path, url, attempt, idempotencyKey };
      for (const handler of this.handlers.request) handler(event);
      const started = Date.now();

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeout);
      const onUserAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onUserAbort, { once: true });

      let status: number;
      let responseHeaders: Record<string, string>;
      let rawBody = "";
      let buffer: Buffer | undefined;
      try {
        if (options.signal?.aborted) throw options.signal.reason ?? new Error("The operation was aborted");
        const response = await settings.fetch(url, { method: spec.method, headers, body, signal: controller.signal, redirect: "follow" });
        status = response.status;
        responseHeaders = lowerCaseHeaders(response);
        const isPdf = (responseHeaders["content-type"] ?? "").toLowerCase().startsWith("application/pdf");
        if (spec.responseType === "buffer" && status >= 200 && status < 300 && isPdf) {
          buffer = Buffer.from(await response.arrayBuffer());
        } else {
          rawBody = await response.text();
        }
      } catch (cause) {
        if (options.signal?.aborted) throw options.signal.reason ?? cause;
        const error = timedOut
          ? new APITimeoutError({ message: `Request to the Rehabify API timed out after ${timeout} ms.`, cause })
          : new APIConnectionError({
              message: `Could not connect to the Rehabify API (${(cause as Error)?.message ?? String(cause)}).`,
              cause,
            });
        if (retriesLeft > 0) {
          await sleep(this.backoff(attempt - 1), options.signal);
          continue;
        }
        throw error;
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onUserAbort);
      }

      const responseEvent: ResponseEvent = {
        ...event,
        status,
        requestId: responseHeaders["x-request-id"] ?? null,
        elapsedMs: Date.now() - started,
      };
      for (const handler of this.handlers.response) handler(responseEvent);

      let json: unknown;
      if (rawBody) {
        try {
          json = JSON.parse(rawBody);
        } catch {
          json = undefined;
        }
      }

      const accepted =
        spec.acceptStatuses?.includes(status) === true && json !== null && typeof json === "object" && !("error" in (json as object));
      if ((status >= 200 && status < 300) || accepted) {
        const meta = buildMeta(status, responseHeaders, idempotencyKey, attempt);
        if (spec.responseType === "buffer") {
          if (!buffer) {
            throw new APIError({
              message: `Expected a PDF from the Rehabify API but got ${responseHeaders["content-type"] ?? "no content type"}.`,
              status,
              headers: responseHeaders,
              rawBody,
              requestId: meta.requestId ?? undefined,
            });
          }
          return { status, headers: responseHeaders, buffer, meta };
        }
        if (json === undefined || json === null || typeof json !== "object") {
          throw new APIError({
            message: `Invalid JSON received from the Rehabify API (HTTP ${status}).`,
            status,
            headers: responseHeaders,
            rawBody,
            requestId: meta.requestId ?? undefined,
          });
        }
        return { status, headers: responseHeaders, json, meta };
      }

      const error = errorFromResponse(status, responseHeaders, rawBody, json);
      if (retriesLeft > 0 && isRetryableResponse(error)) {
        let delay = this.backoff(attempt - 1);
        if (error instanceof RateLimitError && error.retryAfter !== undefined) {
          // Don't sit on a long lockout (e.g. too many failed key attempts): surface it instead.
          if (error.retryAfter > settings.maxRetryAfter) throw error;
          delay = Math.max(delay, error.retryAfter * 1000);
        }
        await sleep(delay, options.signal);
        continue;
      }
      throw error;
    }
  }
}

/** Attaches the non-enumerable `lastResponse` property (kept out of JSON.stringify). */
export function withResponse<T extends object>(value: T, meta: ResponseMeta): T & { readonly lastResponse: ResponseMeta } {
  Object.defineProperty(value, "lastResponse", { value: meta, enumerable: false, configurable: true, writable: false });
  return value as T & { readonly lastResponse: ResponseMeta };
}
