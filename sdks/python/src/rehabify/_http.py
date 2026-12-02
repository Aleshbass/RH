"""HTTP transport and the request engine (timeouts, retries, idempotency, error mapping)."""

import email.utils
import http.client
import json
import random
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import date, datetime, timezone
from typing import Any, Callable, Dict, List, Mapping, Optional, Tuple

from .errors import (
    APIConnectionError,
    APIError,
    APITimeoutError,
    ConflictError,
    RateLimitError,
    RehabifyError,
    error_class_for,
)
from ._objects import ResponseMeta

__all__ = ["HTTPClient", "UrllibHTTPClient", "Requestor", "RawResponse"]

RETRYABLE_STATUSES = frozenset([500, 502, 503, 504])

#: (status, lower-cased headers, body bytes)
RawResponse = Tuple[int, Dict[str, str], bytes]


class HTTPClient(object):
    """Interface for a custom transport (pass an instance as ``http_client=``).

    ``request`` must return ``(status, headers, body)`` with lower-cased header names for
    every HTTP response (including 4xx/5xx), and raise :class:`rehabify.APIConnectionError`
    (or :class:`rehabify.APITimeoutError`) when no response was received.
    """

    def request(self, method: str, url: str, headers: Mapping[str, str], body: Optional[bytes], timeout: float) -> RawResponse:
        raise NotImplementedError


def _lower_headers(headers: Any) -> Dict[str, str]:
    if headers is None:
        return {}
    return {str(k).lower(): str(v) for k, v in headers.items()}


class UrllibHTTPClient(HTTPClient):
    """The default transport: ``urllib.request`` from the standard library (honours ``HTTPS_PROXY``)."""

    def __init__(self) -> None:
        self._opener = urllib.request.build_opener()

    def request(self, method: str, url: str, headers: Mapping[str, str], body: Optional[bytes], timeout: float) -> RawResponse:
        req = urllib.request.Request(url, data=body, headers=dict(headers), method=method)
        try:
            with self._opener.open(req, timeout=timeout) as resp:
                return resp.status, _lower_headers(resp.headers), resp.read()
        except urllib.error.HTTPError as exc:
            try:
                data = exc.read()
            except Exception:
                data = b""
            return exc.code, _lower_headers(exc.headers), data
        except (socket.timeout, TimeoutError) as exc:
            raise APITimeoutError("Request to the Rehabify API timed out after {:g} s.".format(timeout)) from exc
        except urllib.error.URLError as exc:
            if isinstance(exc.reason, (socket.timeout, TimeoutError)):
                raise APITimeoutError("Request to the Rehabify API timed out after {:g} s.".format(timeout)) from exc
            raise APIConnectionError("Could not connect to the Rehabify API ({}).".format(exc.reason)) from exc
        except (http.client.HTTPException, OSError) as exc:
            raise APIConnectionError("Could not connect to the Rehabify API ({}).".format(exc)) from exc


