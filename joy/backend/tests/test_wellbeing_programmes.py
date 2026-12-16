"""Joy Wellbeing movement programmes (RH Phase 4 ops): the list, button-only screening, enrolment,
urgent and refer outcomes, people in treatment, and pausing a programme."""

from __future__ import annotations

import pytest

from app.config import Settings
from app.conversation import turn_handler
from app.models.patient import Patient
from app.models.rh_identity_mapping import RHIdentityMapping
from app.queue import tasks
from app.safety.contact import CALL_REHABIFY
from tests.fakes import FakeLLM
from tests.wellbeing_fakes import FakeRedis, FakeRH

PHONE = "+2348000009401"

PROGRAMMES = {
    "allowed": True, "reason": None, "screening": None, "current": None,
    "programmes": [
        {"programme_id": "prog-back", "title": "Healthy back", "kind": "programme", "summary": "Ease stiffness from sitting",
         "days": 14, "screening_form_id": "form-1", "needs_screening": True, "allowed": True},
        {"programme_id": "prog-walk", "title": "Walk more", "kind": "challenge", "summary": "A little more each day",
         "days": 7, "screening_form_id": None, "needs_screening": False, "allowed": True},
    ],
}
FORM = {"ok": True, "form_id": "form-1", "questions": [
    {"key": "chest", "text": "Do you get chest pain when you're active?", "answers": [{"key": "no", "label": "No"}, {"key": "yes", "label": "Yes"}]},
    {"key": "fall", "text": "Have you had a fall in the last 3 months?", "answers": [{"key": "no", "label": "No"}, {"key": "yes", "label": "Yes"}]},
]}


@pytest.fixture
def world(db_session, monkeypatch):
    monkeypatch.setattr("app.config.get_settings", lambda: Settings(joy_wellbeing=True))
    redis = FakeRedis()
    monkeypatch.setattr(tasks, "_redis", lambda: redis)
    rh = FakeRH(profile={"status": "active"})
    rh.ops = {"wellbeing_programmes": PROGRAMMES, "wellbeing_screening_form": FORM,
              "wellbeing_screening_submit": {"ok": True, "outcome": "pass", "message": None, "offer_booking": False},
              "wellbeing_enrol": {"ok": True, "enrolment_id": "enr-1", "title": "Healthy back", "days": 14},
              "wellbeing_programme_action": {"ok": True, "status": "paused"}}
    monkeypatch.setattr("app.integrations.rh_client.configured_rh_client", lambda: rh)
    care = {"now": None}
    monkeypatch.setattr(turn_handler, "in_care", lambda *a, **k: care["now"])
    patient = Patient(phone_e164=PHONE, name="Test Patient")
    db_session.add(patient)
    db_session.flush()
    db_session.add(RHIdentityMapping(persona="patient", joy_person_id=patient.id, rh_record_id="rh-wb-prog-1"))
    db_session.flush()

    def say(text):
        return turn_handler.handle_turn(db_session, PHONE, text, FakeLLM(reply="Okay, tell me more."))

    class World:
        pass

    w = World()
    w.rh, w.care, w.say, w.patient, w.redis = rh, care, say, patient, redis
    return w


def _ids(interactive):
    if interactive.get("type") == "button":
        return [b["reply"]["id"] for b in interactive["action"]["buttons"]]
    return [row["id"] for section in interactive["action"]["sections"] for row in section["rows"]]


def _ops(rh):
    return [name for name, _ in rh.calls]


def test_list_screen_with_buttons_then_enrol(world):
    reply = world.say("movement programmes")
    assert _ids(reply.interactive) == ["wb:prog:pick:prog-back", "wb:prog:pick:prog-walk"]

    reply = world.say("wb:prog:pick:prog-back")
    assert "safety questions" in reply.reply_text and "1/2 Do you get chest pain" in reply.reply_text
    assert _ids(reply.interactive) == ["wb:scr:0:no", "wb:scr:0:yes"]

    reply = world.say("no")  # typed: screening is buttons only
    assert reply.reply_text.startswith("Please tap one of the answers.")
    reply = world.say("wb:scr:0:no")
    assert "2/2" in reply.reply_text
    reply = world.say("wb:scr:1:no")
    assert ("wellbeing_screening_submit", {"form_id": "form-1", "answers": {"chest": "no", "fall": "no"}}) in world.rh.calls
    assert ("wellbeing_enrol", {"programme_id": "prog-back"}) in world.rh.calls
    assert "You're in ✅ *Healthy back*, 14 days. Day 1 comes at your usual time." in reply.reply_text


