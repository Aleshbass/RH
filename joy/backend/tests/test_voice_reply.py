"""A voice note back when the patient sends one (app/conversation/voice_reply.py). No database."""

from __future__ import annotations

from types import SimpleNamespace

import pytest

from app.conversation import voice_reply
from app.conversation.voice_reply import speakable, text_still_needed


def test_speakable_drops_links_and_formatting():
    spoken, dropped = speakable("Hi 👋 *Tolu*\n1️⃣ Back pain: ₦6,000.\n• Pay here: https://paystack.com/abc ✅")
    assert spoken == "Hi Tolu\n1. Back pain: 6,000 naira.\nPay here:"
    assert dropped  # the link must still go as text


def test_long_replies_are_cut_at_a_sentence():
    spoken, dropped = speakable("This is a sentence. " * 100)
    assert dropped and len(spoken) <= voice_reply.SPEAK_LIMIT and spoken.endswith(".")


@pytest.mark.parametrize("reply, interactive, safety, before, needed", [
    ("How are you feeling today?", None, False, [], False),
    ("Pick one", {"type": "button"}, False, [], True),
    ("Please go to hospital now.", None, True, [], True),
    ("Pay here: https://paystack.com/x", None, False, [], True),
    ("Thanks.", None, False, [{"text": "Choose", "interactive": {"type": "list"}}], True),
])
def test_when_the_text_still_goes(reply, interactive, safety, before, needed):
    assert text_still_needed(reply, interactive=interactive, blocked_by_safety=safety, before=before) is needed


@pytest.fixture
def whatsapp(monkeypatch):
    monkeypatch.setenv("WHATSAPP_ACCESS_TOKEN", "token")
    monkeypatch.setenv("WHATSAPP_PHONE_NUMBER_ID", "123")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test")
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)  # OpenAI path unless a test sets it
    monkeypatch.delenv("ELEVENLABS_LANGUAGES", raising=False)
    monkeypatch.delenv("YARNGPT_API_KEY", raising=False)
    monkeypatch.delenv("YARNGPT_LANGUAGES", raising=False)
    monkeypatch.setenv("DISABLE_WHATSAPP_DELIVERY", "false")
    monkeypatch.delenv("JOY_VOICE_REPLIES", raising=False)
    monkeypatch.delenv("JOY_VOICE_REPLY_LANGUAGES", raising=False)
    monkeypatch.setattr("app.queue.tasks._in_service_window", lambda phone: True)
    monkeypatch.setattr("app.queue.tasks._localized", lambda phone, text: text)
    sent: list[dict] = []
    monkeypatch.setattr("app.queue.tasks._post_message", lambda settings, message: sent.append(message))
    calls: list[tuple[str, dict]] = []

    def post(url, **kwargs):
        calls.append((url, kwargs))
        if url.endswith("/audio/speech"):
            return SimpleNamespace(content=b"OggS" + b"\x00" * 400, raise_for_status=lambda: None)
        return SimpleNamespace(json=lambda: {"id": "media-1"}, raise_for_status=lambda: None)

    monkeypatch.setattr(voice_reply.httpx, "post", post)
    return SimpleNamespace(sent=sent, calls=calls)


def test_a_reply_is_spoken_and_sent_as_a_voice_note(whatsapp):
    assert voice_reply.send_voice_reply("+2348000000001", "Hello, *Ada*. How is your back today?", "en")
    speech = whatsapp.calls[0]
    assert speech[0] == "https://api.openai.com/v1/audio/speech"
    assert speech[1]["json"]["response_format"] == "opus"
    assert speech[1]["json"]["input"] == "Hello, Ada. How is your back today?"
    assert whatsapp.calls[1][1]["data"]["type"] == "audio/ogg"
    assert whatsapp.sent == [{"messaging_product": "whatsapp", "to": "2348000000001", "type": "audio", "audio": {"id": "media-1"}}]


def test_unapproved_languages_get_text(whatsapp):
    assert not voice_reply.send_voice_reply("+2348000000001", "Ẹ kú àárọ̀", "yo")
    assert whatsapp.calls == [] and whatsapp.sent == []


def test_a_speech_failure_sends_nothing(whatsapp, monkeypatch):
    def broken(url, **kwargs):
        raise OSError("down")

    monkeypatch.setattr(voice_reply.httpx, "post", broken)
    assert not voice_reply.send_voice_reply("+2348000000001", "Hello", "en")
    assert whatsapp.sent == []


