"""Rehabify Care "Verify with WhatsApp" (app/conversation/care_verify.py, RH convex/careMember.ts).

No database: reading the code from the message, and Joy's reply with RH faked. Joy never starts
an intake or records anything for these messages.
"""

import pytest

from app.conversation import care_verify
from app.conversation.care_verify import (
    NOT_MATCHED_REPLY,
    UNAVAILABLE_REPLY,
    VERIFIED_REPLY,
    care_verify_code,
    care_verify_turn,
)
from app.integrations.rh_client import RHIntegrationError


@pytest.mark.parametrize(
    "text, code",
    [
        ("Verify me: K7P3XQ", "K7P3XQ"),
        ("verify me k7p3xq", "K7P3XQ"),
        ("Hi Joy, verify me: A1B2C3", "A1B2C3"),
        ("  VERIFY ME - Q9W8E7. ", "Q9W8E7"),
    ],
)
def test_reads_the_code(text, code):
    assert care_verify_code(text) == code


@pytest.mark.parametrize(
    "text",
    ["Hi Joy", "verify me", "Verify me: K7P3X", "Verify me: K7P3XQZ", "please verify me: K7P3XQ now", "My back hurts. Verify me: K7P3XQ", None],
)
def test_ignores_other_messages(text):
    assert care_verify_code(text) is None


class FakeRH:
    def __init__(self, result=None, error=False):
        self.result = result or {}
        self.error = error
        self.calls = []

    def care_verify(self, *, code, actor):
        self.calls.append((code, actor.persona, actor.sender_phone))
        if self.error:
            raise RHIntegrationError("unavailable", "RH is down")
        return self.result


def test_confirmed_number_gets_the_go_back_message(monkeypatch):
    fake = FakeRH({"verified": True, "next": "session"})
    monkeypatch.setattr(care_verify, "configured_rh_client", lambda: fake)
    result = care_verify_turn("+2348031234567", "Verify me: K7P3XQ")
    assert result is not None and result.reply_text == VERIFIED_REPLY
    assert fake.calls == [("K7P3XQ", "patient", "+2348031234567")]


def test_wrong_number_or_expired_code(monkeypatch):
    monkeypatch.setattr(care_verify, "configured_rh_client", lambda: FakeRH({"verified": False, "reason": "wrong_number"}))
    assert care_verify_turn("+2348031234567", "Verify me: K7P3XQ").reply_text == NOT_MATCHED_REPLY


def test_rh_unavailable(monkeypatch):
    monkeypatch.setattr(care_verify, "configured_rh_client", lambda: FakeRH(error=True))
    assert care_verify_turn("+2348031234567", "Verify me: K7P3XQ").reply_text == UNAVAILABLE_REPLY


def test_other_messages_pass_through_without_calling_rh(monkeypatch):
    fake = FakeRH({"verified": True})
    monkeypatch.setattr(care_verify, "configured_rh_client", lambda: fake)
    assert care_verify_turn("+2348031234567", "I have back pain") is None
    assert fake.calls == []
