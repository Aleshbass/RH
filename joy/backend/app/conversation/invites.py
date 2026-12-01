"""Joy says hello to a clinic's new patient by itself (owner, 1 Dec 2026; RH convex/joyAutoInvite.ts).

RH sends ``patient.connect_invite`` a few minutes after a clinic adds someone: their WhatsApp
number, first name, the clinic's name and a one-time connect code that RH accepts only from that
number. Joy writes to them ("<Clinic> has added you … reply YES to start") and keeps the invite here.

Their reply:
* YES (or "that's me", a tap on "Yes, that's me"): Joy connects them with the code, exactly as if
  they had sent the "Connect to Joy" link (companion.connect_with_code), and greets them as a
  patient in care.
* NO ("not me", "wrong number", "stop"): RH stops the code, tells the clinic the number may be
  wrong, and that number isn't invited again.
* Anything else: Joy asks once, "Is that you, <first name>?", with Yes / No buttons. After that a
  YES still works later; other messages carry on as usual.

Nothing about their care is shown before they say it's them. Code-owned replies only.
"""

from __future__ import annotations

import logging
import re
import unicodedata
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.logger import append
from app.conversation.companion import UNREACHABLE, connect_code, connect_with_code
from app.integrations.rh_client import RHActor, RHIntegrationError, configured_rh_client
from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.rh_connect_invite import RHConnectInvite
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.types import AuditKind

logger = logging.getLogger(__name__)

BTN_YES = "joy invite yes"
BTN_NO = "joy invite no"
OPEN_STATUSES = ("sent", "asked")

