"""Joy Wellbeing delivery (app/queue/wellbeing_delivery.py): RH's batch endpoint, the send-path
choice (free first, then the wellbeing template, never the generic one), the daily cap, status
tracking and the reports back to RH."""

from __future__ import annotations

import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.queue import tasks
from app.queue import wellbeing_delivery as wd
from tests.wellbeing_fakes import FakeRedis, FakeRH


@pytest.fixture
def settings(monkeypatch):
    value = Settings(joy_wellbeing=True, rh_event_hmac_secret="evt-secret", whatsapp_update_template="joy_update")
    monkeypatch.setattr("app.config.get_settings", lambda: value)
    return value


@pytest.fixture
def fake_redis(monkeypatch):
    fake = FakeRedis()
    monkeypatch.setattr(tasks, "_redis", lambda: fake)
    return fake


def _item(**overrides) -> dict:
    item = {
        "send_id": "send-1", "patient_id": "rh-wb-1", "kind": "tip", "text": "Drink a glass of water now 💧",
        "buttons": [{"id": "wb:done:send-1", "title": "Done"}], "media": None, "allow_paid": False,
        "template": None, "replies": {"wb:done:send-1": "Well done!"},
        "expires_at": int(time.time() * 1000) + 3_600_000,
    }
    item.update(overrides)
    return item


# ── RH -> Joy batch endpoint ────────────────────────────────────────────────────────────────
def _post_batch(client, items, *, secret="evt-secret", timestamp=None, batch_id="batch-1"):
    body = json.dumps({"batch_id": batch_id, "items": items})
    ts = timestamp or str(int(time.time()))
    signature = hmac.new(secret.encode(), "\n".join([ts, batch_id, body]).encode(), hashlib.sha256).hexdigest()
    return client.post("/api/integrations/rh/wellbeing/batch", content=body, headers={
        "Content-Type": "application/json", "X-RH-Event-Timestamp": ts, "X-RH-Event-Signature": signature,
    })


@pytest.fixture
def api(settings, fake_redis):
    from app.main import app

    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()


def test_a_signed_batch_is_queued_once_on_its_own_queue(api, fake_redis):
    response = _post_batch(api, [_item(), _item(send_id="send-2", text="Stretch for a minute")])
    assert response.status_code == 200 and response.json() == {"accepted": 2}
    queued = [json.loads(raw) for raw in fake_redis.lists[tasks.WELLBEING_OUT_QUEUE]]
    assert {q["send_id"] for q in queued} == {"send-1", "send-2"}
    assert queued[-1]["replies"] == {"wb:done:send-1": "Well done!"}
    # Never on a transactional queue
    for queue in tasks.OUTBOUND_TEXT_QUEUES:
        assert not fake_redis.lists.get(queue)
    # The same send again (a retry from RH) is not queued twice
    again = _post_batch(api, [_item()], batch_id="batch-2")
    assert again.json() == {"accepted": 0}
    assert len(fake_redis.lists[tasks.WELLBEING_OUT_QUEUE]) == 2


def test_a_bad_or_stale_signature_is_refused(api, fake_redis):
    assert _post_batch(api, [_item()], secret="wrong").status_code == 401
    assert _post_batch(api, [_item()], timestamp=str(int(time.time()) - 600)).status_code == 401
    assert not fake_redis.lists.get(tasks.WELLBEING_OUT_QUEUE)


def test_invalid_items_are_dropped_and_buttons_must_be_namespaced(api, fake_redis):
    response = _post_batch(api, [
        _item(send_id="ok-1", buttons=[{"id": "done", "title": "Done"}, {"id": "wb:some:ok-1", "title": "Some"}]),
        _item(send_id="bad id with spaces"),
        _item(send_id="no-text", text=""),
    ])
    assert response.json() == {"accepted": 1}
    queued = json.loads(fake_redis.lists[tasks.WELLBEING_OUT_QUEUE][0])
    assert queued["buttons"] == [{"id": "wb:some:ok-1", "title": "Some"}]


