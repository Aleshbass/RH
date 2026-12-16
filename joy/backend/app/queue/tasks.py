import json
import logging
import re
from hashlib import sha256
from datetime import datetime, timezone

import httpx
import redis

from app.config import get_settings

_logger = logging.getLogger(__name__)

INBOUND_QUEUE = "joy:inbound"
PROCESSING_QUEUE = "joy:inbound:processing"
DEAD_LETTER_QUEUE = "joy:inbound:dead"
MAX_ATTEMPTS = 3
_WAMID_TTL_SECONDS = 60 * 60 * 24 * 7
_ENQUEUE_LUA = """
if redis.call('SET', KEYS[1], '1', 'NX', 'EX', tonumber(ARGV[2])) then
    local pushed = redis.pcall('LPUSH', KEYS[2], ARGV[1])
    if type(pushed) == 'table' and pushed.err then
        redis.call('DEL', KEYS[1])
        return redis.error_reply(pushed.err)
    end
    return 1
end
return 0
"""


def _redis() -> redis.Redis:
    # Blocking pops (BRPOPLPUSH) must not inherit a socket timeout, or an empty
    # queue looks like a crash every wait interval.
    return redis.Redis.from_url(
        get_settings().redis_url,
        decode_responses=True,
        socket_timeout=None,
        socket_connect_timeout=10,
    )


def enqueue_inbound(
    wa_message_id: str,
    phone: str,
    text: str,
    *,
    audio_url: str | None = None,
    audio_media_id: str | None = None,
    audio_mime: str | None = None,
    audio_duration_seconds: float | None = None,
    media: list[str] | None = None,
    location_lat: float | None = None,
    location_lng: float | None = None,
    flow_response: dict | None = None,
) -> bool:
    client = _redis()
    lock_key = f"joy:wamid:{wa_message_id}"
    payload_body: dict = {
        "wa_message_id": wa_message_id,
        "phone": phone,
        "text": text,
    }
    if audio_url:
        payload_body["audio_url"] = audio_url
    if audio_media_id:
        payload_body["audio_media_id"] = audio_media_id
    if audio_mime:
        payload_body["audio_mime"] = audio_mime
    if audio_duration_seconds is not None:
        payload_body["audio_duration_seconds"] = float(audio_duration_seconds)
    if media:
        payload_body["media"] = [str(item) for item in media if item]
    if location_lat is not None:
        payload_body["location_lat"] = location_lat
    if location_lng is not None:
        payload_body["location_lng"] = location_lng
    if flow_response is not None:
        payload_body["flow_response"] = flow_response
    payload = json.dumps(payload_body)
    result = client.eval(
        _ENQUEUE_LUA,
        2,
        lock_key,
        INBOUND_QUEUE,
        payload,
        str(_WAMID_TTL_SECONDS),
    )
    _mark_service_window(client, phone)
    return bool(result)


# WhatsApp only accepts free-form messages within 24 hours of the person's last
# message (the customer service window); after that only approved templates are
# delivered. Kept slightly shorter than 24h so a send near the edge stays safe.
_SERVICE_WINDOW_SECONDS = 60 * 60 * 24 - 15 * 60


def _service_window_key(phone: str) -> str:
    return f"joy:wa_window:{phone.lstrip('+')}"


def _mark_service_window(client: redis.Redis, phone: str) -> None:
    try:
        client.set(_service_window_key(phone), "1", ex=_SERVICE_WINDOW_SECONDS)
    except redis.RedisError:
        pass  # Never lose an inbound message over window bookkeeping.


def _in_service_window(phone: str) -> bool:
    try:
        return bool(_redis().exists(_service_window_key(phone)))
    except redis.RedisError:
        return True  # Unknown: fall back to a plain message, as before.


def forget_service_window(phone: str) -> None:
    """Meta says the 24-hour window is closed (error 131047): the next message goes as the template."""
    try:
        _redis().delete(_service_window_key(phone))
    except redis.RedisError:
        pass


