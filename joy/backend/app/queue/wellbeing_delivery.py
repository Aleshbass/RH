"""Joy Wellbeing delivery: RH's wellbeing sends go out from their own queue, then outcomes go back.

RH (the brain) decides who gets what and when, and posts signed batches to
POST /api/integrations/rh/wellbeing/batch (app/api/internal/rh_events.py). Each send id is queued
once on ``joy:wellbeing_out``, a queue of its own: never one of the transactional queues, so a
batch of tips can never delay a booking confirmation or a safety alert.

The queue is worked by its own thread in the worker (``start_wellbeing_thread``), not by the main
loop: the main loop waits up to 5 seconds on the inbound queue each turn, so draining tips there
would either hold up patients' replies or trickle at one tip per 5 seconds. The thread sends at
most 10 a second and also posts the delivery reports to RH every ~30 seconds. A send is taken off
the queue before it goes (at most once): a crash can lose a tip, never send one twice.

For each send, in order, it is skipped when:
  expired · the person isn't a known Joy patient · they said STOP (Patient.wellbeing_opted_out_at)
  · they're in a booking or intake step, a check-in, a human takeover or a safety escalation
  · a proactive message already went to them today (one a day, shared with care moments, the
    recovery rhythm and exercise reminders: wellbeing always yields) · the 24-hour window can't be
    checked (a Redis error means skip, never "open").
Then: window open -> free-form text (buttons, media), exactly as RH wrote it; window closed and
RH allows a paid send with a template -> that MARKETING template with "Show me" / "Pause" quick
replies (the full content is kept 7 days for the tap); otherwise skipped ("window_closed"). It
never falls back to the generic update template or a utility template.

Reports (``joy:wellbeing_reports``): sent / skipped / failed from here, delivered / read / failed
with Meta's pricing from the status webhook (``record_status``), tapped / replied from the chat.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.types import ConversationStage
from app.queue.proactive import mark_proactive, phone_key, proactive_count_today

logger = logging.getLogger(__name__)

REPORTS_KEY = "joy:wellbeing_reports"
MAX_REPORTS = 10_000  # kept while RH is unreachable; the oldest go first beyond this
REPORT_BATCH = 100
FLUSH_EVERY_SECONDS = 30
SENDS_PER_SECOND = 10
_WEEK = 7 * 24 * 3600
_DAY = 24 * 3600
USER_MARKER_SECONDS = 30 * 24 * 3600
_BUSY_FRESH = timedelta(hours=24)  # a booking or intake step older than this is abandoned, not active

_ESCALATION_STAGES = {ConversationStage.MEDICAL_ESCALATION.value, ConversationStage.EMERGENCY_ESCALATION.value}
_INTAKE_STAGES = {
    ConversationStage.SAFETY_INTRODUCTION.value, ConversationStage.SAFETY_SCREEN.value,
    ConversationStage.TRIAGE_SUMMARY.value, ConversationStage.POLICY_REVIEW.value,
    ConversationStage.POLICY_ACCEPTANCE.value, ConversationStage.SPECIALIST_MATCHING.value,
    ConversationStage.SLOT_SELECTION.value, ConversationStage.AWAITING_PAYMENT.value,
}
_GRAPH_CODE = re.compile(r'"code":\s*(\d+)')


def enabled() -> bool:
    import app.config

    return bool(getattr(app.config.get_settings(), "joy_wellbeing", False))


def now_ms() -> int:
    return int(time.time() * 1000)


def _redis_client(client=None):
    if client is not None:
        return client
    from app.queue.tasks import _redis

    return _redis()


# ── keys ────────────────────────────────────────────────────────────────────────────────────
def pending_key(send_id: str) -> str:
    return f"joy:wb_pending:{send_id}"


def replies_key(send_id: str) -> str:
    return f"joy:wb_replies:{send_id}"


def last_send_key(phone: str) -> str:
    return f"joy:wb_last:{phone_key(phone)}"


def user_marker_key(phone: str) -> str:
    return f"joy:wb_user:{phone_key(phone)}"


def inbound_key(phone: str) -> str:
    return f"joy:wb_inbound:{phone_key(phone)}"


def phone_keys(phone: str) -> list[str]:
    """Every wellbeing key held per phone (for erasure)."""
    return [last_send_key(phone), user_marker_key(phone), inbound_key(phone)]


# ── reports ─────────────────────────────────────────────────────────────────────────────────
def push_report(item: dict, client=None) -> None:
    """Queue one outcome for RH. Never raises."""
    if not isinstance(item, dict) or not item.get("send_id") or not item.get("status"):
        return
    try:
        redis_client = _redis_client(client)
        redis_client.lpush(REPORTS_KEY, json.dumps(item, separators=(",", ":")))
        redis_client.ltrim(REPORTS_KEY, 0, MAX_REPORTS - 1)
    except Exception:
        logger.warning("joy_wellbeing_report_not_queued status=%s", item.get("status"))


def report_tap(send_id: str, action: str, client=None) -> None:
    if send_id:
        push_report({"send_id": send_id, "status": "tapped", "action": action[:40], "at": now_ms()}, client)


def _json(value) -> dict | None:
    if not value:
        return None
    try:
        data = json.loads(value)
    except (TypeError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def pending_item(send_id: str, client=None) -> dict | None:
    """The full content of a send that went as a template (for its "Show me" tap)."""
    try:
        return _json(_redis_client(client).get(pending_key(send_id)))
    except Exception:
        return None


def replies_for(send_id: str, client=None) -> dict:
    """RH's answers to this send's own buttons ({button id: text})."""
    try:
        redis_client = _redis_client(client)
        data = _json(redis_client.get(replies_key(send_id)))
        if data is None:
            data = (pending_item(send_id, redis_client) or {}).get("replies")
    except Exception:
        return {}
    return {str(k): str(v) for k, v in (data or {}).items() if isinstance(v, str) and v.strip()} if isinstance(data, dict) else {}


def record_status(status: dict, client=None) -> None:
    """A WhatsApp status for a wellbeing message: delivered / read / failed (with Meta's pricing),
    reported once per (wamid, status). Called by the webhook; never raises."""
    if not enabled() or not isinstance(status, dict):
        return
    kind = str(status.get("status") or "")
    wamid = str(status.get("id") or "")
    if kind not in ("delivered", "read", "failed") or not wamid:
        return
    try:
        from app.queue.tasks import outbound_ref

        ref = outbound_ref(wamid)
        if not ref:
            return
        redis_client = _redis_client(client)
        if not redis_client.set(f"joy:wb_status:{wamid}:{kind}", "1", nx=True, ex=_WEEK):
            return
        try:
            at = int(status.get("timestamp")) * 1000
        except (TypeError, ValueError):
            at = now_ms()
        item: dict = {"send_id": ref, "status": kind, "wamid": wamid, "at": at}
        pricing = status.get("pricing")
        if isinstance(pricing, dict):
            if "billable" in pricing:
                item["billable"] = bool(pricing.get("billable"))
            if pricing.get("category"):
                item["pricing_category"] = str(pricing["category"])[:40]
        if kind == "failed":
            errors = [e for e in status.get("errors") or [] if isinstance(e, dict)]
            if errors and errors[0].get("code") is not None:
                item["error_code"] = str(errors[0]["code"])[:20]
        push_report(item, redis_client)
    except Exception:
        logger.warning("joy_wellbeing_status_not_recorded status=%s", kind)


# ── delivery ────────────────────────────────────────────────────────────────────────────────
def _last_message_at(session: Session, conversation: Conversation) -> datetime | None:
    from sqlalchemy import func

    from app.models.conversation import Message

    return session.scalar(select(func.max(Message.created_at)).where(Message.conversation_id == conversation.id))


def busy_reason(session: Session, conversation: Conversation | None, *, now: datetime | None = None) -> str | None:
    """Why a proactive wellbeing message must not interrupt this chat now (None: it may)."""
    if conversation is None:
        return None
    current = now or datetime.now(timezone.utc)
    if conversation.human_takeover:
        return "human_takeover"
    if conversation.stage in _ESCALATION_STAGES:
        return "escalation"
    context = conversation.booking_context or {}
    from app.conversation.check_in import _active as check_in_active

    if check_in_active(dict(context), current) is not None:
        return "check_in"
    from app.triage import self_referral as sr

    step = sr.current_step(conversation)
    in_intake = step is not None and step != sr.BOOKING
    if conversation.booking_substate or in_intake or conversation.stage in _INTAKE_STAGES:
        last = _last_message_at(session, conversation)
        if last is not None and last.tzinfo is None:
            last = last.replace(tzinfo=timezone.utc)
        if last is None or current - last < _BUSY_FRESH:
            return "booking" if conversation.booking_substate else "intake"
    return None


def patient_for_rh_id(session: Session, rh_patient_id: str) -> Patient | None:
    """The Joy patient whose own Rehabify record this is (never a caregiver's cared-for mapping)."""
    if not rh_patient_id:
        return None
    mapping = session.scalar(select(RHIdentityMapping).where(
        RHIdentityMapping.rh_record_id == rh_patient_id, RHIdentityMapping.persona == "patient",
    ))
    return session.get(Patient, mapping.joy_person_id) if mapping is not None else None


def _conversation(session: Session, patient: Patient) -> Conversation | None:
    return session.scalar(select(Conversation).where(
        Conversation.person_id == patient.id, Conversation.persona == "patient",
    ))


def _valid_template(template) -> bool:
    return isinstance(template, dict) and isinstance(template.get("name"), str) and bool(template["name"].strip())


def _error_code(error: BaseException) -> str:
    code = _GRAPH_CODE.search(str(error))
    return code.group(1) if code else type(error).__name__[:40]


def deliver(item: dict, *, session: Session, client=None, now: datetime | None = None,
            send_message=None, send_template=None) -> dict:
    """Send (or skip) one wellbeing item; returns its report."""
    from app.queue.tasks import send_wellbeing_message, send_wellbeing_template, wellbeing_window_open

    current = now or datetime.now(timezone.utc)
    at = int(current.timestamp() * 1000)
    send_id = str(item.get("send_id") or "")

    def skipped(reason: str) -> dict:
        return {"send_id": send_id, "status": "skipped", "skip_reason": reason, "at": at}

    expires = item.get("expires_at")
    if isinstance(expires, (int, float)) and expires < at:
        return skipped("expired")
    text = str(item.get("text") or "").strip()
    if not text:
        return skipped("empty")
    patient = patient_for_rh_id(session, str(item.get("patient_id") or ""))
    if patient is None:
        return skipped("unknown_patient")
    if patient.wellbeing_opted_out_at is not None:
        return skipped("opted_out")
    reason = busy_reason(session, _conversation(session, patient), now=current)
    if reason:
        return skipped(reason)
    redis_client = _redis_client(client)
    phone = patient.phone_e164
    count = proactive_count_today(phone, client=redis_client, now=current)
    if count is None:
        return skipped("cap_unknown")
    if count >= 1:
        return skipped("daily_cap")
    window = wellbeing_window_open(phone, redis_client)
    if window is None:
        return skipped("window_unknown")
    template = item.get("template")
    try:
        if window:
            path = "free_form"
            wamid = (send_message or send_wellbeing_message)(
                phone, text, buttons=item.get("buttons"), media=item.get("media"), ref=send_id,
            )
        elif item.get("allow_paid") is True and _valid_template(template):
            path = "template"
            redis_client.set(pending_key(send_id), json.dumps(item, separators=(",", ":")), ex=_WEEK)
            wamid = (send_template or send_wellbeing_template)(phone, {**template, "kind": item.get("kind")}, send_id)
        else:
            return skipped("window_closed")
    except Exception as error:
        logger.warning("joy_wellbeing_send_failed error=%s", _error_code(error))
        return {"send_id": send_id, "status": "failed", "error_code": _error_code(error), "at": at,
                "path": path}
    mark_proactive(phone, "wellbeing", client=redis_client, now=current)
    try:
        redis_client.set(last_send_key(phone), send_id, ex=_DAY)
        redis_client.set(user_marker_key(phone), "1", ex=USER_MARKER_SECONDS)
        replies = item.get("replies")
        if isinstance(replies, dict) and replies:
            redis_client.set(replies_key(send_id), json.dumps(replies, separators=(",", ":")), ex=_WEEK)
    except Exception:
        logger.warning("joy_wellbeing_bookkeeping_failed")
    report: dict = {"send_id": send_id, "status": "sent", "path": path, "at": at}
    if path == "template":
        report["template"] = str(template["name"])[:120]
    if wamid:
        report["wamid"] = wamid
    return report


def process_wellbeing_out_once(*, client=None, session=None, timeout: int = 0) -> bool:
    """Take one send off ``joy:wellbeing_out``, deliver or skip it, and queue its report."""
    from app.db import SessionLocal
    from app.queue.tasks import WELLBEING_OUT_QUEUE

    redis_client = _redis_client(client)
    if timeout > 0:
        popped = redis_client.brpop(WELLBEING_OUT_QUEUE, timeout=timeout)
        raw = popped[1] if popped else None
    else:
        raw = redis_client.rpop(WELLBEING_OUT_QUEUE)
    if not raw:
        return False
    item = _json(raw)
    if item is None or not item.get("send_id"):
        logger.warning("joy_wellbeing_bad_item")
        return True
    own = session is None
    db = session or SessionLocal()
    try:
        report = deliver(item, session=db, client=redis_client)
        if report.get("status") == "sent":
            from app.audit.logger import append
            from app.models.types import AuditKind

            patient = patient_for_rh_id(db, str(item.get("patient_id") or ""))
            append(db, kind=AuditKind.TRIAGE, actor_phone="joy-worker", person_id=patient.id if patient else None,
                   payload={"event": "wellbeing_sent", "path": report.get("path"), "kind": str(item.get("kind") or "")[:40]})
        if own:
            db.commit()
    except Exception:
        if own:
            db.rollback()
        logger.exception("joy_wellbeing_delivery_failed")
        report = {"send_id": str(item.get("send_id")), "status": "failed", "error_code": "internal", "at": now_ms()}
    finally:
        if own:
            db.close()
    push_report(report, redis_client)
    return True


def flush_reports_once(*, client=None, rh=None) -> int:
    """Post up to 100 queued reports to RH (oldest first). Kept for a retry if RH can't take them."""
    redis_client = _redis_client(client)
    pipe = redis_client.pipeline(transaction=True)
    pipe.lrange(REPORTS_KEY, -REPORT_BATCH, -1)
    pipe.ltrim(REPORTS_KEY, 0, -REPORT_BATCH - 1)
    raw_items, _ = pipe.execute()
    if not raw_items:
        return 0
    items = [item for item in (_json(raw) for raw in reversed(raw_items)) if item]
    if not items:
        return 0
    try:
        from app.integrations.rh_client import configured_rh_client

        (rh or configured_rh_client()).wellbeing_report(items)
    except Exception as error:
        if getattr(error, "retryable", True) is False:
            # RH refused this batch outright (not a network or server error): retrying can't help
            logger.error("joy_wellbeing_reports_rejected count=%s code=%s", len(items), getattr(error, "code", None))
            return 0
        redis_client.rpush(REPORTS_KEY, *raw_items)  # back on the oldest end, same order
        redis_client.ltrim(REPORTS_KEY, 0, MAX_REPORTS - 1)
        logger.warning("joy_wellbeing_reports_retry_later count=%s", len(items))
        return 0
    return len(items)


def run_wellbeing_loop(stop: threading.Event | None = None) -> None:
    """The wellbeing thread: sends (at most 10 a second) and report flushes, apart from the main loop."""
    from redis.exceptions import ConnectionError as RedisConnectionError

    from app.queue.tasks import _redis

    stop = stop or threading.Event()
    client = _redis()
    last_flush = 0.0
    while not stop.is_set():
        try:
            if process_wellbeing_out_once(client=client, timeout=1):
                time.sleep(1.0 / SENDS_PER_SECOND)
            if time.monotonic() - last_flush >= FLUSH_EVERY_SECONDS:
                last_flush = time.monotonic()
                flush_reports_once(client=client)
        except RedisConnectionError:
            logger.warning("joy_wellbeing_loop_redis_unavailable")
            stop.wait(5)
            client = _redis()
        except Exception:
            logger.exception("joy_wellbeing_loop_failed")
            stop.wait(1)


def start_wellbeing_thread() -> threading.Thread | None:
    """Started by the worker when JOY_WELLBEING is on."""
    if not enabled():
        return None
    thread = threading.Thread(target=run_wellbeing_loop, name="joy-wellbeing", daemon=True)
    thread.start()
    logger.info("joy_wellbeing_thread_started")
    return thread
