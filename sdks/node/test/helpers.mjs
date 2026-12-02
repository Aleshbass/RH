// A tiny scripted mock of the Rehabify API, built on node:http.
import http from "node:http";

export const TEST_KEY = "sk_test_" + "a".repeat(40);
export const LIVE_KEY = "sk_live_" + "b".repeat(40);

let requestCounter = 0;

/**
 * Starts a server. `handler(req, res, n)` gets a recorded request (method, path, query,
 * headers, body, json) and the 1-based request number.
 */
export async function startServer(handler) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString("utf8");
    const url = new URL(req.url, "http://localhost");
    let json;
    try {
      json = body ? JSON.parse(body) : undefined;
    } catch {
      json = undefined;
    }
    const record = {
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      rawQuery: url.search,
      headers: req.headers,
      body,
      json,
      socket: req.socket,
    };
    requests.push(record);
    try {
      await handler(record, res, requests.length);
    } catch (error) {
      if (!res.headersSent) send(res, 500, { error: { type: "api_error", code: "test_handler_failed", message: String(error) } });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/v1`,
    requests,
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Sends a JSON response with the standard Rehabify headers. */
export function send(res, status, body, headers = {}) {
  requestCounter += 1;
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "X-Request-Id": `req_test_${String(requestCounter).padStart(4, "0")}`,
    "X-Rehabify-Environment": "sandbox",
    "X-Rehabify-Api-Version": "v1",
    "X-RateLimit-Limit": "10",
    "X-RateLimit-Remaining": "9",
    "X-RateLimit-Reset": "1791884113",
    ...headers,
  });
  res.end(payload);
}

/** Sends the documented error body. */
export function sendError(res, status, type, code, message, extra = {}, headers = {}) {
  const requestId = `req_err_${status}_${code}`;
  send(
    res,
    status,
    {
      error: {
        type,
        code,
        message,
        ...(extra.param ? { param: extra.param } : {}),
        ...(extra.existing ? { existing: extra.existing } : {}),
        request_id: requestId,
        doc_url: `https://docs.physioaroundme.com/getting-started/errors#${code}`,
      },
    },
    { "X-Request-Id": requestId, ...headers }
  );
}

/** Responds with each scripted handler in turn (the last one repeats). */
export function script(...steps) {
  return (req, res, n) => steps[Math.min(n, steps.length) - 1](req, res, n);
}

export function referral(overrides = {}) {
  return {
    object: "referral",
    id: "jd7f3k2m9x1q8w4e5r6t7y8u9i0o1p2a",
    tracking_code: "RHB-4829173655",
    partner_reference: "HMO-REF-2026-0091",
    environment: "sandbox",
    status: "received",
    source: "api",
    patient: {
      first_name: "Adeola",
      last_name: "Balogun",
      phone: "+2348000000003",
      email: null,
      city: "Lagos",
      state: "Lagos",
      area: null,
      preferred_language: "en",
    },
    clinical: { condition: "Lower back pain", priority: "standard", recommended_sessions: 6, referring_clinician: null },
    care: { preferred_mode: "patient_choice", preferred_contact_channel: "whatsapp" },
    billing_mode: "patient_self_pay",
    provider: null,
    sessions: { completed: 0, total: 6, last_session_at: null, next_session_at: null },
    links: {
      tracking_url: "https://physioaroundme.com/track/RHB-4829173655",
      whatsapp_intake_url: "https://wa.me/2348061525811?text=START%20RHB-4829173655",
    },
    metadata: {},
    created_at: "2026-12-02T09:30:00.000Z",
    updated_at: "2026-12-02T09:30:00.000Z",
    ...overrides,
  };
}

export const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