def _localized(phone: str, text: str) -> str:
    """The message in the language this number writes in (app/conversation/localize.py)."""
    try:
        from app.conversation.localize import localize

        return localize(_redis(), phone, text)
    except Exception:
        return text


def remember_language(phone: str, language: str | None) -> None:
    try:
        from app.conversation.localize import remember_language as _remember

        _remember(_redis(), phone, language)
    except Exception:
        pass


def _template_body_parameter(text: str) -> str:
    # Template parameters may not contain newlines, tabs or long runs of spaces.
    flat = " ".join(text.split())
    return flat if len(flat) <= 900 else flat[:899].rstrip() + "…"


BOOKING_CONFIRMED_QUEUE = "joy:booking_confirmed"
PHYSIO_BOOKING_ALERT_QUEUE = "joy:notify_physio_booking"
FAMILY_SAFETY_QUEUE = "joy:notify_family_safety"
PHYSIO_RELAY_QUEUE = "joy:notify_physio_relay"
FAMILY_RELAY_QUEUE = "joy:notify_family_relay"
PARTNER_REFERRAL_QUEUE = "joy:notify_partner_referral"
ADMIN_ESCALATION_QUEUE = "joy:notify_admin_escalation"
BROADCAST_QUEUE = "joy:notify_broadcast"
TAKEOVER_QUEUE = "joy:notify_takeover"
BOOKING_EMAIL_QUEUE = "joy:booking_email"
BOOKING_EMAIL_PROCESSING_QUEUE = "joy:booking_email:processing"
BOOKING_EMAIL_DEAD_LETTER_QUEUE = "joy:booking_email:dead"
# WhatsApp "failed" delivery statuses from the webhook, recorded by the worker
WHATSAPP_DELIVERY_FAILED_QUEUE = "joy:wa_delivery_failed"
# Joy Wellbeing sends from RH (app/queue/wellbeing_delivery.py). Its own queue and its own worker
# thread: never one of the transactional queues above, so a batch of tips can't delay a booking.
WELLBEING_OUT_QUEUE = "joy:wellbeing_out"

# The outbound WhatsApp text queues the worker delivers at least once: a job sits on
# "<queue>:processing" until Meta accepts it, failures retry with backoff, then "<queue>:dead".
OUTBOUND_TEXT_QUEUES = (
    BOOKING_CONFIRMED_QUEUE,
    PHYSIO_BOOKING_ALERT_QUEUE,
    FAMILY_SAFETY_QUEUE,
    PHYSIO_RELAY_QUEUE,
    FAMILY_RELAY_QUEUE,
    PARTNER_REFERRAL_QUEUE,
    ADMIN_ESCALATION_QUEUE,
    BROADCAST_QUEUE,
    TAKEOVER_QUEUE,
)
OUTBOUND_MAX_ATTEMPTS = 5


def processing_list(queue: str) -> str:
    """Where a claimed job waits until it is acknowledged (same naming as the inbound queue)."""
    return f"{queue}:processing"


def dead_letter_list(queue: str) -> str:
    return f"{queue}:dead"


def enqueue_booking_confirmed(
    phone: str,
    booking_id: str,
    text: str,
    *,
    email: str | None = None,
    email_subject: str = "Your Rehabify appointment details",
    audio_url: str | None = None,
    audio_mime: str | None = None,
    template: dict | None = None,
) -> None:
    job: dict = {
        "phone": phone,
        "booking_id": str(booking_id),
        "text": text,
    }
    if template:
        # The approved template for this kind of message, used after the 24-hour window
        job["template"] = template
    if audio_url:
        # A physio's voice note sent after the text (app/queue/voice_notes.py)
        job["audio_url"] = audio_url
        job["audio_mime"] = audio_mime or ""
    _redis().lpush(BOOKING_CONFIRMED_QUEUE, json.dumps(job))
    if email:
        _redis().lpush(
            BOOKING_EMAIL_QUEUE,
            json.dumps({"email": email, "booking_id": str(booking_id), "subject": email_subject, "text": text}),
        )


