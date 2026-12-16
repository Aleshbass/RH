"""Messages Joy sends without being asked (proactive), counted per phone per Lagos day.

* ``joy:proactive:{phone}:{YYYY-MM-DD}`` (2 days): how many proactive messages went today. Care
  moments, the recovery rhythm and exercise reminders add to it; a wellbeing send goes only when
  it is still 0 (wellbeing always yields: at most one proactive message a day).
* ``joy:last_proactive:{phone}`` (7 days): "wellbeing" or "exercise", the stream the person got
  last, so a bare STOP stops that one (app/conversation/wellbeing.py).

Bookkeeping only: nothing here ever raises.
"""

from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

LAGOS = ZoneInfo("Africa/Lagos")
_COUNT_TTL_SECONDS = 2 * 24 * 3600
_LAST_TTL_SECONDS = 7 * 24 * 3600
STREAMS = ("wellbeing", "exercise")


def phone_key(phone: str) -> str:
    return (phone or "").lstrip("+")


def lagos_day(now: datetime | None = None) -> str:
    return (now or datetime.now(timezone.utc)).astimezone(LAGOS).strftime("%Y-%m-%d")


def count_key(phone: str, now: datetime | None = None) -> str:
    return f"joy:proactive:{phone_key(phone)}:{lagos_day(now)}"


def last_key(phone: str) -> str:
    return f"joy:last_proactive:{phone_key(phone)}"


def _client(client):
    if client is not None:
        return client
    from app.queue.tasks import _redis

    return _redis()


def mark_proactive(phone: str, kind: str | None = None, *, client=None, now: datetime | None = None) -> None:
    """One proactive message went to ``phone`` today; ``kind`` ("wellbeing" / "exercise") is
    remembered as the last stream they got. Only kept while Joy Wellbeing is on (it is the only
    reader), so with the switch off nothing here touches Redis."""
    if not phone:
        return
    try:
        import app.config

        if not getattr(app.config.get_settings(), "joy_wellbeing", False):
            return

        redis_client = _client(client)
        key = count_key(phone, now)
        redis_client.incr(key)
        redis_client.expire(key, _COUNT_TTL_SECONDS)
        if kind in STREAMS:
            redis_client.set(last_key(phone), kind, ex=_LAST_TTL_SECONDS)
    except Exception:
        pass


def proactive_count_today(phone: str, *, client=None, now: datetime | None = None) -> int | None:
    """Proactive messages sent today; None when Redis can't say."""
    try:
        value = _client(client).get(count_key(phone, now))
    except Exception:
        return None
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return None


def last_proactive(phone: str, *, client=None) -> str | None:
    try:
        value = _client(client).get(last_key(phone))
    except Exception:
        return None
    value = value.decode() if isinstance(value, bytes) else value
    return value if value in STREAMS else None
