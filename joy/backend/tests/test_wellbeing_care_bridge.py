"""Joy Wellbeing to care (Phase 5): a wellbeing user's symptom, or "Book a physio" then their own
words, starts the self-referral already knowing who they are (sr.start_seeded); an earlier booking
that is over gets an audited new episode; people in treatment book with their own physio."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.conversation import companion, turn_handler
from app.conversation.stage_machine import new_episode_refusal
from app.models.appointment_reminder import AppointmentReminder
from app.models.audit_log import AuditEvent
from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.types import PatientPhase, Persona
from app.queue import tasks
from app.triage import self_referral as sr
from tests.test_self_referral import STORY, FakeRH as SelfReferralRH, _match
from tests.wellbeing_fakes import FakeRedis

PHONE = "+2348000009501"
DIGITS = PHONE.lstrip("+")
SYMPTOM = "My lower back has been hurting for 3 weeks"


class FakeRH(SelfReferralRH):
    """The self-referral fake plus Joy Wellbeing's ops."""

    def wellbeing_status(self, *, patient_id, actor):
        return {"available": True, "can_programmes": True, "consent_version": "wb-1", "profile": {"status": "active"}}

    def wellbeing_update(self, *, patient_id, action, actor, fields=None):
        self.calls.append((f"wb_{action}", fields or {}))
        return {"ok": True}


@pytest.fixture
def world(db_session, monkeypatch):
    monkeypatch.setenv("JOY_SELF_REFERRAL_V2", "true")
    monkeypatch.setenv("JOY_WELLBEING", "true")
    redis = FakeRedis()
    monkeypatch.setattr(tasks, "_redis", lambda: redis)
    rh = FakeRH([_match("p1", "Tolu Adeyemi", 5), _match("p2", "Femi Bello", 8)])
    for target in (
        "app.integrations.rh_client.configured_rh_client",
        "app.booking.booking_flow.configured_rh_client",
        "app.booking.intake.configured_rh_client",
        "app.conversation.turn_handler.configured_rh_client",
    ):
        monkeypatch.setattr(target, lambda: rh)
    monkeypatch.setattr("app.booking.booking_flow._rh_patient_id", lambda session, patient: "rh-pat-1")
    care = {"now": None}
    monkeypatch.setattr(turn_handler, "in_care", lambda *a, **k: care["now"])
    monkeypatch.setattr(companion, "in_care", lambda *a, **k: care["now"])
    patient = Patient(phone_e164=PHONE, name="Test", age=34, city="Lagos", area="Yaba", location="Yaba, Lagos")
    db_session.add(patient)
    db_session.flush()

    class World:
        pass

    w = World()
    w.redis, w.rh, w.care, w.patient, w.session = redis, rh, care, patient, db_session

    def say(text, llm=STORY):
        return turn_handler.handle_turn(db_session, PHONE, text, llm)

    def conversation():
        return db_session.scalar(select(Conversation).where(Conversation.person_id == patient.id, Conversation.persona == Persona.PATIENT))

    def make_wellbeing_user():
        redis.keys[f"joy:wb_user:{DIGITS}"] = "1"

    w.say, w.conversation, w.make_wellbeing_user = say, conversation, make_wellbeing_user
    return w


def _audits(world, event):
    rows = world.session.scalars(select(AuditEvent).where(AuditEvent.person_id == world.patient.id)).all()
    return [r for r in rows if (r.payload or {}).get("event") == event]


def test_a_wellbeing_users_symptom_skips_the_hello_and_asks_consent_once(world):
    world.make_wellbeing_user()
    reply = world.say(SYMPTOM)
    assert reply.reply_text.startswith("Before we continue, please confirm:")
    assert "I'm Joy" not in reply.reply_text and "someone else" not in reply.reply_text
    state = (world.conversation().booking_context or {})[sr.SR_KEY]
    assert (state["intro_done"], state["for_self"], state["identity_confirmed"], state["seeded"]) == (True, True, True, "wellbeing")
    assert state["opening_story"] == SYMPTOM  # their own words, nothing added
    assert world.patient.preferred_language == "en"

    screen = world.say("I agree")
    assert "I need to ask a few safety questions" in screen.reply_text  # straight on: no profile, no consent again
    assert "Before we continue" not in screen.reply_text
    assert world.patient.care_consent_at is not None
    assert world.patient.wellbeing_opted_out_at is None  # care consent is separate from the tips


def test_care_consent_already_given_goes_straight_to_the_safety_screen(world):
    world.make_wellbeing_user()
    world.patient.care_consent_at = datetime.now(timezone.utc)
    reply = world.say(SYMPTOM)
    assert "I need to ask a few safety questions" in reply.reply_text


def test_only_missing_details_are_asked(world):
    world.make_wellbeing_user()
    world.patient.age = None
    world.patient.care_consent_at = datetime.now(timezone.utc)
    reply = world.say(SYMPTOM)
    assert reply.reply_text.startswith("How old are you?")
    screen = world.say("34")
    assert "I need to ask a few safety questions" in screen.reply_text


def test_someone_without_tips_gets_the_usual_hello(world):
    reply = world.say(SYMPTOM)
    assert reply.reply_text.startswith("Hello")
    assert "seeded" not in (world.conversation().booking_context or {})[sr.SR_KEY]


