"""Joy Wellbeing: everyday health tips on WhatsApp for direct Rehabify users (owner, 11 Dec 2026).

Only for prospects and Rehabify Care patients: RH decides who is eligible and returns it as
``available`` (op ``wellbeing_status``). Clinic and independent physios' patients never see any of
this; their chat is exactly as before. RH also decides what is sent and when
(app/queue/wellbeing_delivery.py delivers it). This module is the conversation:

* opt-in (consent), then a few questions one at a time, every one skippable, saved as they go
  (op ``wellbeing_update`` profile): topics, how often, what time, city or location pin, work,
  sitting / standing, indoors / outdoors, activity level, main goal. Anything Joy or Rehabify
  already knows is never asked again.
* SETTINGS: topics, how often, time, location, pause 1 week / 1 month, resume, stop.
* STOP (``opt_out_command``, before everything but crisis replies and check-ins): a bare STOP stops
  whichever proactive stream the person got last (tips or exercise reminders), or asks which.
  Booking and visit messages never stop.
* Taps on RH's own buttons ("wb:<action>:<send id>"): "Show me" on a template sends the full tip,
  "Pause" offers a break, others are answered from the send's ``replies`` and reported to RH.

Its state lives only under ``booking_context["wellbeing"]`` and expires. It never writes the stage,
the triage extraction or any self-referral key, so a new person's first story still starts the
usual intake. A message about pain or symptoms is never taken as an answer here: it goes on to the
safety checks and the usual intake.

Every button id Joy sends here starts "wb:" so it can never be mistaken for "done", "check in",
"menu" or "STOP": Joy's own are "wb:ob:*" (questions), "wb:cfg:*" (settings), "wb:optout:*".
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit.logger import append
from app.conversation.interactive import list_menu, location_request, reply_buttons
from app.models.conversation import Conversation
from app.models.patient import Patient
from app.models.rh_identity_mapping import RHIdentityMapping
from app.models.types import AuditKind
from app.queue.wellbeing_delivery import (
    USER_MARKER_SECONDS,
    enabled,
    inbound_key,
    last_send_key,
    now_ms,
    pending_item,
    push_report,
    replies_for,
    report_tap,
    user_marker_key,
)

logger = logging.getLogger(__name__)

WB_KEY = "wellbeing"
_STATE_SECONDS = 2 * 3600
_STATUS_SECONDS = 10 * 60
_INBOUND_EVERY_SECONDS = 6 * 3600

UNREACHABLE = "I can't reach Rehabify right now. Please try again in a few minutes."
NOT_AVAILABLE = "Health tips aren't available for you right now."
STOP_REPLY = (
    "Okay, I've stopped your health tips. You'll still get messages about your bookings and visits. "
    "Reply *TIPS* any time if you'd like them back."
)

# ── what people type ────────────────────────────────────────────────────────────────────────
ENTRY_RE = re.compile(
    r"^\s*(?:(?:hi|hello|hey)\s*,?\s*)?(?:joy\s*[,!.]?\s*)?(?:please\s+)?"
    r"(?:(?:can\s+you\s+|could\s+you\s+)?send\s+me\s+(?:daily\s+|some\s+)?(?:health\s+)?tips"
    r"|(?:daily\s+|health\s+|daily\s+health\s+|wellness\s+|wellbeing\s+)?tips"
    r"|well[\s-]?being|wellness|(?:i\s+want\s+|i'?d\s+like\s+)(?:daily\s+)?(?:health\s+)?tips)"
    r"(?:\s+please)?\s*[.!]*\s*$",
    re.IGNORECASE,
)
SETTINGS_RE = re.compile(
    r"^\s*(?:my\s+)?(?:(?:tips?|wellbeing|well-being|wellness)\s+settings|settings|my\s+tips)\s*[.!]*\s*$",
    re.IGNORECASE,
)
PAUSE_TIPS_RE = re.compile(r"^\s*(?:pause|hold)\s+(?:my\s+|the\s+)?(?:health\s+)?tips\s*[.!]*\s*$", re.IGNORECASE)
RESUME_TIPS_RE = re.compile(r"^\s*(?:resume|restart|unpause|start)\s+(?:my\s+|the\s+)?(?:health\s+)?tips(?:\s+again)?\s*[.!]*\s*$", re.IGNORECASE)
STOP_TIPS_RE = re.compile(
    r"^\s*(?:stop|unsubscribe|cancel|end|no\s+more)\s+(?:(?:my|the|all|these|your)\s+)?"
    r"(?:(?:health|daily|wellbeing|wellness)\s+)?(?:tips|wellbeing|well-being|wellness|messages\s+about\s+tips)\s*[.!]*\s*$",
    re.IGNORECASE,
)
# "programmes" (plural) or "movement programmes": never the singular "programme" / "my programme",
# which is the physio's exercise plan (app/exercises/programme.py)
PROGRAMMES_RE = re.compile(
    r"^\s*(?:show\s+me\s+|see\s+)?(?:the\s+)?(?:(?:movement|wellbeing|wellness|health|exercise)\s+(?:programmes|programs|challenges?)"
    r"|programmes|programs|challenges)(?:\s+please)?\s*[.!]*\s*$",
    re.IGNORECASE,
)
_QUALIFIED_PROGRAMMES_RE = re.compile(r"\b(?:movement|wellbeing|wellness|health|exercise)\s+(?:programmes|programs|challenges?)\b", re.IGNORECASE)
IN_TREATMENT = (
    "While you're in treatment with your physio, programmes wait until you finish, so nothing clashes "
    "with your plan."
)
_BARE_STOP = {"stop", "unsubscribe", "stop all", "stop messages", "stop it", "stop all messages"}
_SKIP_RE = re.compile(r"^\s*(?:skip|skip it|skip this|pass|next|no thanks|rather not|prefer not to say|none)\s*[.!]*\s*$", re.IGNORECASE)
_YES_RE = re.compile(r"^\s*(?:yes|yeah|yep|yes please|ok(?:ay)?|sure|please do|go ahead|i agree|y)\s*[.!]*\s*$", re.IGNORECASE)
_NO_RE = re.compile(r"^\s*(?:no|nope|no thanks|no thank you|not now|maybe later|n)\s*[.!]*\s*$", re.IGNORECASE)
_DONE_RE = re.compile(r"^\s*(?:done|that'?s all|that is all|finish(?:ed)?|nothing else|no more)\s*[.!]*\s*$", re.IGNORECASE)
_TIME_RE = re.compile(r"^\s*(?:at\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*$", re.IGNORECASE)

# ── the questions ───────────────────────────────────────────────────────────────────────────
SUPPORT = (
    ("weather", "Weather alerts", "Rain, dust and air quality"),
    ("heat", "Heat alerts", "Hot days and keeping cool"),
    ("movement", "Movement", "Short moves and stretches"),
    ("hydration", "Hydration", "Drinking enough water"),
    ("sleep", "Sleep", "Resting better"),
    ("checkins", "Check-ins", "How you're getting on"),
    ("programmes", "Programmes", "Short guided programmes"),
)
FREQUENCY = (("daily", "Every day"), ("3_week", "3 times a week"), ("weekly", "Once a week"))
TIMES = (("07:00", "Morning 7am"), ("12:00", "Midday 12pm"), ("18:00", "Evening 6pm"))
DAY_PATTERN = (("sitting", "Mostly sitting"), ("standing", "Mostly standing"), ("walking", "Walking about"),
               ("manual", "Manual work"), ("mixed", "A mix"))
WORK_SETTING = (("indoors", "Indoors"), ("outdoors", "Outdoors"), ("commuting", "On the road"), ("mixed", "A mix"))
ACTIVITY = (("low", "Not very active"), ("some", "A little active"), ("active", "Active"), ("very_active", "Very active"))
GOALS = (("more_active", "Move more"), ("less_stiffness", "Less stiffness"), ("better_sleep", "Sleep better"),
         ("less_stress", "Less stress"), ("stronger", "Get stronger"), ("weight", "Manage my weight"),
         ("posture", "Better posture"), ("stay_well", "Stay well"))

QUESTIONS = ("support", "frequency", "time", "location", "occupation", "day_pattern", "work_setting", "activity_level", "goals")
# The profile field each question fills (op wellbeing_update action "profile")
_FIELD = {"support": "support_types", "frequency": "frequency", "time": "send_time", "occupation": "occupation",
          "day_pattern": "day_pattern", "work_setting": "work_setting", "activity_level": "activity_level", "goals": "goals"}
_OPTIONS = {"frequency": FREQUENCY, "time": TIMES, "day_pattern": DAY_PATTERN, "work_setting": WORK_SETTING,
            "activity_level": ACTIVITY, "goals": GOALS}
_ID_PART = {"support": "sup", "frequency": "freq", "time": "time", "day_pattern": "day", "work_setting": "set",
            "activity_level": "act", "goals": "goal"}
_PART_Q = {part: q for q, part in _ID_PART.items()}

_TYPED = {
    "support": (
        ("weather", r"weather|rain|dust|harmattan|air"), ("heat", r"heat|hot|sun"),
        ("movement", r"move|movement|exercis\w*|stretch\w*|walk\w*|active"), ("hydration", r"hydrat\w*|water|drink\w*"),
        ("sleep", r"sleep\w*|rest"), ("checkins", r"check[\s-]?ins?|checkins?"), ("programmes", r"programs?|programmes?|challenges?"),
    ),
    "frequency": (("daily", r"daily|every\s*day|each\s+day|1\s*a\s*day|once\s+a\s+day"),
                  ("3_week", r"3|three|3\s*times(\s+a\s+week)?|three\s+times(\s+a\s+week)?|few\s+times"),
                  ("weekly", r"weekly|once\s+a\s+week|every\s+week|1\s*a\s*week")),
    "time": (("07:00", r"morning|early"), ("12:00", r"mid-?day|noon|afternoon|lunch(time)?"), ("18:00", r"evening|night|after\s+work")),
    "day_pattern": (("sitting", r"sit\w*|desk|office|seated"), ("standing", r"stand\w*"), ("walking", r"walk\w*|moving\s+about"),
                    ("manual", r"manual|physical|labou?r|lifting|building"), ("mixed", r"mix\w*|both|all|a\s+bit\s+of\s+everything")),
    "work_setting": (("indoors", r"in-?doors?|inside|office"), ("outdoors", r"out-?doors?|outside|open\s+air"),
                     ("commuting", r"commut\w*|driv\w*|road|travel\w*|on\s+the\s+move"), ("mixed", r"mix\w*|both")),
    "activity_level": (("low", r"low|not\s+(very\s+)?active|inactive|not\s+much|rarely"), ("very_active", r"very\s+active|very\s+fit|a\s+lot"),
                       ("some", r"some|a\s+little|a\s+bit|sometimes|moderate"), ("active", r"active|fit|often")),
    "goals": (("more_active", r"move\s+more|more\s+active|be\s+active"), ("less_stiffness", r"stiff\w*"),
              ("better_sleep", r"sleep"), ("less_stress", r"stress|relax\w*|calm"), ("stronger", r"strong\w*|strength"),
              ("weight", r"weight|lose|slim"), ("posture", r"posture"), ("stay_well", r"stay\s+well|healthy|wellness|general")),
}


@dataclass
class WellbeingReply:
    text: str
    interactive: dict | None = None
    # RH's own content: sent exactly as written, never machine-translated
    verbatim: bool = False
    # Sent before the text (a tip's picture, video or audio)
    before: list[dict] = field(default_factory=list)
    # Their own words about a new concern: turn_handler starts the self-referral with them as the
    # story (sr.start_seeded), after a new-episode reset if an earlier booking is over
    seed_story: str | None = None


# ── RH ──────────────────────────────────────────────────────────────────────────────────────
def _actor(patient: Patient, rh_id: str):
    from app.integrations.rh_client import RHActor

    return RHActor(persona="patient", sender_phone=patient.phone_e164, rh_user_id=rh_id)


def _mapped_rh_id(session: Session, patient: Patient) -> str | None:
    mapping = session.scalar(select(RHIdentityMapping).where(
        RHIdentityMapping.persona == "patient", RHIdentityMapping.joy_person_id == patient.id,
    ))
    return mapping.rh_record_id if mapping is not None else None


def _rh_id(session: Session, patient: Patient, *, create: bool) -> str | None:
    """Their Rehabify record. ``create``: look it up (or make a WhatsApp-only one), which happens only
    when they ask for tips themselves, never for an ordinary message."""
    rh_id = _mapped_rh_id(session, patient)
    if rh_id or not create:
        return rh_id
    from app.booking.booking_flow import _rh_patient_id

    return _rh_patient_id(session, patient)


def fetch_status(patient: Patient, rh_id: str) -> dict | None:
    from app.integrations.rh_client import configured_rh_client

    try:
        status = configured_rh_client().wellbeing_status(patient_id=rh_id, actor=_actor(patient, rh_id))
    except Exception as error:
        logger.warning("joy_wellbeing_status_failed code=%s", getattr(error, "code", type(error).__name__))
        return None
    return status if isinstance(status, dict) else None


def _update(patient: Patient, rh_id: str, action: str, **fields: Any) -> dict | None:
    from app.integrations.rh_client import configured_rh_client

    try:
        result = configured_rh_client().wellbeing_update(
            patient_id=rh_id, action=action, actor=_actor(patient, rh_id),
            fields={k: v for k, v in fields.items() if v is not None},
        )
    except Exception as error:
        logger.warning("joy_wellbeing_update_failed action=%s code=%s", action, getattr(error, "code", type(error).__name__))
        return None
    return result if isinstance(result, dict) else None


def _redis():
    from app.queue.tasks import _redis as redis_client

    return redis_client()


# ── state ───────────────────────────────────────────────────────────────────────────────────
def _state(conversation: Conversation | None) -> dict:
    if conversation is None:
        return {}
    value = (conversation.booking_context or {}).get(WB_KEY)
    if not isinstance(value, dict):
        return {}
    expires = value.get("expires")
    if not isinstance(expires, (int, float)) or expires < time.time():
        return {}
    return dict(value)


def _save(conversation: Conversation | None, state: dict | None) -> None:
    if conversation is None:
        return
    context = dict(conversation.booking_context or {})
    if state:
        context[WB_KEY] = {**state, "expires": time.time() + _STATE_SECONDS}
    else:
        context.pop(WB_KEY, None)
    conversation.booking_context = context


def clear_state(conversation: Conversation | None) -> None:
    """Forget Joy's wellbeing chat state (RH's wellbeing.changed event, a STOP, an erasure)."""
    if conversation is not None and WB_KEY in (conversation.booking_context or {}):
        _save(conversation, None)


def awaiting_location(conversation: Conversation | None) -> bool:
    """Joy just asked for their city or location pin (a shared pin then answers this question)."""
    return enabled() and _state(conversation).get("step") == "location"


def _cached_status(state: dict) -> dict | None:
    cached = state.get("status")
    if isinstance(cached, dict) and time.time() - float(state.get("status_at") or 0) < _STATUS_SECONDS:
        return cached
    return None


def _status(session: Session, patient: Patient, conversation: Conversation | None, state: dict, *, create: bool) -> tuple[str | None, dict | None]:
    rh_id = _rh_id(session, patient, create=create)
    if not rh_id:
        return None, None
    status = _cached_status(state)
    if status is None:
        status = fetch_status(patient, rh_id)
        if status is not None:
            state["status"], state["status_at"] = status, time.time()
    return rh_id, status


def _profile(status: dict | None) -> dict:
    profile = (status or {}).get("profile")
    return profile if isinstance(profile, dict) else {}


def _care_wellbeing(care_now: dict | None) -> dict | None:
    block = (care_now or {}).get("wellbeing")
    return block if isinstance(block, dict) else None


# ── helpers ─────────────────────────────────────────────────────────────────────────────────
def looks_like_symptom_text(text: str) -> bool:
    """Pain or a symptom: unknown_sender's words ("pain", "sore", "stiff"...) and the exercise
    module's word forms ("hurting", "aching", "swelling", "dizzy"...)."""
    from app.exercises.programme import _SYMPTOM_RE
    from app.identity.unknown_sender import looks_like_symptom

    return bool(looks_like_symptom(text) or _SYMPTOM_RE.search(text or ""))