def test_nothing_is_queued_while_wellbeing_is_off(api, fake_redis, settings):
    settings.joy_wellbeing = False
    response = _post_batch(api, [_item()])
    assert response.json() == {"accepted": 0, "disabled": True}
    assert not fake_redis.lists.get(tasks.WELLBEING_OUT_QUEUE)


# ── what goes to Meta ───────────────────────────────────────────────────────────────────────
def test_the_template_carries_show_and_pause_payloads():
    message = tasks.wellbeing_template_message("+2348000009101", {"name": "joy_tip_v1", "language": "en", "params": ["Ada", "a\nmulti  line tip"]}, "send-9")
    template = message["template"]
    assert template["name"] == "joy_tip_v1" and template["language"] == {"code": "en"}
    body, show, pause = template["components"]
    assert [p["text"] for p in body["parameters"]] == ["Ada", "a multi line tip"]
    assert show == {"type": "button", "sub_type": "quick_reply", "index": "0",
                    "parameters": [{"type": "payload", "payload": "wb:show:send-9"}]}
    assert pause["parameters"][0]["payload"] == "wb:pause:send-9" and pause["index"] == "1"


def test_invite_and_reengage_templates_get_their_own_second_button():
    invite = tasks.wellbeing_template_message("+2348000009101", {"name": "joy_wellbeing_invite", "params": ["Ada"], "kind": "invite"}, "s-1")
    reengage = tasks.wellbeing_template_message("+2348000009101", {"name": "joy_wellbeing_reengage", "params": ["Ada"], "kind": "reengage"}, "s-2")
    assert invite["template"]["components"][2]["parameters"][0]["payload"] == "wb:noinvite:s-1"
    assert reengage["template"]["components"][2]["parameters"][0]["payload"] == "wb:stop:s-2"
    assert "kind" not in invite["template"]


def _capture_graph(monkeypatch, settings):
    posted: list[dict] = []

    def fake_post(url, *, headers, json, timeout):
        posted.append(json)
        return httpx.Response(200, json={"messages": [{"id": f"wamid.{len(posted)}"}]}, request=httpx.Request("POST", url))

    settings.whatsapp_access_token, settings.whatsapp_phone_number_id = "token", "123"
    settings.disable_whatsapp_delivery = False
    monkeypatch.setattr(tasks, "get_settings", lambda: settings)
    monkeypatch.setattr(tasks.httpx, "post", fake_post)
    return posted


def test_free_form_content_is_sent_as_written_with_its_media_and_buttons(monkeypatch, settings, fake_redis):
    posted = _capture_graph(monkeypatch, settings)
    monkeypatch.setattr(tasks, "_localized", lambda phone, text: "TRANSLATED")  # must never be used
    wamid = tasks.send_wellbeing_message(
        "+2348000009101", "Stand up and stretch.", buttons=[{"id": "wb:done:s1", "title": "Done ✅"}],
        media={"type": "image", "url": "https://media.example/stretch.jpg", "caption": "Stretch"}, ref="s1",
    )
    image, text = posted
    assert image["type"] == "image" and image["image"] == {"link": "https://media.example/stretch.jpg", "caption": "Stretch"}
    assert text["type"] == "interactive" and text["interactive"]["body"]["text"] == "Stand up and stretch."
    assert text["interactive"]["action"]["buttons"][0]["reply"]["id"] == "wb:done:s1"
    assert wamid == "wamid.2"
    assert tasks.outbound_ref("wamid.2") == "s1" and tasks.outbound_sent_as("wamid.2") == "interactive"
    assert tasks.outbound_ref("wamid.1") is None  # the picture isn't tracked as the send


def test_the_wellbeing_template_never_becomes_the_generic_update_template(monkeypatch, settings, fake_redis):
    posted = _capture_graph(monkeypatch, settings)
    tasks.send_wellbeing_template("+2348000009101", {"name": "joy_tip_v1", "language": "en", "params": ["Hi"]}, "s2")
    assert [m["template"]["name"] for m in posted] == ["joy_tip_v1"]
    assert all(m["template"]["name"] != settings.whatsapp_update_template for m in posted)