def test_book_a_physio_asks_what_is_wrong_and_uses_their_words(world):
    reply = world.say("wb:book:send-77")
    assert reply.reply_text == "What's bothering you? Tell me in a few words."
    taps = [json.loads(r) for r in world.redis.lists["joy:wellbeing_reports"]]
    assert (taps[0]["send_id"], taps[0]["status"], taps[0]["action"]) == ("send-77", "tapped", "book")

    reply = world.say("My knee swells after I walk")
    assert reply.reply_text.startswith("Before we continue, please confirm:")
    state = (world.conversation().booking_context or {})[sr.SR_KEY]
    assert state["opening_story"] == "My knee swells after I walk"
    assert "wellbeing" not in (world.conversation().booking_context or {}) or not world.conversation().booking_context["wellbeing"].get("step")


def test_not_now_after_book_a_physio(world):
    world.say("wb:book:send-78")
    reply = world.say("not now")
    assert "No problem" in reply.reply_text
    assert sr.SR_KEY not in (world.conversation().booking_context or {})


def _booked(world, *, start: datetime, status: str = "confirmed"):
    world.say("hello")  # the conversation exists
    conversation = world.conversation()
    conversation.stage = "BOOKING_CONFIRMED"
    conversation.phase = PatientPhase.POST_TRIAGE
    conversation.booking_context = {"rh_booking_id": "bk-old", "rh_booking_status": status, "care_summary": {"fetched_at": 1, "data": {}}}
    world.session.add(AppointmentReminder(
        rh_booking_id="bk-old", patient_id=world.patient.id, phone_e164=PHONE, provider_name="Test Physio",
        service_mode="online", session_start=start, reminder_at=start - timedelta(minutes=30), duration_minutes=20,
        status="sent" if start < datetime.now(timezone.utc) else "pending",
    ))
    world.session.flush()
    return conversation


def test_a_finished_booking_gets_an_audited_new_episode(world):
    world.make_wellbeing_user()
    world.patient.care_consent_at = datetime.now(timezone.utc)
    conversation = _booked(world, start=datetime.now(timezone.utc) - timedelta(days=3))
    reply = world.say(SYMPTOM)
    assert "I need to ask a few safety questions" in reply.reply_text
    conversation = world.conversation()
    assert conversation.stage != "BOOKING_CONFIRMED"
    context = conversation.booking_context or {}
    assert "rh_booking_id" not in context and context["previous_episodes"][-1]["booking_id"] == "bk-old"
    assert "care_summary" in context
    audit = _audits(world, "new_episode_started")
    assert audit and audit[0].payload["reason"] == "wellbeing_symptom" and audit[0].payload["previous_stage"] == "BOOKING_CONFIRMED"


def test_an_upcoming_booking_is_never_reset(world):
    world.make_wellbeing_user()
    _booked(world, start=datetime.now(timezone.utc) + timedelta(days=1))
    reply = world.say(SYMPTOM)
    assert world.conversation().stage == "BOOKING_CONFIRMED"
    assert not _audits(world, "new_episode_started")
    assert "Before we continue" not in reply.reply_text

    reply = world.say("wb:book:send-79")
    assert reply.reply_text.startswith("You already have a booking with us.")
    assert world.conversation().stage == "BOOKING_CONFIRMED"


def test_a_cancelled_booking_may_start_again_from_book_a_physio(world):
    world.patient.care_consent_at = datetime.now(timezone.utc)
    _booked(world, start=datetime.now(timezone.utc) + timedelta(days=2), status="cancelled")
    world.session.execute(  # the cancellation also cancelled its reminders
        AppointmentReminder.__table__.update().where(AppointmentReminder.rh_booking_id == "bk-old").values(status="cancelled")
    )
    assert world.say("wb:book:send-80").reply_text == "What's bothering you? Tell me in a few words."
    reply = world.say("My shoulder hurts when I lift my arm")
    assert "I need to ask a few safety questions" in reply.reply_text
    audit = _audits(world, "new_episode_started")
    assert audit and audit[0].payload["reason"] == "wellbeing_book" and audit[0].payload["previous_booking_status"] == "cancelled"


def test_new_episode_refusals(world):
    world.say("hello")
    conversation = world.conversation()
    patient = world.patient
    assert new_episode_refusal(world.session, conversation, patient) == "no_finished_booking"
    conversation.human_takeover = True
    assert new_episode_refusal(world.session, conversation, patient) == "human_takeover"
    conversation.human_takeover = False
    conversation.stage = "MEDICAL_ESCALATION"
    assert new_episode_refusal(world.session, conversation, patient) == "escalation"
    conversation.stage = "AWAITING_SPECIALIST_REVIEW"
    assert new_episode_refusal(world.session, conversation, patient) == "specialist_review"
    conversation.stage = "BOOKING_CONFIRMED"
    conversation.booking_context = {"rh_booking_id": "bk-x", "rh_booking_status": "confirmed"}
    assert new_episode_refusal(world.session, conversation, patient) == "upcoming_booking"  # when is unknown
    conversation.booking_context = {"rh_booking_id": "bk-x", "rh_booking_status": "confirmed",
                                    "selected_slot": {"start": 1_000_000, "end": 2_000_000}}
    assert new_episode_refusal(world.session, conversation, patient) is None  # long over
    conversation.stage = "SLOT_SELECTION"
    conversation.booking_context = {}
    conversation.booking_substate = "rh_awaiting_slot"
    assert new_episode_refusal(world.session, conversation, patient, allow_abandoned=True) == "intake_in_progress"


def test_in_treatment_book_goes_to_their_own_physio(world):
    world.care["now"] = {"has_physio": True, "care_type": "rehabify", "physio_name": "Test Physio",
                         "wellbeing": {"available": True, "audience": "direct_patient"}}
    reply = world.say("wb:book:send-81")
    assert "Which days and times suit you for your next visit with Test Physio?" in reply.reply_text
    assert "₦6,000" not in reply.reply_text and "What's bothering you" not in reply.reply_text
    assert sr.SR_KEY not in (world.conversation().booking_context or {})