# ---- the worker ----------------------------------------------------------------------------------

@pytest.fixture
def outbox(monkeypatch):
    from app.queue import worker

    box: list[tuple] = []
    monkeypatch.setattr(worker, "send_whatsapp_text", lambda phone, text: box.append(("text", text)))
    monkeypatch.setattr(worker, "send_whatsapp_interactive", lambda phone, text, interactive, text_sender=None: box.append(("interactive", text)))
    monkeypatch.setattr(worker, "_send_items", lambda phone, items: box.extend(("item", item) for item in items or []))
    return box


def _result(**kwargs):
    return SimpleNamespace(language="en", before=None, blocked_by_safety=False, **kwargs)


def test_a_voice_note_gets_a_voice_note_only(outbox, monkeypatch):
    from app.queue import worker

    spoken = []
    monkeypatch.setattr("app.conversation.voice_reply.send_voice_reply", lambda phone, text, language: spoken.append(text) or True)
    worker._send_reply("+2348000000001", _result(), "How is your back today?", None, voice_in=True)
    assert spoken == ["How is your back today?"]
    assert outbox == []


def test_buttons_still_come_as_text_after_the_voice_note(outbox, monkeypatch):
    from app.queue import worker

    monkeypatch.setattr("app.conversation.voice_reply.send_voice_reply", lambda phone, text, language: True)
    worker._send_reply("+2348000000001", _result(), "Pick a time", {"type": "list"}, voice_in=True)
    assert outbox == [("interactive", "Pick a time")]


def test_text_when_the_voice_note_fails_or_they_typed(outbox, monkeypatch):
    from app.queue import worker

    tried = []
    monkeypatch.setattr("app.conversation.voice_reply.send_voice_reply", lambda phone, text, language: tried.append(text) or False)
    worker._send_reply("+2348000000001", _result(), "Hello", None, voice_in=True)
    worker._send_reply("+2348000000001", _result(), "Typed hello", None, voice_in=False)
    assert tried == ["Hello"]
    assert outbox == [("text", "Hello"), ("text", "Typed hello")]


def _elevenlabs_post(calls, *, fail=False):
    def post(url, **kwargs):
        calls.append((url, kwargs))
        if "elevenlabs.io" in url:
            if fail:
                raise RuntimeError("elevenlabs down")
            return SimpleNamespace(content=b"OggS" + b"\x01" * 400, raise_for_status=lambda: None)
        if url.endswith("/audio/speech"):
            return SimpleNamespace(content=b"OggS" + b"\x00" * 400, raise_for_status=lambda: None)
        return SimpleNamespace(json=lambda: {"id": "media-1"}, raise_for_status=lambda: None)
    return post


@pytest.mark.parametrize("language", ["en", "pcm"])
def test_english_and_pidgin_in_the_owners_adeola(whatsapp, monkeypatch, language):
    # Owner, 12 Nov 2026: Adeola "Warm, Engaging and Soft", not "Warm & Soothing" (t2zuPBtbBvwLINfk1lqx)
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    calls = []
    monkeypatch.setattr(voice_reply.httpx, "post", _elevenlabs_post(calls))
    audio = voice_reply.synthesize("Hello Ada.", language)
    assert audio.startswith(b"OggS\x01")
    url, kwargs = calls[0]
    assert url.endswith("/text-to-speech/tMe86XfyOYDzkWDEk6AQ")
    assert kwargs["params"]["output_format"].startswith("opus_")
    assert kwargs["json"]["model_id"] == "eleven_multilingual_v2"
    assert len(calls) == 1  # OpenAI not called