def test_old_plain_outbound_records_still_read(fake_redis):
    fake_redis.keys["joy:wa_out:wamid.old"] = "template"
    assert tasks.outbound_sent_as("wamid.old") == "template"
    assert tasks.outbound_ref("wamid.old") is None
    tasks._remember_outbound("wamid.new", "text")
    assert tasks.outbound_sent_as("wamid.new") == "text" and tasks.outbound_ref("wamid.new") is None


def test_send_whatsapp_text_takes_a_ref_and_returns_the_wamid(monkeypatch, settings, fake_redis):
    _capture_graph(monkeypatch, settings)
    monkeypatch.setattr(tasks, "_in_service_window", lambda phone: True)
    assert tasks.send_whatsapp_text("+2348000009101", "Hello", ref="s7") == "wamid.1"
    assert tasks.outbound_ref("wamid.1") == "s7"


# ── status webhook and reports ──────────────────────────────────────────────────────────────
def _status(wamid, status, **extra):
    return {"id": wamid, "status": status, "timestamp": "1800000000", "recipient_id": "2348000009101", **extra}


def test_delivered_read_and_pricing_are_reported_once(settings, fake_redis):
    tasks._remember_outbound("wamid.t1", "template", "send-5")
    pricing = {"billable": True, "pricing_model": "PMP", "category": "marketing"}
    wd.record_status(_status("wamid.t1", "delivered", pricing=pricing), fake_redis)
    wd.record_status(_status("wamid.t1", "delivered", pricing=pricing), fake_redis)  # Meta repeats itself
    wd.record_status(_status("wamid.t1", "read"), fake_redis)
    wd.record_status(_status("wamid.other", "read"), fake_redis)  # not a wellbeing message
    reports = [json.loads(r) for r in reversed(fake_redis.lists[wd.REPORTS_KEY])]
    assert [(r["send_id"], r["status"]) for r in reports] == [("send-5", "delivered"), ("send-5", "read")]
    assert reports[0]["billable"] is True and reports[0]["pricing_category"] == "marketing"
    assert reports[0]["at"] == 1_800_000_000_000


def test_a_failed_status_carries_metas_error_code(settings, fake_redis):
    tasks._remember_outbound("wamid.t2", "template", "send-6")
    wd.record_status(_status("wamid.t2", "failed", errors=[{"code": 131050, "title": "User stopped marketing"}]), fake_redis)
    report = json.loads(fake_redis.lists[wd.REPORTS_KEY][0])
    assert report["status"] == "failed" and report["error_code"] == "131050"


def test_the_webhook_passes_statuses_on(monkeypatch):
    seen = []
    monkeypatch.setattr("app.queue.wellbeing_delivery.record_status", lambda status, client=None: seen.append(status["status"]))
    monkeypatch.setattr("app.api.webhooks.whatsapp.enqueue_delivery_failure", lambda *a, **k: True)
    from app.api.webhooks.whatsapp import _failed_delivery, _wellbeing_status

    for status in (_status("w1", "delivered"), _status("w1", "failed")):
        _failed_delivery(status)
        _wellbeing_status(status)
    assert seen == ["delivered", "failed"]


def test_reports_are_posted_in_batches_and_kept_when_rh_is_down(settings, fake_redis):
    for n in range(150):
        wd.push_report({"send_id": f"s{n}", "status": "sent", "at": n}, fake_redis)
    rh = FakeRH()
    rh.fail_reports = True
    assert wd.flush_reports_once(client=fake_redis, rh=rh) == 0
    assert fake_redis.llen(wd.REPORTS_KEY) == 150  # nothing lost
    rh.fail_reports = False
    assert wd.flush_reports_once(client=fake_redis, rh=rh) == 100
    assert [r["send_id"] for r in rh.reports[0][:2]] == ["s0", "s1"]  # oldest first
    assert wd.flush_reports_once(client=fake_redis, rh=rh) == 50
    assert fake_redis.llen(wd.REPORTS_KEY) == 0