def _escape(text: str) -> bool:
    """Not an answer to a wellbeing question: pain or symptoms, a fall or a worry, someone asking
    for care, or a question. Those go on to the safety checks and the usual intake."""
    from app.conversation.care_signals import care_signal
    from app.identity.unknown_sender import looks_like_patient_care_intent
    from app.safety.volunteered_red_flags import detect_volunteered_red_flags

    return bool(
        looks_like_symptom_text(text) or care_signal(text) or detect_volunteered_red_flags(text)
        or looks_like_patient_care_intent(text) or "?" in text or len(text) > 120
    )


def _match_all(question: str, text: str) -> list[str]:
    found = []
    for value, pattern in _TYPED.get(question, ()):
        if re.search(rf"(?<![a-z]){pattern}(?![a-z])", text, re.IGNORECASE) and value not in found:
            found.append(value)
    return found


def _parse_time(text: str) -> str | None:
    match = _TIME_RE.fullmatch(text)
    if not match:
        found = _match_all("time", text)
        return found[0] if found else None
    hour, minute = int(match.group(1)), int(match.group(2) or 0)
    ampm = (match.group(3) or "").replace(".", "").lower()
    if minute > 59:
        return None
    if ampm:
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if ampm == "pm" else 0)
    elif hour > 23:
        return None
    return f"{hour:02d}:{minute:02d}"


