"""A voice note back when the patient sends one (owner, 10 Nov 2026).

Joy speaks its reply in Ogg/Opus (what WhatsApp plays as a voice note) in ElevenLabs' Adeola
"Warm, Engaging and Soft" (the owner's pick, 12 Nov 2026) in English, and in YarnGPT's Adaora in
Pidgin, Yoruba, Igbo and Hausa (owner, 25 Dec 2026). If YarnGPT fails or is out of credit, Pidgin,
Yoruba and Hausa use Adeola and Igbo goes as text. English and Pidgin fall back last to OpenAI's
coral voice; the others never do. It uploads the audio to WhatsApp and sends it before any text. The written reply still goes when the
patient needs to tap or read something: buttons, a list, a link, or safety advice. Any failure
falls back to the text alone, so a reply is never lost to a voice problem.

Only languages the owner has approved are spoken (settings.joy_voice_reply_languages); the others
get text.
"""

from __future__ import annotations

import logging
import re

import httpx

from app.config import get_settings
from app.llm import usage

logger = logging.getLogger(__name__)

# WhatsApp voice notes are short; long replies are cut at a sentence and the text is sent too
SPEAK_LIMIT = 1200

_URL_RE = re.compile(r"https?://\S+|www\.\S+", re.I)
_KEYCAP_RE = re.compile(r"([0-9])️?⃣")
_EMOJI_RE = re.compile("[\U0001F300-\U0001FAFF\U00002600-\U000027BF\U0001F000-\U0001F2FF‍️]")
_NAIRA_RE = re.compile(r"₦\s?([\d,]+(?:\.\d+)?)")

_INSTRUCTIONS = (
    "You are Joy, a warm and caring Nigerian healthcare assistant. Speak in a friendly Nigerian English "
    "accent, calmly and clearly, at an easy pace, like a kind care coordinator on a phone call."
)
_PIDGIN_INSTRUCTIONS = (
    "You are Joy, a warm and caring Nigerian healthcare assistant. Speak this Nigerian Pidgin naturally, "
    "with a Nigerian accent, calmly and clearly, like a kind care coordinator on a phone call."
)


