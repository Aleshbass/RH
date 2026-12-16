"""Joy-side erasure for RH's patient.erased event (app/ops/erase.py) and the gated all-patients
broadcast (app/admin/broadcast.py)."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import select

from app.config import get_settings
from app.models.conversation import Conversation, Message
from app.models.patient import Patient
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.rh_integration_event import RHIntegrationEvent
from app.models.types import PatientPhase, Persona
from app.queue import tasks
from tests.wellbeing_fakes import FakeRedis

PHONE = "+2348000009301"


@pytest.fixture
def fake_redis(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(tasks, "_redis", lambda: fake)
    return fake


@pytest.fixture
def erased_world(db_session, fake_redis):
    patient = Patient(phone_e164=PHONE, name="Test Patient", age=40, email="test.patient@example.com", city="Lagos",
                      area="Yaba", location="Yaba, Lagos", lat=6.5, lng=3.4, memory_summary="Prefers mornings.",
                      preferred_language="en", exercise_reminders="on")
    db_session.add(patient)
    db_session.flush()
    db_session.add_all([
        RHIdentityMapping(persona="patient", joy_person_id=patient.id, rh_record_id="rh-erase-1"),
        RHIdentityMapping(persona="patient_alias", joy_person_id=patient.id, rh_record_id="rh-erase-old"),
        RHIdentityMapping(persona="cared:child", joy_person_id=patient.id, rh_record_id="rh-erase-child"),
    ])
    conversation = Conversation(person_id=patient.id, persona=Persona.PATIENT, phase=PatientPhase.FIRST_CONTACT,
                                booking_context={"wellbeing": {"step": "occupation", "expires": time.time() + 600}})
    db_session.add(conversation)
    db_session.flush()
    db_session.add(Message(conversation_id=conversation.id, role="user", text="my back hurts"))
    events = [
        RHIntegrationEvent(event_id=f"evt-erase-{uuid.uuid4()}", event_type="care.moment", payload_sha256="0" * 64,
                           payload={"event_type": "care.moment", "data": {"patient_id": rh_id, "first_name": "Test"}})
        for rh_id in ("rh-erase-1", "rh-erase-old", "rh-erase-someone-else")
    ]
    db_session.add_all(events)
    db_session.flush()
    digits = PHONE.lstrip("+")
    for key in (f"joy:lang:{digits}", f"joy:wa_window:{digits}", f"joy:proactive:{digits}:2026-12-16",
                f"joy:last_proactive:{digits}", f"joy:wb_last:{digits}", f"joy:wb_user:{digits}", "joy:lang:2348000000000"):
        fake_redis.keys[key] = "1"
    fake_redis.keys["joy:wb_pending:s-erase"] = json.dumps({"send_id": "s-erase", "patient_id": "rh-erase-1", "text": "tip"})
    fake_redis.keys["joy:wb_pending:s-keep"] = json.dumps({"send_id": "s-keep", "patient_id": "rh-other", "text": "tip"})
    return patient, conversation, events


def test_erasure_clears_the_patient_their_mappings_chats_events_and_keys(db_session, erased_world, fake_redis):
    from app.ops.erase import erase_patient

    patient, conversation, events = erased_world
    report = erase_patient(db_session, "rh-erase-1", redis_client=fake_redis)
    assert report["found"] is True and report["mappings"] == 3 and report["conversations"] == 1
    assert report["events"] == 2

    db_session.expire_all()
    stored = db_session.get(Patient, patient.id)
    assert stored.name is None and stored.age is None and stored.email is None and stored.memory_summary is None
    assert stored.city is None and stored.lat is None and stored.preferred_language is None
    assert stored.phone_e164.startswith("erased:") and stored.wellbeing_opted_out_at is not None
    assert db_session.scalars(select(RHIdentityMapping).where(RHIdentityMapping.joy_person_id == patient.id)).all() == []
    assert db_session.get(Conversation, conversation.id) is None
    payloads = {e.event_id: db_session.get(RHIntegrationEvent, e.id).payload for e in events}
    assert payloads[events[0].event_id] == {"erased": True} and payloads[events[1].event_id] == {"erased": True}
    assert payloads[events[2].event_id]["data"]["patient_id"] == "rh-erase-someone-else"

    digits = PHONE.lstrip("+")
    left = set(fake_redis.keys)
    assert not any(digits in key for key in left)
    assert "joy:wb_pending:s-erase" not in left and "joy:wb_pending:s-keep" in left
    assert "joy:lang:2348000000000" in left


def test_a_cared_for_record_only_loses_its_own_mapping(db_session, erased_world, fake_redis):
    from app.ops.erase import erase_patient

    patient, _conversation, _events = erased_world
    report = erase_patient(db_session, "rh-erase-child", redis_client=fake_redis)
    assert report["found"] is False and report["mappings"] == 1
    assert db_session.get(Patient, patient.id).name == "Test Patient"
    personas = {m.persona for m in db_session.scalars(select(RHIdentityMapping).where(RHIdentityMapping.joy_person_id == patient.id))}
    assert personas == {"patient", "patient_alias"}


def test_the_patient_erased_event_runs_the_erasure(client, db_session, erased_world, fake_redis, monkeypatch):
    from app.main import app

    settings = app.dependency_overrides[get_settings]()
    monkeypatch.setattr(settings, "rh_event_hmac_secret", "evt-secret")
    patient, _conversation, _events = erased_world
    payload = {"event_id": f"evt-{uuid.uuid4()}", "event_type": "patient.erased", "api_version": "1", "data": {"patient_id": "rh-erase-1"}}
    body = json.dumps(payload)
    timestamp = str(int(time.time()))
    signature = hmac.new(b"evt-secret", "\n".join([timestamp, payload["event_id"], body]).encode(), hashlib.sha256).hexdigest()
    response = client.post("/api/integrations/rh/events", content=body, headers={
        "Content-Type": "application/json", "X-RH-Event-Timestamp": timestamp, "X-RH-Event-Signature": signature,
    })
    assert response.status_code == 200
    db_session.expire_all()
    assert db_session.get(Patient, patient.id).name is None


# ── the admin broadcast ─────────────────────────────────────────────────────────────────────
def test_all_patients_broadcast_reaches_only_direct_patients(db_session):
    from app.admin.broadcast import _direct_patients
    from app.models.rh_connect_invite import RHConnectInvite

    def patient(phone, **kw):
        row = Patient(phone_e164=phone, name="Test Patient", **kw)
        db_session.add(row)
        db_session.flush()
        return row

    def mapped(row, rh_id, summary=None):
        db_session.add(RHIdentityMapping(persona="patient", joy_person_id=row.id, rh_record_id=rh_id))
        context = {"care_summary": {"fetched_at": 1, "data": summary}} if summary is not None else {}
        db_session.add(Conversation(person_id=row.id, persona=Persona.PATIENT, phase=PatientPhase.FIRST_CONTACT, booking_context=context))
        db_session.flush()

    prospect = patient("+2348000009311")  # Joy only, no Rehabify record
    stopped = patient("+2348000009312", wellbeing_opted_out_at=datetime.now(timezone.utc))
    clinic = patient("+2348000009313")
    mapped(clinic, "rh-bc-clinic", {"has_physio": True, "care_type": "clinic", "clinic_name": "Test Clinic"})
    independent = patient("+2348000009314")
    mapped(independent, "rh-bc-ind", {"has_physio": True, "audience": "independent"})
    direct = patient("+2348000009315")
    mapped(direct, "rh-bc-direct", {"has_physio": True, "care_type": "rehabify", "wellbeing": {"audience": "direct_patient"}})
    unknown = patient("+2348000009316")
    mapped(unknown, "rh-bc-unknown")  # a Rehabify record whose care Joy hasn't seen: left out
    invited = patient("+2348000009317")
    db_session.add(RHConnectInvite(phone_e164=invited.phone_e164, rh_patient_id="rh-bc-inv", code="ABCD1234",
                                   sender_name="Test Clinic", expires_at=datetime.now(timezone.utc)))
    db_session.flush()

    ids = {row.id for row in _direct_patients(db_session)}
    assert prospect.id in ids and direct.id in ids
    for left_out in (stopped, clinic, independent, unknown, invited):
        assert left_out.id not in ids
