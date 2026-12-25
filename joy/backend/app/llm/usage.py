"""What Joy's AI used (tokens, characters, seconds), for Admin › AI usage on the website.

``record`` queues one line per AI call in Redis; a thread in the worker posts them to RH in batches
(``/joy-integration/ai_usage``, signed like every other Joy -> RH call). Counts only: never the words
sent or received. The phone goes with the line so RH can count it for the right person; RH keeps the
account, or a one-way code when the number has none, never the number.

Nothing here can break a reply: every failure is swallowed, and nothing happens at all where the RH
gateway isn't set up (tests, development).
"""
from __future__ import annotations

import json
import logging
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

import httpx

logger = logging.getLogger(__name__)

USAGE_KEY = "joy:ai_usage"
MAX_QUEUED = 5_000  # kept while RH is unreachable; the oldest go first beyond this
BATCH = 100
FLUSH_EVERY_SECONDS = 20

_phone: ContextVar[str | None] = ContextVar("joy_ai_usage_phone", default=None)
_feature: ContextVar[str | None] = ContextVar("joy_ai_usage_feature", default=None)


@contextmanager
def scope(*, phone: str | None = None, feature: str | None = None) -> Iterator[None]:
    """Count the AI calls made inside for this person and feature."""
    phone_token = _phone.set(phone or _phone.get())
    feature_token = _feature.set(feature or _feature.get())
    try:
        yield
    finally:
        _phone.reset(phone_token)
        _feature.reset(feature_token)


def _enabled() -> bool:
    from app.config import get_settings

    settings = get_settings()
    return bool(settings.rh_convex_gateway_base_url and settings.rh_convex_gateway_hmac_secret)


def _redis_client(client=None):
    if client is not None:
        return client
    from app.queue.tasks import _redis

    return _redis()


def out_of_credit(error: object) -> bool:
    """The provider refused because the account has no credit left (not just "too many at once")."""
    response = getattr(error, "response", None) if isinstance(error, httpx.HTTPStatusError) else error
    if not isinstance(response, httpx.Response):
        return False
    if response.status_code == 402:
        return True
    if response.status_code not in (401, 429):
        return False
    try:
        body = response.json()
    except Exception:
        return False
    detail = body.get("error") or body.get("detail") if isinstance(body, dict) else None
    if not isinstance(detail, dict):
        return False
    return bool({"insufficient_quota", "quota_exceeded"} & {str(detail.get(key)) for key in ("code", "type", "status")})


def record(
    *,
    provider: str,
    model: str,
    kind: str,
    feature: str | None = None,
    usage: dict | None = None,
    characters: int = 0,
    seconds: float = 0.0,
    error: object = None,
    client=None,
) -> None:
    """One AI call. ``usage`` is an OpenAI-style usage object; ``error`` marks a failed call."""
    try:
        if not _enabled():
            return
        usage = usage if isinstance(usage, dict) else {}
        details = usage.get("prompt_tokens_details")
        item = {
            "feature": feature or _feature.get() or "joy_chat",
            "phone": _phone.get(),
            "provider": provider,
            "model": model,
            "kind": kind,
            "input_tokens": int(usage.get("prompt_tokens") or 0),
            "cached_tokens": int((details or {}).get("cached_tokens") or 0) if isinstance(details, dict) else 0,
            "output_tokens": int(usage.get("completion_tokens") or 0),
            "characters": int(characters),
            "seconds": round(float(seconds), 1),
            "failed": error is not None,
            "out_of_credit": out_of_credit(error),
            "at": int(time.time() * 1000),
        }
        redis_client = _redis_client(client)
        redis_client.lpush(USAGE_KEY, json.dumps(item, separators=(",", ":")))
        redis_client.ltrim(USAGE_KEY, 0, MAX_QUEUED - 1)
    except Exception:
        logger.warning("joy_ai_usage_not_recorded provider=%s", provider)


def flush_once(*, client=None, gateway=None) -> int:
    """Post up to 100 queued lines to RH, oldest first. Kept for a retry if RH can't take them."""
    redis_client = _redis_client(client)
    pipe = redis_client.pipeline(transaction=True)
    pipe.lrange(USAGE_KEY, -BATCH, -1)
    pipe.ltrim(USAGE_KEY, 0, -BATCH - 1)
    raw_items, _ = pipe.execute()
    if not raw_items:
        return 0
    items = []
    for raw in reversed(raw_items):
        try:
            items.append(json.loads(raw))
        except ValueError:
            continue
    if not items:
        return 0
    try:
        if gateway is None:
            from app.config import get_settings
            from app.integrations.rh_client import RHConvexGatewayClient

            settings = get_settings()
            gateway = RHConvexGatewayClient(settings.rh_convex_gateway_base_url, settings.rh_convex_gateway_hmac_secret)
        gateway.call("ai_usage", {"items": items})
    except Exception as error:
        if getattr(error, "retryable", True) is False:
            logger.error("joy_ai_usage_rejected count=%s code=%s", len(items), getattr(error, "code", None))
            return 0
        redis_client.rpush(USAGE_KEY, *raw_items)  # back on the oldest end, same order
        redis_client.ltrim(USAGE_KEY, 0, MAX_QUEUED - 1)
        logger.warning("joy_ai_usage_retry_later count=%s", len(items))
        return 0
    return len(items)


def _loop(stop: threading.Event) -> None:
    client = _redis_client()
    while not stop.wait(FLUSH_EVERY_SECONDS):
        try:
            while flush_once(client=client) == BATCH:
                pass
        except Exception:
            logger.warning("joy_ai_usage_flush_failed", exc_info=True)
            try:
                client = _redis_client()
            except Exception:
                pass


def start_usage_thread() -> threading.Thread | None:
    """Started by the worker; nothing to do where the RH gateway isn't set up."""
    if not _enabled():
        return None
    thread = threading.Thread(target=_loop, args=(threading.Event(),), name="joy-ai-usage", daemon=True)
    thread.start()
    return thread