def _label(options, value) -> str | None:
    return next((title for key, title in options if key == value), None)


def _time_label(value: str | None) -> str | None:
    if not isinstance(value, str) or not re.fullmatch(r"\d{2}:\d{2}", value):
        return None
    hour, minute = int(value[:2]), int(value[3:])
    suffix = "am" if hour < 12 else "pm"
    shown = hour % 12 or 12
    return f"{shown}{f':{minute:02d}' if minute else ''}{suffix}"


def _known(question: str, profile: dict, patient: Patient) -> bool:
    if question == "location":
        return bool(profile.get("has_location") or profile.get("city") or patient.city or patient.lat is not None)
    value = profile.get(_FIELD[question])
    return bool(value) if not isinstance(value, list) else len(value) > 0


def _support_rows(state: dict, *, settings: bool = False) -> list[tuple[str, str, str | None]]:
    picked = set(state.get("picked") or [])
    rows = [(f"wb:ob:sup:{key}", title, text) for key, title, text in SUPPORT
            if key not in picked and (key != "programmes" or state.get("can_programmes", True))]
    rows.append(("wb:ob:sup:done", "That's all", None))
    if not picked and not settings:
        rows.append(("wb:ob:skip", "Skip", None))
    return rows[:10]


def _question(question: str, state: dict) -> tuple[str, dict | None]:
    if question == "support":
        picked = state.get("picked") or []
        if picked:
            names = ", ".join(next(t for k, t, _ in SUPPORT if k == p) for p in picked)
            return f"Got it: *{names}*. Pick another, or tap *That's all*.", list_menu("Choose topics", _support_rows(state), section="Tips about")
        return (
            "What would you like tips about? Pick one from the list, then another if you like, and tap "
            "*That's all* when you're done.",
            list_menu("Choose topics", _support_rows(state, settings=state.get("mode") == "settings"), section="Tips about"),
        )
    if question == "frequency":
        return "How often would you like them? (Reply SKIP to skip.)", reply_buttons(*[(f"wb:ob:freq:{k}", t) for k, t in FREQUENCY])
    if question == "time":
        return (
            "What time of day suits you best? You can also type a time, like 8am. (Reply SKIP to skip.)",
            reply_buttons(*[(f"wb:ob:time:{k.replace(':', '')}", t) for k, t in TIMES]),
        )
    if question == "location":
        return (
            "Which city or town are you in? Type it, or tap *Send location*. I use it for heat and weather "
            "alerts near you. (Reply SKIP to skip.)",
            location_request(),
        )
    if question == "occupation":
        return "What work do you do? A few words is fine, like teacher, trader or driver.", reply_buttons(("wb:ob:skip", "Skip"))
    prompts = {
        "day_pattern": "On a normal day, are you mostly…",
        "work_setting": "And are you mostly…",
        "activity_level": "How active are you in a normal week?",
        "goals": "Last one: what's your main goal?",
    }
    part = _ID_PART[question]
    rows = [(f"wb:ob:{part}:{k}", t, None) for k, t in _OPTIONS[question]] + [("wb:ob:skip", "Skip", None)]
    return prompts[question], list_menu("Choose", rows, section="Choose one")


def _consent_text() -> str:
    from app.triage.self_referral import PRIVACY_URL

    return (
        "I can send you short, free everyday health tips here — movement, hydration, sleep, and heat or "
        "weather alerts for your area — at times you choose. I'll save your answers (like your city, work "
        "and activity level) to make them fit you. These tips are general information, not medical advice "
        "or a diagnosis. You can pause or stop any time: just reply STOP. "
        f"Privacy: {PRIVACY_URL}. Would you like that?"
    )


def _consent_buttons() -> dict:
    return reply_buttons(("wb:ob:yes", "Yes please"), ("wb:ob:no", "No thanks"))


def _settings_menu(profile: dict, *, prefix: str = "", programmes: bool = False) -> WellbeingReply:
    topics = [next((t for k, t, _ in SUPPORT if k == v), v) for v in profile.get("support_types") or []]
    parts = [", ".join(topics) if topics else "all topics",
             _label(FREQUENCY, profile.get("frequency")) or "now and then"]
    when = _time_label(profile.get("send_time"))
    if when:
        parts.append(f"around {when}")
    status = profile.get("status")
    paused = ""
    if status in ("paused", "paused_care"):
        until = profile.get("paused_until")
        paused = f"\n⏸️ Paused{f' until {_date_label(until)}' if isinstance(until, (int, float)) else ''}."
    rows = [
        ("wb:cfg:topics", "Change topics", None), ("wb:cfg:freq", "How often", None),
        ("wb:cfg:time", "What time", None), ("wb:cfg:loc", "My location", None),
    ]
    if status in ("paused", "paused_care"):
        rows.append(("wb:cfg:resume", "Resume tips", None))
    else:
        rows += [("wb:cfg:pause7", "Pause 1 week", None), ("wb:cfg:pause30", "Pause 1 month", None)]
    if programmes:
        rows.append(("wb:cfg:prog", "Movement programmes", None))
    rows.append(("wb:cfg:stop", "Stop tips", None))
    text = f"{prefix}Your health tips: {' · '.join(parts)}.{paused}\n\nWhat would you like to change?"
    return WellbeingReply(text, list_menu("Settings", rows, section="Health tips"))


def _date_label(epoch_ms: float) -> str:
    from app.booking.appointment_reminders import LAGOS

    return datetime.fromtimestamp(epoch_ms / 1000, timezone.utc).astimezone(LAGOS).strftime("%a %d %b")


def _confirmation(profile: dict) -> str:
    freq = _label(FREQUENCY, profile.get("frequency"))
    when = _time_label(profile.get("send_time"))
    how = f"{freq.lower()}" if freq else "now and then"
    at = f" around {when}" if when else ""
    return (
        f"All set ✅ I'll send you short health tips {how}{at}.\n\n"
        "Reply *SETTINGS* any time to change your topics, how often or when. Reply *PAUSE TIPS* for a break, "
        "or *STOP* to stop them. Messages about your bookings and visits always still come."
    )


def _mark_user(phone: str) -> None:
    try:
        _redis().set(user_marker_key(phone), "1", ex=USER_MARKER_SECONDS)
    except Exception:
        pass


def _audit(session: Session, patient: Patient, decision: str, **extra: Any) -> None:
    append(session, kind=AuditKind.TRIAGE, actor_phone=patient.phone_e164, person_id=patient.id,
           payload={"decision": decision, **extra})


# ── STOP ────────────────────────────────────────────────────────────────────────────────────
def stop_wellbeing(session: Session, patient: Patient, conversation: Conversation | None, *, source: str) -> None:
    """They stopped the tips. Joy's own flag is checked at every send, so it holds even if Rehabify
    can't be told right now."""
    patient.wellbeing_opted_out_at = datetime.now(timezone.utc)
    rh_id = _mapped_rh_id(session, patient)
    if rh_id:
        _update(patient, rh_id, "stop")
    clear_state(conversation)
    try:
        client = _redis()
        client.delete(user_marker_key(patient.phone_e164), last_send_key(patient.phone_e164))
    except Exception:
        pass
    _audit(session, patient, "wellbeing_stopped", source=source)
    session.flush()


