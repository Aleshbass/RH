"""Joy's own hello to a clinic's new patient (app/conversation/invites.py, RH convex/joyAutoInvite.ts).

The first tests need no database: reading YES / NO and the hello text. The rest use the test
database with RH faked: keeping the invite, YES connecting with the stored code, NO telling RH,
asking once when the reply is unclear, and never swallowing a message about symptoms.
"""

from datetime import datetime, timedelta, timezone

import pytest

from app.conversation import invites
from app.conversation.invites import BTN_NO, BTN_YES, answer_of, invite_text


@pytest.mark.parametrize("text", [
    "Yes", "yes!", "YES please", "Yeah", "ok", "Okay", "y", "That's me", "it's me", "na me", "Yes na me",
    "Start", "connect", "no wahala", "I am Amaka", "yes I'm Amaka", BTN_YES, "Bẹẹni",
])
def test_yes_answers(text):
    assert answer_of(text, "Amaka") == "yes"


@pytest.mark.parametrize("text", [
    "No", "no.", "Nope", "not me", "Wrong number", "you have the wrong number", "This isn't me",
    "STOP", "I don't know who this is", "rara", BTN_NO, "That's not my number",
])
def test_no_answers(text):
    assert answer_of(text, "Amaka") == "no"


@pytest.mark.parametrize("text", [
    "Hi", "Who is this?", "Good morning", "",
    "ok so my knee has been hurting since the weekend and I can't climb stairs",
    "I am in pain",
])
def test_anything_else_is_not_an_answer(text):
    assert answer_of(text, "Amaka") is None


def test_the_hello_names_the_clinic_and_says_how_to_answer():
    text = invite_text("Amaka", "Lighthouse Physio")
    assert text.startswith("Hi Amaka 👋 I'm Joy")
    assert "Lighthouse Physio has added you as their patient" in text
    assert "Reply *YES* to start" in text
    assert "If you're not Amaka, reply *NO*" in text


def test_the_hello_without_a_first_name():
    text = invite_text(None, "Lighthouse Physio")
    assert text.startswith("Hi 👋 I'm Joy")
    assert "If you're not their patient, reply *NO*" in text


# ── With the test database ─────────────────────────────────────────────────────

PHONE = "+2348000009101"


def _event(**overrides):
    data = {
        "patient_id": "rh_patient_123",
        "phone": PHONE,
        "code": "K7P3XQ2M",
        "first_name": "Amaka",
        "sender_name": "Lighthouse Physio",
        "expires_at": int((datetime.now(timezone.utc) + timedelta(days=30)).timestamp() * 1000),
    }
    data.update(overrides)
    return data


@pytest.fixture
def sent(monkeypatch):
    messages: list[tuple[str, str]] = []
    import app.queue.tasks as tasks

    monkeypatch.setattr(tasks, "enqueue_booking_confirmed", lambda phone, booking_id, text, **k: messages.append((phone, text)))
    return messages


def _patient(db_session, phone=PHONE):
    from app.models.patient import Patient

    patient = Patient(phone_e164=phone)
    db_session.add(patient)
    db_session.flush()
    return patient


def test_an_invite_is_kept_and_the_hello_sent(db_session, sent):
    assert invites.receive_invite(db_session, _event()) is True
    invite = invites.pending_invite(db_session, PHONE)
    assert invite is not None and invite.code == "K7P3XQ2M" and invite.status == "sent"
    assert sent and sent[0][0] == PHONE and "Lighthouse Physio has added you" in sent[0][1]


def test_a_newer_invite_replaces_the_older_one(db_session, sent):
    invites.receive_invite(db_session, _event(code="AAAA1111"))
    invites.receive_invite(db_session, _event(code="BBBB2222"))
    assert invites.pending_invite(db_session, PHONE).code == "BBBB2222"


