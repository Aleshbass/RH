"""Joy Wellbeing in the chat (app/conversation/wellbeing.py through turn_handler.handle_turn):
opt-in and the set-up questions, skipping, settings, pause, STOP next to the exercise reminders,
taps on a tip's buttons, clinic patients untouched, and symptoms never taken as an answer."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from app.config import Settings
from app.conversation import turn_handler
from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.types import Persona
from app.queue import tasks
from tests.fakes import FakeLLM
from tests.wellbeing_fakes import FakeRedis, FakeRH

PHONE = "+2348000009201"
RH_ID = "rh-wb-chat-1"


@pytest.fixture
def world(db_session, monkeypatch):
    settings = Settings(joy_wellbeing=True)
    monkeypatch.setattr("app.config.get_settings", lambda: settings)
    redis = FakeRedis()
    monkeypatch.setattr(tasks, "_redis", lambda: redis)
    rh = FakeRH()
    monkeypatch.setattr("app.integrations.rh_client.configured_rh_client", lambda: rh)
    care = {"now": None}
    monkeypatch.setattr(turn_handler, "in_care", lambda *a, **k: care["now"])
    patient = Patient(phone_e164=PHONE, name="Test Patient")
    db_session.add(patient)
    db_session.flush()
    db_session.add(RHIdentityMapping(persona="patient", joy_person_id=patient.id, rh_record_id=RH_ID))
    db_session.flush()

    class World:
        pass

    w = World()
    w.settings, w.redis, w.rh, w.care, w.patient, w.session = settings, redis, rh, care, patient, db_session

    def say(text, *, location=None, llm=None):
        return turn_handler.handle_turn(db_session, PHONE, text, llm or FakeLLM(reply="Okay, tell me more."), location=location)

    def conversation():
        return db_session.query(Conversation).filter_by(person_id=patient.id, persona=Persona.PATIENT).one()

    w.say, w.conversation = say, conversation
    return w


def _ids(interactive) -> list[str]:
    if not interactive:
        return []
    if interactive.get("type") == "button":
        return [b["reply"]["id"] for b in interactive["action"]["buttons"]]
    if interactive.get("type") == "list":
        return [row["id"] for section in interactive["action"]["sections"] for row in section["rows"]]
    return [interactive.get("type")]


def test_opt_in_and_every_question_in_order(world):
    reply = world.say("Hi Joy, send me daily health tips")
    assert "not medical advice or a diagnosis" in reply.reply_text and "reply STOP" in reply.reply_text
    assert "privacy" in reply.reply_text.lower()
    assert _ids(reply.interactive) == ["wb:ob:yes", "wb:ob:no"]

    reply = world.say("wb:ob:yes")
    assert ("consent", {"consent_version": "wb-1", "source": "whatsapp"}) in world.rh.calls
    assert "What would you like tips about?" in reply.reply_text
    assert "wb:ob:sup:movement" in _ids(reply.interactive)

    reply = world.say("wb:ob:sup:movement")
    assert "Movement" in reply.reply_text and "wb:ob:sup:movement" not in _ids(reply.interactive)
    reply = world.say("wb:ob:sup:sleep")
    reply = world.say("wb:ob:sup:done")
    assert ("profile", {"support_types": ["movement", "sleep"]}) in world.rh.calls
    assert _ids(reply.interactive) == ["wb:ob:freq:daily", "wb:ob:freq:3_week", "wb:ob:freq:weekly"]

    reply = world.say("wb:ob:freq:daily")
    assert _ids(reply.interactive) == ["wb:ob:time:0700", "wb:ob:time:1200", "wb:ob:time:1800"]
    reply = world.say("wb:ob:time:0700")
    assert ("profile", {"send_time": "07:00"}) in world.rh.calls
    assert reply.interactive["type"] == "location_request_message"

    reply = world.say("Ibadan")
    assert ("profile", {"city": "Ibadan"}) in world.rh.calls
    assert world.patient.city == "Ibadan"  # a later booking intake won't ask again
    assert any(name == "patient_update_profile" and data.get("city") == "Ibadan" for name, data in world.rh.calls)
    assert "What work do you do?" in reply.reply_text

    reply = world.say("School teacher")
    assert ("profile", {"occupation": "School teacher"}) in world.rh.calls
    reply = world.say("wb:ob:day:sitting")
    reply = world.say("wb:ob:set:indoors")
    reply = world.say("wb:ob:act:some")
    assert "main goal" in reply.reply_text
    reply = world.say("wb:ob:goal:better_sleep")
    assert ("profile", {"goals": ["better_sleep"]}) in world.rh.calls
    assert world.rh.actions()[-1] == "activate"
    assert reply.reply_text.startswith("All set ✅") and "every day around 7am" in reply.reply_text
    assert "SETTINGS" in reply.reply_text and "STOP" in reply.reply_text

    # The fresh-conversation rule still holds: no stage, story or self-referral keys were written
    conversation = world.conversation()
    assert conversation.stage == "STORY_CAPTURE"
    context = conversation.booking_context or {}
    assert "triage_flow_state" not in context and "self_referral" not in context and "wellbeing" not in context
    assert world.redis.get("joy:wb_user:2348000009201") == "1"


def test_every_question_can_be_skipped_and_known_facts_are_not_asked(world):
    world.patient.city = "Lagos"
    world.say("tips")
    world.say("yes")
    replies = []
    for _ in range(8):
        replies.append(world.say("skip"))
    asked = " ".join(r.reply_text for r in replies)
    assert "Which city" not in asked  # Joy already knew the city: told Rehabify instead
    assert ("profile", {"city": "Lagos"}) in world.rh.calls
    assert world.rh.actions()[-1] == "activate"
    assert replies[-1].reply_text.startswith("All set ✅") and "now and then" in replies[-1].reply_text
    saved = [fields for name, fields in world.rh.calls if name == "profile"]
    assert saved == [{"city": "Lagos"}]


def test_no_thanks_is_respected(world):
    world.say("tips")
    reply = world.say("wb:ob:no")
    assert "change your mind" in reply.reply_text
    assert "consent" not in world.rh.actions()


def test_settings_change_and_pause(world):
    world.rh.status_data["profile"] = {"status": "active", "support_types": ["heat"], "frequency": "daily", "send_time": "07:00"}
    reply = world.say("settings")
    assert "Heat alerts" in reply.reply_text and "Every day" in reply.reply_text
    assert {"wb:cfg:topics", "wb:cfg:freq", "wb:cfg:time", "wb:cfg:loc", "wb:cfg:pause7", "wb:cfg:pause30", "wb:cfg:stop"} <= set(_ids(reply.interactive))

    reply = world.say("wb:cfg:freq")
    assert _ids(reply.interactive)[0] == "wb:ob:freq:daily"
    reply = world.say("wb:ob:freq:weekly")
    assert ("profile", {"frequency": "weekly"}) in world.rh.calls
    assert reply.reply_text.startswith("Saved ✅")

    reply = world.say("wb:cfg:pause7")
    assert ("pause", {"days": 7}) in world.rh.calls
    assert "paused your health tips until" in reply.reply_text

    reply = world.say("tips")  # already set up: the settings, with Resume
    assert "wb:cfg:resume" in _ids(reply.interactive)
    reply = world.say("wb:cfg:resume")
    assert world.rh.actions()[-1] == "resume" and "back on" in reply.reply_text


def test_settings_means_nothing_new_without_tips(world, monkeypatch):
    reply = world.say("settings", llm=FakeLLM(reply="Okay, tell me more."))
    assert "Your health tips" not in reply.reply_text


def test_stop_with_only_tips_stops_the_tips(world):
    world.rh.status_data["profile"] = {"status": "active"}
    reply = world.say("STOP")
    assert "stopped your health tips" in reply.reply_text and "bookings and visits" in reply.reply_text
    assert "stop" in world.rh.actions()
    assert world.patient.wellbeing_opted_out_at is not None


def test_stop_with_only_exercise_reminders_is_unchanged(world):
    world.patient.exercise_reminders = "on"
    reply = world.say("STOP")
    assert "stopped your exercise reminders" in reply.reply_text
    assert world.patient.exercise_reminders == "paused"
    assert "stop" not in world.rh.actions() and world.patient.wellbeing_opted_out_at is None


def test_stop_with_both_asks_which(world):
    world.patient.exercise_reminders = "on"
    world.rh.status_data["profile"] = {"status": "active"}
    reply = world.say("stop")
    assert _ids(reply.interactive) == ["wb:optout:tips", "wb:optout:exercise", "wb:optout:both"]
    assert world.patient.exercise_reminders == "on" and world.patient.wellbeing_opted_out_at is None
    reply = world.say("wb:optout:both")
    assert world.patient.exercise_reminders == "paused" and world.patient.wellbeing_opted_out_at is not None
    assert "health tips and your exercise reminders" in reply.reply_text


def test_a_bare_stop_follows_the_last_proactive_message(world):
    from app.queue.proactive import mark_proactive

    world.patient.exercise_reminders = "on"
    world.rh.status_data["profile"] = {"status": "active"}
    mark_proactive(PHONE, "exercise", client=world.redis)
    reply = world.say("stop")
    assert "stopped your exercise reminders" in reply.reply_text and world.patient.wellbeing_opted_out_at is None

    world.patient.exercise_reminders = "on"
    mark_proactive(PHONE, "wellbeing", client=world.redis)
    reply = world.say("stop")
    assert "stopped your health tips" in reply.reply_text and "reply *PAUSE*" in reply.reply_text
    assert world.patient.exercise_reminders == "on"


def test_stop_ends_a_check_in_first(world):
    world.rh.status_data["profile"] = {"status": "active"}
    world.say("check in")
    reply = world.say("stop")
    assert "stopped the check-in" in reply.reply_text
    assert world.patient.wellbeing_opted_out_at is None


def test_a_clinic_patient_gets_the_old_experience(world):
    world.care["now"] = {"has_physio": True, "care_type": "clinic", "physio_name": "Test Physio", "clinic_name": "Test Clinic",
                         "wellbeing": {"available": False, "audience": "clinic"}}
    reply = world.say("tips")
    assert "health tips" not in reply.reply_text.lower()
    assert world.rh.calls == []  # Joy didn't even ask Rehabify about tips


def test_not_available_falls_back_to_the_usual_chat(world):
    world.rh.status_data["available"] = False
    reply = world.say("tips")
    assert "not medical advice" not in reply.reply_text
    assert world.rh.actions() == []


def test_a_rehabify_care_patient_with_tips_available_can_set_them_up(world):
    world.care["now"] = {"has_physio": True, "care_type": "rehabify", "physio_name": "Test Physio",
                         "wellbeing": {"available": True, "audience": "direct_patient"}}
    world.rh.status_data["can_programmes"] = False
    reply = world.say("tips")
    assert "not medical advice" in reply.reply_text
    reply = world.say("wb:ob:yes")
    assert "wb:ob:sup:programmes" not in _ids(reply.interactive)  # programmes wait until discharge


def test_symptoms_are_never_taken_as_an_answer(world):
    world.say("tips")
    world.say("yes")
    for answer in ("skip", "skip", "skip", "skip"):
        world.say(answer)
    assert (world.conversation().booking_context or {}).get("wellbeing", {}).get("step") == "occupation"
    reply = world.say("my knee hurts when I climb stairs", llm=FakeLLM(reply="I'm sorry about your knee. How long has it hurt?"))
    assert "What work do you do" not in reply.reply_text
    assert ("profile", {"occupation": "my knee hurts when I climb stairs"}) not in world.rh.calls
    assert not (world.conversation().booking_context or {}).get("wellbeing", {}).get("step")


def test_show_me_sends_the_full_tip_as_written(world):
    item = {"send_id": "s-show", "patient_id": RH_ID, "text": "Heat alert: 36°C today. Drink water every hour.",
            "buttons": [{"id": "wb:done:s-show", "title": "Got it"}],
            "media": {"type": "image", "url": "https://media.example/heat.jpg"}, "replies": {"wb:done:s-show": "Stay cool!"}}
    world.redis.keys["joy:wb_pending:s-show"] = json.dumps(item)
    reply = world.say("wb:show:s-show")
    assert reply.reply_text == item["text"] and reply.verbatim is True
    assert _ids(reply.interactive) == ["wb:done:s-show"]
    assert reply.before == [{"wellbeing_media": item["media"]}]
    reports = [json.loads(r) for r in world.redis.lists["joy:wellbeing_reports"]]
    assert (reports[0]["send_id"], reports[0]["status"], reports[0]["action"]) == ("s-show", "tapped", "show")

    reply = world.say("wb:done:s-show")
    assert reply.reply_text == "Stay cool!" and reply.verbatim is True
    reports = [json.loads(r) for r in world.redis.lists["joy:wellbeing_reports"]]
    assert reports[0]["status"] == "tapped" and reports[0]["action"] == "done"


def test_pause_button_on_a_template_offers_a_break(world):
    reply = world.say("wb:pause:s-9")
    assert _ids(reply.interactive) == ["wb:cfg:pause7", "wb:cfg:pause30", "wb:cfg:stop"]


def test_a_button_without_an_answer_just_says_thanks(world):
    world.redis.keys["joy:wb_replies:s-10"] = json.dumps({"wb:good:s-10": "Glad to hear it!"})
    assert world.say("wb:good:s-10").reply_text == "Glad to hear it!"
    assert world.say("wb:ok:s-10").reply_text == "Thanks!"


def test_invite_yes_starts_the_opt_in(world):
    reply = world.say("wb:optin:inv-1")
    assert "not medical advice" in reply.reply_text
    reports = [json.loads(r) for r in world.redis.lists["joy:wellbeing_reports"]]
    assert reports[0]["action"] == "optin"


def test_a_reply_after_a_tip_is_reported_once_and_rh_hears_from_them(world):
    world.redis.keys["joy:wb_last:2348000009201"] = "s-last"
    world.redis.keys["joy:wb_user:2348000009201"] = "1"
    world.say("Thank you Joy")
    world.say("Thanks again")
    reports = [json.loads(r) for r in world.redis.lists.get("joy:wellbeing_reports", [])]
    assert [(r["send_id"], r["status"]) for r in reports] == [("s-last", "replied")]
    assert world.rh.actions().count("inbound") == 1


def test_wellbeing_off_changes_nothing(world):
    world.settings.joy_wellbeing = False
    world.patient.exercise_reminders = "on"
    reply = world.say("tips")
    assert "not medical advice" not in reply.reply_text
    reply = world.say("STOP")
    assert "stopped your exercise reminders" in reply.reply_text
    assert world.rh.calls == [] and world.redis.keys == {}


def test_a_new_number_asking_for_tips_becomes_a_patient(db_session, monkeypatch):
    settings = Settings(joy_wellbeing=True)
    monkeypatch.setattr("app.config.get_settings", lambda: settings)
    from app.identity.unknown_sender import resolve_unknown_sender

    decision = resolve_unknown_sender(db_session, "+2348000009299", "Hi Joy, send me daily health tips", FakeLLM())
    assert decision.identity is not None and decision.identity.persona == Persona.PATIENT
    settings.joy_wellbeing = False
    other = resolve_unknown_sender(db_session, "+2348000009298", "tips", FakeLLM(reply="Who is this for?", extraction={"intent": "unclear"}))
    assert other.identity is None


def test_metas_stop_promotions_is_an_opt_out(world):
    from app.conversation.wellbeing import apply_meta_opt_out

    assert apply_meta_opt_out(world.session, PHONE) is True
    assert world.patient.wellbeing_opted_out_at is not None and "stop" in world.rh.actions()
    assert apply_meta_opt_out(world.session, PHONE) is False  # once


def test_wellbeing_changed_event_forgets_the_cached_summary(world):
    from app.api.internal.rh_events import _wellbeing_changed

    world.say("tips")
    conversation = world.conversation()
    conversation.booking_context = {**(conversation.booking_context or {}), "care_summary": {"fetched_at": 1, "data": {}}}
    _wellbeing_changed(world.session, {"patient_id": RH_ID, "status": "opted_out"})
    context = world.conversation().booking_context or {}
    assert "care_summary" not in context and "wellbeing" not in context
    assert world.patient.wellbeing_opted_out_at is not None
    _wellbeing_changed(world.session, {"patient_id": RH_ID, "status": "active"})
    assert world.patient.wellbeing_opted_out_at is None


def test_a_new_opt_in_clears_an_old_stop(world):
    world.patient.wellbeing_opted_out_at = datetime.now(timezone.utc)
    world.say("tips")
    world.say("yes")
    assert world.patient.wellbeing_opted_out_at is None


def test_a_location_pin_answers_the_city_question(world, monkeypatch):
    def fake_place(session, patient, ctx, lat, lng):
        patient.lat, patient.lng = lat, lng
        return "Lagos", "Yaba"

    monkeypatch.setattr("app.booking.booking_flow.place_from_pin", fake_place)
    world.say("tips")
    world.say("yes")
    for answer in ("skip", "skip", "skip"):
        world.say(answer)
    assert (world.conversation().booking_context or {}).get("wellbeing", {}).get("step") == "location"
    reply = world.say("", location=(6.5, 3.38))
    assert ("profile", {"lat": 6.5, "lng": 3.38, "city": "Lagos"}) in world.rh.calls
    assert world.patient.city == "Lagos" and world.patient.area == "Yaba"
    assert "What work do you do?" in reply.reply_text
