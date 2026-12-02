import json
import os
import re
import time
import unittest
from datetime import datetime, timezone

from _support import LIVE_KEY, TEST_KEY, UUID_V4, MockServer, Recorded, Responder, referral, script

import rehabify
from rehabify.types import Referral, ReferralPatient

CREATE = dict(
    partner_reference="QUICKSTART-001",
    patient={"first_name": "Adeola", "phone": "+2348000000003"},
    consent={"granted": True},
)


class ServerTestCase(unittest.TestCase):
    server: MockServer

    def serve(self, handler):  # type: ignore[no-untyped-def]
        self.server = MockServer(handler)
        self.addCleanup(self.server.close)
        return self.server


class ConfigurationTests(unittest.TestCase):
    def test_rejects_publishable_keys(self) -> None:
        with self.assertRaises(rehabify.ConfigurationError) as ctx:
            rehabify.Rehabify("pk_test_" + "a" * 40)
        self.assertIn("Publishable keys", str(ctx.exception))
        self.assertIsInstance(ctx.exception, rehabify.RehabifyError)
        self.assertIsInstance(ctx.exception, ValueError)

    def test_rejects_missing_empty_and_malformed_keys(self) -> None:
        for bad in (None, "", "   "):
            with self.assertRaisesRegex(rehabify.ConfigurationError, "No API key provided"):
                rehabify.Rehabify(bad)
        with self.assertRaisesRegex(rehabify.ConfigurationError, "webhook signing secret"):
            rehabify.Rehabify("whsec_" + "a" * 40)
        with self.assertRaisesRegex(rehabify.ConfigurationError, "whitespace"):
            rehabify.Rehabify("sk_test_abc def")
        with self.assertRaisesRegex(rehabify.ConfigurationError, "start with sk_test_"):
            rehabify.Rehabify("rk_test_abc")
        with self.assertRaisesRegex(rehabify.ConfigurationError, "must be a string"):
            rehabify.Rehabify(42)  # type: ignore[arg-type]

    def test_environment_from_key(self) -> None:
        self.assertEqual(rehabify.Rehabify(TEST_KEY).environment, "sandbox")
        self.assertEqual(rehabify.Rehabify(LIVE_KEY).environment, "live")

    def test_validates_options(self) -> None:
        with self.assertRaises(rehabify.ConfigurationError):
            rehabify.Rehabify(TEST_KEY, timeout=0)
        with self.assertRaises(rehabify.ConfigurationError):
            rehabify.Rehabify(TEST_KEY, max_network_retries=-1)
        with self.assertRaises(rehabify.ConfigurationError):
            rehabify.Rehabify(TEST_KEY, base_url="api.example.com")

    def test_version_matches_pyproject(self) -> None:
        pyproject = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "pyproject.toml")
        with open(pyproject, encoding="utf-8") as fh:
            match = re.search(r'^version = "([^"]+)"', fh.read(), re.MULTILINE)
        assert match
        self.assertEqual(rehabify.VERSION, match.group(1))
        self.assertEqual(rehabify.__version__, match.group(1))


