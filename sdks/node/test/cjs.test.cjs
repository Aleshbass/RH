// The CommonJS build exposes the same API as the ES module build.
const assert = require("node:assert/strict");
const { test } = require("node:test");

test("require() returns the client and helpers", () => {
  const sdk = require("../dist/cjs/index.js");
  const { Rehabify, RateLimitError, SignatureVerificationError, webhooks } = sdk;
  assert.equal(typeof Rehabify, "function");
  assert.equal(sdk.default, Rehabify);
  assert.equal(Rehabify.VERSION, require("../package.json").version);
  assert.equal(typeof webhooks.constructEvent, "function");
  assert.equal(new RateLimitError({ message: "x" }).name, "RateLimitError");
  const header = webhooks.generateTestHeader({ payload: "{}", secret: "whsec_x" });
  assert.equal(webhooks.verifyHeader("{}", header, "whsec_x"), true);
  assert.throws(() => webhooks.verifyHeader("{}", header, "whsec_y"), SignatureVerificationError);
  assert.throws(() => new Rehabify("pk_live_abc"), /Publishable keys/);
  const client = new Rehabify("sk_test_" + "c".repeat(40));
  assert.equal(client.environment, "sandbox");
  assert.equal(typeof client.referrals.list, "function");
});
