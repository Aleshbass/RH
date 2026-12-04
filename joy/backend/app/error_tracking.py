"""Error tracking for Joy (Sentry), off unless SENTRY_DSN is set on the Railway service.

Owner, 4 Dec 2026: Joy's errors were only in Railway logs, so nobody was told when she broke.
Patients' words never leave Joy this way: no request bodies, no local variables, no cookies or
auth headers, and phone numbers, emails and long text in error messages are masked before an
event is sent (the same rules as the web app's lib/sentryScrub.ts).
"""

from __future__ import annotations

import logging
import os
import re
from typing import Any

logger = logging.getLogger(__name__)

_PHONE = re.compile(r"\+?\d[\d\s().-]{6,}\d")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_QUERY_SECRET = re.compile(r"([?&](?:token|code|pin|key|secret|signature|hub\.verify_token)=)[^&#\s]*", re.I)
_SECRET_HEADERS = {"authorization", "cookie", "x-hub-signature-256", "x-paystack-signature", "x-api-key", "x-internal-secret"}
_MAX_TEXT = 300


def scrub_text(value: str | None) -> str | None:
    """Masks phone numbers, emails and URL secrets, and keeps the start of long text only."""
    if not value:
        return value
    text = _QUERY_SECRET.sub(r"\1[redacted]", value)
    text = _EMAIL.sub("[email]", text)
    text = _PHONE.sub("[number]", text)
    return text if len(text) <= _MAX_TEXT else text[:_MAX_TEXT] + "…"


def scrub_event(event: dict[str, Any], _hint: Any = None) -> dict[str, Any]:
    request = event.get("request")
    if isinstance(request, dict):
        for key in ("data", "cookies", "env"):
            request.pop(key, None)
        if isinstance(request.get("url"), str):
            request["url"] = scrub_text(request["url"])
        if request.get("query_string"):
            request["query_string"] = "[redacted]"
        headers = request.get("headers")
        if isinstance(headers, dict):
            for name in list(headers):
                if name.lower() in _SECRET_HEADERS:
                    headers.pop(name)
    user = event.get("user")
    if isinstance(user, dict):
        for key in ("email", "ip_address", "username", "phone"):
            user.pop(key, None)
    for exc in (event.get("exception") or {}).get("values") or []:
        if isinstance(exc, dict) and isinstance(exc.get("value"), str):
            exc["value"] = scrub_text(exc["value"])
        for frame in ((exc or {}).get("stacktrace") or {}).get("frames") or []:
            if isinstance(frame, dict):
                frame.pop("vars", None)
    logentry = event.get("logentry")
    if isinstance(logentry, dict):
        if isinstance(logentry.get("message"), str):
            logentry["message"] = scrub_text(logentry["message"])
        logentry.pop("params", None)
    if isinstance(event.get("message"), str):
        event["message"] = scrub_text(event["message"])
    event.pop("extra", None)
    return event


def scrub_breadcrumb(crumb: dict[str, Any], _hint: Any = None) -> dict[str, Any]:
    if isinstance(crumb.get("message"), str):
        crumb["message"] = scrub_text(crumb["message"])
    data = crumb.get("data")
    if isinstance(data, dict):
        for key in ("url", "http.query"):
            if isinstance(data.get(key), str):
                data[key] = scrub_text(data[key])
        data.pop("headers", None)
        data.pop("body", None)
    return crumb


def init_error_tracking(component: str) -> bool:
    """Starts Sentry for the API or the worker when SENTRY_DSN is set. Never stops Joy starting."""
    dsn = os.environ.get("SENTRY_DSN", "").strip()
    if not dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        logger.warning("SENTRY_DSN is set but sentry-sdk isn't installed; error tracking is off")
        return False
    try:
        sentry_sdk.init(
            dsn=dsn,
            environment=os.environ.get("JOY_ENVIRONMENT", "development"),
            send_default_pii=False,
            include_local_variables=False,
            max_request_body_size="never",
            traces_sample_rate=0.0,
            before_send=scrub_event,
            before_breadcrumb=scrub_breadcrumb,
        )
        sentry_sdk.set_tag("component", component)
    except Exception:  # a bad DSN must not take Joy down
        logger.exception("Couldn't start error tracking")
        return False
    return True