def speakable(text: str) -> tuple[str, bool]:
    """(the reply as it should be spoken, whether anything was left out: links or a long tail)."""
    raw = text or ""
    dropped = bool(_URL_RE.search(raw))
    spoken = _URL_RE.sub("", raw)
    spoken = _KEYCAP_RE.sub(r"\1.", spoken)
    spoken = _NAIRA_RE.sub(lambda m: f"{m.group(1)} naira", spoken)
    spoken = _EMOJI_RE.sub("", spoken)
    spoken = re.sub(r"[*_~`]", "", spoken)  # WhatsApp bold, italics and code
    spoken = re.sub(r"^\s*[•\-–]\s*", "", spoken, flags=re.M)
    spoken = re.sub(r"\(\s*\)", "", spoken)
    spoken = re.sub(r"[ \t]+", " ", spoken)
    spoken = re.sub(r"\s*\n\s*\n\s*", "\n\n", spoken).strip()
    if len(spoken) > SPEAK_LIMIT:
        cut = spoken[:SPEAK_LIMIT]
        end = max(cut.rfind(". "), cut.rfind("? "), cut.rfind("! "), cut.rfind("\n"))
        spoken = (cut[: end + 1] if end > SPEAK_LIMIT // 2 else cut).strip()
        dropped = True
    return spoken, dropped


def speaks(language: str | None) -> bool:
    settings = get_settings()
    allowed = {item.strip().lower() for item in (settings.joy_voice_reply_languages or "").split(",") if item.strip()}
    lang = (language or "en").lower()
    # Yoruba, Igbo and Hausa only in a voice that speaks them: OpenAI's would sound wrong to a native speaker
    if _yarngpt_speaks(lang):
        has_voice = True
    elif lang in _NIGERIAN_ONLY:
        has_voice = bool(settings.elevenlabs_api_key) and lang in _LOCAL_LANGUAGE_MODEL
    else:
        has_voice = bool(settings.elevenlabs_api_key or settings.openai_api_key)
    return bool(settings.joy_voice_replies and has_voice and lang in allowed)


# Languages only ElevenLabs' newer model speaks (Igbo isn't supported by ElevenLabs yet)
_LOCAL_LANGUAGE_MODEL = {"yo", "ha"}
# Never spoken by OpenAI's voice
_NIGERIAN_ONLY = {"yo", "ig", "ha"}

_YARNGPT = "https://api.yarngpt.ai"


def _yarngpt_speaks(lang: str) -> bool:
    settings = get_settings()
    listed = {item.strip().lower() for item in (settings.yarngpt_languages or "").split(",") if item.strip()}
    return bool(settings.yarngpt_api_key) and lang in listed


def _yarngpt(text: str) -> bytes | None:
    """The text as written, in YarnGPT's voice, as Ogg/Opus; None if it fails or is out of credit.

    Two requests: a ticket, then the audio (the ticket is the credential, so the key isn't sent
    again). Their queued job route isn't used: it is slow and was failing in December 2026.
    """
    settings = get_settings()
    try:
        ticket = httpx.post(
            f"{_YARNGPT}/api/v1/tts/prepare",
            headers={"Authorization": f"Bearer {settings.yarngpt_api_key}"},
            json={"text": text, "voice": settings.yarngpt_voice, "output_format": "opus"},
            timeout=15.0,
        )
        ticket.raise_for_status()
        path = str(ticket.json().get("stream_url") or "")
        if not path.startswith("/") or path.startswith("//"):
            logger.warning("joy_voice_reply_yarngpt_no_stream")
            return None
        stream = httpx.get(f"{_YARNGPT}{path}", timeout=45.0, follow_redirects=True)
        if getattr(stream, "is_error", False):
            usage.record(provider="yarngpt", model="yarngpt", kind="speak", feature="joy_voice", error=stream)
        if stream.status_code == 402:
            logger.warning("joy_voice_reply_yarngpt_out_of_credit: top up the YarnGPT account")
            return None
        stream.raise_for_status()
        if stream.headers.get("x-yarn-partial"):
            logger.warning("joy_voice_reply_yarngpt_partial")
            return None
    except httpx.HTTPStatusError as error:
        if error.request.method == "POST":  # a refused stream was counted above
            usage.record(provider="yarngpt", model="yarngpt", kind="speak", feature="joy_voice", error=error)
        # The status only: the address holds the ticket
        logger.warning("joy_voice_reply_yarngpt_failed status=%s", error.response.status_code)
        return None
    except Exception as error:
        logger.warning("joy_voice_reply_yarngpt_failed error=%s", type(error).__name__)
        return None
    usage.record(provider="yarngpt", model="yarngpt", kind="speak", feature="joy_voice", characters=len(text))
    audio = stream.content or b""
    if len(audio) <= 100:
        return None
    if audio[:4] != b"OggS":
        from app.queue.voice_notes import _to_ogg_opus

        return _to_ogg_opus(audio)
    return audio


def _elevenlabs(text: str, language: str | None) -> bytes | None:
    """Joy's Nigerian voice (Adeola) from ElevenLabs, as Ogg/Opus; None when not set up or it fails."""
    settings = get_settings()
    if not settings.elevenlabs_api_key:
        return None
    lang = (language or "en").lower()
    model = settings.elevenlabs_local_language_model if lang in _LOCAL_LANGUAGE_MODEL else settings.elevenlabs_model
    try:
        response = httpx.post(
            f"https://api.elevenlabs.io/v1/text-to-speech/{settings.elevenlabs_voice_id}",
            params={"output_format": "opus_48000_64"},  # Ogg/Opus: what WhatsApp plays as a voice note
            headers={"xi-api-key": settings.elevenlabs_api_key},
            json={
                "text": text,
                "model_id": model,
                "voice_settings": {"stability": 0.5, "similarity_boost": 0.8},
                **({"language_code": lang} if lang in _LOCAL_LANGUAGE_MODEL else {}),
            },
            timeout=45.0,
        )
        response.raise_for_status()
    except Exception as error:
        usage.record(provider="elevenlabs", model=model, kind="speak", feature="joy_voice", error=error)
        logger.warning("joy_voice_reply_elevenlabs_failed", exc_info=True)
        return None
    usage.record(provider="elevenlabs", model=model, kind="speak", feature="joy_voice", characters=len(text))
    audio = response.content or b""
    return audio if len(audio) > 100 and audio[:4] == b"OggS" else None


def _elevenlabs_languages() -> set[str]:
    listed = {item.strip().lower() for item in (get_settings().elevenlabs_languages or "").split(",") if item.strip()}
    return listed | _LOCAL_LANGUAGE_MODEL


def synthesize(text: str, language: str | None) -> bytes | None:
    """Ogg/Opus speech for this text, or None.

    Pidgin, Yoruba, Igbo and Hausa use YarnGPT first (YARNGPT_LANGUAGES). Then, and for English,
    ElevenLabs' Adeola speaks the languages in ELEVENLABS_LANGUAGES (all but Igbo). Only English
    and Pidgin fall back to OpenAI (coral).
    """
    settings = get_settings()
    lang = (language or "en").lower()
    if _yarngpt_speaks(lang):
        audio = _yarngpt(text)
        if audio is not None:
            return audio
    if lang in _elevenlabs_languages():
        audio = _elevenlabs(text, lang)
        if audio is not None:
            return audio
    if not settings.openai_api_key or lang in _NIGERIAN_ONLY:
        return None  # Yoruba, Igbo and Hausa never use OpenAI's voice: text instead
    try:
        response = httpx.post(
            "https://api.openai.com/v1/audio/speech",
            headers={"Authorization": f"Bearer {settings.openai_api_key}"},
            json={
                "model": settings.openai_tts_model,
                "voice": settings.openai_tts_voice,
                "input": text,
                "response_format": "opus",
                "instructions": _PIDGIN_INSTRUCTIONS if (language or "").lower() == "pcm" else _INSTRUCTIONS,
            },
            timeout=45.0,
        )
        response.raise_for_status()
    except Exception as error:
        usage.record(provider="openai", model=settings.openai_tts_model, kind="speak", feature="joy_voice", error=error)
        logger.warning("joy_voice_reply_tts_failed", exc_info=True)
        return None
    usage.record(provider="openai", model=settings.openai_tts_model, kind="speak", feature="joy_voice", characters=len(text))
    audio = response.content or b""
    return audio if len(audio) > 100 else None


def _upload(audio: bytes) -> str | None:
    settings = get_settings()
    try:
        upload = httpx.post(
            f"https://graph.facebook.com/v21.0/{settings.whatsapp_phone_number_id}/media",
            headers={"Authorization": f"Bearer {settings.whatsapp_access_token}"},
            data={"messaging_product": "whatsapp", "type": "audio/ogg"},
            files={"file": ("joy.ogg", audio, "audio/ogg")},
            timeout=30.0,
        )
        upload.raise_for_status()
        return str(upload.json().get("id") or "") or None
    except Exception:
        logger.warning("joy_voice_reply_upload_failed", exc_info=True)
        return None


def send_voice_reply(phone: str, text: str, language: str | None) -> bool:
    """Speak this reply as a WhatsApp voice note. True only if it was sent."""
    from app.queue.tasks import _in_service_window, _localized, _post_message

    settings = get_settings()
    if not speaks(language) or settings.disable_whatsapp_delivery:
        return False
    if not settings.whatsapp_access_token or not settings.whatsapp_phone_number_id or not _in_service_window(phone):
        return False
    spoken, _ = speakable(_localized(phone, text))
    if len(spoken) < 2:
        return False
    with usage.scope(phone=phone):
        audio = synthesize(spoken, language)
    media_id = _upload(audio) if audio else None
    if not media_id:
        return False
    message = {"messaging_product": "whatsapp", "to": phone.lstrip("+"), "type": "audio", "audio": {"id": media_id}}
    try:
        _post_message(settings, message)
    except Exception:
        logger.warning("joy_voice_reply_send_failed", exc_info=True)
        return False
    logger.info("joy_voice_reply_sent chars=%d", len(spoken))
    return True


def text_still_needed(reply: str, *, interactive: dict | None, blocked_by_safety: bool, before: list[dict] | None) -> bool:
    """Whether the written reply must go too: something to tap or read, or safety advice."""
    if interactive or blocked_by_safety:
        return True
    texts = [str(item.get("text") or "") for item in (before or []) if isinstance(item, dict)]
    if any(item.get("interactive") for item in (before or []) if isinstance(item, dict)):
        return True
    _, dropped = speakable("\n\n".join([*texts, reply or ""]))
    return dropped