# ── deliver(): the path choice and every skip (database-backed) ─────────────────────────────
@pytest.fixture
def wb_patient(db_session):
    from app.models.patient import Patient
    from app.models.rh_identity_mapping import RHIdentityMapping

    patient = Patient(phone_e164="+2348000009101", name="Test Patient")
    db_session.add(patient)
    db_session.flush()
    db_session.add(RHIdentityMapping(persona="patient", joy_person_id=patient.id, rh_record_id="rh-wb-1"))
    db_session.flush()
    return patient


class Sent:
    def __init__(self):
        self.messages: list[tuple] = []
        self.templates: list[tuple] = []

    def message(self, phone, text, *, buttons=None, media=None, ref=None):
        self.messages.append((phone, text, buttons, media, ref))
        return "wamid.free"

    def template(self, phone, template, send_id):
        self.templates.append((phone, template["name"], send_id))
        return "wamid.tpl"


def _deliver(db_session, fake_redis, item, now=None):
    sent = Sent()
    report = wd.deliver(item, session=db_session, client=fake_redis, now=now, send_message=sent.message, send_template=sent.template)
    return report, sent


def _open_window(fake_redis, phone="+2348000009101"):
    fake_redis.keys[f"joy:wa_window:{phone.lstrip('+')}"] = "1"


def test_inside_the_window_the_tip_goes_free_form(db_session, wb_patient, settings, fake_redis):
    _open_window(fake_redis)
    report, sent = _deliver(db_session, fake_redis, _item())
    assert report["status"] == "sent" and report["path"] == "free_form" and report["wamid"] == "wamid.free"
    assert sent.messages[0][1] == "Drink a glass of water now 💧" and sent.messages[0][4] == "send-1"
    assert not sent.templates
    # Counted as today's proactive message, remembered as the last stream, and its replies kept
    assert fake_redis.get("joy:last_proactive:2348000009101") == "wellbeing"
    assert fake_redis.get("joy:wb_last:2348000009101") == "send-1"
    assert json.loads(fake_redis.get("joy:wb_replies:send-1")) == {"wb:done:send-1": "Well done!"}
    # A second tip the same day yields to the cap
    report2, sent2 = _deliver(db_session, fake_redis, _item(send_id="send-2"))
    assert report2 == {"send_id": "send-2", "status": "skipped", "skip_reason": "daily_cap", "at": report2["at"]}
    assert not sent2.messages


def test_outside_the_window_a_paid_send_uses_its_template_and_keeps_the_content(db_session, wb_patient, settings, fake_redis):
    item = _item(allow_paid=True, template={"name": "joy_tip_v1", "language": "en", "params": ["Ada"]})
    report, sent = _deliver(db_session, fake_redis, item)
    assert report["status"] == "sent" and report["path"] == "template" and report["template"] == "joy_tip_v1"
    assert sent.templates == [("+2348000009101", "joy_tip_v1", "send-1")]
    assert json.loads(fake_redis.get("joy:wb_pending:send-1"))["text"] == item["text"]


def test_outside_the_window_without_a_paid_template_it_is_skipped(db_session, wb_patient, settings, fake_redis):
    for item in (_item(), _item(allow_paid=True, template=None), _item(allow_paid=False, template={"name": "joy_tip_v1"})):
        report, sent = _deliver(db_session, fake_redis, item)
        assert report["skip_reason"] == "window_closed"
        assert not sent.messages and not sent.templates


def test_a_redis_error_on_the_window_means_skip_not_open(db_session, wb_patient, settings):
    broken = FakeRedis(broken={"exists"})
    report, sent = _deliver(db_session, broken, _item(allow_paid=True, template={"name": "joy_tip_v1"}))
    assert report["skip_reason"] == "window_unknown" and not sent.messages and not sent.templates