def test_no_screening_needed_goes_straight_to_enrolment(world):
    world.say("programmes")
    world.rh.ops["wellbeing_enrol"] = {"ok": True, "title": "Walk more", "days": 7}
    reply = world.say("wb:prog:pick:prog-walk")
    assert "wellbeing_screening_form" not in _ops(world.rh)
    assert "*Walk more*, 7 days" in reply.reply_text


def test_an_urgent_answer_means_no_programme_and_urgent_advice(world):
    world.rh.ops["wellbeing_screening_submit"] = {"ok": True, "outcome": "urgent", "message": "Chest pain with activity needs checking today.", "offer_booking": False}
    world.say("movement programmes")
    world.say("wb:prog:pick:prog-back")
    world.say("wb:scr:0:yes")
    reply = world.say("wb:scr:1:no")
    assert reply.reply_text.startswith("Chest pain with activity needs checking today.")
    assert CALL_REHABIFY in reply.reply_text
    assert "wellbeing_enrol" not in _ops(world.rh)


def test_refer_offers_a_consultation(world):
    world.rh.ops["wellbeing_screening_submit"] = {"ok": True, "outcome": "refer", "message": None, "offer_booking": True}
    world.say("movement programmes")
    world.say("wb:prog:pick:prog-back")
    world.say("wb:scr:0:no")
    reply = world.say("wb:scr:1:yes")
    assert "physiotherapist check you" in reply.reply_text and "help you book" in reply.reply_text
    assert _ids(reply.interactive) == ["wb:book:screen", "wb:nobook:screen"]
    assert "wellbeing_enrol" not in _ops(world.rh)
    # "Book a physio": Joy asks in their own words (never a story made from the screening answers)
    reply = world.say("wb:book:screen")
    assert reply.reply_text == "What's bothering you? Tell me in a few words."
    assert not world.redis.lists.get("joy:wellbeing_reports")  # Joy's own button, not an RH send


def test_refer_then_not_now(world):
    world.rh.ops["wellbeing_screening_submit"] = {"ok": True, "outcome": "refer", "message": "Best to get checked first.", "offer_booking": True}
    world.say("movement programmes")
    world.say("wb:prog:pick:prog-back")
    world.say("wb:scr:0:no")
    reply = world.say("wb:scr:1:yes")
    assert reply.reply_text.startswith("Best to get checked first.")
    reply = world.say("wb:nobook:screen")
    assert reply.reply_text.startswith("No problem")


def test_people_in_treatment_are_told_programmes_wait(world):
    world.rh.ops["wellbeing_programmes"] = {"allowed": False, "reason": "in_care", "programmes": []}
    reply = world.say("programmes")
    assert "programmes wait until you finish" in reply.reply_text


def test_a_patient_with_a_physio_keeps_programme_for_their_exercises(world):
    world.care["now"] = {"has_physio": True, "care_type": "rehabify", "physio_name": "Test Physio",
                         "wellbeing": {"available": True, "audience": "direct_patient"}}
    world.say("programmes")
    assert "wellbeing_programmes" not in _ops(world.rh)  # the bare word is left to the companion
    world.rh.ops["wellbeing_programmes"] = {"allowed": False, "reason": "in_care", "programmes": []}
    reply = world.say("movement programmes")
    assert "programmes wait until you finish" in reply.reply_text


def test_not_for_them_falls_back_to_the_usual_chat(world):
    world.rh.ops["wellbeing_programmes"] = {"allowed": False, "reason": "not_eligible", "programmes": []}
    reply = world.say("programmes")
    assert "programme" not in reply.reply_text.lower()


def test_pause_a_running_programme(world):
    world.rh.ops["wellbeing_programmes"] = {**PROGRAMMES, "current": {"enrolment_id": "enr-1", "programme_id": "prog-back",
                                                                     "title": "Healthy back", "status": "active", "day": 3, "days": 14}}
    reply = world.say("movement programmes")
    assert "day 3 of 14" in reply.reply_text
    assert _ids(reply.interactive) == ["wb:prog:pause", "wb:prog:stop"]
    reply = world.say("wb:prog:pause")
    assert ("wellbeing_programme_action", {"action": "pause"}) in world.rh.calls
    assert "paused your programme" in reply.reply_text


def test_settings_lists_programmes_when_allowed(world):
    reply = world.say("settings")
    assert "wb:cfg:prog" in _ids(reply.interactive)
    reply = world.say("wb:cfg:prog")
    assert _ids(reply.interactive)[0] == "wb:prog:pick:prog-back"