class RequestTests(ServerTestCase):
    def test_headers_and_body(self) -> None:
        server = self.serve(lambda req, res, n: res.send(201, referral()))
        client = server.client(app_info={"name": "acme-hmo", "version": "2.1.0", "url": "https://acme.example"})
        created = client.referrals.create(**CREATE)
        req = server.requests[0]
        self.assertEqual(req.method, "POST")
        self.assertEqual(req.path, "/v1/partners/referrals")
        self.assertEqual(req.headers["authorization"], "Bearer " + TEST_KEY)
        self.assertEqual(req.headers["content-type"], "application/json")
        self.assertEqual(req.headers["x-rehabify-client-version"], "rehabify-python/" + rehabify.VERSION)
        self.assertRegex(
            req.headers["user-agent"],
            r"^rehabify-python/{} python/\d+\.\d+\.\d+\S* acme-hmo/2\.1\.0 \(https://acme\.example\)$".format(re.escape(rehabify.VERSION)),
        )
        self.assertEqual(req.json, CREATE)
        self.assertIsInstance(created, Referral)
        self.assertIsInstance(created.patient, ReferralPatient)
        self.assertEqual(created.tracking_code, "RHB-4829173655")
        self.assertEqual(created["tracking_code"], "RHB-4829173655")
        self.assertEqual(created.source, "api")

    def test_response_metadata(self) -> None:
        server = self.serve(lambda req, res, n: res.send(200, referral(), {"Idempotent-Replayed": "true"}))
        result = server.client().referrals.retrieve("RHB-4829173655")
        meta = result.last_response
        assert meta is not None
        self.assertEqual(meta.request_id, "req_test_200")
        self.assertEqual(meta.environment, "sandbox")
        self.assertEqual(meta.api_version, "v1")
        self.assertEqual(meta.status_code, 200)
        self.assertTrue(meta.idempotent_replayed)
        self.assertEqual((meta.rate_limit.limit, meta.rate_limit.remaining, meta.rate_limit.reset), (10, 9, 1791884113))
        self.assertEqual(meta.attempts, 1)
        self.assertNotIn("last_response", json.dumps(result))
        self.assertIsNone(result.patient.last_response)

    def test_path_encoding(self) -> None:
        server = self.serve(lambda req, res, n: res.send(200, referral()))
        server.client().referrals.retrieve("HMO/REF 2026#1")
        self.assertEqual(server.requests[0].path, "/v1/partners/referrals/HMO%2FREF%202026%231")
        with self.assertRaises(ValueError):
            server.client().referrals.retrieve("")

    def test_query_serialisation(self) -> None:
        empty = {"object": "list", "data": [], "has_more": False, "next_cursor": None}
        server = self.serve(lambda req, res, n: res.send(200, empty))
        client = server.client()
        client.referrals.list(limit=50, status="in_treatment", created_after=datetime(2026, 10, 1, tzinfo=timezone.utc))
        self.assertEqual(server.requests[0].query, {"limit": "50", "status": "in_treatment", "created_after": "2026-10-01T00:00:00.000Z"})
        client.sessions.list(referral_id="RHB-4829173655", from_="2026-10-01T00:00:00.000Z", to=datetime(2026, 11, 1))
        self.assertEqual(
            server.requests[1].query,
            {"referral_id": "RHB-4829173655", "from": "2026-10-01T00:00:00.000Z", "to": "2026-11-01T00:00:00.000Z"},
        )

    def test_every_endpoint(self) -> None:
        listing = {"object": "list", "data": [], "has_more": False, "next_cursor": None}

        def handler(req: Recorded, res: Responder, n: int) -> None:
            if req.path.endswith("/pdf"):
                res.send(200, b"%PDF-1.3\n", {"Content-Type": "application/pdf"})
            elif req.path == "/v1/health":
                res.send(200, {"object": "health", "status": "ok", "time": "2026-12-02T00:00:00.000Z", "version": "v1", "latency_ms": 12})
            elif req.method == "GET" and not re.search(r"/(referrals|reports)/|commercial", req.path):
                res.send(200, listing)
            else:
                res.send(201 if req.method == "POST" else 200, {"object": "x"})

        server = self.serve(handler)
        c = server.client()
        c.referrals.create(**CREATE)
        c.referrals.list()
        c.referrals.retrieve("RHB-1")
        c.sessions.list()
        c.reports.retrieve("RHB-1")
        c.reports.pdf("RHB-1")
        c.providers.list(city="Lagos", mode="in_person")
        with self.assertWarns(DeprecationWarning):
            c.providers.search(specialty="Sports")
        c.referral_links.create()
        c.referral_links.list(limit=10)
        c.referral_links.update("link_1", status="inactive")
        c.commercial.retrieve()
        c.commissions.list(billing_period="2026-10")
        c.eligibility.check(member_id="WH-123", requested_sessions=6)
        c.sandbox.advance_referral("RHB-1", "booked")
        c.sandbox.trigger_webhook("referral.booked", referral_id="RHB-1")
        health = c.health()
        self.assertEqual(health.latency_ms, 12)
        self.assertEqual(
            ["{} {}".format(r.method, r.path) for r in server.requests],
            [
                "POST /v1/partners/referrals",
                "GET /v1/partners/referrals",
                "GET /v1/partners/referrals/RHB-1",
                "GET /v1/partners/sessions",
                "GET /v1/partners/reports/RHB-1",
                "GET /v1/partners/reports/RHB-1/pdf",
                "GET /v1/partners/providers",
                "GET /v1/partners/providers/search",
                "POST /v1/partners/referral-links",
                "GET /v1/partners/referral-links",
                "PATCH /v1/partners/referral-links/link_1",
                "GET /v1/partners/commercial",
                "GET /v1/partners/commissions",
                "POST /v1/partners/eligibility",
                "POST /v1/sandbox/referrals/RHB-1/advance",
                "POST /v1/sandbox/trigger-webhook",
                "GET /v1/health",
            ],
        )
        by = {"{} {}".format(r.method, r.path): r for r in server.requests}
        self.assertEqual(by["POST /v1/partners/referral-links"].json, {})
        self.assertEqual(by["PATCH /v1/partners/referral-links/link_1"].json, {"status": "inactive"})
        self.assertNotIn("idempotency-key", by["PATCH /v1/partners/referral-links/link_1"].headers)
        self.assertEqual(by["POST /v1/sandbox/referrals/RHB-1/advance"].json, {"status": "booked"})
        self.assertEqual(by["POST /v1/sandbox/trigger-webhook"].json, {"type": "referral.booked", "referral_id": "RHB-1"})
        self.assertEqual(by["POST /v1/partners/eligibility"].json, {"member_id": "WH-123", "requested_sessions": 6})
        self.assertNotIn("authorization", by["GET /v1/health"].headers)
        self.assertEqual(by["GET /v1/partners/providers"].query, {"city": "Lagos", "mode": "in_person"})