def apply_meta_opt_out(session: Session, phone: str) -> bool:
    """WhatsApp says they stopped marketing messages (error 131050, "Stop promotions"): the same as STOP."""
    patient = session.scalar(select(Patient).where(Patient.phone_e164 == phone))
    if patient is None or patient.wellbeing_opted_out_at is not None:
        return False
    from app.conversation.companion import patient_conversation

    stop_wellbeing(session, patient, patient_conversation(session, patient), source="meta_131050")
    return True


def _wellbeing_on(session: Session, patient: Patient, conversation: Conversation | None) -> bool:
    """They have tips set up (active, paused or part-way through). Cheap checks first."""
    if patient.wellbeing_opted_out_at is not None:
        return False
    rh_id = _mapped_rh_id(session, patient)
    if not rh_id:
        return False
    from app.conversation.companion import CARE_KEY

    cached = ((conversation.booking_context or {}).get(CARE_KEY) or {}) if conversation is not None else {}
    block = (cached.get("data") or {}).get("wellbeing") if isinstance(cached.get("data"), dict) else None
    state = _state(conversation)
    status = block if isinstance(block, dict) else _cached_status(state)
    if status is None:
        status = fetch_status(patient, rh_id)
    return _profile(status).get("status") in ("active", "paused", "paused_care", "onboarding")


def opt_out_command(session: Session, patient: Patient, conversation: Conversation | None, user_text: str) -> tuple[str, dict | None] | None:
    """STOP and the exercise-reminder commands (STOP / PAUSE / START / "remind me at 7am").

    A bare STOP stops whichever proactive stream they got last; if that isn't known and both are
    on, Joy asks. People without health tips get exactly the old exercise-reminder behaviour."""
    from app.exercises.programme import reminder_command, set_reminders

    def old() -> tuple[str, dict | None] | None:
        # The exercise-reminder commands exactly as before (only ever run once, when chosen)
        reply = reminder_command(session, patient, user_text)
        return (reply, None) if reply is not None else None

    if not enabled():
        return old()
    raw = " ".join((user_text or "").split())
    low = raw.casefold().strip(" .!")
    exercise_on = patient.exercise_reminders == "on"

    if low.startswith("wb:optout:"):
        which = low.split(":", 2)[2]
        if which == "exercise":
            return set_reminders(session, patient, on=False), None
        stop_wellbeing(session, patient, conversation, source=f"stop_button_{which}")
        if which == "both" and exercise_on:
            set_reminders(session, patient, on=False)
            return (
                "Okay, I've stopped your health tips and your exercise reminders. You'll still get messages "
                "about your bookings and visits. Reply *TIPS* or *START* any time to turn them back on."
            ), None
        return STOP_REPLY, None
    if STOP_TIPS_RE.fullmatch(raw):
        stop_wellbeing(session, patient, conversation, source="stop_tips")
        return STOP_REPLY, None
    if low not in _BARE_STOP:
        return old()

    from app.queue.proactive import last_proactive

    last = last_proactive(patient.phone_e164)
    if last == "exercise" and exercise_on:
        return old()  # the exercise reminder was the last thing they got: STOP means those
    wb_on = last == "wellbeing" or _wellbeing_on(session, patient, conversation)
    if not wb_on:
        return old()
    if exercise_on and last != "wellbeing":
        return (
            "What would you like me to stop? Messages about your bookings and visits always still come.",
            reply_buttons(("wb:optout:tips", "Health tips"), ("wb:optout:exercise", "Exercise reminders"), ("wb:optout:both", "Both")),
        )
    stop_wellbeing(session, patient, conversation, source="stop")
    reply = STOP_REPLY
    if exercise_on:
        reply += " Your exercise reminders are still on: reply *PAUSE* to stop those too."
    return reply, None


# ── inbound bookkeeping ─────────────────────────────────────────────────────────────────────
def note_inbound(session: Session, patient: Patient | None, user_text: str) -> None:
    """A wellbeing user wrote in: "replied" for a tip sent in the last 24 hours (once), and op
    ``inbound`` to RH at most every 6 hours. Never raises, never delays the reply for long."""
    if not enabled() or patient is None:
        return
    try:
        client = _redis()
        phone = patient.phone_e164
        if not (user_text or "").strip().casefold().startswith("wb:"):
            send_id = client.get(last_send_key(phone))
            if send_id:
                client.delete(last_send_key(phone))
                push_report({"send_id": str(send_id), "status": "replied", "at": now_ms()}, client)
        if client.exists(user_marker_key(phone)) and client.set(inbound_key(phone), "1", nx=True, ex=_INBOUND_EVERY_SECONDS):
            rh_id = _mapped_rh_id(session, patient)
            if rh_id:
                _update(patient, rh_id, "inbound")
    except Exception:
        logger.warning("joy_wellbeing_inbound_note_failed", exc_info=True)


# ── the turn ────────────────────────────────────────────────────────────────────────────────
def _busy(conversation: Conversation) -> bool:
    """A booking step, the self-referral intake or a check-in: keywords are theirs, not tips'."""
    if conversation.booking_substate:
        return True
    from app.conversation.check_in import _active as check_in_active
    from app.triage import self_referral as sr

    step = sr.current_step(conversation)
    if step is not None and step != sr.BOOKING:
        return True
    return check_in_active(dict(conversation.booking_context or {}), datetime.now(timezone.utc)) is not None


def wellbeing_turn(
    session: Session,
    patient: Patient | None,
    conversation: Conversation | None,
    text: str,
    care_now: dict | None,
    *,
    location: tuple[float, float] | None = None,
) -> WellbeingReply | None:
    """Joy's reply when this message is about health tips; None to let the other handlers answer."""
    if not enabled() or patient is None or conversation is None:
        return None
    raw = " ".join((text or "").split())
    low = raw.casefold().strip(" .!")
    if care_now is not None and low.startswith("wb:book"):
        # In treatment with their physio: "Book" means a visit with them, never a new consultation
        return _book_with_own_physio(session, patient, conversation)
    if care_now is not None:
        # A Rehabify Care patient with a physio: tips only when RH says so, and never more than the
        # tips' own taps, keywords and questions (the companion answers everything else)
        block = _care_wellbeing(care_now)
        if not (block and block.get("available") is True):
            return None
    state = _state(conversation)

    if low.startswith("wb:"):
        return _tap(session, patient, conversation, raw, state, care_now)
    if state.get("step") == "book_story":
        return _book_story(conversation, state, raw)
    if state.get("step"):
        if not raw and location is None:
            return None
        if raw and _escape(raw):
            # Not an answer: their message goes on to the safety checks and the usual path
            _save(conversation, {k: v for k, v in state.items() if k not in ("step", "mode", "todo", "picked")})
            return None
        return _answer(session, patient, conversation, state, raw, location)
    if _busy(conversation):
        return None
    if ENTRY_RE.fullmatch(raw):
        return _enter(session, patient, conversation, state, care_now)
    if SETTINGS_RE.fullmatch(raw) or PAUSE_TIPS_RE.fullmatch(raw) or RESUME_TIPS_RE.fullmatch(raw):
        rh_id, status = _status(session, patient, conversation, state, create=False)
        if status is None or not status.get("available"):
            return None  # no tips set up (or Rehabify can't say): "settings" means something else
        profile = _profile(status)
        if profile.get("status") not in ("active", "paused", "paused_care", "onboarding"):
            return None
        _save(conversation, state)
        if PAUSE_TIPS_RE.fullmatch(raw):
            return _pause_offer()
        if RESUME_TIPS_RE.fullmatch(raw):
            return _cfg(session, patient, conversation, state, "resume", care_now)
        return _settings_menu(profile, programmes=status.get("can_programmes") is True)
    if PROGRAMMES_RE.fullmatch(raw) and (care_now is None or _QUALIFIED_PROGRAMMES_RE.search(raw)):
        return _programmes_menu(session, patient, conversation, state)
    return None