def test_english_in_coral_when_not_listed(whatsapp, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    monkeypatch.setenv("ELEVENLABS_LANGUAGES", "yo,ha")
    calls = []
    monkeypatch.setattr(voice_reply.httpx, "post", _elevenlabs_post(calls))
    audio = voice_reply.synthesize("Hello Ada.", "en")
    assert audio.startswith(b"OggS\x00")
    assert [url for url, _ in calls] == ["https://api.openai.com/v1/audio/speech"]
    assert calls[0][1]["json"]["voice"] == "coral"


def test_coral_takes_over_when_elevenlabs_fails(whatsapp, monkeypatch):
    # The fallback is Joy's earlier voice (coral), never the rejected Adeola
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    calls = []
    monkeypatch.setattr(voice_reply.httpx, "post", _elevenlabs_post(calls, fail=True))
    audio = voice_reply.synthesize("Hello Ada.", "en")
    assert audio.startswith(b"OggS\x00")
    assert calls[-1][0] == "https://api.openai.com/v1/audio/speech"
    assert calls[-1][1]["json"]["voice"] == "coral"
    assert all("t2zuPBtbBvwLINfk1lqx" not in url for url, _ in calls)


def test_yoruba_and_hausa_use_the_newer_model(whatsapp, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    calls = []
    monkeypatch.setattr(voice_reply.httpx, "post", _elevenlabs_post(calls))
    voice_reply.synthesize("Ẹ kú àárọ̀", "yo")
    assert calls[0][1]["json"]["model_id"] == "eleven_v4" and calls[0][1]["json"]["language_code"] == "yo"


def test_yoruba_and_hausa_are_spoken_only_with_elevenlabs(whatsapp, monkeypatch):
    # Without ElevenLabs: text (OpenAI would sound wrong to a native speaker)
    assert not voice_reply.speaks("yo") and not voice_reply.speaks("ha")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    assert voice_reply.speaks("yo") and voice_reply.speaks("ha")


def test_yoruba_never_falls_back_to_another_voice(whatsapp, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    calls = []
    monkeypatch.setattr(voice_reply.httpx, "post", _elevenlabs_post(calls, fail=True))
    assert voice_reply.synthesize("Ẹ kú àárọ̀", "yo") is None
    assert all("openai.com" not in url for url, _ in calls)


def test_igbo_is_text_without_yarngpt(whatsapp, monkeypatch):
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    assert not voice_reply.speaks("ig")


# ---- YarnGPT: Pidgin, Yoruba, Igbo and Hausa (owner, 25 Dec 2026) ---------------------------------

def _yarngpt(monkeypatch, *, status=200, content=b"OggS" + b"\x02" * 400, headers=None):
    monkeypatch.setenv("YARNGPT_API_KEY", "yarn-test")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "el-test")
    calls: list = []
    others = _elevenlabs_post(calls)

    def post(url, **kwargs):
        if "yarngpt.ai" not in url:
            return others(url, **kwargs)
        calls.append((url, kwargs))
        return voice_reply.httpx.Response(
            200, json={"stream_url": "/api/v1/tts/stream/ticket-1"}, request=voice_reply.httpx.Request("POST", url)
        )

    def get(url, **kwargs):
        calls.append((url, kwargs))
        return voice_reply.httpx.Response(
            status, content=content, headers=headers or {}, request=voice_reply.httpx.Request("GET", url)
        )

    monkeypatch.setattr(voice_reply.httpx, "post", post)
    monkeypatch.setattr(voice_reply.httpx, "get", get)
    return calls


@pytest.mark.parametrize("language", ["pcm", "yo", "ig", "ha"])
def test_nigerian_languages_are_spoken_by_yarngpt(whatsapp, monkeypatch, language):
    calls = _yarngpt(monkeypatch)
    assert voice_reply.speaks(language)
    assert voice_reply.synthesize("Kedu", language).startswith(b"OggS\x02")
    assert [url for url, _ in calls] == [
        "https://api.yarngpt.ai/api/v1/tts/prepare", "https://api.yarngpt.ai/api/v1/tts/stream/ticket-1",
    ]
    assert calls[0][1]["json"] == {"text": "Kedu", "voice": "adaora", "output_format": "opus"}
    assert "headers" not in calls[1][1]  # the key goes to the first request only


def test_english_stays_in_adeola(whatsapp, monkeypatch):
    calls = _yarngpt(monkeypatch)
    assert voice_reply.synthesize("Hello", "en").startswith(b"OggS\x01")
    assert all("yarngpt" not in url for url, _ in calls)


@pytest.mark.parametrize("problem", [{"status": 402}, {"status": 503}, {"headers": {"x-yarn-partial": "1"}}, {"content": b""}])
def test_another_voice_or_text_when_yarngpt_cannot(whatsapp, monkeypatch, problem):
    calls = _yarngpt(monkeypatch, **problem)
    for language in ("pcm", "yo", "ha"):
        assert voice_reply.synthesize("Hello", language).startswith(b"OggS\x01")  # Adeola
    calls.clear()
    assert voice_reply.synthesize("Kedu", "ig") is None  # Igbo: text
    assert all("yarngpt.ai" in url for url, _ in calls)
