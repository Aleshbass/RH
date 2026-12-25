"""What Joy's AI used, queued and posted to RH for Admin › AI usage (app/llm/usage.py)."""

from __future__ import annotations

import json

import httpx
import pytest

from app.config import Settings
from app.integrations.rh_client import RHIntegrationError
from app.llm import usage
from app.llm.gemini_client import OpenAIClient
from tests.wellbeing_fakes import FakeRedis

PHONE = "+2348030000000"


@pytest.fixture
def queue(monkeypatch):
    value = Settings(rh_convex_gateway_base_url="https://rh.test", rh_convex_gateway_hmac_secret="s", openai_api_key="k",
                     openai_text_model="gpt-5.4-mini", openai_fallback_models="gpt-4.1-mini")
    monkeypatch.setattr("app.config.get_settings", lambda: value)
    fake = FakeRedis()
    monkeypatch.setattr("app.queue.tasks._redis", lambda: fake)
    return fake


def lines(queue) -> list[dict]:
    return [json.loads(raw) for raw in reversed(queue.lists.get(usage.USAGE_KEY, []))]


def answer(status: int, body: dict) -> httpx.Response:
    return httpx.Response(status, json=body, request=httpx.Request("POST", "https://api.openai.com"))


def test_a_reply_counts_its_tokens_for_the_person_who_wrote(queue, monkeypatch):
    body = {
        "choices": [{"message": {"content": '{"reply_text": "Hi", "language": "en"}'}}],
        "usage": {"prompt_tokens": 900, "completion_tokens": 40, "prompt_tokens_details": {"cached_tokens": 700}},
    }
    monkeypatch.setattr(httpx, "post", lambda *a, **k: answer(200, body))
    with usage.scope(phone=PHONE):
        assert OpenAIClient(Settings(openai_api_key="k")).complete("rules", "my back hurts").reply_text == "Hi"
    [line] = lines(queue)
    assert (line["feature"], line["phone"], line["input_tokens"], line["cached_tokens"], line["output_tokens"]) == ("joy_chat", PHONE, 900, 700, 40)
    assert line["failed"] is False
    assert "back hurts" not in json.dumps(line)


def test_no_credit_left_is_told_apart_from_too_busy(queue, monkeypatch):
    replies = [answer(429, {"error": {"code": "rate_limit_exceeded"}}), answer(429, {"error": {"code": "insufficient_quota"}})]
    monkeypatch.setattr(httpx, "post", lambda *a, **k: replies.pop(0))
    with pytest.raises(RuntimeError):
        OpenAIClient(Settings(openai_api_key="k")).complete("rules", "hello")
    assert [(line["failed"], line["out_of_credit"]) for line in lines(queue)] == [(True, False), (True, True)]


def test_scope_ends_with_the_turn(queue):
    with usage.scope(phone=PHONE, feature="joy_translate"):
        usage.record(provider="openai", model="m", kind="text")
    usage.record(provider="openai", model="m", kind="text")
    assert [(line["feature"], line["phone"]) for line in lines(queue)] == [("joy_translate", PHONE), ("joy_chat", None)]


def test_a_broken_queue_never_breaks_a_reply(queue):
    queue.broken = {"lpush"}
    usage.record(provider="openai", model="m", kind="text")


class Gateway:
    def __init__(self, error: Exception | None = None):
        self.error, self.sent = error, []

    def call(self, operation, payload):
        if self.error:
            raise self.error
        self.sent.append((operation, payload["items"]))


def test_batches_go_oldest_first_and_wait_when_rh_is_down(queue):
    for n in range(3):
        usage.record(provider="yarngpt", model="yarngpt", kind="speak", characters=n + 1)
    down = Gateway(RHIntegrationError("DEPENDENCY_UNAVAILABLE", "down", retryable=True))
    assert usage.flush_once(client=queue, gateway=down) == 0
    assert len(lines(queue)) == 3
    up = Gateway()
    assert usage.flush_once(client=queue, gateway=up) == 3
    [(operation, items)] = up.sent
    assert operation == "ai_usage" and [i["characters"] for i in items] == [1, 2, 3]
    assert lines(queue) == []
