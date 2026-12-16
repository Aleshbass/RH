"""Validated, backend-owned transitions for the patient journey."""

from app.models.types import ConversationStage, PatientPhase


_ALLOWED: dict[ConversationStage, set[ConversationStage]] = {
    ConversationStage.STORY_CAPTURE: {
        ConversationStage.STORY_CAPTURE, ConversationStage.SAFETY_INTRODUCTION,
        # V1 confirms the extracted story before presenting the one grouped
        # safety screen, while still evaluating deterministic safety every turn.
        ConversationStage.SAFETY_SCREEN, ConversationStage.TRIAGE_SUMMARY,
        ConversationStage.MEDICAL_ESCALATION, ConversationStage.EMERGENCY_ESCALATION,
    },
    ConversationStage.SAFETY_INTRODUCTION: {ConversationStage.SAFETY_SCREEN, ConversationStage.EMERGENCY_ESCALATION},
    # A clear safety screen ("No to all") presents the booking policy in the same turn, so the
    # policy, booking and payment stages follow it directly (V1 has no separate summary turn
    # after the screen). Refusing these crashed every turn after the safety questions (Nov 2026).
    ConversationStage.SAFETY_SCREEN: {
        ConversationStage.SAFETY_SCREEN, ConversationStage.TRIAGE_SUMMARY,
        ConversationStage.SPECIALIST_REVIEW, ConversationStage.MEDICAL_ESCALATION,
        ConversationStage.EMERGENCY_ESCALATION,
        ConversationStage.POLICY_REVIEW, ConversationStage.POLICY_ACCEPTANCE,
        ConversationStage.SPECIALIST_MATCHING, ConversationStage.SLOT_SELECTION,
        ConversationStage.AWAITING_PAYMENT,
    },
    ConversationStage.TRIAGE_SUMMARY: {
        ConversationStage.TRIAGE_SUMMARY,
        ConversationStage.SAFETY_SCREEN,
        ConversationStage.POLICY_REVIEW,
        ConversationStage.POLICY_ACCEPTANCE,
        ConversationStage.SPECIALIST_MATCHING,
        ConversationStage.AWAITING_PAYMENT,
    },
    # Policy acceptance is verified deterministically in the same turn that
    # may fetch matching options.  Permit that atomic transition instead of
    # crashing the WhatsApp worker after a valid “I accept”.
    ConversationStage.POLICY_REVIEW: {
        ConversationStage.POLICY_REVIEW,
        ConversationStage.POLICY_ACCEPTANCE,
        ConversationStage.SPECIALIST_MATCHING,
        # Quick/full virtual consultations create the fixed-price booking in
        # the same verified policy-acceptance turn, then immediately collect
        # the receipt email. This is a valid atomic transition, not a bypass.
        ConversationStage.AWAITING_PAYMENT,
    },
    ConversationStage.POLICY_ACCEPTANCE: {
        ConversationStage.POLICY_ACCEPTANCE,
        ConversationStage.SPECIALIST_MATCHING,
        ConversationStage.AWAITING_PAYMENT,
    },
    # Nobody free when the patient chose ("When are you free?"): the care team takes over, which
    # parks the conversation at the summary. A hand-over to a person, not a clinical shortcut.
    ConversationStage.SPECIALIST_MATCHING: {
        ConversationStage.SPECIALIST_MATCHING, ConversationStage.SLOT_SELECTION, ConversationStage.TRIAGE_SUMMARY,
    },
    # A rejected RH hold can safely return to provider selection; this is a
    # recovery transition, not a booking confirmation or clinical shortcut.
    ConversationStage.SLOT_SELECTION: {
        ConversationStage.SLOT_SELECTION,
        ConversationStage.SPECIALIST_MATCHING,
        ConversationStage.AWAITING_PAYMENT,
        # "Cancel booking" then nobody free on the new day: the care team takes over
        ConversationStage.TRIAGE_SUMMARY,
    },
    # A patient whose answers turn AMBER while a payment link is open is moved to the
    # specialist review (and its policy) instead of crashing the turn.
    ConversationStage.AWAITING_PAYMENT: {
        ConversationStage.AWAITING_PAYMENT,
        ConversationStage.BOOKING_CONFIRMED,
        ConversationStage.SPECIALIST_REVIEW,
        ConversationStage.POLICY_REVIEW,
    },
    ConversationStage.BOOKING_CONFIRMED: {ConversationStage.BOOKING_CONFIRMED},
    # A patient who chooses the specialist-review route must review the
    # booking policy before we collect a receipt email or initialise payment.
    ConversationStage.SPECIALIST_REVIEW: {
        ConversationStage.POLICY_REVIEW,
        ConversationStage.AWAITING_SPECIALIST_REVIEW,
    },
    ConversationStage.AWAITING_SPECIALIST_REVIEW: {ConversationStage.REVIEW_OUTCOME_PENDING},
    ConversationStage.REVIEW_OUTCOME_PENDING: {ConversationStage.REVIEW_OUTCOME_PENDING},
    ConversationStage.MEDICAL_ESCALATION: {ConversationStage.MEDICAL_ESCALATION},
    ConversationStage.EMERGENCY_ESCALATION: {ConversationStage.EMERGENCY_ESCALATION},
}