def format_timestamp(value: datetime) -> str:
    """ISO-8601 UTC with milliseconds and ``Z``. Naive datetimes are treated as UTC."""
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    value = value.astimezone(timezone.utc)
    return value.strftime("%Y-%m-%dT%H:%M:%S.") + "{:03d}Z".format(value.microsecond // 1000)


def _json_default(value: Any) -> Any:
    if isinstance(value, datetime):
        return format_timestamp(value)
    if isinstance(value, date):
        return value.isoformat()
    raise TypeError("Object of type {} is not JSON serializable".format(type(value).__name__))


def encode_query(params: Optional[Mapping[str, Any]]) -> str:
    if not params:
        return ""
    pairs: List[Tuple[str, str]] = []
    for key, value in params.items():
        if value is None:
            continue
        if isinstance(value, datetime):
            value = format_timestamp(value)
        elif isinstance(value, bool):
            value = "true" if value else "false"
        pairs.append((key, str(value)))
    encoded = urllib.parse.urlencode(pairs)
    return "?" + encoded if encoded else ""


def parse_retry_after(value: Optional[str]) -> Optional[float]:
    """``Retry-After`` in seconds (delta-seconds or an HTTP date)."""
    if not value:
        return None
    value = value.strip()
    try:
        return max(0.0, float(value))
    except ValueError:
        pass
    try:
        parsed = email.utils.parsedate_to_datetime(value)
    except (TypeError, ValueError):
        return None
    if parsed is None:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return max(0.0, (parsed - datetime.now(timezone.utc)).total_seconds())


def _error_from_response(status: int, headers: Dict[str, str], body: bytes) -> RehabifyError:
    text = body.decode("utf-8", errors="replace")
    parsed: Any = None
    if text:
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None
    err = parsed.get("error") if isinstance(parsed, dict) else None
    if not isinstance(err, dict):
        err = {}

    def s(key: str) -> Optional[str]:
        value = err.get(key)
        return value if isinstance(value, str) else None

    error_type = s("type")
    cls = error_class_for(status, error_type)
    snippet = text.strip()[:200]
    message = s("message") or (
        "Unexpected response from the Rehabify API (HTTP {}): {}".format(status, snippet)
        if snippet
        else "Unexpected response from the Rehabify API (HTTP {}).".format(status)
    )
    env = headers.get("x-rehabify-environment")
    kwargs: Dict[str, Any] = dict(
        status=status,
        type=error_type or ("api_error" if status >= 500 else None),
        code=s("code"),
        param=s("param"),
        request_id=s("request_id") or headers.get("x-request-id"),
        doc_url=s("doc_url"),
        headers=headers,
        http_body=text,
        json_body=parsed,
        environment=env if env in ("sandbox", "live") else None,
    )
    if cls is ConflictError and isinstance(err.get("existing"), dict):
        kwargs["existing"] = err["existing"]
    if cls is RateLimitError:
        kwargs["retry_after"] = parse_retry_after(headers.get("retry-after"))
    return cls(message, **kwargs)


def _is_retryable(error: RehabifyError) -> bool:
    status = error.status or 0
    if status == 429 or status in RETRYABLE_STATUSES:
        return True
    # Documented as retryable: another request with the same key is still running.
    return status == 409 and error.code == "idempotency_request_in_progress"


class Requestor(object):
    """Sends one logical API request with retries (same ``Idempotency-Key`` on every attempt)."""

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str,
        timeout: float,
        max_network_retries: int,
        retry_initial_delay: float,
        retry_max_delay: float,
        max_retry_after: float,
        http_client: HTTPClient,
        user_agent: str,
        client_version: str,
        default_headers: Mapping[str, str],
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.api_key = api_key
        self.base_url = base_url
        self.timeout = timeout
        self.max_network_retries = max_network_retries
        self.retry_initial_delay = retry_initial_delay
        self.retry_max_delay = retry_max_delay
        self.max_retry_after = max_retry_after
        self.http_client = http_client
        self.user_agent = user_agent
        self.client_version = client_version
        self.default_headers = dict(default_headers)
        self._sleep = sleep

    def _backoff(self, retry_number: int) -> float:
        # Exponential backoff with full jitter: uniform(0, min(max, initial * 2^n)).
        cap = min(self.retry_max_delay, self.retry_initial_delay * (2 ** retry_number))
        return random.uniform(0, cap)

    def request(
        self,
        method: str,
        path: str,
        *,
        query: Optional[Mapping[str, Any]] = None,
        body: Optional[Mapping[str, Any]] = None,
        authenticated: bool = True,
        binary: bool = False,
        idempotency_key: Optional[str] = None,
        options: Optional[Mapping[str, Any]] = None,
        accept_statuses: Tuple[int, ...] = (),
    ) -> Tuple[Any, ResponseMeta]:
        """Returns ``(decoded JSON or (bytes, headers), ResponseMeta)``; raises a RehabifyError."""
        opts = dict(options or {})
        url = self.base_url + path + encode_query(query)
        timeout = float(opts.get("timeout", self.timeout))
        max_retries = max(0, int(opts.get("max_network_retries", self.max_network_retries)))
        if method == "POST":
            idempotency_key = idempotency_key or opts.get("idempotency_key") or str(uuid.uuid4())
        else:
            idempotency_key = None
        data = json.dumps(body or {}, default=_json_default).encode("utf-8") if method != "GET" else None

        headers: Dict[str, str] = {
            "Accept": "application/pdf, application/json" if binary else "application/json",
            "User-Agent": self.user_agent,
            "X-Rehabify-Client-Version": self.client_version,
        }
        headers.update(self.default_headers)
        if authenticated:
            headers["Authorization"] = "Bearer " + self.api_key
        if data is not None:
            headers["Content-Type"] = "application/json"
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        headers.update(opts.get("headers") or {})

        attempt = 0
        while True:
            attempt += 1
            retries_left = max_retries - (attempt - 1)
            try:
                status, resp_headers, resp_body = self.http_client.request(method, url, headers, data, timeout)
            except (APIConnectionError, OSError, http.client.HTTPException) as exc:
                if isinstance(exc, APIConnectionError):
                    conn_error: APIConnectionError = exc
                elif isinstance(exc, (socket.timeout, TimeoutError)):
                    conn_error = APITimeoutError("Request to the Rehabify API timed out after {:g} s.".format(timeout))
                    conn_error.__cause__ = exc
                else:
                    conn_error = APIConnectionError("Could not connect to the Rehabify API ({}).".format(exc))
                    conn_error.__cause__ = exc
                if retries_left > 0:
                    self._sleep(self._backoff(attempt - 1))
                    continue
                raise conn_error

            if status in accept_statuses and not binary:
                # A non-2xx status whose JSON body is a normal result (the health check's 503 "degraded").
                try:
                    accepted = json.loads(resp_body.decode("utf-8"))
                except ValueError:
                    accepted = None
                if isinstance(accepted, dict) and "error" not in accepted:
                    return accepted, ResponseMeta(status, resp_headers, idempotency_key, attempt)

            if 200 <= status < 300:
                meta = ResponseMeta(status, resp_headers, idempotency_key, attempt)
                content_type = resp_headers.get("content-type", "").lower()
                if binary:
                    if not content_type.startswith("application/pdf"):
                        raise APIError(
                            "Expected a PDF from the Rehabify API but got {}.".format(content_type or "no content type"),
                            status=status,
                            headers=resp_headers,
                            request_id=meta.request_id,
                            http_body=resp_body.decode("utf-8", errors="replace"),
                        )
                    return (resp_body, resp_headers), meta
                try:
                    decoded = json.loads(resp_body.decode("utf-8"))
                except ValueError:
                    decoded = None
                if not isinstance(decoded, dict):
                    raise APIError(
                        "Invalid JSON received from the Rehabify API (HTTP {}).".format(status),
                        status=status,
                        headers=resp_headers,
                        request_id=meta.request_id,
                        http_body=resp_body.decode("utf-8", errors="replace"),
                    )
                return decoded, meta

            error = _error_from_response(status, resp_headers, resp_body)
            if retries_left > 0 and _is_retryable(error):
                delay = self._backoff(attempt - 1)
                if isinstance(error, RateLimitError) and error.retry_after is not None:
                    # Don't sit on a long lockout (e.g. too many failed key attempts): surface it instead.
                    if error.retry_after > self.max_retry_after:
                        raise error
                    delay = max(delay, error.retry_after)
                self._sleep(delay)
                continue
            raise error
