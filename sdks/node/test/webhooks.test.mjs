import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test } from "node:test";
import Rehabify, { SignatureVerificationError, webhooks } from "../dist/esm/index.js";
import { TEST_KEY } from "./helpers.mjs";

const SECRET = "whsec_" + "S".repeat(40);

const event = {
  id: "evt_01JA4T7Q9Y2V3W4X5Z6A7B8C9D",
  object: "event",
  type: "referral.booked",
  api_version: "2026-10-01",
  created_at: "2026-10-13T09:35:12.000Z",
  environment: "sandbox",
  data: { previous_status: "contacted", sequence: 4, referral: { object: "referral", id: "ref_1", tracking_code: "RHB-4829173655", status: "booked" } },
};
const body = JSON.stringify(event);

/** Signs exactly like convex/actions/partners/dispatchWebhook.ts. */
function rehabifySign(payload, secret, timestamp) {
  const signature = crypto.createHmac("sha256", secret).update(`${timestamp}.${payload}`, "utf8").digest("hex");
  return `t=${timestamp},v1=${signature}`;
}

const now = () => Math.floor(Date.now() / 1000);

describe("webhooks.constructEvent", () => {
  test("verifies the documented test vector", () => {
    const vectorBody = '{"id":"evt_01JA4T7Q9Y2V3W4X5Z6A7B8C9D","object":"event","type":"ping"}';
    const header = "t=1791884113,v1=94cb1b4033aa43ffa747a13629a033766fe033d8f82f8c17664ef1bf075dae4c";
    const parsed = Rehabify.webhooks.constructEvent(vectorBody, header, "whsec_ExampleSecretForDocsOnly0000000000000000", 300, 1791884113 + 10);
    assert.equal(parsed.type, "ping");
    assert.equal(webhooks.computeSignature(vectorBody, "whsec_ExampleSecretForDocsOnly0000000000000000", 1791884113), "94cb1b4033aa43ffa747a13629a033766fe033d8f82f8c17664ef1bf075dae4c");
  });

  test("accepts a fresh delivery as a string, Buffer or Uint8Array", () => {
    const header = rehabifySign(body, SECRET, now());
    for (const payload of [body, Buffer.from(body), new Uint8Array(Buffer.from(body))]) {
      const parsed = Rehabify.webhooks.constructEvent(payload, header, SECRET);
      assert.equal(parsed.id, event.id);
      assert.equal(parsed.type, "referral.booked");
      if (parsed.type !== "ping") assert.equal(parsed.data.sequence, 4);
    }
  });

  test("the client instance exposes the same helpers", () => {
    const client = new Rehabify(TEST_KEY);
    const header = rehabifySign(body, SECRET, now());
    assert.equal(client.webhooks.constructEvent(body, header, SECRET).id, event.id);
  });

  test("accepts an Express-style string[] header", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.equal(webhooks.constructEvent(body, [header], SECRET).id, event.id);
  });

  test("supports several v1 signatures (any match)", () => {
    const t = now();
    const good = rehabifySign(body, SECRET, t).split("v1=")[1];
    const header = `t=${t},v1=${"0".repeat(64)},v1=${good}`;
    assert.equal(webhooks.constructEvent(body, header, SECRET).id, event.id);
  });

  test("supports several secrets while rotating", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.equal(webhooks.constructEvent(body, header, ["whsec_old_secret_0000", SECRET]).id, event.id);
  });

  test("rejects a tampered body", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.throws(() => webhooks.constructEvent(body.replace("booked", "completed"), header, SECRET), SignatureVerificationError);
  });

  test("rejects the wrong secret", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.throws(() => webhooks.constructEvent(body, header, "whsec_wrong"), /No signature matches/);
  });

  test("rejects stale and future timestamps outside the tolerance", () => {
    const stale = rehabifySign(body, SECRET, now() - 301);
    const future = rehabifySign(body, SECRET, now() + 301);
    assert.throws(() => webhooks.constructEvent(body, stale, SECRET), /tolerance/);
    assert.throws(() => webhooks.constructEvent(body, future, SECRET), /tolerance/);
    assert.equal(webhooks.constructEvent(body, stale, SECRET, 600).id, event.id, "a wider tolerance accepts it");
  });

  test("rejects missing and malformed headers", () => {
    assert.throws(() => webhooks.constructEvent(body, undefined, SECRET), /Missing X-Rehabify-Signature/);
    assert.throws(() => webhooks.constructEvent(body, "", SECRET), /Missing/);
    assert.throws(() => webhooks.constructEvent(body, "v1=abc", SECRET), /Malformed/);
    assert.throws(() => webhooks.constructEvent(body, `t=${now()}`, SECRET), /Malformed/);
    assert.throws(() => webhooks.constructEvent(body, `t=${now()},v1=not-hex`, SECRET), /No signature matches/);
  });

  test("explains when the body was already parsed", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.throws(() => webhooks.constructEvent(event, header, SECRET), (err) => {
      assert.ok(err instanceof SignatureVerificationError);
      assert.match(err.message, /raw request body/);
      return true;
    });
  });

  test("requires a secret", () => {
    const header = rehabifySign(body, SECRET, now());
    assert.throws(() => webhooks.constructEvent(body, header, ""), /No webhook signing secret/);
  });

  test("error carries the header and payload", () => {
    const header = rehabifySign(body, SECRET, now());
    try {
      webhooks.constructEvent(body, header, "whsec_wrong");
      assert.fail("should throw");
    } catch (err) {
      assert.equal(err.header, header);
      assert.equal(err.payload, body);
      assert.equal(err.name, "SignatureVerificationError");
    }
  });
});

describe("webhooks.generateTestHeader", () => {
  test("produces a header that constructEvent accepts", () => {
    const header = webhooks.generateTestHeader({ payload: body, secret: SECRET });
    assert.match(header, /^t=\d+,v1=[0-9a-f]{64}$/);
    assert.equal(webhooks.constructEvent(body, header, SECRET).id, event.id);
  });

  test("matches the Rehabify signer byte for byte", () => {
    const t = 1791884113;
    assert.equal(webhooks.generateTestHeader({ payload: body, secret: SECRET, timestamp: t }), rehabifySign(body, SECRET, t));
  });

  test("verifyHeader returns true", () => {
    const header = webhooks.generateTestHeader({ payload: body, secret: SECRET });
    assert.equal(webhooks.verifyHeader(body, header, SECRET), true);
  });

  test("parseSignatureHeader splits t and every v1", () => {
    assert.deepEqual(webhooks.parseSignatureHeader("t=1, v1=aa ,v1=bb,v0=cc"), { timestamp: 1, signatures: ["aa", "bb"] });
  });
});
