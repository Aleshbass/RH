import logging
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.logger import append
from app.models.admin import Admin
from app.models.conversation import Conversation, Message
from app.models.patient import Patient
from app.models.physiotherapist import Physiotherapist
from app.models.types import AuditKind, PatientPhase, Persona
from app.queue.tasks import BROADCAST_QUEUE

logger = logging.getLogger(__name__)

_ALL_PATIENTS = "all_patients"
_ALL_PHYSIOS = "all_physios"
_PHYSIOS_IN_CITY = "physios_in_city"


def send_broadcast(session: Session, admin_id: UUID, segment: str, body: str) -> int:
    admin = session.get(Admin, admin_id)
    if admin is None:
        raise PermissionError("only an admin can send a broadcast")
    kind, city = _parse_segment(segment)
    recipients = _recipients(session, kind, city)
    if kind == _PHYSIOS_IN_CITY and not recipients:
        raise ValueError(f"no physiotherapists matched city {city}")
    text = body or ""
    for persona, row in recipients:
        _write_joy(session, persona, row.id, row.phone_e164, text)
    append(
        session,
        kind=AuditKind.ADMIN,
        actor_phone=admin.phone_e164,
        person_id=admin.id,
        payload={
            "action": "broadcast",
            "segment": segment,
            "recipient_count": len(recipients),
        },
    )
    session.flush()
    return len(recipients)


def _parse_segment(segment: str) -> tuple[str, str | None]:
    raw = (segment or "").strip()
    if raw == _ALL_PATIENTS:
        return _ALL_PATIENTS, None
    if raw == _ALL_PHYSIOS:
        return _ALL_PHYSIOS, None
    if raw == _PHYSIOS_IN_CITY or raw.startswith(f"{_PHYSIOS_IN_CITY}:"):
        city = raw[len(_PHYSIOS_IN_CITY) :].lstrip(":").strip()
        if not city:
            raise ValueError("physios_in_city requires a city, e.g. physios_in_city:Lagos")
        return _PHYSIOS_IN_CITY, city
    raise ValueError("unknown broadcast segment")


_DIRECT_AUDIENCES = {"direct_patient", "prospect"}
_PROVIDER_CARE = {"clinic", "independent"}


def _broadcast_allowed(patient: Patient, mapped: bool, summary: dict | None, invited: bool) -> bool:
    """Only Rehabify's own (direct) patients get an all-patients broadcast (Joy Wellbeing plan,
    Dec 2026). Never someone who said STOP to Joy's tips, a clinic's or independent physio's
    patient, or anyone Joy can't place: a Rehabify record whose care Joy hasn't seen yet is left
    out rather than guessed. Joy-only contacts with no Rehabify record are prospects."""
    if patient.wellbeing_opted_out_at is not None or invited:
        return False
    if not mapped:
        return True
    if not isinstance(summary, dict):
        return False
    wellbeing = summary.get("wellbeing") if isinstance(summary.get("wellbeing"), dict) else {}
    audience = summary.get("audience") or wellbeing.get("audience")
    if audience:
        return audience in _DIRECT_AUDIENCES
    return summary.get("care_type") not in _PROVIDER_CARE and not summary.get("clinic_name")


def _direct_patients(session: Session) -> list[Patient]:
    from app.conversation.companion import CARE_KEY
    from app.models.rh_connect_invite import RHConnectInvite
    from app.models.rh_identity_mapping import RHIdentityMapping

    mapped = set(session.scalars(select(RHIdentityMapping.joy_person_id).where(RHIdentityMapping.persona == "patient")).all())
    invited = set(session.scalars(select(RHConnectInvite.phone_e164)).all())
    summaries: dict = {}
    for person_id, context in session.execute(
        select(Conversation.person_id, Conversation.booking_context).where(Conversation.persona == Persona.PATIENT)
    ).all():
        cached = (context or {}).get(CARE_KEY) if isinstance(context, dict) else None
        if isinstance(cached, dict) and isinstance(cached.get("data"), dict):
            summaries[person_id] = cached["data"]
    return [
        row for row in session.scalars(select(Patient)).all()
        if _broadcast_allowed(row, row.id in mapped, summaries.get(row.id), row.phone_e164 in invited)
    ]


def _recipients(
    session: Session, kind: str, city: str | None
) -> list[tuple[Persona, Patient | Physiotherapist]]:
    if kind == _ALL_PATIENTS:
        return [(Persona.PATIENT, row) for row in _direct_patients(session)]
    physios = list(session.scalars(select(Physiotherapist)).all())
    if kind == _PHYSIOS_IN_CITY:
        needle = (city or "").casefold()
        physios = [
            row
            for row in physios
            if (row.city or "").strip().casefold() == needle
        ]
    return [(Persona.PHYSIO, row) for row in physios]


def _write_joy(
    session: Session, persona: Persona, person_id: UUID, phone: str, text: str
) -> None:
    conversation = session.scalar(
        select(Conversation).where(
            Conversation.person_id == person_id,
            Conversation.persona == persona,
        )
    )
    if conversation is None:
        conversation = Conversation(
            person_id=person_id,
            persona=persona,
            phase=PatientPhase.FIRST_CONTACT,
        )
        session.add(conversation)
        session.flush()
    session.add(Message(conversation_id=conversation.id, role="joy", text=text))
    _enqueue_broadcast(phone, text)


def _enqueue_broadcast(phone: str, text: str) -> None:
    try:
        from app.queue.tasks import enqueue_notify_broadcast

        enqueue_notify_broadcast(phone, text)
    except Exception:
        logger.exception("failed to enqueue broadcast")