def _enter(session: Session, patient: Patient, conversation: Conversation, state: dict, care_now: dict | None) -> WellbeingReply | None:
    state.pop("status", None)  # always a fresh answer from Rehabify here
    rh_id, status = _status(session, patient, conversation, state, create=True)
    if not rh_id or status is None:
        return WellbeingReply(UNREACHABLE)
    if not status.get("available"):
        _save(conversation, None)
        return None  # not for them (e.g. a clinic's patient): the chat goes on as before
    profile = _profile(status)
    pstatus = profile.get("status")
    if pstatus in ("active", "paused", "paused_care") and patient.wellbeing_opted_out_at is None:
        _save(conversation, state)
        return _settings_menu(profile, prefix="You're already getting health tips.\n\n", programmes=status.get("can_programmes") is True)
    base = {"consent_version": status.get("consent_version"), "can_programmes": status.get("can_programmes") is not False,
            "status": status, "status_at": state.get("status_at") or time.time()}
    if pstatus == "onboarding" and profile.get("consent_at") and patient.wellbeing_opted_out_at is None:
        return _start_questions(session, patient, conversation, base, profile, prefix="Let's carry on setting up your tips.\n\n")
    _save(conversation, {**base, "step": "consent"})
    return WellbeingReply(_consent_text(), _consent_buttons())


def _start_questions(session, patient, conversation, state: dict, profile: dict, *, prefix: str = "") -> WellbeingReply:
    state = {**state, "mode": "onboarding", "todo": [q for q in QUESTIONS if not _known(q, profile, patient)], "picked": []}
    rh_id = _mapped_rh_id(session, patient)
    if rh_id and not (profile.get("has_location") or profile.get("city")) and (patient.city or patient.lat is not None):
        # Joy already knows where they are: tell Rehabify instead of asking
        _update(patient, rh_id, "profile", city=patient.city, lat=patient.lat, lng=patient.lng)
    return _next(session, patient, conversation, state, prefix=prefix)


def _next(session, patient, conversation, state: dict, *, prefix: str = "") -> WellbeingReply:
    todo = list(state.get("todo") or [])
    if state.get("mode") == "settings" or not todo:
        if state.get("mode") == "settings":
            _save(conversation, {k: v for k, v in state.items() if k in ("status", "status_at")})
            return WellbeingReply(f"{prefix}Saved ✅ Reply *SETTINGS* to change anything else.".strip())
        return _finish(session, patient, conversation, state, prefix=prefix)
    question = todo[0]
    _save(conversation, {**state, "step": question, "todo": todo})
    text, interactive = _question(question, state)
    return WellbeingReply(f"{prefix}{text}", interactive)


def _finish(session, patient, conversation, state: dict, *, prefix: str = "") -> WellbeingReply:
    rh_id = _mapped_rh_id(session, patient)
    result = _update(patient, rh_id, "activate") if rh_id else None
    if result is None:
        _save(conversation, {**state, "step": "finish"})
        return WellbeingReply(f"{prefix}{UNREACHABLE}".strip())
    if result.get("ok") is False:
        _save(conversation, None)
        return WellbeingReply(NOT_AVAILABLE)
    _save(conversation, None)
    _mark_user(patient.phone_e164)
    _audit(session, patient, "wellbeing_activated")
    profile = result.get("profile") if isinstance(result.get("profile"), dict) else _profile(state.get("status"))
    return WellbeingReply(f"{prefix}{_confirmation(profile or {})}")


def _save_fields(session, patient, conversation, state: dict, fields: dict) -> WellbeingReply | None:
    """Saved: None. Not saved: the reply (the question stays open so they can send it again)."""
    rh_id = _mapped_rh_id(session, patient)
    result = _update(patient, rh_id, "profile", **fields) if rh_id else None
    if result is None:
        return WellbeingReply(UNREACHABLE)
    if result.get("ok") is False:
        _save(conversation, None)
        return WellbeingReply(NOT_AVAILABLE)
    if isinstance(result.get("profile"), dict):
        status = dict(state.get("status") or {})
        status["profile"] = result["profile"]
        state["status"], state["status_at"] = status, time.time()
    return None


def _advance(session, patient, conversation, state: dict, *, prefix: str = "") -> WellbeingReply:
    todo = list(state.get("todo") or [])
    if todo and todo[0] == state.get("step"):
        todo.pop(0)
    state = {**state, "todo": todo, "picked": []}
    return _next(session, patient, conversation, state, prefix=prefix)


def _consent(session, patient, conversation, state: dict, yes: bool) -> WellbeingReply:
    if not yes:
        _save(conversation, None)
        _audit(session, patient, "wellbeing_declined")
        return WellbeingReply("No problem. If you change your mind, just reply *TIPS*.")
    rh_id = _mapped_rh_id(session, patient)
    result = _update(patient, rh_id, "consent", consent_version=state.get("consent_version"), source="whatsapp") if rh_id else None
    if result is None:
        return WellbeingReply(UNREACHABLE, _consent_buttons())
    if result.get("ok") is False:
        if result.get("reason") == "consent_version":
            status = fetch_status(patient, rh_id) if rh_id else None
            if status is not None and status.get("available"):
                _save(conversation, {**state, "consent_version": status.get("consent_version"), "status": status,
                                     "status_at": time.time(), "step": "consent"})
                return WellbeingReply("Our wording has just been updated, so here it is again.\n\n" + _consent_text(), _consent_buttons())
        _save(conversation, None)
        return WellbeingReply(NOT_AVAILABLE)
    patient.wellbeing_opted_out_at = None
    _mark_user(patient.phone_e164)
    _audit(session, patient, "wellbeing_consented", consent_version=str(state.get("consent_version") or ""))
    profile = result.get("profile") if isinstance(result.get("profile"), dict) else _profile(state.get("status"))
    return _start_questions(session, patient, conversation, state, profile or {}, prefix="Lovely 😊 A few quick questions so the tips fit you. Every one is optional.\n\n")


def _answer(session, patient, conversation, state: dict, raw: str, location: tuple[float, float] | None) -> WellbeingReply:
    step = state.get("step")
    low = raw.casefold().strip(" .!")
    tapped = low.startswith("wb:ob:")
    value = low.split(":", 3)[3] if tapped and low.count(":") >= 3 else None
    part = low.split(":")[2] if tapped and low.count(":") >= 2 else None

    if step == "consent":
        if low in ("wb:ob:yes",) or _YES_RE.fullmatch(raw):
            return _consent(session, patient, conversation, state, True)
        if low in ("wb:ob:no",) or _NO_RE.fullmatch(raw):
            return _consent(session, patient, conversation, state, False)
        return WellbeingReply("Would you like the health tips? Tap *Yes please* or *No thanks*.", _consent_buttons())
    if step == "finish":
        return _finish(session, patient, conversation, state)
    if step == "screen":
        # Screening is answered with the buttons only, never free text
        text, interactive = _screen_question(state)
        return WellbeingReply(f"Please tap one of the answers. {text}", interactive)
    if low == "wb:ob:skip" or _SKIP_RE.fullmatch(raw):
        if step == "support" and state.get("picked"):
            return _save_support(session, patient, conversation, state, list(state["picked"]))
        return _advance(session, patient, conversation, state)
    if step == "support":
        if part == "sup" and value == "done" or (not tapped and _DONE_RE.fullmatch(raw)):
            picked = list(state.get("picked") or [])
            if not picked:
                return _advance(session, patient, conversation, state)
            return _save_support(session, patient, conversation, state, picked)
        if part == "sup" and value in {k for k, _, _ in SUPPORT}:
            picked = [*(state.get("picked") or []), value]
            state = {**state, "picked": picked}
            remaining = [r for r in _support_rows(state) if r[0].startswith("wb:ob:sup:") and r[0] != "wb:ob:sup:done"]
            if not remaining:
                return _save_support(session, patient, conversation, state, picked)
            _save(conversation, state)
            text, interactive = _question("support", state)
            return WellbeingReply(text, interactive)
        allowed = {k for k, _, _ in SUPPORT if k != "programmes" or state.get("can_programmes", True)}
        if re.fullmatch(r"(?:all|everything|all of them|any|anything)", low):
            return _save_support(session, patient, conversation, state, [k for k, _, _ in SUPPORT if k in allowed])
        found = [v for v in _match_all("support", raw) if v in allowed]
        if found:
            return _save_support(session, patient, conversation, state, list(dict.fromkeys([*(state.get("picked") or []), *found])))
        return _retry(state)
    if step == "location":
        return _answer_location(session, patient, conversation, state, raw, location)
    if step == "occupation":
        if tapped:
            return _retry(state)
        occupation = raw.strip(" .!")[:60]
        if len(occupation) < 2:
            return _retry(state)
        failed = _save_fields(session, patient, conversation, state, {"occupation": occupation})
        return failed or _advance(session, patient, conversation, state)
    if step in _OPTIONS:
        if tapped and _PART_Q.get(part or "") == step:
            chosen = value.replace(":", "") if value else None
            if step == "time" and chosen and re.fullmatch(r"\d{4}", chosen):
                chosen = f"{chosen[:2]}:{chosen[2:]}"
        elif step == "time":
            chosen = _parse_time(raw)
        else:
            found = _match_all(step, raw)
            chosen = found[0] if found else None
        valid = {k for k, _ in _OPTIONS[step]}
        if step == "time":
            ok = bool(chosen and re.fullmatch(r"\d{2}:\d{2}", chosen))
        else:
            ok = chosen in valid
        if not ok:
            return _retry(state)
        field_name = _FIELD[step]
        failed = _save_fields(session, patient, conversation, state, {field_name: [chosen] if step == "goals" else chosen})
        return failed or _advance(session, patient, conversation, state)
    _save(conversation, None)
    return WellbeingReply("Let's start again: reply *TIPS* to set up your health tips.")


