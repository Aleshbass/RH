import type { Environment } from "./types.js";

/** Fields shared by every error the SDK throws for an API response. */
export interface RehabifyErrorInit {
  message: string;
  status?: number;
  type?: string;
  code?: string;
  param?: string;
  requestId?: string;
  docUrl?: string;
  headers?: Record<string, string>;
  /** The parsed JSON body, when the body was JSON. */
  raw?: unknown;
  /** The raw response body as text. */
  rawBody?: string;
  environment?: Environment;
  existing?: { id: string; tracking_code: string };
  retryAfter?: number;
  cause?: unknown;
}

/**
 * Base class of every error thrown by the SDK. `instanceof RehabifyError` catches them all.
 */
export class RehabifyError extends Error {
  /** HTTP status code, when the error came from an API response. */
  readonly status: number | undefined;
  /** The error `type` from the API, e.g. `invalid_request_error`. */
  readonly type: string | undefined;
  /** The stable, machine-readable error `code`, e.g. `validation_error`. Branch on this. */
  readonly code: string | undefined;
  /** The field or parameter at fault, e.g. `patient.phone`. */
  readonly param: string | undefined;
  /** The request ID (`X-Request-Id`). Quote it to Rehabify support. */
  readonly requestId: string | undefined;
  /** Link to the documentation for this error code. */
  readonly docUrl: string | undefined;
  /** Response headers, with lower-cased names. */
  readonly headers: Record<string, string>;
  /** The parsed JSON body, when there was one. */
  readonly raw: unknown;
  /** The raw response body text, when there was one. */
  readonly rawBody: string | undefined;
  /** The environment that handled the request (`X-Rehabify-Environment`). */
  readonly environment: Environment | undefined;

  constructor(init: RehabifyErrorInit) {
    super(init.message);
    this.status = init.status;
    this.type = init.type;
    this.code = init.code;
    this.param = init.param;
    this.requestId = init.requestId;
    this.docUrl = init.docUrl;
    this.headers = init.headers ?? {};
    this.raw = init.raw;
    this.rawBody = init.rawBody;
    this.environment = init.environment;
    // The underlying error, for connection errors (standard Error `cause`).
    if (init.cause !== undefined) Object.defineProperty(this, "cause", { value: init.cause, writable: true, configurable: true });
  }

  /** Alias of `status`. */
  get statusCode(): number | undefined {
    return this.status;
  }
}

/** 400, 410 and 422 (and any other 4xx without a more specific class): the request needs to change. */
export class InvalidRequestError extends RehabifyError {}

/** 401: the API key is missing, unknown or revoked. */
export class AuthenticationError extends RehabifyError {}

/** 403: your organisation or key isn't allowed to do this (`partner_inactive`, `production_access_required`, `sandbox_only`). */
export class PermissionError extends RehabifyError {}

/** 404: the resource doesn't exist in this environment. */
export class NotFoundError extends RehabifyError {}

/** 409: the request conflicts with existing state. */
export class ConflictError extends RehabifyError {
  /** On `duplicate_partner_reference`: the referral that already exists. */
  readonly existing: { id: string; tracking_code: string } | undefined;

  constructor(init: RehabifyErrorInit) {
    super(init);
    this.existing = init.existing;
  }
}

/** 429: too many requests. */
export class RateLimitError extends RehabifyError {
  /** Seconds to wait before retrying (`Retry-After`), when the API sent it. */
  readonly retryAfter: number | undefined;

  constructor(init: RehabifyErrorInit) {
    super(init);
    this.retryAfter = init.retryAfter;
  }
}

/** 5xx: a problem on Rehabify's side, or a feature that isn't available yet (501). */
export class APIError extends RehabifyError {}

/** The request never got an HTTP response: DNS, TCP, TLS or connection reset. */
export class APIConnectionError extends RehabifyError {}

/** The request timed out. A subclass of `APIConnectionError`. */
export class APITimeoutError extends APIConnectionError {}

/** The SDK was configured wrongly, for example with a publishable (`pk_`) key. */
export class ConfigurationError extends RehabifyError {}

/** A webhook signature didn't verify. Respond with a 4xx and don't trust the payload. */
export class SignatureVerificationError extends RehabifyError {
  /** The `X-Rehabify-Signature` header that was checked. */
  readonly header: string | undefined;
  /** The payload that was checked. */
  readonly payload: string | undefined;

  constructor(message: string, header?: string, payload?: string) {
    super({ message });
    this.header = header;
    this.payload = payload;
  }
}

// Explicit names survive minification and show up in stack traces and logs.
const NAMES: Array<[{ prototype: Error }, string]> = [
  [RehabifyError, "RehabifyError"],
  [InvalidRequestError, "InvalidRequestError"],
  [AuthenticationError, "AuthenticationError"],
  [PermissionError, "PermissionError"],
  [NotFoundError, "NotFoundError"],
  [ConflictError, "ConflictError"],
  [RateLimitError, "RateLimitError"],
  [APIError, "APIError"],
  [APIConnectionError, "APIConnectionError"],
  [APITimeoutError, "APITimeoutError"],
  [ConfigurationError, "ConfigurationError"],
  [SignatureVerificationError, "SignatureVerificationError"],
];
for (const [ctor, name] of NAMES) {
  Object.defineProperty(ctor.prototype, "name", { value: name, writable: true, configurable: true, enumerable: false });
}

const TYPE_TO_CLASS: Record<string, typeof RehabifyError> = {
  invalid_request_error: InvalidRequestError,
  authentication_error: AuthenticationError,
  permission_error: PermissionError,
  not_found_error: NotFoundError,
  conflict_error: ConflictError,
  rate_limit_error: RateLimitError,
  api_error: APIError,
};

/** Picks the error class for an HTTP status (falling back to the API's error `type`). */
export function errorClassFor(status: number, type?: string): typeof RehabifyError {
  if (status === 400 || status === 410 || status === 422) return InvalidRequestError;
  if (status === 401) return AuthenticationError;
  if (status === 403) return PermissionError;
  if (status === 404) return NotFoundError;
  if (status === 409) return ConflictError;
  if (status === 429) return RateLimitError;
  if (status >= 500) return APIError;
  if (type && TYPE_TO_CLASS[type]) return TYPE_TO_CLASS[type];
  if (status >= 400) return InvalidRequestError;
  return APIError;
}