class HealthTests(ServerTestCase):
    def test_degraded_is_returned_not_raised(self) -> None:
        body = {"object": "health", "status": "degraded", "time": "2026-12-02T00:00:00.000Z", "version": "v1", "latency_ms": 5004}
        server = self.serve(lambda req, res, n: res.send(503, body))
        health = server.client().health()
        self.assertEqual(health.status, "degraded")
        assert health.last_response is not None
        self.assertEqual(health.last_response.status_code, 503)
        self.assertEqual(len(server.requests), 1)

    def test_non_json_503_still_raises(self) -> None:
        server = self.serve(lambda req, res, n: res.send(503, "<html>Service Unavailable</html>", {"Content-Type": "text/html"}))
        with self.assertRaises(rehabify.APIError):
            server.client().health()
        self.assertEqual(len(server.requests), 3)

    def test_error_body_on_503_raises(self) -> None:
        server = self.serve(lambda req, res, n: res.error(503, "api_error", "service_unavailable", "down"))
        with self.assertRaises(rehabify.APIError) as ctx:
            server.client(max_network_retries=0).health()
        self.assertEqual(ctx.exception.code, "service_unavailable")


class RetryTests(ServerTestCase):
    def test_idempotency_key_reused_across_retries(self) -> None:
        server = self.serve(
            script(
                lambda req, res, n: res.error(500, "api_error", "internal_error", "boom"),
                lambda req, res, n: res.drop(),
                lambda req, res, n: res.send(201, referral()),
            )
        )
        created = server.client().referrals.create(**CREATE)
        keys = [r.headers.get("idempotency-key") for r in server.requests]
        self.assertEqual(len(keys), 3)
        self.assertRegex(keys[0] or "", UUID_V4)
        self.assertEqual(len(set(keys)), 1)
        assert created.last_response is not None
        self.assertEqual(created.last_response.idempotency_key, keys[0])
        self.assertEqual(created.last_response.attempts, 3)

    def test_custom_key_and_fresh_key_per_call(self) -> None:
        server = self.serve(lambda req, res, n: res.send(201, referral()))
        client = server.client()
        client.referrals.create(idempotency_key="my-key-123", **CREATE)
        client.referrals.create(**CREATE)
        client.referrals.create(**CREATE)
        keys = [r.headers.get("idempotency-key") for r in server.requests]
        self.assertEqual(keys[0], "my-key-123")
        self.assertNotEqual(keys[1], keys[2])

    def test_get_has_no_idempotency_key(self) -> None:
        server = self.serve(lambda req, res, n: res.send(200, referral()))
        server.client().referrals.retrieve("RHB-1")
        self.assertNotIn("idempotency-key", server.requests[0].headers)

    def test_retries_5xx(self) -> None:
        for status in (500, 502, 503, 504):
            with self.subTest(status=status):
                server = MockServer(
                    script(
                        lambda req, res, n, s=status: res.send(s, "<html>bad gateway</html>", {"Content-Type": "text/html"}),
                        lambda req, res, n: res.send(200, referral()),
                    )
                )
                try:
                    result = server.client().referrals.retrieve("RHB-1")
                    assert result.last_response is not None
                    self.assertEqual(result.last_response.attempts, 2)
                finally:
                    server.close()

    def test_gives_up_after_max_retries(self) -> None:
        server = self.serve(lambda req, res, n: res.error(503, "api_error", "service_unavailable", "Temporary outage"))
        with self.assertRaises(rehabify.APIError) as ctx:
            server.client(max_network_retries=3).referrals.retrieve("RHB-1")
        self.assertEqual(ctx.exception.code, "service_unavailable")
        self.assertEqual(len(server.requests), 4)

    def test_zero_retries(self) -> None:
        server = self.serve(lambda req, res, n: res.error(500, "api_error", "internal_error", "boom"))
        with self.assertRaises(rehabify.APIError):
            server.client(max_network_retries=0).referrals.retrieve("RHB-1")
        self.assertEqual(len(server.requests), 1)
        with self.assertRaises(rehabify.APIError):
            server.client().referrals.retrieve("RHB-1", request_options={"max_network_retries": 0})
        self.assertEqual(len(server.requests), 2)

    def test_never_retries_other_4xx_or_501(self) -> None:
        cases = [
            (400, "invalid_request_error", "invalid_parameter", rehabify.InvalidRequestError),
            (401, "authentication_error", "invalid_api_key", rehabify.AuthenticationError),
            (403, "permission_error", "sandbox_only", rehabify.PermissionError),
            (404, "not_found_error", "referral_not_found", rehabify.NotFoundError),
            (409, "conflict_error", "duplicate_partner_reference", rehabify.ConflictError),
            (410, "invalid_request_error", "link_inactive", rehabify.InvalidRequestError),
            (422, "invalid_request_error", "validation_error", rehabify.InvalidRequestError),
            (501, "api_error", "feature_not_available", rehabify.APIError),
        ]
        for status, type_, code, cls in cases:
            with self.subTest(status=status):
                server = MockServer(lambda req, res, n, a=(status, type_, code): res.error(a[0], a[1], a[2], a[2] + " happened"))
                try:
                    with self.assertRaises(cls) as ctx:
                        server.client().referrals.create(**CREATE)
                    self.assertEqual(ctx.exception.status, status)
                    self.assertEqual(len(server.requests), 1)
                finally:
                    server.close()

    def test_retries_idempotency_in_progress(self) -> None:
        server = self.serve(
            script(
                lambda req, res, n: res.error(409, "conflict_error", "idempotency_request_in_progress", "still running"),
                lambda req, res, n: res.send(201, referral(), {"Idempotent-Replayed": "true"}),
            )
        )
        created = server.client().referrals.create(**CREATE)
        self.assertEqual(len(server.requests), 2)
        self.assertEqual(server.requests[0].headers["idempotency-key"], server.requests[1].headers["idempotency-key"])
        assert created.last_response is not None
        self.assertTrue(created.last_response.idempotent_replayed)

    def test_honours_retry_after(self) -> None:
        server = self.serve(
            script(
                lambda req, res, n: res.error(429, "rate_limit_error", "rate_limit_exceeded", "slow down", {"Retry-After": "1"}),
                lambda req, res, n: res.send(200, referral()),
            )
        )
        started = time.monotonic()
        server.client().referrals.retrieve("RHB-1")
        elapsed = time.monotonic() - started
        self.assertEqual(len(server.requests), 2)
        self.assertGreaterEqual(elapsed, 0.95)

    def test_long_retry_after_is_raised(self) -> None:
        server = self.serve(lambda req, res, n: res.error(429, "rate_limit_error", "rate_limit_exceeded", "locked", {"Retry-After": "600"}))
        with self.assertRaises(rehabify.RateLimitError) as ctx:
            server.client().referrals.retrieve("RHB-1")
        self.assertEqual(ctx.exception.retry_after, 600)
        self.assertEqual(len(server.requests), 1)

    def test_network_errors(self) -> None:
        server = self.serve(lambda req, res, n: res.drop())
        with self.assertRaises(rehabify.APIConnectionError) as ctx:
            server.client(max_network_retries=2).referrals.retrieve("RHB-1")
        self.assertNotIsInstance(ctx.exception, rehabify.APITimeoutError)
        self.assertIsNotNone(ctx.exception.__cause__)
        self.assertEqual(len(server.requests), 3)

    def test_timeouts(self) -> None:
        def slow(req: Recorded, res: Responder, n: int) -> None:
            time.sleep(0.6)
            res.send(200, referral())

        server = self.serve(slow)
        with self.assertRaises(rehabify.APITimeoutError) as ctx:
            server.client(timeout=0.1, max_network_retries=1).referrals.retrieve("RHB-1")
        self.assertIsInstance(ctx.exception, rehabify.APIConnectionError)
        self.assertIn("timed out", str(ctx.exception))
        self.assertEqual(len(server.requests), 2)

    def test_custom_transport(self) -> None:
        calls = []

        class Transport(rehabify.HTTPClient):
            def request(self, method, url, headers, body, timeout):  # type: ignore[no-untyped-def]
                calls.append((method, url, dict(headers), body, timeout))
                if len(calls) == 1:
                    raise ConnectionResetError("reset by peer")
                return 200, {"x-request-id": "req_custom", "content-type": "application/json"}, json.dumps(referral()).encode()

        client = rehabify.Rehabify(TEST_KEY, http_client=Transport(), retry_initial_delay=0, retry_max_delay=0, timeout=12)
        result = client.referrals.retrieve("RHB-1")
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0][1], "https://api.physioaroundme.com/v1/partners/referrals/RHB-1")
        self.assertEqual(calls[0][4], 12)
        assert result.last_response is not None
        self.assertEqual(result.last_response.request_id, "req_custom")