# Safety escalation must be reachable from every stage: a red flag reported
# mid-booking or mid-payment cannot be refused by the conversation machine.
# RED (emergency) also supersedes an earlier ORANGE (medical) escalation.
for _stage, _targets in _ALLOWED.items():
    if _stage is not ConversationStage.EMERGENCY_ESCALATION:
        _targets.add(ConversationStage.EMERGENCY_ESCALATION)
    if _stage not in {ConversationStage.EMERGENCY_ESCALATION, ConversationStage.MEDICAL_ESCALATION}:
        _targets.add(ConversationStage.MEDICAL_ESCALATION)


def assert_transition(current: ConversationStage, target: ConversationStage) -> ConversationStage:
    if target not in _ALLOWED[current]:
        raise ValueError(f"unauthorised conversation stage transition: {current} -> {target}")
    return target


def stage_for_legacy_phase(phase: PatientPhase) -> ConversationStage:
    return {
        PatientPhase.FIRST_CONTACT: ConversationStage.STORY_CAPTURE,
        PatientPhase.MID_TRIAGE: ConversationStage.SAFETY_SCREEN,
        PatientPhase.POST_TRIAGE: ConversationStage.TRIAGE_SUMMARY,
    }[phase]


# ── A new episode after a finished booking (Joy Wellbeing, Phase 5) ─────────────────────────
# BOOKING_CONFIRMED and the escalation stages are terminal above, so someone who booked before only
# ever got the booked-patient reply. When that booking is over (the visit has passed, or it was
# cancelled) and they start a new concern from Joy Wellbeing (a symptom, or "Book a physio"), the
# conversation is reset to a fresh STORY_CAPTURE with an audit row. Never during an active or
# upcoming booking, a safety escalation, a specialist review or a human takeover.
_REVIEW_STAGES = {
    ConversationStage.SPECIALIST_REVIEW.value, ConversationStage.AWAITING_SPECIALIST_REVIEW.value,
    ConversationStage.REVIEW_OUTCOME_PENDING.value,
}
_ESCALATED_STAGES = {ConversationStage.MEDICAL_ESCALATION.value, ConversationStage.EMERGENCY_ESCALATION.value}
# Kept across episodes: who looks after them, their wellbeing chat, "someone new" for a day
_EPISODE_KEEP = ("care_summary", "wellbeing", "companion_new_care_until", "previous_episodes")
_STALE_AFTER_HOURS = 24


def _as_utc(value):
    from datetime import timezone

    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _booking_end(session, patient, booking_id: str, context: dict):
    """When the booked visit ends, from its reminders (rescheduling updates them) or the chosen slot."""
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import select

    from app.models.appointment_reminder import AppointmentReminder

    rows = session.scalars(select(AppointmentReminder).where(
        AppointmentReminder.patient_id == patient.id, AppointmentReminder.rh_booking_id == booking_id,
    )).all()
    ends = [_as_utc(r.session_start) + timedelta(minutes=int(r.duration_minutes or 60)) for r in rows if r.session_start]
    if ends:
        return max(ends)
    slot = context.get("selected_slot") or {}
    end = slot.get("end") or (slot["start"] + 3_600_000 if isinstance(slot.get("start"), (int, float)) else None)
    if isinstance(end, (int, float)):
        return datetime.fromtimestamp(end / 1000, timezone.utc)
    return None


def _last_message_at(session, conversation):
    from sqlalchemy import func, select

    from app.models.conversation import Message

    return _as_utc(session.scalar(select(func.max(Message.created_at)).where(Message.conversation_id == conversation.id)))


