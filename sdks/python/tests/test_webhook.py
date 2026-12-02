import hashlib
import hmac
import json
import time
import unittest

import _support  # noqa: F401  (puts src/ on sys.path)

import rehabify
from rehabify import SignatureVerificationError, Webhook, WebhookSignature
from rehabify.types import PingEventData, ReferralEventData, WebhookEvent, WebhookReferral

SECRET = "whsec_" + "S" * 40
EVENT = {
    "id": "evt_01JA4T7Q9Y2V3W4X5Z6A7B8C9D",
    "object": "event",
    "type": "referral.booked",
    "api_version": "2026-10-01",
    "created_at": "2026-10-13T09:35:12.000Z",
    "environment": "sandbox",
    "data": {"previous_status": "contacted", "sequence": 4, "referral": {"object": "referral", "id": "ref_1", "status": "booked"}},
}
BODY = json.dumps(EVENT, separators=(",", ":"))


def rehabify_sign(payload: str, secret: str, timestamp: int) -> str:
    """Signs exactly like convex/actions/partners/dispatchWebhook.ts."""
    signature = hmac.new(secret.encode(), "{}.{}".format(timestamp, payload).encode(), hashlib.sha256).hexdigest()
    return "t={},v1={}".format(timestamp, signature)


def now() -> int:
    return int(time.time())


class ConstructEventTests(unittest.TestCase):
    def test_documented_test_vector(self) -> None:
        body = '{"id":"evt_01JA4T7Q9Y2V3W4X5Z6A7B8C9D","object":"event","type":"ping"}'
        header = "t=1791884113,v1=94cb1b4033aa43ffa747a13629a033766fe033d8f82f8c17664ef1bf075dae4c"
        secret = "whsec_ExampleSecretForDocsOnly0000000000000000"
        event = Webhook.construct_event(body, header, secret, now=1791884113 + 10)
        self.assertEqual(event.type, "ping")
        self.assertEqual(
            WebhookSignature.compute_signature(body, secret, 1791884113),
            "94cb1b4033aa43ffa747a13629a033766fe033d8f82f8c17664ef1bf075dae4c",
        )

    def test_fresh_delivery_str_and_bytes(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        for payload in (BODY, BODY.encode(), bytearray(BODY.encode()), memoryview(BODY.encode())):
            event = Webhook.construct_event(payload, header, SECRET)
            self.assertIsInstance(event, WebhookEvent)
            self.assertEqual(event.id, EVENT["id"])
            self.assertIsInstance(event.data, ReferralEventData)
            self.assertIsInstance(event.data.referral, WebhookReferral)
            self.assertEqual(event.data.sequence, 4)

    def test_ping_data_type(self) -> None:
        body = json.dumps({"id": "evt_1", "object": "event", "type": "ping", "data": {"message": "Test event from Rehabify", "referral": {"id": "r"}}})
        event = Webhook.construct_event(body, rehabify_sign(body, SECRET, now()), SECRET)
        self.assertIsInstance(event.data, PingEventData)
        self.assertEqual(event.data.message, "Test event from Rehabify")

    def test_client_alias(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        self.assertEqual(rehabify.Rehabify.webhooks.construct_event(BODY, header, SECRET).id, EVENT["id"])

    def test_multiple_v1_signatures(self) -> None:
        t = now()
        good = rehabify_sign(BODY, SECRET, t).split("v1=")[1]
        header = "t={},v1={},v1={}".format(t, "0" * 64, good)
        self.assertEqual(Webhook.construct_event(BODY, header, SECRET).id, EVENT["id"])

    def test_secret_rotation(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        self.assertEqual(Webhook.construct_event(BODY, header, ["whsec_old_0000", SECRET]).id, EVENT["id"])

    def test_tampered_body(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        with self.assertRaises(SignatureVerificationError):
            Webhook.construct_event(BODY.replace("booked", "completed"), header, SECRET)

    def test_wrong_secret(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        with self.assertRaisesRegex(SignatureVerificationError, "No signature matches"):
            Webhook.construct_event(BODY, header, "whsec_wrong")

    def test_timestamp_tolerance(self) -> None:
        stale = rehabify_sign(BODY, SECRET, now() - 301)
        future = rehabify_sign(BODY, SECRET, now() + 301)
        with self.assertRaisesRegex(SignatureVerificationError, "tolerance"):
            Webhook.construct_event(BODY, stale, SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "tolerance"):
            Webhook.construct_event(BODY, future, SECRET)
        self.assertEqual(Webhook.construct_event(BODY, stale, SECRET, tolerance=600).id, EVENT["id"])

    def test_missing_and_malformed_headers(self) -> None:
        with self.assertRaisesRegex(SignatureVerificationError, "Missing X-Rehabify-Signature"):
            Webhook.construct_event(BODY, None, SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "Missing"):
            Webhook.construct_event(BODY, "", SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "Malformed"):
            Webhook.construct_event(BODY, "v1=abc", SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "Malformed"):
            Webhook.construct_event(BODY, "t={}".format(now()), SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "Malformed"):
            Webhook.construct_event(BODY, "t=²,v1=abc", SECRET)
        with self.assertRaisesRegex(SignatureVerificationError, "No signature matches"):
            Webhook.construct_event(BODY, "t={},v1=not-hex".format(now()), SECRET)

    def test_parsed_body_is_explained(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        with self.assertRaisesRegex(SignatureVerificationError, "raw request body"):
            Webhook.construct_event(EVENT, header, SECRET)  # type: ignore[arg-type]

    def test_requires_secret(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        with self.assertRaisesRegex(SignatureVerificationError, "No webhook signing secret"):
            Webhook.construct_event(BODY, header, "")

    def test_error_carries_header_and_body(self) -> None:
        header = rehabify_sign(BODY, SECRET, now())
        with self.assertRaises(SignatureVerificationError) as ctx:
            Webhook.construct_event(BODY, header, "whsec_wrong")
        self.assertEqual(ctx.exception.sig_header, header)
        self.assertEqual(ctx.exception.http_body, BODY)


class GenerateTestHeaderTests(unittest.TestCase):
    def test_round_trip(self) -> None:
        header = Webhook.generate_test_header(BODY, SECRET)
        self.assertRegex(header, r"^t=\d+,v1=[0-9a-f]{64}$")
        self.assertEqual(Webhook.construct_event(BODY, header, SECRET).id, EVENT["id"])

    def test_matches_rehabify_signer(self) -> None:
        self.assertEqual(Webhook.generate_test_header(BODY, SECRET, timestamp=1791884113), rehabify_sign(BODY, SECRET, 1791884113))

    def test_verify_header(self) -> None:
        self.assertTrue(WebhookSignature.verify_header(BODY, Webhook.generate_test_header(BODY, SECRET), SECRET))

    def test_parse_header(self) -> None:
        self.assertEqual(WebhookSignature.parse_header("t=1, v1=aa ,v1=bb,v0=cc"), (1, ["aa", "bb"]))


if __name__ == "__main__":
    unittest.main()
