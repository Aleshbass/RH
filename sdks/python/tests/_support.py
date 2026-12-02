"""Test helpers: a scripted mock of the Rehabify API on http.server."""

import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable, Dict, List, Optional
from urllib.parse import parse_qsl, urlsplit

# Test the source tree unless REHABIFY_TEST_INSTALLED=1 (then test the installed package).
if os.environ.get("REHABIFY_TEST_INSTALLED") != "1":
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src"))

import rehabify  # noqa: E402

TEST_KEY = "sk_test_" + "a" * 40
LIVE_KEY = "sk_live_" + "b" * 40
UUID_V4 = r"^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"


class Recorded(object):
    def __init__(self, method: str, raw_path: str, headers: Dict[str, str], body: bytes) -> None:
        parts = urlsplit(raw_path)
        self.method = method
        self.path = parts.path
        self.query = dict(parse_qsl(parts.query, keep_blank_values=True))
        self.headers = headers
        self.body = body
        try:
            self.json = json.loads(body.decode("utf-8")) if body else None
        except ValueError:
            self.json = None


class Responder(object):
    def __init__(self, handler: BaseHTTPRequestHandler) -> None:
        self._h = handler
        self.done = False

    def send(self, status: int, body: Any, headers: Optional[Dict[str, str]] = None) -> None:
        payload = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body)).encode("utf-8")
        all_headers = {
            "Content-Type": "application/json",
            "X-Request-Id": "req_test_{}".format(status),
            "X-Rehabify-Environment": "sandbox",
            "X-Rehabify-Api-Version": "v1",
            "X-RateLimit-Limit": "10",
            "X-RateLimit-Remaining": "9",
            "X-RateLimit-Reset": "1791884113",
        }
        all_headers.update(headers or {})
        all_headers["Content-Length"] = str(len(payload))
        self._h.send_response(status)
        for key, value in all_headers.items():
            self._h.send_header(key, value)
        self._h.end_headers()
        self._h.wfile.write(payload)
        self.done = True

    def error(self, status: int, type_: str, code: str, message: str, headers: Optional[Dict[str, str]] = None, **extra: Any) -> None:
        request_id = "req_err_{}_{}".format(status, code)
        err: Dict[str, Any] = {"type": type_, "code": code, "message": message}
        err.update(extra)
        err["request_id"] = request_id
        err["doc_url"] = "https://docs.physioaroundme.com/getting-started/errors#" + code
        merged = {"X-Request-Id": request_id}
        merged.update(headers or {})
        self.send(status, {"error": err}, merged)

    def drop(self) -> None:
        """Closes the connection without sending a response."""
        self._h.close_connection = True
        self.done = True


Handler = Callable[[Recorded, Responder, int], None]


class _RequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # silence the default stderr logging
        pass

    def _handle(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length) if length else b""
        record = Recorded(self.command, self.path, {k.lower(): v for k, v in self.headers.items()}, body)
        mock: MockServer = self.server.mock  # type: ignore[attr-defined]
        with mock.lock:
            mock.requests.append(record)
            n = len(mock.requests)
        responder = Responder(self)
        try:
            mock.handler(record, responder, n)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    do_GET = _handle
    do_POST = _handle
    do_PATCH = _handle


class _Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request: Any, client_address: Any) -> None:  # client went away (timeouts)
        pass


class MockServer(object):
    def __init__(self, handler: Handler) -> None:
        self.handler = handler
        self.requests: List[Recorded] = []
        self.lock = threading.Lock()
        self.httpd = _Server(("127.0.0.1", 0), _RequestHandler)
        self.httpd.mock = self  # type: ignore[attr-defined]
        self.thread = threading.Thread(target=self.httpd.serve_forever, kwargs={"poll_interval": 0.05}, daemon=True)
        self.thread.start()

    @property
    def url(self) -> str:
        return "http://127.0.0.1:{}/v1".format(self.httpd.server_address[1])

    def close(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def client(self, **kwargs: Any) -> "rehabify.Rehabify":
        options: Dict[str, Any] = {"base_url": self.url, "retry_initial_delay": 0.001, "retry_max_delay": 0.005}
        options.update(kwargs)
        return rehabify.Rehabify(TEST_KEY, **options)


def script(*steps: Handler) -> Handler:
    """Answers with each step in turn (the last one repeats)."""

    def handler(req: Recorded, res: Responder, n: int) -> None:
        steps[min(n, len(steps)) - 1](req, res, n)

    return handler


def referral(**overrides: Any) -> Dict[str, Any]:
    value: Dict[str, Any] = {
        "object": "referral",
        "id": "jd7f3k2m9x1q8w4e5r6t7y8u9i0o1p2a",
        "tracking_code": "RHB-4829173655",
        "partner_reference": "HMO-REF-2026-0091",
        "environment": "sandbox",
        "status": "received",
        "source": "api",
        "patient": {
            "first_name": "Adeola",
            "last_name": "Balogun",
            "phone": "+2348000000003",
            "email": None,
            "city": "Lagos",
            "state": "Lagos",
            "area": None,
            "preferred_language": "en",
        },
        "clinical": {"condition": "Lower back pain", "priority": "standard", "recommended_sessions": 6, "referring_clinician": None},
        "care": {"preferred_mode": "patient_choice", "preferred_contact_channel": "whatsapp"},
        "billing_mode": "patient_self_pay",
        "provider": None,
        "sessions": {"completed": 0, "total": 6, "last_session_at": None, "next_session_at": None},
        "links": {
            "tracking_url": "https://physioaroundme.com/track/RHB-4829173655",
            "whatsapp_intake_url": "https://wa.me/2348061525811?text=START%20RHB-4829173655",
        },
        "metadata": {},
        "created_at": "2026-12-02T09:30:00.000Z",
        "updated_at": "2026-12-02T09:30:00.000Z",
    }
    value.update(overrides)
    return value