def _save_support(session, patient, conversation, state: dict, picked: list[str]) -> WellbeingReply:
    state = {**state, "picked": picked}
    failed = _save_fields(session, patient, conversation, state, {"support_types": picked})
    if failed is not None:
        _save(conversation, state)
        return failed
    return _advance(session, patient, conversation, {**state, "step": "support"})


def _retry(state: dict) -> WellbeingReply:
    text, interactive = _question(str(state.get("step")), state)
    return WellbeingReply(f"Sorry, I didn't catch that. {text}", interactive)


def _answer_location(session, patient, conversation, state: dict, raw: str, location) -> WellbeingReply:
    fields: dict[str, Any] = {}
    if location is not None:
        from app.booking.booking_flow import place_from_pin

        lat, lng = float(location[0]), float(location[1])
        try:
            found = place_from_pin(session, patient, dict(conversation.booking_context or {}), lat, lng)
        except Exception:
            logger.warning("joy_wellbeing_pin_lookup_failed", exc_info=True)
            patient.lat, patient.lng = lat, lng
            found = None
        fields.update(lat=lat, lng=lng)
        if found is not None:
            city, area = found
            fields["city"] = city
            if not patient.city:
                patient.city, patient.area, patient.location = city, area, f"{area}, {city}"
    else:
        city = raw.strip(" .!")
        if not re.fullmatch(r"[A-Za-zÀ-ÿ' .,-]{2,60}", city) or city.casefold().startswith("wb:"):
            return _retry(state)
        fields["city"] = city.split(",")[0].strip().title()
        if not patient.city:
            patient.city = fields["city"]
    failed = _save_fields(session, patient, conversation, state, fields)
    if failed is not None:
        return failed
    if patient.city:
        # Also on their Rehabify record, so a later booking intake doesn't ask again
        from app.triage.self_referral import _sync_profile

        _sync_profile(session, patient)
    return _advance(session, patient, conversation, state)


def _pause_offer() -> WellbeingReply:
    return WellbeingReply(
        "Would you like a break from the health tips?",
        reply_buttons(("wb:cfg:pause7", "Pause 1 week"), ("wb:cfg:pause30", "Pause 1 month"), ("wb:cfg:stop", "Stop tips")),
    )


def _cfg(session, patient, conversation, state: dict, action: str, care_now: dict | None) -> WellbeingReply:
    if action == "stop":
        stop_wellbeing(session, patient, conversation, source="settings")
        return WellbeingReply(STOP_REPLY)
    rh_id, status = _status(session, patient, conversation, state, create=False)
    if not rh_id or status is None:
        return WellbeingReply(UNREACHABLE)
    if not status.get("available"):
        _save(conversation, None)
        return WellbeingReply(NOT_AVAILABLE)
    if action in ("pause7", "pause30"):
        days = 7 if action == "pause7" else 30
        result = _update(patient, rh_id, "pause", days=days)
        if result is None:
            return WellbeingReply(UNREACHABLE)
        _save(conversation, None)
        _audit(session, patient, "wellbeing_paused", days=days)
        until = datetime.now(timezone.utc) + timedelta(days=days)
        return WellbeingReply(
            f"Okay, I've paused your health tips until {_date_label(until.timestamp() * 1000)} ⏸️ "
            "Reply *SETTINGS* to turn them back on sooner."
        )
    if action == "resume":
        result = _update(patient, rh_id, "resume")
        if result is None:
            return WellbeingReply(UNREACHABLE)
        _save(conversation, None)
        _audit(session, patient, "wellbeing_resumed")
        return WellbeingReply("Your health tips are back on ✅ Reply *SETTINGS* any time to change them.")
    if action == "prog":
        return _programmes_menu(session, patient, conversation, state, asked_in_settings=True) or WellbeingReply(UNREACHABLE)
    question = {"topics": "support", "freq": "frequency", "time": "time", "loc": "location"}.get(action)
    if question is None:
        return _settings_menu(_profile(status), programmes=status.get("can_programmes") is True)
    new_state = {**state, "mode": "settings", "step": question, "todo": [question], "picked": [],
                 "can_programmes": status.get("can_programmes") is not False}
    _save(conversation, new_state)
    text, interactive = _question(question, new_state)
    return WellbeingReply(text, interactive)


def _tap(session, patient, conversation, raw: str, state: dict, care_now: dict | None) -> WellbeingReply | None:
    parts = raw.split(":", 2)
    action = parts[1].casefold() if len(parts) > 1 else ""
    if action == "ob":
        if not state.get("step"):
            return WellbeingReply("That question has expired. Reply *TIPS* to set up your health tips, or *SETTINGS* to change them.")
        return _answer(session, patient, conversation, state, raw, None)
    if action == "cfg":
        return _cfg(session, patient, conversation, state, parts[2].casefold() if len(parts) > 2 else "", care_now)
    if action == "optout":
        return None  # answered by opt_out_command
    if action == "prog":
        return _programme_tap(session, patient, conversation, state, parts[2] if len(parts) > 2 else "")
    if action == "scr":
        return _screen_answer(session, patient, conversation, state, parts[2] if len(parts) > 2 else "")
    send_id = parts[2] if len(parts) > 2 else ""
    if send_id not in _OWN_SEND_IDS:
        report_tap(send_id, action)
    if action == "book":
        return _book_offer(session, patient, conversation, state, care_now)
    if action == "nobook":
        _save(conversation, {k: v for k, v in state.items() if k in ("status", "status_at")})
        return WellbeingReply("No problem. If anything changes, just tell me what's going on and I'll help you book.")
    if action == "show":
        item = pending_item(send_id) if send_id else None
        if item is None:
            return WellbeingReply("Sorry, that tip has expired. Reply *SETTINGS* to change your health tips.")
        from app.queue.tasks import wellbeing_buttons

        before = []
        media = item.get("media")
        if isinstance(media, dict) and str(media.get("url") or "").startswith("https://"):
            before.append({"wellbeing_media": media})
        _audit(session, patient, "wellbeing_shown")
        return WellbeingReply(str(item.get("text") or "").strip() or "Here's your tip.", wellbeing_buttons(item.get("buttons")),
                              verbatim=True, before=before)
    if action == "optin":
        # The one-time invite's "Yes please": the same as typing TIPS
        return _enter(session, patient, conversation, state, care_now)
    if action == "pause":
        return _pause_offer()
    if action == "settings":
        return _cfg(session, patient, conversation, state, "menu", care_now)
    if action == "stop":
        stop_wellbeing(session, patient, conversation, source="tip_button")
        return WellbeingReply(STOP_REPLY)
    answer = replies_for(send_id).get(raw) if send_id else None
    if action == "resume":
        # "Still want these?" -> yes
        rh_id = _mapped_rh_id(session, patient)
        result = _update(patient, rh_id, "resume") if rh_id else None
        if result is None:
            return WellbeingReply(UNREACHABLE)
        _audit(session, patient, "wellbeing_resumed", source="tip_button")
        if not answer:
            return WellbeingReply("Your health tips are back on ✅ Reply *SETTINGS* any time to change them.")
    # Anything else (Done / Some / Not today, check-in answers, "No thanks" to the invite...):
    # RH's own answer for that button, which RH logs from the tap report
    if answer:
        return WellbeingReply(answer, verbatim=True)
    return WellbeingReply("Thanks!")