class ErrorTests(ServerTestCase):
    def test_maps_every_field(self) -> None:
        server = self.serve(
            lambda req, res, n: res.error(422, "invalid_request_error", "validation_error", "patient.phone must be a valid phone number.", param="patient.phone")
        )
        with self.assertRaises(rehabify.InvalidRequestError) as ctx:
            server.client().referrals.create(**CREATE)
        err = ctx.exception
        self.assertEqual(err.status, 422)
        self.assertEqual(err.http_status, 422)
        self.assertEqual(err.type, "invalid_request_error")
        self.assertEqual(err.code, "validation_error")
        self.assertEqual(err.param, "patient.phone")
        self.assertEqual(err.message, "patient.phone must be a valid phone number.")
        self.assertEqual(err.request_id, "req_err_422_validation_error")
        self.assertEqual(err.doc_url, "https://docs.physioaroundme.com/getting-started/errors#validation_error")
        self.assertEqual(err.environment, "sandbox")
        self.assertEqual(err.headers["x-request-id"], "req_err_422_validation_error")
        self.assertEqual(err.json_body["error"]["code"], "validation_error")
        self.assertIn('"validation_error"', err.http_body or "")
        self.assertIn("request_id=req_err_422_validation_error", str(err))

    def test_duplicate_partner_reference_existing(self) -> None:
        existing = {"id": "jd7f3k2m9x1q8w4e5r6t7y8u9i0o1p2a", "tracking_code": "RHB-4829173655"}
        server = self.serve(lambda req, res, n: res.error(409, "conflict_error", "duplicate_partner_reference", "exists", existing=existing))
        with self.assertRaises(rehabify.ConflictError) as ctx:
            server.client().referrals.create(**CREATE)
        self.assertEqual(ctx.exception.existing, existing)

    def test_non_json_error(self) -> None:
        server = self.serve(lambda req, res, n: res.send(404, "Not Found", {"Content-Type": "text/plain", "X-Request-Id": "req_plain"}))
        with self.assertRaises(rehabify.NotFoundError) as ctx:
            server.client().referrals.retrieve("RHB-1")
        self.assertEqual(ctx.exception.request_id, "req_plain")
        self.assertIsNone(ctx.exception.code)
        self.assertIn("HTTP 404", ctx.exception.message)

    def test_invalid_json_success(self) -> None:
        server = self.serve(lambda req, res, n: res.send(200, "{not json"))
        with self.assertRaisesRegex(rehabify.APIError, "Invalid JSON"):
            server.client().referrals.retrieve("RHB-1")

    def test_permission_alias(self) -> None:
        self.assertIs(rehabify.PermissionDeniedError, rehabify.PermissionError)


