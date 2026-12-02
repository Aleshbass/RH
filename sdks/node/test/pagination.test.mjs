import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import Rehabify from "../dist/esm/index.js";
import { TEST_KEY, referral, send, startServer } from "./helpers.mjs";

let server;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

const client = () => new Rehabify(TEST_KEY, { baseUrl: server.url, retryInitialDelay: 1, retryMaxDelay: 5 });

/** Serves `total` referrals in pages using opaque cursors, like the real API. */
function pagedReferrals(total) {
  const all = Array.from({ length: total }, (_, i) => referral({ id: `ref_${i + 1}`, tracking_code: `RHB-${String(i + 1).padStart(10, "0")}` }));
  return (req, res) => {
    const limit = Number(req.query.limit ?? 25);
    const offset = req.query.cursor ? Number(Buffer.from(req.query.cursor, "base64url").toString()) : 0;
    const data = all.slice(offset, offset + limit);
    const hasMore = offset + limit < all.length;
    send(res, 200, {
      object: "list",
      data,
      has_more: hasMore,
      next_cursor: hasMore ? Buffer.from(String(offset + limit)).toString("base64url") : null,
    });
  };
}

describe("pagination", () => {
  test("await returns a single page", async () => {
    server = await startServer(pagedReferrals(7));
    const page = await client().referrals.list({ limit: 3, status: "received" });
    assert.equal(page.object, "list");
    assert.equal(page.data.length, 3);
    assert.equal(page.has_more, true);
    assert.equal(typeof page.next_cursor, "string");
    assert.equal(page.lastResponse.statusCode, 200);
    assert.equal(server.requests.length, 1);
  });

  test("for await walks every page and keeps the filters", async () => {
    server = await startServer(pagedReferrals(7));
    const ids = [];
    for await (const r of client().referrals.list({ limit: 3, status: "received" })) ids.push(r.id);
    assert.deepEqual(ids, ["ref_1", "ref_2", "ref_3", "ref_4", "ref_5", "ref_6", "ref_7"]);
    assert.equal(server.requests.length, 3);
    assert.equal(server.requests[0].query.cursor, undefined);
    assert.ok(server.requests[1].query.cursor);
    for (const req of server.requests) {
      assert.equal(req.query.limit, "3");
      assert.equal(req.query.status, "received");
    }
  });

  test("breaking out of for await stops fetching", async () => {
    server = await startServer(pagedReferrals(10));
    let count = 0;
    for await (const r of client().referrals.list({ limit: 2 })) {
      assert.ok(r.id);
      if (++count === 3) break;
    }
    assert.equal(server.requests.length, 2);
  });

  test("autoPagingToArray respects its limit", async () => {
    server = await startServer(pagedReferrals(9));
    const items = await client().referrals.list({ limit: 4 }).autoPagingToArray({ limit: 6 });
    assert.equal(items.length, 6);
    await assert.rejects(() => client().referrals.list().autoPagingToArray({}), TypeError);
    await assert.rejects(() => client().referrals.list().autoPagingToArray({ limit: 20_000 }), TypeError);
  });

  test("autoPagingEach stops when the callback returns false", async () => {
    server = await startServer(pagedReferrals(9));
    const seen = [];
    await client()
      .referrals.list({ limit: 2 })
      .autoPagingEach(async (r) => {
        seen.push(r.id);
        return seen.length < 5;
      });
    assert.equal(seen.length, 5);
  });

  test("single-page endpoints stop after one page", async () => {
    server = await startServer((req, res) =>
      send(res, 200, { object: "list", data: [{ object: "session", id: "s1" }, { object: "session", id: "s2" }], has_more: true, next_cursor: null })
    );
    const ids = [];
    for await (const s of client().sessions.list({ limit: 2 })) ids.push(s.id);
    assert.deepEqual(ids, ["s1", "s2"]);
    assert.equal(server.requests.length, 1);
  });

  test("commissions and referral links paginate with cursor", async () => {
    let n = 0;
    server = await startServer((req, res) => {
      n += 1;
      const object = req.path.endsWith("commissions") ? "commission" : "referral_link";
      if (!req.query.cursor) return send(res, 200, { object: "list", data: [{ object, id: `${object}_1` }], has_more: true, next_cursor: "25" });
      return send(res, 200, { object: "list", data: [{ object, id: `${object}_2` }], has_more: false, next_cursor: null });
    });
    const commissions = await client().commissions.list({ limit: 1 }).autoPagingToArray({ limit: 10 });
    const links = await client().referralLinks.list({ limit: 1 }).autoPagingToArray({ limit: 10 });
    assert.deepEqual(commissions.map((c) => c.id), ["commission_1", "commission_2"]);
    assert.deepEqual(links.map((l) => l.id), ["referral_link_1", "referral_link_2"]);
    assert.equal(server.requests[1].query.cursor, "25");
    assert.equal(n, 4);
  });

  test("a failed first page rejects the await and the iterator", async () => {
    server = await startServer((req, res) =>
      send(res, 400, { error: { type: "invalid_request_error", code: "invalid_parameter", message: "limit must be an integer between 1 and 100.", param: "limit", request_id: "req_x", doc_url: "x" } })
    );
    await assert.rejects(() => client().referrals.list({ limit: 500 }), (err) => err.param === "limit");
    await assert.rejects(async () => {
      for await (const r of client().referrals.list({ limit: 500 })) assert.fail(String(r));
    }, (err) => err.code === "invalid_parameter");
  });
});