# ── movement programmes (RH Phase 4) ────────────────────────────────────────────────────────
def _op(patient: Patient, rh_id: str, operation: str, *, mutation: bool = False, **data: Any) -> dict | None:
    from uuid import uuid4

    from app.integrations.rh_client import configured_rh_client

    payload = {**data, "patient_id": rh_id}
    try:
        client = configured_rh_client()
        if mutation:
            result = client.operational_mutation(operation, actor=_actor(patient, rh_id), data=payload,
                                                 idempotency_key=f"joy-{operation}-{uuid4()}")
        else:
            result = client.operational_query(operation, actor=_actor(patient, rh_id), data=payload)
    except Exception as error:
        logger.warning("joy_wellbeing_op_failed op=%s code=%s", operation, getattr(error, "code", type(error).__name__))
        return None
    return result if isinstance(result, dict) else None


def _clip(value: Any, limit: int) -> str:
    text = " ".join(str(value or "").split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


_NOT_ALLOWED = {
    "in_care": IN_TREATMENT,
    "not_active": "Movement programmes come with your health tips. Reply *TIPS* to set them up first.",
}


def _programmes_menu(session, patient, conversation, state: dict, *, asked_in_settings: bool = False) -> WellbeingReply | None:
    rh_id = _mapped_rh_id(session, patient)
    if not rh_id:
        return None
    data = _op(patient, rh_id, "wellbeing_programmes")
    if data is None:
        return WellbeingReply(UNREACHABLE)
    if not data.get("allowed"):
        reason = str(data.get("reason"))
        if reason not in _NOT_ALLOWED and not asked_in_settings:
            return None  # not for them at all (e.g. a clinic's patient): the chat goes on as before
        return WellbeingReply(_NOT_ALLOWED.get(reason, "Movement programmes aren't available for you right now."))
    current = data.get("current") if isinstance(data.get("current"), dict) else None
    if current and current.get("status") in ("active", "paused"):
        title = _clip(current.get("title") or "your programme", 60)
        day, days = current.get("day"), current.get("days")
        progress = f": day {day} of {days}" if day and days else ""
        if current.get("status") == "paused":
            return WellbeingReply(f"*{title}* is paused{progress}.",
                                  reply_buttons(("wb:prog:resume", "Resume programme"), ("wb:prog:stop", "Stop programme")))
        return WellbeingReply(f"You're on *{title}*{progress} 💪",
                              reply_buttons(("wb:prog:pause", "Pause programme"), ("wb:prog:stop", "Stop programme")))
    programmes = [p for p in data.get("programmes") or [] if isinstance(p, dict) and p.get("programme_id") and p.get("allowed", True) is not False]
    if not programmes:
        return WellbeingReply("There are no movement programmes for you just now. I'll let you know when there are.")
    kept = {str(p["programme_id"]): {
        "title": _clip(p.get("title") or "Programme", 60), "days": p.get("days"),
        "needs_screening": bool(p.get("needs_screening")), "form_id": p.get("screening_form_id"),
    } for p in programmes[:10]}
    _save(conversation, {k: v for k, v in state.items() if k in ("status", "status_at")} | {"programmes": kept})
    rows = []
    for p in programmes[:10]:
        days = f"{p['days']} days" if isinstance(p.get("days"), int) else None
        detail = " · ".join(x for x in (days, _clip(p.get("summary"), 60) if p.get("summary") else None) if x) or None
        rows.append((f"wb:prog:pick:{p['programme_id']}", _clip(p.get("title") or "Programme", 24), detail))
    return WellbeingReply(
        "Here are the movement programmes you can do. A short daily routine, at the time you get your tips.",
        list_menu("See programmes", rows, section="Programmes"),
    )


def _programme_tap(session, patient, conversation, state: dict, rest: str) -> WellbeingReply:
    rh_id = _mapped_rh_id(session, patient)
    if not rh_id:
        return WellbeingReply(UNREACHABLE)
    command, _, programme_id = rest.partition(":")
    if command in ("pause", "resume", "stop"):
        result = _op(patient, rh_id, "wellbeing_programme_action", mutation=True, action=command)
        if result is None:
            return WellbeingReply(UNREACHABLE)
        _audit(session, patient, f"wellbeing_programme_{command}")
        return WellbeingReply({
            "pause": "Okay, I've paused your programme ⏸️ Reply *MOVEMENT PROGRAMMES* to carry on.",
            "resume": "Your programme is back on ✅ The next day comes at your usual time.",
            "stop": "Okay, I've stopped your programme. Your health tips carry on as usual.",
        }[command])
    if command != "pick" or not programme_id:
        return _programmes_menu(session, patient, conversation, state) or WellbeingReply(UNREACHABLE)
    chosen = (state.get("programmes") or {}).get(programme_id)
    if chosen is None:
        menu = _programmes_menu(session, patient, conversation, state)
        chosen = (_state(conversation).get("programmes") or {}).get(programme_id)
        if chosen is None:
            return menu or WellbeingReply("That programme isn't available just now.")
    if chosen.get("needs_screening") and chosen.get("form_id"):
        return _start_screening(session, patient, conversation, state, programme_id, chosen)
    return _enrol(session, patient, conversation, state, programme_id, chosen)


def _start_screening(session, patient, conversation, state: dict, programme_id: str, chosen: dict) -> WellbeingReply:
    rh_id = _mapped_rh_id(session, patient)
    form = _op(patient, rh_id, "wellbeing_screening_form", form_id=chosen["form_id"]) if rh_id else None
    if form is None:
        return WellbeingReply(UNREACHABLE)
    questions = [
        {"key": str(q["key"]), "text": _clip(q.get("text"), 900),
         "answers": [{"key": str(a["key"]), "label": _clip(a.get("label"), 72)} for a in q.get("answers") or []
                     if isinstance(a, dict) and a.get("key") and a.get("label")][:10]}
        for q in form.get("questions") or [] if isinstance(q, dict) and q.get("key") and q.get("text")
    ]
    questions = [q for q in questions if q["answers"]]
    if form.get("ok") is False or not questions:
        return WellbeingReply("That programme isn't available just now.")
    screen = {k: v for k, v in state.items() if k in ("status", "status_at", "programmes")}
    screen.update(step="screen", mode="programme", programme_id=programme_id, form_id=str(form.get("form_id") or chosen["form_id"]),
                  questions=questions, answers={}, index=0)
    _save(conversation, screen)
    text, interactive = _screen_question(screen)
    return WellbeingReply(
        f"Before *{chosen.get('title') or 'this programme'}*, a few quick safety questions. Tap your answer each time.\n\n{text}",
        interactive,
    )


def _screen_question(state: dict) -> tuple[str, dict | None]:
    questions = state.get("questions") or []
    index = int(state.get("index") or 0)
    if not 0 <= index < len(questions):
        return "", None
    question = questions[index]
    answers = question["answers"]
    text = f"{index + 1}/{len(questions)} {question['text']}"
    if len(answers) <= 3 and all(len(a["label"]) <= 20 for a in answers):
        return text, reply_buttons(*[(f"wb:scr:{index}:{a['key']}", a["label"]) for a in answers])
    rows = [(f"wb:scr:{index}:{a['key']}", _clip(a["label"], 24), a["label"] if len(a["label"]) > 24 else None) for a in answers]
    return text, list_menu("Choose", rows, section="Your answer")


def _screen_answer(session, patient, conversation, state: dict, rest: str) -> WellbeingReply:
    if state.get("step") != "screen":
        return WellbeingReply("Those questions have expired. Reply *MOVEMENT PROGRAMMES* to start again.")
    index_text, _, answer = rest.partition(":")
    questions = state.get("questions") or []
    index = int(state.get("index") or 0)
    if index_text != str(index) or index >= len(questions) or answer not in {a["key"] for a in questions[index]["answers"]}:
        text, interactive = _screen_question(state)
        return WellbeingReply(f"Please tap one of the answers. {text}", interactive)
    answers = {**(state.get("answers") or {}), questions[index]["key"]: answer}
    state = {**state, "answers": answers, "index": index + 1}
    if index + 1 < len(questions):
        _save(conversation, state)
        text, interactive = _screen_question(state)
        return WellbeingReply(text, interactive)
    rh_id = _mapped_rh_id(session, patient)
    result = _op(patient, rh_id, "wellbeing_screening_submit", mutation=True, form_id=state.get("form_id"), answers=answers) if rh_id else None
    if result is None:
        _save(conversation, {**state, "index": index, "answers": {k: v for k, v in answers.items() if k != questions[index]["key"]}})
        return WellbeingReply(UNREACHABLE)
    outcome = str(result.get("outcome") or "")
    message = result.get("message") if isinstance(result.get("message"), str) and result.get("message").strip() else None
    programme_id = str(state.get("programme_id") or "")
    chosen = (state.get("programmes") or {}).get(programme_id) or {}
    _save(conversation, {k: v for k, v in state.items() if k in ("status", "status_at")})
    _audit(session, patient, "wellbeing_screened", outcome=outcome[:20])
    if outcome == "urgent":
        return _screening_urgent(session, patient, message)
    if outcome == "refer" or result.get("ok") is False:
        text = message or "From your answers, it's best to have a physiotherapist check you before starting a programme."
        if result.get("offer_booking"):
            text += "\n\nWould you like me to help you book a physiotherapist?"
            return WellbeingReply(text, reply_buttons(("wb:book:screen", "Book a physio"), ("wb:nobook:screen", "Not now")))
        return WellbeingReply(text)
    reply = _enrol(session, patient, conversation, state, programme_id, chosen)
    if message:
        reply.text = f"{message}\n\n{reply.text}"
    return reply


def _screening_urgent(session, patient, message: str | None) -> WellbeingReply:
    """An answer that needs care now: no programme, the care team is told, and the urgent advice."""
    from app.safety.contact import CALL_REHABIFY

    append(session, kind=AuditKind.SAFETY, actor_phone=patient.phone_e164, person_id=patient.id,
           payload={"decision": "wellbeing_screening_urgent"})
    try:
        from app.conversation.turn_handler import _alert_care_team

        _alert_care_team(patient, "red_flag", "Movement programme screening: an answer needs urgent care")
    except Exception:
        logger.warning("joy_wellbeing_urgent_alert_failed", exc_info=True)
    advice = f"Please get checked as soon as possible: {CALL_REHABIFY}, or go to the nearest hospital."
    text = f"{message}\n\n{advice}" if message and CALL_REHABIFY not in message else (message or f"From your answers, please don't start a programme. {advice}")
    return WellbeingReply(text)


_ENROL_FAILURES = {
    "in_care": IN_TREATMENT,
    "not_active": _NOT_ALLOWED["not_active"],
    "refer": "From your answers, it's best to have a physiotherapist check you first. Tell me in a few words what's going on and I'll help you book.",
    "not_suitable": "From your answers, this programme isn't the right one for you. Reply *MOVEMENT PROGRAMMES* to see the others.",
}


def _enrol(session, patient, conversation, state: dict, programme_id: str, chosen: dict) -> WellbeingReply:
    rh_id = _mapped_rh_id(session, patient)
    result = _op(patient, rh_id, "wellbeing_enrol", mutation=True, programme_id=programme_id) if rh_id else None
    if result is None:
        return WellbeingReply(UNREACHABLE)
    if not result.get("ok"):
        reason = str(result.get("reason") or "")
        if reason == "needs_screening" and chosen.get("form_id"):
            return _start_screening(session, patient, conversation, state, programme_id, chosen)
        return WellbeingReply(_ENROL_FAILURES.get(reason, "That programme isn't available just now."))
    _audit(session, patient, "wellbeing_enrolled")
    title = _clip(result.get("title") or chosen.get("title") or "your programme", 60)
    days = result.get("days") or chosen.get("days")
    length = f", {days} days" if isinstance(days, int) else ""
    return WellbeingReply(
        f"You're in ✅ *{title}*{length}. Day 1 comes at your usual time.\n\n"
        "Reply *MOVEMENT PROGRAMMES* any time to pause or stop it."
    )


# ── from wellbeing to care (Phase 5) ────────────────────────────────────────────────────────
# Joy's own pseudo send ids on "Book a physio" buttons (not RH sends: never reported)
_OWN_SEND_IDS = {"", "screen"}
BOOK_QUESTION = "What's bothering you? Tell me in a few words."
_NOT_NOW_RE = re.compile(r"^\s*(?:no|nope|no thanks|not now|cancel|never ?mind|nothing|it'?s fine|i'?m fine|all good)\s*[.!]*\s*$", re.IGNORECASE)
_EPISODE_BLOCKED = {
    "upcoming_booking": "You already have a booking with us. Once that visit is done, I can help with something new. "
                        "If something has changed and it can't wait, reply *CALL ME* and our care team will help.",
    "booking_in_progress": "You're part-way through a booking with me. Just reply to my last message to carry on, "
                           "or reply *CALL ME* and our care team will help.",
    "intake_in_progress": "We've already started on this. Just reply to my last question and we'll carry on.",
}


def is_wellbeing_user(session: Session, patient: Patient, conversation: Conversation | None) -> bool:
    """They set up health tips (or got one recently) and haven't said STOP. Cheap: Joy's own marker
    first, then Rehabify's cached answer."""
    if not enabled() or patient is None or patient.wellbeing_opted_out_at is not None:
        return False
    try:
        if _redis().exists(user_marker_key(patient.phone_e164)):
            return True
    except Exception:
        pass
    status = _known_status(conversation)
    return _profile(status).get("status") in ("active", "paused", "onboarding")


def _known_status(conversation: Conversation | None) -> dict | None:
    """The wellbeing status Joy already has (the care summary's block, or this chat's cache)."""
    from app.conversation.companion import CARE_KEY

    if conversation is None:
        return None
    cached = (conversation.booking_context or {}).get(CARE_KEY) or {}
    block = (cached.get("data") or {}).get("wellbeing") if isinstance(cached.get("data"), dict) else None
    if isinstance(block, dict):
        return block
    state = (conversation.booking_context or {}).get(WB_KEY)
    status = state.get("status") if isinstance(state, dict) else None
    return status if isinstance(status, dict) else None


def profile_country(conversation: Conversation | None) -> str | None:
    country = _profile(_known_status(conversation)).get("country")
    return str(country) if isinstance(country, str) and len(country) == 2 else None


def symptom_seed(session: Session, patient: Patient | None, conversation: Conversation | None, text: str) -> str | None:
    """A wellbeing user describing pain or a symptom: their words, to start the intake with. None otherwise."""
    raw = " ".join((text or "").split())
    if not raw or raw.casefold().startswith("wb:") or patient is None or not looks_like_symptom_text(raw):
        return None
    return raw if is_wellbeing_user(session, patient, conversation) else None


def _book_offer(session, patient, conversation, state: dict, care_now: dict | None) -> WellbeingReply:
    if care_now is not None:
        return _book_with_own_physio(session, patient, conversation)
    from app.conversation.stage_machine import is_fresh_for_intake, new_episode_refusal

    if not is_fresh_for_intake(session, conversation, patient):
        refusal = new_episode_refusal(session, conversation, patient, allow_abandoned=True)
        if refusal is not None:
            return WellbeingReply(_EPISODE_BLOCKED.get(refusal, _EPISODE_BLOCKED["booking_in_progress"]))
    _save(conversation, {**{k: v for k, v in state.items() if k in ("status", "status_at")}, "step": "book_story"})
    _audit(session, patient, "wellbeing_book_offered")
    return WellbeingReply(BOOK_QUESTION)


def _book_story(conversation, state: dict, raw: str) -> WellbeingReply | None:
    if not raw:
        return None
    _save(conversation, {k: v for k, v in state.items() if k in ("status", "status_at")})
    if _NOT_NOW_RE.fullmatch(raw):
        return WellbeingReply("No problem. If anything changes, just tell me what's going on and I'll help you book.")
    return WellbeingReply("", seed_story=raw[:1500])


def _book_with_own_physio(session, patient, conversation) -> WellbeingReply:
    """A patient in treatment: the companion's "book a visit with my physio" (never the ₦6,000 consultation)."""
    from app.conversation.companion import BTN_OWN, companion_turn

    reply = companion_turn(session, patient, conversation, BTN_OWN, is_greeting=False, offer_free_text=False)
    if reply is None:
        return WellbeingReply("Please reply *book a visit* and I'll ask your physio for your next visit.")
    return WellbeingReply(reply[0], reply[1])
