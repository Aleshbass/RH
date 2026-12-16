"""Erase what Joy holds about a patient when Rehabify erases them (RH event ``patient.erased``).

Built on app/ops/reset_phone.py. For the Joy patient whose Rehabify record this is, it:

* deletes Joy's chats with them (messages, conversation state, triage sessions) and their pending
  appointment reminders and connect invites;
* clears their personal fields (name, age, sex, birth date, email, place, pin, language, memory,
  sign-up answers) and replaces the number with a tombstone, so the number is a new sender if it
  writes again. The row itself stays: bookings, payouts and referral fees point at it;
* deletes their Rehabify identity mappings, including the alias of an older record and the
  people they look after (``cared:*``);
* deletes the Redis keys held for the number (language, 24-hour window, proactive counters,
  wellbeing keys) and the stored content of wellbeing tips sent to them;
* empties the payloads of the Rehabify events about them (the event ids and hashes stay, so a
  repeated event is still recognised).

A Rehabify id that is only someone's cared-for person loses just that mapping and its events.
Nothing is committed here.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from sqlalchemy import delete, or_, select, update
from sqlalchemy.orm import Session

from app.audit.logger import append
from app.models.appointment_reminder import AppointmentReminder
from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.rh_connect_invite import RHConnectInvite
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.rh_integration_event import RHIntegrationEvent
from app.models.triage_session import TriageSession
from app.models.types import AuditKind
from app.ops.reset_phone import _delete_conversations

logger = logging.getLogger(__name__)

_OWN_PERSONAS = ("patient", "patient_alias")


def erased_phone(patient: Patient) -> str:
    return f"erased:{patient.id}"


def _scrub_events(session: Session, rh_ids: list[str]) -> int:
    if not rh_ids:
        return 0
    result = session.execute(
        update(RHIntegrationEvent)
        .where(RHIntegrationEvent.payload["data"]["patient_id"].astext.in_(rh_ids))
        .values(payload={"erased": True})
        .execution_options(synchronize_session=False)
    )
    return int(result.rowcount or 0)


def _redis_keys_for(client, phone: str, rh_ids: list[str]) -> int:
    from app.queue.proactive import last_key, phone_key
    from app.queue.wellbeing_delivery import phone_keys

    digits = phone_key(phone)
    keys = [f"joy:lang:{digits}", f"joy:wa_window:{digits}", last_key(phone), *phone_keys(phone)]
    keys += list(client.scan_iter(match=f"joy:proactive:{digits}:*", count=200))
    wanted = set(rh_ids)
    for key in client.scan_iter(match="joy:wb_pending:*", count=500):
        try:
            item = json.loads(client.get(key) or "{}")
        except (TypeError, ValueError):
            continue
        if isinstance(item, dict) and str(item.get("patient_id") or "") in wanted:
            send_id = str(key).split("joy:wb_pending:", 1)[-1]
            keys += [key, f"joy:wb_replies:{send_id}"]
    return int(client.delete(*keys) or 0) if keys else 0


def erase_patient(session: Session, rh_patient_id: str, *, redis_client=None) -> dict:
    """Erase Joy's copy of this Rehabify patient. Returns what was done (no personal data)."""
    report: dict = {"found": False, "mappings": 0, "conversations": 0, "events": 0, "redis_keys": 0}
    rh_patient_id = str(rh_patient_id or "").strip()
    if not rh_patient_id:
        return report
    mapping = session.scalar(select(RHIdentityMapping).where(RHIdentityMapping.rh_record_id == rh_patient_id))
    if mapping is None or mapping.persona not in _OWN_PERSONAS:
        # Not a Joy patient's own record (unknown here, or someone's cared-for person)
        if mapping is not None:
            session.delete(mapping)
            report["mappings"] = 1
        report["events"] = _scrub_events(session, [rh_patient_id])
        session.flush()
        return report
    patient = session.get(Patient, mapping.joy_person_id)
    if patient is None:
        session.delete(mapping)
        report.update(mappings=1, events=_scrub_events(session, [rh_patient_id]))
        session.flush()
        return report
    report["found"] = True
    phone = patient.phone_e164
    mappings = list(session.scalars(select(RHIdentityMapping).where(or_(
        RHIdentityMapping.joy_person_id == patient.id, RHIdentityMapping.rh_record_id == rh_patient_id,
    ))).all())
    rh_ids = sorted({m.rh_record_id for m in mappings} | {rh_patient_id})
    for row in mappings:
        session.delete(row)
    report["mappings"] = len(mappings)

    conversation_ids = list(session.scalars(select(Conversation.id).where(Conversation.person_id == patient.id)).all())
    _delete_conversations(session, conversation_ids)
    report["conversations"] = len(conversation_ids)
    session.execute(delete(TriageSession).where(TriageSession.patient_id == patient.id))
    session.execute(delete(AppointmentReminder).where(AppointmentReminder.patient_id == patient.id))
    session.execute(delete(RHConnectInvite).where(or_(
        RHConnectInvite.phone_e164 == phone, RHConnectInvite.rh_patient_id.in_(rh_ids),
    )))
    report["events"] = _scrub_events(session, rh_ids)

    for column in ("name", "age", "gender", "date_of_birth", "email", "state", "signup_pending_rh",
                   "memory_summary", "memory_updated_at", "city", "area", "location", "lat", "lng",
                   "preferred_language", "exercise_reminders", "exercise_reminder_time",
                   "exercise_reminder_last_sent_on", "exercise_prompted_at"):
        setattr(patient, column, None)
    patient.phone_e164 = erased_phone(patient)
    patient.wellbeing_opted_out_at = datetime.now(timezone.utc)
    patient.urgent = False
    append(session, kind=AuditKind.IDENTITY, actor_phone="rh-service", person_id=patient.id,
           payload={"decision": "patient_erased", "mappings": report["mappings"], "conversations": report["conversations"]})
    session.flush()

    try:
        from app.queue.tasks import _redis

        report["redis_keys"] = _redis_keys_for(redis_client or _redis(), phone, rh_ids)
    except Exception:
        logger.warning("joy_erase_redis_keys_failed", exc_info=True)
        report["redis_keys"] = None
    return report