_PHONE_RE = re.compile(r"^\+\d{8,15}$")
_CODE_RE = re.compile(r"^[A-Z0-9]{6,12}$")
# "No", "not me", "wrong number", "stop" (and no in Yoruba, Igbo and Hausa)
_NO_RE = re.compile(
    r"^(?:no|nope|nah|nay|rara|mba|a'?a)\b"
    r"|\bnot\s+me\b|\bwrong\s+(?:number|person|contact)\b|\bi\s+(?:don'?t|do\s+not)\s+know\s+(?:him|her|them|this|who)\b"
    r"|^(?:stop|unsubscribe|leave\s+me\s+alone)\b|\bisn'?t\s+me\b|\bnot\s+(?:my|the\s+right)\s+number\b",
    re.IGNORECASE,
)
# "Yes", "that's me", "start", "connect" (and yes in Pidgin, Yoruba and Igbo)
_YES_RE = re.compile(
    r"^(?:yes|yeah|yea|yep|yup|ya|yh|y|ok|okay|sure|correct|right|start|connect|go\s+ahead|alright)\b"
    r"|\b(?:it'?s|that'?s|this\s+is)\s+me\b|^na\s+me\b|^(?:beeni|bẹẹni|ee)\b",
    re.IGNORECASE,
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _plain(text: str) -> str:
    # NFC first, so Yoruba "bẹẹni" typed with combining dots reads the same as the precomposed letters
    flat = unicodedata.normalize("NFC", (text or "").replace("’", "'"))
    return " ".join(re.sub(r"[^\w\s']", " ", flat).split()).casefold()


def answer_of(text: str, first_name: str | None = None) -> str | None:
    """"yes", "no" or None (not an answer to the invite)."""
    raw = (text or "").strip()
    if raw == BTN_YES:
        return "yes"
    if raw == BTN_NO:
        return "no"
    plain = _plain(raw)
    if not plain:
        return None
    # Pidgin "no wahala" / "no problem" mean yes
    if re.match(r"^no\s+(?:wahala|problem|wahala\s+at\s+all)\b", plain):
        return "yes"
    if _NO_RE.search(plain):
        return "no"
    first = _plain(first_name or "")
    if first and re.fullmatch(rf"(?:yes\s+)?(?:i\s*am|i'm|im|na\s+me)\s+{re.escape(first)}", plain):
        return "yes"
    # A short reply only: "ok so my knee has been hurting since…" is a new message, not an answer
    if len(plain.split()) <= 6 and _YES_RE.search(plain):
        return "yes"
    return None


def invite_text(first_name: str | None, sender_name: str) -> str:
    """The hello itself (sent on Joy's general template when they've never written to Joy)."""
    first = (first_name or "").strip()
    hello = f"Hi {first} 👋 I'm Joy, Rehabify's WhatsApp assistant." if first else "Hi 👋 I'm Joy, Rehabify's WhatsApp assistant."
    not_you = f"If you're not {first}, reply *NO* and we won't message you again." if first else (
        "If you're not their patient, reply *NO* and we won't message you again."
    )
    return "\n\n".join([
        hello,
        f"{sender_name} has added you as their patient, so you can get your home exercises, reminders and visit times here on WhatsApp.",
        f"Reply *YES* to start. {not_you}",
    ])


def _ask(invite: RHConnectInvite) -> tuple[str, dict]:
    from app.conversation.interactive import reply_buttons

    first = (invite.first_name or "").strip()
    who = first or "their patient"
    text = (
        f"Hi! {invite.sender_name} asked me to set up Joy for {who}, to send exercises, reminders and visit times here.\n\n"
        + (f"Is that you, {first}?" if first else "Is that you?")
    )
    return text, reply_buttons((BTN_YES, "Yes, that's me"), (BTN_NO, "No, wrong number"))


def pending_invite(session: Session, phone_e164: str) -> RHConnectInvite | None:
    """The newest open invite for this number (not answered, not expired)."""
    if not phone_e164:
        return None
    return session.scalar(
        select(RHConnectInvite)
        .where(
            RHConnectInvite.phone_e164 == phone_e164,
            RHConnectInvite.status.in_(OPEN_STATUSES),
            RHConnectInvite.expires_at > _now(),
        )
        .order_by(RHConnectInvite.created_at.desc())
        .limit(1)
    )


def receive_invite(session: Session, data: dict) -> bool:
    """RH's patient.connect_invite: keep it and say hello. False when it's unusable or not needed."""
    phone = str(data.get("phone") or "").strip()
    code = re.sub(r"[^A-Za-z0-9]", "", str(data.get("code") or "")).upper()
    rh_patient_id = str(data.get("patient_id") or "").strip()
    sender = " ".join(str(data.get("sender_name") or "").split())[:120]
    if not _PHONE_RE.match(phone) or not _CODE_RE.match(code) or not rh_patient_id or not sender:
        return False
    first = " ".join(str(data.get("first_name") or "").split())[:60] or None
    expires_ms = data.get("expires_at")
    try:
        expires_at = datetime.fromtimestamp(float(expires_ms) / 1000, timezone.utc)
    except (TypeError, ValueError):
        return False
    if expires_at <= _now():
        return False

    # Already connected to that record here: nothing to send
    patient = session.scalar(select(Patient).where(Patient.phone_e164 == phone))
    if patient is not None:
        mapped = session.scalar(select(RHIdentityMapping).where(
            RHIdentityMapping.persona == "patient", RHIdentityMapping.joy_person_id == patient.id,
        ))
        if mapped is not None and mapped.rh_record_id == rh_patient_id:
            return False

    # One open invite per number: the newest one counts
    for older in session.scalars(select(RHConnectInvite).where(
        RHConnectInvite.phone_e164 == phone, RHConnectInvite.status.in_(OPEN_STATUSES),
    )):
        older.status = "closed"
    session.add(RHConnectInvite(
        phone_e164=phone, rh_patient_id=rh_patient_id, code=code, first_name=first,
        sender_name=sender, status="sent", expires_at=expires_at,
    ))
    session.flush()

    from app.queue.tasks import enqueue_booking_confirmed

    enqueue_booking_confirmed(phone, "", invite_text(first, sender))
    append(session, kind=AuditKind.IDENTITY, actor_phone="rh-service", person_id=patient.id if patient else None,
           payload={"event": "connect_invite_sent"})
    return True


def _failures(invite: RHConnectInvite) -> dict[str, str]:
    gone = f"This invitation isn't active any more. If you're a patient at {invite.sender_name}, ask them to send it again."
    return {
        "invalid": gone,
        "expired": gone,
        "used": gone,
        "rate_limited": "That's a lot of tries. Please wait an hour, then reply YES again.",
    }


def _decline(session: Session, patient: Patient, invite: RHConnectInvite) -> tuple[str, None]:
    try:
        configured_rh_client().decline_invite(code=invite.code, actor=RHActor(persona="patient", sender_phone=patient.phone_e164))
    except RHIntegrationError as error:
        # The invite still closes here, so Joy won't ask again; the clinic just isn't told
        logger.warning("joy_invite_decline_failed code=%s", getattr(error, "code", type(error).__name__))
    invite.status = "declined"
    invite.answered_at = _now()
    append(session, kind=AuditKind.IDENTITY, actor_phone=patient.phone_e164, person_id=patient.id,
           payload={"decision": "connect_invite_declined"})
    return (
        f"Sorry about that, and thank you for telling me. I've let {invite.sender_name} know, so you won't get this again.\n\n"
        "If you ever need a physiotherapist yourself, just say hi.",
        None,
    )


def invite_turn(session: Session, patient: Patient, conversation: Conversation | None, user_text: str) -> tuple[str, dict | None] | None:
    """The reply to Joy's own invite. None when this number has no open invite, or the message
    isn't an answer to it (after Joy has asked once)."""
    invite = pending_invite(session, patient.phone_e164)
    if invite is None:
        return None
    if connect_code(user_text):
        # They sent the "Connect to Joy" link too: that code connects them (companion.connect_turn)
        invite.status = "closed"
        return None
    answer = answer_of(user_text, invite.first_name)
    if answer == "no":
        return _decline(session, patient, invite)
    if answer == "yes":
        connected, text, buttons = connect_with_code(session, patient, conversation, invite.code, failures=_failures(invite))
        if connected:
            invite.status = "connected"
            invite.answered_at = _now()
        elif text != UNREACHABLE:
            invite.status = "closed"  # RH turned it down (expired, used, number changed): never asked again
        return text, buttons
    # Ask once, for a short message that isn't about symptoms ("Hi", "Who is this?"). Anything
    # longer, or about how they feel, goes through Joy's usual safety-first handling.
    from app.identity.unknown_sender import looks_like_symptom

    if invite.status == "sent" and len(_plain(user_text).split()) <= 8 and not looks_like_symptom(user_text):
        invite.status = "asked"
        return _ask(invite)
    return None