def test_skips_expired_opted_out_unknown_and_busy(db_session, wb_patient, settings, fake_redis):
    from app.models.conversation import Conversation, Message
    from app.models.types import PatientPhase, Persona

    _open_window(fake_redis)
    past = int(time.time() * 1000) - 1000
    assert _deliver(db_session, fake_redis, _item(expires_at=past))[0]["skip_reason"] == "expired"
    assert _deliver(db_session, fake_redis, _item(patient_id="rh-nobody"))[0]["skip_reason"] == "unknown_patient"

    conversation = Conversation(person_id=wb_patient.id, persona=Persona.PATIENT, phase=PatientPhase.FIRST_CONTACT,
                                booking_substate="rh_awaiting_slot")
    db_session.add(conversation)
    db_session.flush()
    db_session.add(Message(conversation_id=conversation.id, role="user", text="10am please"))
    db_session.flush()
    assert _deliver(db_session, fake_redis, _item())[0]["skip_reason"] == "booking"
    conversation.booking_substate = None
    conversation.human_takeover = True
    assert _deliver(db_session, fake_redis, _item())[0]["skip_reason"] == "human_takeover"
    conversation.human_takeover = False
    conversation.stage = "MEDICAL_ESCALATION"
    assert _deliver(db_session, fake_redis, _item())[0]["skip_reason"] == "escalation"
    conversation.stage = "STORY_CAPTURE"
    conversation.booking_context = {"check_in": {"step": "pain", "started_at": datetime.now(timezone.utc).isoformat()}}
    assert _deliver(db_session, fake_redis, _item())[0]["skip_reason"] == "check_in"
    conversation.booking_context = {}
    wb_patient.wellbeing_opted_out_at = datetime.now(timezone.utc)
    assert _deliver(db_session, fake_redis, _item())[0]["skip_reason"] == "opted_out"
    wb_patient.wellbeing_opted_out_at = None
    assert _deliver(db_session, fake_redis, _item())[0]["status"] == "sent"


def test_an_abandoned_booking_step_does_not_block_tips_forever(db_session, wb_patient, settings, fake_redis):
    from app.models.conversation import Conversation, Message
    from app.models.types import PatientPhase, Persona

    _open_window(fake_redis)
    conversation = Conversation(person_id=wb_patient.id, persona=Persona.PATIENT, phase=PatientPhase.FIRST_CONTACT,
                                booking_substate="rh_awaiting_payment_email")
    db_session.add(conversation)
    db_session.flush()
    db_session.add(Message(conversation_id=conversation.id, role="user", text="ok",
                           created_at=datetime.now(timezone.utc) - timedelta(days=5)))
    db_session.flush()
    assert _deliver(db_session, fake_redis, _item())[0]["status"] == "sent"


def test_other_proactive_messages_today_mean_the_tip_waits(db_session, wb_patient, settings, fake_redis):
    from app.queue.proactive import mark_proactive

    _open_window(fake_redis)
    mark_proactive(wb_patient.phone_e164, "exercise", client=fake_redis)  # today's exercise reminder
    report, sent = _deliver(db_session, fake_redis, _item())
    assert report["skip_reason"] == "daily_cap" and not sent.messages
    assert fake_redis.get("joy:last_proactive:2348000009101") == "exercise"


def test_the_queue_worker_reports_each_outcome(db_session, wb_patient, settings, fake_redis, monkeypatch):
    _open_window(fake_redis)
    sent = Sent()
    monkeypatch.setattr(tasks, "send_wellbeing_message", sent.message)
    assert tasks.enqueue_wellbeing_item(_item())
    assert wd.process_wellbeing_out_once(client=fake_redis, session=db_session) is True
    assert wd.process_wellbeing_out_once(client=fake_redis, session=db_session) is False
    reports = [json.loads(r) for r in fake_redis.lists[wd.REPORTS_KEY]]
    assert [(r["send_id"], r["status"]) for r in reports] == [("send-1", "sent")]
    assert len(sent.messages) == 1
