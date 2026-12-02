import { createHmac, timingSafeEqual } from "node:crypto";
import { SignatureVerificationError } from "./errors.js";
import type { WebhookEvent } from "./types.js";

/** Name of the signature header (`req.get(Rehabify.webhooks.SIGNATURE_HEADER)`). */
export const SIGNATURE_HEADER = "X-Rehabify-Signature";

/** Default tolerance for the signature timestamp, in seconds (either direction). */
export const DEFAULT_TOLERANCE = 300;

/** A raw request body: the exact bytes Rehabify signed. */
export type WebhookPayload = string | Buffer | Uint8Array;

/** One secret, or several while you rotate (any match is accepted). */
export type WebhookSecret = string | readonly string[];

type HeaderValue = string | readonly string[] | null | undefined;

function payloadBytes(payload: WebhookPayload): Buffer {
  if (typeof payload === "string") return Buffer.from(payload, "utf8");
  if (payload instanceof Uint8Array) return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  throw new SignatureVerificationError(
    "Webhook payload must be the raw request body (string, Buffer or Uint8Array). " +
      "It looks like the body was already parsed as JSON. In Express use express.raw({ type: 'application/json' }) on the webhook route; " +
      "in a Next.js route handler use await request.text()."
  );
}

function headerString(header: HeaderValue): string | undefined {
  if (Array.isArray(header)) return header.length ? header.join(",") : undefined;
  return typeof header === "string" ? header : undefined;
}

function secrets(secret: WebhookSecret): string[] {
  const list = (typeof secret === "string" ? [secret] : [...secret]).filter((s) => typeof s === "string" && s.length > 0);
  if (list.length === 0) {
    throw new SignatureVerificationError("No webhook signing secret provided. Reveal it in the Partner Portal under Developers → Webhooks (whsec_…).");
  }
  return list;
}

/** Splits `t=<ts>,v1=<hex>[,v1=<hex>…]` into the timestamp and every v1 signature. */
export function parseSignatureHeader(header: string): { timestamp: number | null; signatures: string[] } {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t" && /^\d+$/.test(value)) timestamp = Number(value);
    else if (key === "v1" && value) signatures.push(value);
  }
  return { timestamp, signatures };
}

/** Hex HMAC-SHA256 of `"<timestamp>.<payload>"`, exactly as Rehabify signs deliveries. */
export function computeSignature(payload: WebhookPayload, secret: string, timestamp: number): string {
  return createHmac("sha256", secret).update(`${timestamp}.`, "utf8").update(payloadBytes(payload)).digest("hex");
}

function constantTimeHexEqual(expectedHex: string, receivedHex: string): boolean {
  if (!/^[0-9a-fA-F]+$/.test(receivedHex)) return false;
  const expected = Buffer.from(expectedHex, "hex");
  const received = Buffer.from(receivedHex, "hex");
  // timingSafeEqual throws on unequal lengths, so compare lengths first (length isn't secret).
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/**
 * Verifies `X-Rehabify-Signature` against the raw body. Returns `true` or throws
 * `SignatureVerificationError`.
 *
 * @param tolerance Maximum age (and clock skew) of the signature timestamp in seconds. Default 300.
 * @param now Current Unix time in seconds (for tests).
 */
export function verifyHeader(
  payload: WebhookPayload,
  header: HeaderValue,
  secret: WebhookSecret,
  tolerance: number = DEFAULT_TOLERANCE,
  now: number = Math.floor(Date.now() / 1000)
): true {
  const body = payloadBytes(payload);
  const keys = secrets(secret);
  const value = headerString(header);
  const payloadText = body.toString("utf8");
  if (!value) {
    throw new SignatureVerificationError(`Missing ${SIGNATURE_HEADER} header.`, undefined, payloadText);
  }
  const { timestamp, signatures } = parseSignatureHeader(value);
  if (timestamp === null || signatures.length === 0) {
    throw new SignatureVerificationError(
      `Malformed ${SIGNATURE_HEADER} header: expected "t=<unix seconds>,v1=<hex signature>".`,
      value,
      payloadText
    );
  }
  if (tolerance > 0 && Math.abs(now - timestamp) > tolerance) {
    throw new SignatureVerificationError(
      `Signature timestamp is outside the ${tolerance}s tolerance (t=${timestamp}, now=${now}). Check your server clock, and never replay old deliveries.`,
      value,
      payloadText
    );
  }
  for (const key of keys) {
    const expected = computeSignature(body, key, timestamp);
    if (signatures.some((sig) => constantTimeHexEqual(expected, sig))) return true;
  }
  throw new SignatureVerificationError(
    "No signature matches the expected signature for this payload. Use the raw request body and this environment's whsec_ secret.",
    value,
    payloadText
  );
}

/**
 * Verifies the signature, then parses and returns the event.
 *
 * ```ts
 * const event = Rehabify.webhooks.constructEvent(rawBody, req.headers["x-rehabify-signature"], process.env.REHABIFY_WEBHOOK_SECRET!);
 * ```
 */
export function constructEvent(
  payload: WebhookPayload,
  header: HeaderValue,
  secret: WebhookSecret,
  tolerance: number = DEFAULT_TOLERANCE,
  now?: number
): WebhookEvent {
  verifyHeader(payload, header, secret, tolerance, now);
  return JSON.parse(payloadBytes(payload).toString("utf8")) as WebhookEvent;
}

/**
 * Builds a valid `X-Rehabify-Signature` header for your own tests.
 *
 * ```ts
 * const payload = JSON.stringify({ id: "evt_test", object: "event", type: "ping", … });
 * const header = Rehabify.webhooks.generateTestHeader({ payload, secret: "whsec_test" });
 * ```
 */
export function generateTestHeader(options: { payload: WebhookPayload; secret: string; timestamp?: number; signature?: string }): string {
  const timestamp = options.timestamp ?? Math.floor(Date.now() / 1000);
  const signature = options.signature ?? computeSignature(options.payload, options.secret, timestamp);
  return `t=${timestamp},v1=${signature}`;
}

/** The webhook helpers, available as `Rehabify.webhooks` and `client.webhooks`. */
export const webhooks = {
  SIGNATURE_HEADER,
  DEFAULT_TOLERANCE,
  constructEvent,
  verifyHeader,
  generateTestHeader,
  computeSignature,
  parseSignatureHeader,
} as const;

export type Webhooks = typeof webhooks;