def send_appointment_email(
    email: str,
    subject: str,
    text: str,
    *,
    idempotency_key: str | None = None,
) -> None:
    """Send a plain-text-safe appointment email through Resend."""
    settings = get_settings()
    if not settings.resend_api_key or not settings.from_email:
        if settings.joy_environment.lower() == "development":
            # Local tests should not accidentally send mail. The queued item is
            # still observable in Redis and production refuses this omission.
            return
        raise RuntimeError("Appointment email delivery is not configured")
    # A retry can happen after Resend accepted the message but before the
    # worker persisted its acknowledgement.  Give Resend a stable key so that
    # ambiguity does not result in duplicate patient emails.
    headers = {"Authorization": f"Bearer {settings.resend_api_key}"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    response = httpx.post(
        "https://api.resend.com/emails",
        headers=headers,
        json={
            "from": f"{settings.from_name} <{settings.from_email}>",
            "to": [email],
            "subject": subject,
            "text": text,
        },
        timeout=15.0,
    )
    response.raise_for_status()


def appointment_email_idempotency_key(
    *, booking_id: str, subject: str, text: str, kind: str = "details"
) -> str:
    """Return a stable, bounded Resend idempotency key for one notification."""
    content_hash = sha256(f"{subject}\n{text}".encode("utf-8")).hexdigest()[:24]
    return f"joy-{kind}-{booking_id}-{content_hash}"[:255]


def enqueue_notify_physio_booking(phone: str, booking_id: str, text: str) -> None:
    _redis().lpush(
        PHYSIO_BOOKING_ALERT_QUEUE,
        json.dumps(
            {
                "phone": phone,
                "booking_id": str(booking_id),
                "text": text,
            }
        ),
    )


def enqueue_notify_family_safety(phone: str, text: str) -> None:
    _redis().lpush(
        FAMILY_SAFETY_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_physio_relay(phone: str, text: str) -> None:
    _redis().lpush(
        PHYSIO_RELAY_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_family_relay(phone: str, text: str) -> None:
    _redis().lpush(
        FAMILY_RELAY_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_partner_referral(phone: str, text: str) -> None:
    _redis().lpush(
        PARTNER_REFERRAL_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_admin_escalation(phone: str, text: str) -> None:
    _redis().lpush(
        ADMIN_ESCALATION_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_broadcast(phone: str, text: str) -> None:
    _redis().lpush(
        BROADCAST_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def enqueue_notify_takeover(phone: str, text: str) -> None:
    _redis().lpush(
        TAKEOVER_QUEUE,
        json.dumps({"phone": phone, "text": text}),
    )


def _mirror_local_delivery(phone: str, text: str) -> None:
    """Persist a development-only outbound notification for the local console.

    This deliberately runs only behind ``DISABLE_WHATSAPP_DELIVERY`` and is
    not a replacement for WhatsApp delivery or its delivery receipts.
    """
    # Import lazily so normal queue startup remains independent of SQLAlchemy
    # model initialization.
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models.conversation import Conversation, Message
    from app.models.patient import Patient
    from app.models.types import Persona

    with SessionLocal() as session:
        patient = session.scalar(select(Patient).where(Patient.phone_e164 == phone))
        if patient is None:
            return
        conversation = session.scalar(
            select(Conversation).where(
                Conversation.person_id == patient.id,
                Conversation.persona == Persona.PATIENT,
            )
        )
        if conversation is None:
            return
        session.add(
            Message(
                conversation_id=conversation.id,
                role="joy",
                text=text,
                created_at=datetime.now(timezone.utc),
            )
        )
        session.commit()


def _approved_template(template: dict | None, language: str) -> dict | None:
    """The message's own approved template (app/queue/templates.py), when it can be used."""
    if not isinstance(template, dict) or not isinstance(template.get("name"), str):
        return None
    body = template.get("body")
    if not isinstance(body, list) or not body or not all(isinstance(v, str) and v.strip() for v in body):
        return None
    components: list[dict] = [{"type": "body", "parameters": [
        {"type": "text", "text": _template_body_parameter(value)} for value in body
    ]}]
    button = template.get("button")
    if isinstance(button, str) and button.strip():
        components.append({"type": "button", "sub_type": "url", "index": "0",
                           "parameters": [{"type": "text", "text": button.strip()}]})
    return {"name": template["name"], "language": {"code": language}, "components": components}


def send_whatsapp_text(phone: str, text: str, template: dict | None = None, *, ref: str | None = None) -> str | None:
    """Send ``text``; returns Meta's message id (wamid) when it gave one. ``ref`` (a wellbeing send
    id) is stored with the wamid so its delivered/read/failed statuses can be reported."""
    settings = get_settings()
    if settings.disable_whatsapp_delivery:
        if settings.joy_environment.lower() != "development":
            raise RuntimeError(
                "DISABLE_WHATSAPP_DELIVERY is permitted only in development"
            )
        # Keep WhatsApp disabled during local integration tests, but retain a
        # faithful local record of asynchronous outbound notices. The dev
        # console polls this same conversation history, so webhook-driven
        # updates (for example, provider acceptance) are visible without
        # contacting a real patient.
        _mirror_local_delivery(phone, text)
        return None
    if not settings.whatsapp_access_token or not settings.whatsapp_phone_number_id:
        # A silent no-op is indistinguishable from a delivered reply and leaves
        # the patient waiting forever.  Let the worker retry and record this.
        raise RuntimeError("WhatsApp delivery is not configured")
    original = text
    text = _localized(phone, text)
    message: dict = {"messaging_product": "whatsapp", "to": phone.lstrip("+"), "type": "text", "text": {"body": text}}
    generic = settings.whatsapp_update_template.strip()
    if not _in_service_window(phone):
        # Outside the 24-hour window (reminders, alerts, links sent later), Meta delivers only an
        # approved template: the message's own (with its Pay / Join button) for an English chat,
        # else the generic one carrying the (translated) text as {{1}}.
        own = _approved_template(template, "en") if text == original else None
        if own is not None:
            message = {"messaging_product": "whatsapp", "to": phone.lstrip("+"), "type": "template", "template": own}
        elif generic:
            message = {
                "messaging_product": "whatsapp",
                "to": phone.lstrip("+"),
                "type": "template",
                "template": {
                    "name": generic,
                    "language": {"code": settings.whatsapp_update_template_language or "en"},
                    "components": [{"type": "body", "parameters": [{"type": "text", "text": _template_body_parameter(text)}]}],
                },
            }
    wa_message_id = _post_message(settings, message)
    if ref:
        _remember_outbound(wa_message_id, "template" if message["type"] == "template" else "text", ref)
    else:
        _remember_outbound(wa_message_id, "template" if message["type"] == "template" else "text")
    return wa_message_id


_INTERACTIVE_BODY_LIMIT = 1024


def send_whatsapp_interactive(phone: str, text: str, interactive: dict, *, text_sender=None) -> None:
    """Send ``text`` with tap-to-answer buttons or a list (app/conversation/interactive.py).

    Buttons only work inside the 24-hour window. A text longer than WhatsApp's 1024-character
    button body goes out first as a plain message, followed by the buttons under a short prompt.
    In development with delivery disabled, outside the window, or if Meta rejects the
    interactive message, the text goes out as a plain message: typed replies always work, so
    nothing is lost. ``text_sender`` is that plain-text sender (the worker passes its own).
    """
    send_text = text_sender or send_whatsapp_text
    settings = get_settings()
    if (
        settings.disable_whatsapp_delivery
        or not settings.whatsapp_access_token
        or not settings.whatsapp_phone_number_id
        or not _in_service_window(phone)
    ):
        send_text(phone, text)
        return
    original = text
    text = _localized(phone, text)
    body = text
    if len(text) > _INTERACTIVE_BODY_LIMIT:
        send_text(phone, text)
        body = _localized(phone, "Tap an option below, or type your reply.")
    message = {
        "messaging_product": "whatsapp",
        "to": phone.lstrip("+"),
        "type": "interactive",
        "interactive": {**interactive, "body": {"text": body}},
    }
    try:
        _remember_outbound(_post_message(settings, message), "interactive")
    except httpx.HTTPError as exc:
        # Meta's reason (for example 139000 "Blocked by Integrity" for a form while the business
        # isn't verified). Only the status and error code: no phone number or message text.
        code = re.search(r'"code":\s*(\d+)', str(exc))
        _logger.warning(
            "joy_interactive_rejected type=%s status=%s code=%s",
            interactive.get("type"), getattr(getattr(exc, "response", None), "status_code", None), code.group(1) if code else None,
        )
        if body == text:
            if interactive.get("type") == "flow":
                from app.flows.signup import text_without_form

                text = _localized(phone, text_without_form(original))
            send_text(phone, text)


def _post_message(settings, message: dict) -> str | None:
    """Send one message through the Graph API; returns Meta's message id (wamid) if it gave one."""
    response = httpx.post(
        f"https://graph.facebook.com/v21.0/{settings.whatsapp_phone_number_id}/messages",
        headers={"Authorization": f"Bearer {settings.whatsapp_access_token}"},
        json=message,
        timeout=15.0,
    )
    try:
        response.raise_for_status()
    except httpx.HTTPStatusError as exc:
        body = getattr(exc.response, "text", "") or ""
        raise httpx.HTTPStatusError(
            f"{exc.response.status_code} for Graph messages: {body[:500]}",
            request=exc.request,
            response=exc.response,
        ) from exc
    return _sent_message_id(response)


def _sent_message_id(response) -> str | None:
    try:
        data = response.json()
    except Exception:
        return None
    messages = data.get("messages") if isinstance(data, dict) else None
    if isinstance(messages, list) and messages and isinstance(messages[0], dict) and messages[0].get("id"):
        return str(messages[0]["id"])
    return None


# How each sent message went out ("text", "interactive" or "template"), by its wamid, so a
# "failed" status from Meta can tell a template sent outside the 24h window from a free-form one.
_OUTBOUND_TTL_SECONDS = 60 * 60 * 24 * 7


def _outbound_key(wa_message_id: str) -> str:
    return f"joy:wa_out:{wa_message_id}"


def _remember_outbound(wa_message_id: str | None, sent_as: str, ref: str | None = None) -> None:
    """Stored as JSON {"sent_as", "ref"}; ``ref`` is a wellbeing send id (or None). Values written
    before Dec 2026 are the bare sent_as string, and are still read below."""
    if not wa_message_id:
        return
    try:
        _redis().set(_outbound_key(wa_message_id), json.dumps({"sent_as": sent_as, "ref": ref}), ex=_OUTBOUND_TTL_SECONDS)
    except Exception:
        pass  # Bookkeeping only: never fail a delivered message over it.


def _outbound_record(wa_message_id: str) -> dict | None:
    if not wa_message_id:
        return None
    try:
        value = _redis().get(_outbound_key(wa_message_id))
    except redis.RedisError:
        return None
    if not value:
        return None
    value = str(value)
    if value.startswith("{"):
        try:
            record = json.loads(value)
        except ValueError:
            return None
        return record if isinstance(record, dict) else None
    return {"sent_as": value, "ref": None}  # the old plain-string form


def outbound_sent_as(wa_message_id: str) -> str | None:
    record = _outbound_record(wa_message_id)
    sent_as = record.get("sent_as") if record else None
    return str(sent_as) if sent_as else None


def outbound_ref(wa_message_id: str) -> str | None:
    """The wellbeing send id a sent message belongs to, if any."""
    record = _outbound_record(wa_message_id)
    ref = record.get("ref") if record else None
    return str(ref) if ref else None


def delivery_failure_action(sent_as: str | None, code) -> str:
    """What Joy does about a message Meta accepted but could not deliver. Nothing is re-sent blindly.

    - 131047 on a free-form message: more than 24h had passed since the person last wrote, so the
      window bookkeeping was wrong. It is cleared, and the next message to them goes as the update
      template ("window_closed").
    - Anything else, including every failed template (sent outside the window): sending the same
      thing again cannot help (131049 marketing limit, 131050 stopped marketing messages, 131026
      undeliverable), so it is only recorded ("not_retried").
    """
    if sent_as != "template" and str(code) == "131047":
        return "window_closed"
    return "not_retried"


def enqueue_delivery_failure(wa_message_id: str, *, recipient: str, code: int | None, title: str) -> bool:
    """Queue one "failed" delivery status for the worker to record, once per message id."""
    payload = json.dumps(
        {"wa_message_id": wa_message_id, "recipient": recipient, "code": code, "title": title}
    )
    result = _redis().eval(
        _ENQUEUE_LUA,
        2,
        f"joy:wa_failed:{wa_message_id}",
        WHATSAPP_DELIVERY_FAILED_QUEUE,
        payload,
        str(_OUTBOUND_TTL_SECONDS),
    )
    return bool(result)


# ── Joy Wellbeing (app/queue/wellbeing_delivery.py) ─────────────────────────────────────────
# Wellbeing content is RH's reviewed copy: it is sent exactly as given (never machine-translated)
# and never falls back to the generic update template or a utility template.
_WELLBEING_SEND_TTL_SECONDS = 60 * 60 * 24 * 7
_MEDIA_TYPES = ("image", "video", "audio")


def enqueue_wellbeing_item(item: dict) -> bool:
    """Queue one wellbeing send from RH, once per send id (SET NX, 7 days)."""
    send_id = str(item.get("send_id") or "")
    if not send_id:
        return False
    result = _redis().eval(
        _ENQUEUE_LUA, 2, f"joy:wb_send:{send_id}", WELLBEING_OUT_QUEUE,
        json.dumps(item, separators=(",", ":")), str(_WELLBEING_SEND_TTL_SECONDS),
    )
    return bool(result)


def wellbeing_window_open(phone: str, client=None) -> bool | None:
    """Is the 24-hour window open? None when Redis can't say: a wellbeing send then skips
    (unlike the transactional sends, which assume it is open)."""
    try:
        return bool((client or _redis()).exists(_service_window_key(phone)))
    except Exception:
        return None


def _delivery_settings():
    settings = get_settings()
    if settings.disable_whatsapp_delivery:
        if settings.joy_environment.lower() != "development":
            raise RuntimeError("DISABLE_WHATSAPP_DELIVERY is permitted only in development")
        return None
    if not settings.whatsapp_access_token or not settings.whatsapp_phone_number_id:
        raise RuntimeError("WhatsApp delivery is not configured")
    return settings


def wellbeing_buttons(buttons) -> dict | None:
    """RH's buttons ([{id, title}], at most 3, ids "wb:...") as a WhatsApp reply-button block."""
    rows = [
        b for b in (buttons or [])
        if isinstance(b, dict) and str(b.get("id") or "").startswith("wb:") and str(b.get("title") or "").strip()
    ][:3]
    if not rows:
        return None
    return {"type": "button", "action": {"buttons": [
        {"type": "reply", "reply": {"id": str(b["id"])[:256], "title": str(b["title"]).strip()[:20]}} for b in rows
    ]}}


def send_wellbeing_media(phone: str, media: dict) -> str | None:
    """A tip's picture, video or audio (https link from RH), with its caption."""
    if not isinstance(media, dict) or media.get("type") not in _MEDIA_TYPES or not str(media.get("url") or "").startswith("https://"):
        return None
    settings = _delivery_settings()
    if settings is None:
        return None
    kind = str(media["type"])
    body: dict = {"link": str(media["url"])}
    caption = str(media.get("caption") or "").strip()
    if caption and kind != "audio":
        body["caption"] = caption[:1024]
    wa_message_id = _post_message(settings, {"messaging_product": "whatsapp", "to": phone.lstrip("+"), "type": kind, kind: body})
    _remember_outbound(wa_message_id, kind)
    return wa_message_id


def send_wellbeing_message(phone: str, text: str, *, buttons=None, media: dict | None = None, ref: str | None = None) -> str | None:
    """Free-form wellbeing content inside the 24-hour window: the media first (if any), then the
    text with its buttons. Returns the wamid of the text message, which carries ``ref``."""
    settings = _delivery_settings()
    if settings is None:
        _mirror_local_delivery(phone, text)
        return None
    to = phone.lstrip("+")
    if media:
        send_wellbeing_media(phone, media)
    interactive = wellbeing_buttons(buttons) if not isinstance(buttons, dict) else buttons
    if interactive is None:
        message = {"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": text[:4096]}}
        wa_message_id = _post_message(settings, message)
        _remember_outbound(wa_message_id, "text", ref)
        return wa_message_id
    body_text = text
    if len(text) > _INTERACTIVE_BODY_LIMIT:
        _remember_outbound(_post_message(settings, {"messaging_product": "whatsapp", "to": to, "type": "text", "text": {"body": text[:4096]}}), "text", ref)
        body_text = "Tap an option below, or type your reply."
        ref_on_buttons = None
    else:
        ref_on_buttons = ref
    message = {"messaging_product": "whatsapp", "to": to, "type": "interactive", "interactive": {**interactive, "body": {"text": body_text}}}
    wa_message_id = _post_message(settings, message)
    _remember_outbound(wa_message_id, "interactive", ref_on_buttons)
    return wa_message_id


def wellbeing_template_message(phone: str, template: dict, send_id: str) -> dict:
    """The approved wellbeing MARKETING template, its body parameters, and the two quick replies:
    "Show me" (payload wb:show:<send id>) and a second button that depends on the message: "Pause
    tips" (wb:pause) for tips and alerts, "No thanks" (wb:noinvite) for the one-time invite, and
    "Stop tips" (wb:stop) for the "still want these?" message."""
    components: list[dict] = []
    params = [str(p) for p in template.get("params") or [] if isinstance(p, (str, int, float))]
    if params:
        components.append({"type": "body", "parameters": [
            {"type": "text", "text": _template_body_parameter(value) or "-"} for value in params
        ]})
    second = {"invite": "noinvite", "reengage": "stop"}.get(str(template.get("kind") or ""), "pause")
    for index, action in enumerate(("show", second)):
        components.append({
            "type": "button", "sub_type": "quick_reply", "index": str(index),
            "parameters": [{"type": "payload", "payload": f"wb:{action}:{send_id}"}],
        })
    return {
        "messaging_product": "whatsapp", "to": phone.lstrip("+"), "type": "template",
        "template": {"name": str(template["name"]), "language": {"code": str(template.get("language") or "en")}, "components": components},
    }


def send_wellbeing_template(phone: str, template: dict, send_id: str) -> str | None:
    """Outside the 24-hour window: the wellbeing template only (never the generic update template)."""
    settings = _delivery_settings()
    if settings is None:
        _mirror_local_delivery(phone, f"[template {template.get('name')}]")
        return None
    wa_message_id = _post_message(settings, wellbeing_template_message(phone, template, send_id))
    _remember_outbound(wa_message_id, "template", send_id)
    return wa_message_id