def test_bad_or_expired_invites_are_ignored(db_session, sent):
    assert invites.receive_invite(db_session, _event(phone="08031234567")) is False
    assert invites.receive_invite(db_session, _event(code="x")) is False
    assert invites.receive_invite(db_session, _event(expires_at=1000)) is False
    assert sent == []


def test_yes_connects_with_the_stored_code(db_session, sent, monkeypatch):
    invites.receive_invite(db_session, _event())
    patient = _patient(db_session)
    used: list[str] = []

    def fake_connect(session, p, conversation, code, *, failures=None):
        used.append(code)
        return True, "You're connected, Amaka ✅", None

    monkeypatch.setattr(invites, "connect_with_code", fake_connect)
    text, _ = invites.invite_turn(db_session, patient, None, "Yes")
    assert used == ["K7P3XQ2M"]
    assert text.startswith("You're connected")
    assert invites.pending_invite(db_session, PHONE) is None


def test_no_tells_rh_and_closes_the_invite(db_session, sent, monkeypatch):
    invites.receive_invite(db_session, _event())
    patient = _patient(db_session)
    calls: list[dict] = []

    class FakeRH:
        def decline_invite(self, *, code, actor):
            calls.append({"code": code, "phone": actor.sender_phone})
            return {"declined": True}

    monkeypatch.setattr(invites, "configured_rh_client", lambda: FakeRH())
    text, buttons = invites.invite_turn(db_session, patient, None, "wrong number")
    assert calls == [{"code": "K7P3XQ2M", "phone": PHONE}]
    assert "I've let Lighthouse Physio know" in text and buttons is None
    assert invites.pending_invite(db_session, PHONE) is None


def test_an_unclear_reply_is_asked_once(db_session, sent):
    invites.receive_invite(db_session, _event())
    patient = _patient(db_session)
    text, buttons = invites.invite_turn(db_session, patient, None, "Who is this?")
    assert "Is that you, Amaka?" in text
    assert [b["reply"]["id"] for b in buttons["action"]["buttons"]] == [BTN_YES, BTN_NO]
    # Asked already: the next unclear message carries on as usual, and YES still works later
    assert invites.invite_turn(db_session, patient, None, "Hello?") is None
    assert invites.pending_invite(db_session, PHONE).status == "asked"


def test_a_message_about_symptoms_is_never_swallowed(db_session, sent):
    invites.receive_invite(db_session, _event())
    patient = _patient(db_session)
    assert invites.invite_turn(db_session, patient, None, "severe chest pain") is None
    assert invites.pending_invite(db_session, PHONE).status == "sent"


def test_rh_turning_the_code_down_closes_the_invite(db_session, sent, monkeypatch):
    invites.receive_invite(db_session, _event())
    patient = _patient(db_session)
    monkeypatch.setattr(invites, "connect_with_code", lambda *a, **k: (False, "This invitation isn't active any more.", None))
    text, _ = invites.invite_turn(db_session, patient, None, "yes")
    assert "isn't active" in text
    assert invites.pending_invite(db_session, PHONE) is None


def test_no_invite_means_no_interference(db_session):
    patient = _patient(db_session, "+2348000009102")
    assert invites.invite_turn(db_session, patient, None, "yes") is None


def test_a_new_number_replying_yes_is_connected_through_the_turn_handler(db_session, sent, monkeypatch):
    """End to end in Joy: an unknown number with an open invite says "Yes" and is connected."""
    from app.conversation import turn_handler
    from tests.fakes import FakeLLM

    invites.receive_invite(db_session, _event(phone="+2348000009103"))
    used: list[str] = []

    def fake_connect(session, p, conversation, code, *, failures=None):
        used.append(code)
        return True, "You're connected, Amaka ✅", None

    monkeypatch.setattr(invites, "connect_with_code", fake_connect)
    result = turn_handler.handle_turn(db_session, "+2348000009103", "Yes", FakeLLM(reply="Hello"))
    assert used == ["K7P3XQ2M"]
    assert result.reply_text.startswith("You're connected")
