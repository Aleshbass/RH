from app.error_tracking import init_error_tracking, scrub_breadcrumb, scrub_event, scrub_text


def test_scrub_text_masks_numbers_emails_and_secrets():
    text = scrub_text("Patient +234 806 152 5811 (ada@example.com) /hook?token=abc123&x=1")
    assert "5811" not in text and "ada@example.com" not in text and "abc123" not in text
    assert "[number]" in text and "[email]" in text and "token=[redacted]" in text


def test_scrub_text_caps_long_text():
    assert len(scrub_text("x" * 1000)) <= 301


def test_scrub_event_drops_bodies_vars_and_identity():
    event = {
        "request": {"url": "https://joy/x?code=999", "data": {"message": "my knee"}, "cookies": {"a": "b"}, "headers": {"Authorization": "Bearer s", "Accept": "json"}, "query_string": "code=999"},
        "user": {"id": "1", "email": "a@b.co", "ip_address": "1.2.3.4"},
        "exception": {"values": [{"value": "bad reply for 08061525811", "stacktrace": {"frames": [{"vars": {"text": "my knee hurts"}}]}}]},
        "logentry": {"message": "failed for 08061525811", "params": ["my knee"]},
        "extra": {"body": "my knee"},
    }
    out = scrub_event(event)
    assert "data" not in out["request"] and "cookies" not in out["request"]
    assert "Authorization" not in out["request"]["headers"] and out["request"]["headers"]["Accept"] == "json"
    assert out["request"]["query_string"] == "[redacted]" and "999" not in out["request"]["url"]
    assert out["user"] == {"id": "1"}
    exc = out["exception"]["values"][0]
    assert "08061525811" not in exc["value"] and "vars" not in exc["stacktrace"]["frames"][0]
    assert "params" not in out["logentry"] and "08061525811" not in out["logentry"]["message"]
    assert "extra" not in out


def test_scrub_breadcrumb():
    crumb = scrub_breadcrumb({"message": "sent to 08061525811", "data": {"url": "https://x?pin=1234", "headers": {"a": "b"}, "body": "hi"}})
    assert "08061525811" not in crumb["message"] and "1234" not in crumb["data"]["url"]
    assert "headers" not in crumb["data"] and "body" not in crumb["data"]


def test_off_without_dsn(monkeypatch):
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    assert init_error_tracking("api") is False
