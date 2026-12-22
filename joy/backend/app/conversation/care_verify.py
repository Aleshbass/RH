"""Rehabify Care "Verify with WhatsApp" (RH convex/careMember.ts, joyOperations care_verify).

A member on their HMO's Rehabify Care link taps "Verify with WhatsApp": WhatsApp opens with
"Verify me: K7P3XQ" typed for them, to this number. When it arrives, RH checks the code was made
for this sender's phone number and marks their check verified. Joy replies and does nothing else:
no intake, no Joy patient record, no follow-up. The member carries on in their browser.

Runs right after the crisis check, before any persona or intake logic, so it works for numbers Joy
has never seen.
"""

from __future__ import annotations

import re

from app.integrations.rh_client import RHActor, RHIntegrationError, configured_rh_client
from app.models.types import PatientPhase, TurnResult

# "Verify me: K7P3XQ", optionally after "Hi Joy", any case, with or without the colon
VERIFY_RE = re.compile(r"^\s*(?:hi\s+joy[\s,!.:-]*)?verify\s+me\s*[:\-]?\s*([A-Za-z0-9]{6})\s*[.!]?\s*$", re.IGNORECASE)

VERIFIED_REPLY = "Thank you, your number is confirmed. Go back to your browser to carry on with your Rehabify check."
NOT_MATCHED_REPLY = (
    "That code didn't work. It may have expired, or the check was started for a different phone number. "
    'Go back to your browser and tap "Verify with WhatsApp" again, or use the text-message code instead.'
)
UNAVAILABLE_REPLY = "I couldn't confirm that just now. Please wait a minute and send the same message again."

# STOP to Rehabify Care check-in messages (RH convex/careFollowUps.ts stopCareMessages): a bare STOP
# from a number with an active Care plan. Anything else (or a number with no plan) carries on as
# usual, so Joy Wellbeing's own STOP still works.
_BARE_STOP_RE = re.compile(r"^\s*(?:stop|unsubscribe|stop messages|stop all|stop it)\s*[.!]?\s*$", re.IGNORECASE)
STOPPED_REPLY = (
    "Done. I won't send you any more Rehabify Care check-ins. Your exercise plan is still at your link, "
    "and you can open it any time. If anything gets worse, open it and tap \"Talk to a clinician\"."
)


def care_verify_code(text: str | None) -> str | None:
    """The code in a "Verify me: CODE" message, upper-cased, or None."""
    match = VERIFY_RE.match(text or "")
    return match.group(1).upper() if match else None


def is_bare_stop(text: str | None) -> bool:
    return bool(_BARE_STOP_RE.match(text or ""))


def care_stop_turn(phone: str, user_text: str) -> TurnResult | None:
    """Joy's reply to STOP from a member with an active Care plan, or None (carry on as usual)."""
    if not is_bare_stop(user_text):
        return None
    try:
        result = configured_rh_client().care_stop(actor=RHActor(persona="patient", sender_phone=phone))
    except RHIntegrationError:
        return None
    if not result.get("stopped"):
        return None
    return TurnResult(reply_text=STOPPED_REPLY, language="en", phase=PatientPhase.FIRST_CONTACT)


def care_chat_turn(phone: str, user_text: str) -> TurnResult | None:
    """A message from a Rehabify Care member with an active plan (RH convex/careJoyChat.ts): RH
    answers from fixed rules (approved plan questions, or "I'll ask a physiotherapist" and a case),
    never Joy's own model. None when the number has no active plan, so Joy carries on as usual."""
    if not (user_text or "").strip():
        return None
    try:
        result = configured_rh_client().care_member_message(text=user_text[:2000], actor=RHActor(persona="patient", sender_phone=phone))
    except RHIntegrationError:
        return None
    if not result.get("handled") or not result.get("reply"):
        return None
    return TurnResult(reply_text=str(result["reply"]), language="en", phase=PatientPhase.FIRST_CONTACT)


def care_verify_turn(phone: str, user_text: str) -> TurnResult | None:
    """Joy's reply to a verification message, or None when the message isn't one."""
    code = care_verify_code(user_text)
    if code is None:
        return None
    try:
        result = configured_rh_client().care_verify(code=code, actor=RHActor(persona="patient", sender_phone=phone))
    except RHIntegrationError:
        return TurnResult(reply_text=UNAVAILABLE_REPLY, language="en", phase=PatientPhase.FIRST_CONTACT)
    reply = VERIFIED_REPLY if result.get("verified") else NOT_MATCHED_REPLY
    return TurnResult(reply_text=reply, language="en", phase=PatientPhase.FIRST_CONTACT)