class PdfTests(ServerTestCase):
    def test_returns_bytes(self) -> None:
        pdf = b"%PDF-1.3\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\ntrailer\n%%EOF\n"
        server = self.serve(
            lambda req, res, n: res.send(
                200,
                pdf,
                {
                    "Content-Type": "application/pdf",
                    "Content-Disposition": 'attachment; filename="rehabify-report-RHB-4829173655.pdf"',
                    "X-Request-Id": "req_pdf_1",
                },
            )
        )
        file = server.client().reports.pdf("RHB-4829173655")
        self.assertIsInstance(file, bytes)
        self.assertEqual(bytes(file), pdf)
        self.assertTrue(file.startswith(b"%PDF-"))
        self.assertEqual(file.filename, "rehabify-report-RHB-4829173655.pdf")
        self.assertEqual(file.content_type, "application/pdf")
        assert file.last_response is not None
        self.assertEqual(file.last_response.request_id, "req_pdf_1")
        self.assertIn("application/pdf", server.requests[0].headers["accept"])

    def test_json_error(self) -> None:
        server = self.serve(lambda req, res, n: res.error(404, "not_found_error", "referral_not_found", "No referral"))
        with self.assertRaises(rehabify.NotFoundError):
            server.client().reports.pdf("RHB-0000000000")


class ObjectTests(unittest.TestCase):
    def test_attribute_and_dict_access(self) -> None:
        r = Referral.construct_from(referral(provider={"name": "Sandbox Physiotherapist", "license_number": "SANDBOX-0001"}))
        self.assertEqual(r.provider.name, "Sandbox Physiotherapist")
        self.assertEqual(r["provider"]["license_number"], "SANDBOX-0001")
        self.assertEqual(r.to_dict()["provider"], {"name": "Sandbox Physiotherapist", "license_number": "SANDBOX-0001"})
        with self.assertRaises(AttributeError):
            r.no_such_field  # noqa: B018
        self.assertFalse(hasattr(r, "no_such_field"))
        self.assertIn("tracking_code", dir(r))

    def test_unknown_fields_survive(self) -> None:
        r = Referral.construct_from(referral(new_field={"nested": True}))
        self.assertTrue(r.new_field.nested)


if __name__ == "__main__":
    unittest.main()