def is_fresh_for_intake(session, conversation, patient) -> bool:
    """Nothing started yet: the next story starts the intake without any reset."""
    from app.conversation.orchestrator import has_narrative
    from app.conversation.state_manager import _current_triage
    from app.models.types import ExtractedTriage

    context = conversation.booking_context or {}
    if "self_referral" in context or context.get("triage_flow_state") or conversation.booking_substate:
        return False
    if (conversation.stage or ConversationStage.STORY_CAPTURE.value) != ConversationStage.STORY_CAPTURE.value:
        return False
    triage = _current_triage(session, patient.id)
    return triage is None or not has_narrative(ExtractedTriage.model_validate(triage.extracted or {}))


def new_episode_refusal(session, conversation, patient, *, allow_abandoned: bool = False, now=None) -> str | None:
    """Why this conversation must not start a new episode (None: it may).

    ``allow_abandoned`` (an explicit "Book a physio"): an intake that never booked, quiet for a day,
    may also start again; a symptom message alone only ever resets a finished booking."""
    from datetime import datetime, timedelta, timezone

    from sqlalchemy import select

    from app.conversation.state_manager import _current_triage
    from app.models.appointment_reminder import AppointmentReminder

    current = now or datetime.now(timezone.utc)
    if conversation.human_takeover:
        return "human_takeover"
    stage = conversation.stage or ConversationStage.STORY_CAPTURE.value
    if stage in _ESCALATED_STAGES:
        return "escalation"
    if stage in _REVIEW_STAGES:
        return "specialist_review"
    triage = _current_triage(session, patient.id)
    if triage is not None and triage.status in ("escalated", "specialist_review"):
        return "escalation" if triage.status == "escalated" else "specialist_review"
    upcoming = session.scalar(select(AppointmentReminder.id).where(
        AppointmentReminder.patient_id == patient.id, AppointmentReminder.status == "pending",
        AppointmentReminder.session_start > current,
    ).limit(1))
    if upcoming is not None:
        return "upcoming_booking"
    context = conversation.booking_context or {}
    booking_id = str(context.get("rh_booking_id") or "")
    last = _last_message_at(session, conversation)
    stale = last is None or current - last >= timedelta(hours=_STALE_AFTER_HOURS)
    if booking_id:
        if context.get("rh_booking_status") == "cancelled":
            return None
        if context.get("rh_booking_status") == "confirmed" or context.get("rh_payment_status") == "succeeded" or stage == ConversationStage.BOOKING_CONFIRMED.value:
            end = _booking_end(session, patient, booking_id, context)
            return None if end is not None and end < current else "upcoming_booking"
        # A hold or payment that never completed
        if allow_abandoned and stale:
            return None
        return "booking_in_progress"
    if stage == ConversationStage.BOOKING_CONFIRMED.value:
        return "upcoming_booking"  # booked, but Joy can't tell when: never reset
    if allow_abandoned and stale:
        return None
    return "intake_in_progress" if allow_abandoned else "no_finished_booking"


def start_new_episode(session, conversation, patient, *, reason: str, now=None) -> None:
    """Reset to a fresh STORY_CAPTURE for a new concern (callers check ``new_episode_refusal``)."""
    from datetime import datetime, timezone

    from sqlalchemy import select

    from app.audit.logger import append
    from app.models.triage_session import TriageSession
    from app.models.types import AuditKind, ExtractedTriage

    current = now or datetime.now(timezone.utc)
    context = dict(conversation.booking_context or {})
    kept = {key: context[key] for key in _EPISODE_KEEP if key in context}
    previous = {
        "ended_at": current.isoformat(), "stage": conversation.stage, "reason": reason,
        "booking_id": context.get("rh_booking_id"), "booking_status": context.get("rh_booking_status"),
    }
    kept["previous_episodes"] = [*(context.get("previous_episodes") or [])[-4:], previous]
    conversation.booking_context = kept
    conversation.booking_substate = None
    conversation.stage = ConversationStage.STORY_CAPTURE.value
    conversation.phase = PatientPhase.FIRST_CONTACT
    conversation.summary_text = None
    for triage in session.scalars(select(TriageSession).where(
        TriageSession.patient_id == patient.id, TriageSession.status == "open",
    )).all():
        triage.status = "summarised"  # closed: the new episode gets its own
    session.add(TriageSession(patient_id=patient.id, extracted=ExtractedTriage().model_dump(mode="json"), status="open"))
    append(session, kind=AuditKind.TRIAGE, actor_phone=patient.phone_e164, person_id=patient.id, payload={
        "event": "new_episode_started", "reason": reason, "previous_stage": previous["stage"],
        "previous_booking_id": previous["booking_id"], "previous_booking_status": previous["booking_status"],
    })
    session.flush()
