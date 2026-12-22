"""Typed, signed client for RH's versioned Joy integration API.

This module is deliberately not connected to the WhatsApp turn handler yet. A later slice
will replace local operational writes only after the RH endpoint and contract tests deploy.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Literal
from uuid import uuid4

import httpx

logger = logging.getLogger(__name__)


class RHIntegrationError(RuntimeError):
    """A stable error returned by, or preventing a call to, RH."""

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class RHActor:
    persona: Literal["patient", "physiotherapist", "family", "admin", "partner"]
    sender_phone: str
    rh_user_id: str | None = None
    persona_session_id: str | None = None

    def as_payload(self) -> dict[str, str]:
        payload = {"persona": self.persona, "sender_phone": self.sender_phone}
        if self.rh_user_id:
            payload["rh_user_id"] = self.rh_user_id
        if self.persona_session_id:
            payload["persona_session_id"] = self.persona_session_id
        return payload


@dataclass(frozen=True)
class PatientResolution:
    resolution: Literal["EXISTING", "CREATED", "NOT_FOUND", "AMBIGUOUS"]
    patient_id: str | None = None
    display_name: str | None = None
    # A website account uses this number but isn't linked yet (Joy offers "reply LINK").
    account_link_available: bool = False
    account_email_hint: str | None = None


@dataclass(frozen=True)
class RHReferralContext:
    """Verified, patient-facing referral context returned by RH only."""

    resolution: Literal["MATCH", "NOT_FOUND", "MISMATCH", "CONFLICT"]
    referral: dict[str, Any] | None = None


@dataclass(frozen=True)
class RHPartnerAttribution:
    resolution: Literal["MATCH", "NOT_FOUND", "CONFLICT"]
    partner_id: str | None = None
    partner_name: str | None = None
    public_code: str | None = None

@dataclass(frozen=True)
class PhysiotherapistResolution:
    resolution: Literal["MATCH", "NO_MATCH", "INELIGIBLE", "AMBIGUOUS"]
    physiotherapist_id: str | None = None
    rh_user_id: str | None = None
    display_name: str | None = None
    capabilities: dict[str, Any] | None = None


@dataclass(frozen=True)
class PolicyDocument:
    policy_id: str
    version: str
    url: str
    content_sha256: str
    effective_at: str | None
    acceptance_text: str
    language: str
    approval_status: str

    @property
    def is_approved(self) -> bool:
        return self.approval_status == "APPROVED"


@dataclass(frozen=True)
class RHMatch:
    physiotherapist_id: str
    display_name: str | None
    specialties: list[str]
    service_modes: list[str]
    amount_kobo: int
    match_reasons: list[str]
    distance_km: float | None = None  # from the patient's shared pin, when both locations are known
    # Ranked matching (convex/joyMatching.ts) only
    next_slot_start: int | None = None  # ms, the physio's first free time in the window
    next_slot_end: int | None = None
    specialty_label: str | None = None
    photo_url: str | None = None  # their own uploaded photo; absent when they haven't added one
    languages: list[str] | None = None


@dataclass(frozen=True)
class RHBooking:
    booking_id: str
    booking_status: str
    payment_status: str
    amount_kobo: int
    hold_expires_at: int | None = None


@dataclass(frozen=True)
class RHPaymentInitialization:
    booking_id: str
    reference: str
    authorization_url: str
    payment_status: str


class RHConvexReadClient:
    """A capability-limited, signed read path to RH Convex.

    This is not a Convex admin/client token. The remote HTTP gateway accepts
    only four fixed query projections and has no mutation routes under this
    credential.
    """

    def __init__(self, base_url: str, hmac_secret: str, *, client: httpx.Client | None = None) -> None:
        if not base_url or not hmac_secret:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex read credentials are not configured")
        self.base_url = base_url.rstrip("/")
        self.hmac_secret = hmac_secret.encode("utf-8")
        self.client = client or httpx.Client(timeout=10.0)

    def query(self, operation: Literal["resolve_physiotherapist", "find_matches", "availability", "get_booking"], payload: dict[str, Any]) -> Any:
        path = f"/joy-read/{operation}"
        raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        timestamp = str(int(time.time()))
        nonce = str(uuid4())
        signature = hmac.new(
            self.hmac_secret,
            "\n".join(["POST", path, timestamp, nonce, raw_body.decode("utf-8")]).encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        try:
            response = self.client.post(
                f"{self.base_url}{path}", content=raw_body,
                headers={
                    "Content-Type": "application/json",
                    "X-Joy-Gateway-Timestamp": timestamp,
                    "X-Joy-Gateway-Nonce": nonce,
                    "X-Joy-Gateway-Signature": signature,
                },
            )
        except httpx.HTTPError as error:
            raise RHIntegrationError("DEPENDENCY_UNAVAILABLE", "RH Convex read service is unavailable", retryable=True) from error
        if not response.is_success:
            raise RHIntegrationError("RH_READ_REQUEST_FAILED", "RH Convex read service rejected the request", retryable=response.status_code >= 500)
        try:
            data = response.json()
        except ValueError as error:
            raise RHIntegrationError("INVALID_RESPONSE", "RH Convex read service returned invalid JSON", retryable=True) from error
        return data


_GATEWAY_TIMEOUTS: dict[str, float] = {"find_matches": 25.0}
_GATEWAY_CODE_RE = re.compile(r"^[A-Z][A-Z0-9_]{2,63}$")


def _gateway_error_code(response: httpx.Response) -> str | None:
    """The reason code in RH's error body ({"code": "SLOT_TAKEN"}), when it sent one."""
    try:
        body = response.json()
    except ValueError:
        return None
    code = body.get("code") if isinstance(body, dict) else None
    return code if isinstance(code, str) and _GATEWAY_CODE_RE.fullmatch(code) else None


class RHConvexGatewayClient:
    """Signed, allowlisted Joy -> RH Convex operational gateway.

    This client intentionally has no facility for choosing a Convex function
    name. ``operation`` is restricted by RH's HTTP actions and every request
    has a nonce, so this credential cannot become a database/admin key.
    """

    def __init__(self, base_url: str, hmac_secret: str, *, client: httpx.Client | None = None) -> None:
        if not base_url or not hmac_secret:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway credentials are not configured")
        self.base_url = base_url.rstrip("/")
        self.hmac_secret = hmac_secret.encode("utf-8")
        self.client = client or httpx.Client(timeout=10.0)

    def call(self, operation: str, payload: dict[str, Any]) -> Any:
        path = f"/joy-integration/{operation}"
        raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        timestamp = str(int(time.time()))
        nonce = str(uuid4())
        signature = hmac.new(
            self.hmac_secret,
            "\n".join(["POST", path, timestamp, nonce, raw_body.decode("utf-8")]).encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()
        try:
            response = self.client.post(
                f"{self.base_url}{path}", content=raw_body,
                headers={
                    "Content-Type": "application/json",
                    "X-Joy-Gateway-Timestamp": timestamp,
                    "X-Joy-Gateway-Nonce": nonce,
                    "X-Joy-Gateway-Signature": signature,
                },
                # Matching ranks every listed physio's free times: it can take longer than 10 s
                # (12 Nov 2026: 10.6 s, and the patient was told "can't reach booking")
                timeout=_GATEWAY_TIMEOUTS.get(operation, httpx.USE_CLIENT_DEFAULT),
            )
        except httpx.HTTPError as error:
            raise RHIntegrationError("DEPENDENCY_UNAVAILABLE", "RH Convex booking service is unavailable", retryable=True) from error
        if not response.is_success:
            code = "RH_CONVEX_GATEWAY_REJECTED"
            if response.status_code == 401:
                code = "RH_CONVEX_GATEWAY_UNAUTHORIZED"
            elif response.status_code == 409:
                code = "RH_CONVEX_GATEWAY_CONFLICT"
            # RH names the reason (SLOT_TAKEN, PROVIDER_NOT_ELIGIBLE, HOLD_EXPIRED...): keep it, so
            # Joy can tell the patient the truth and staff can see why
            reason = _gateway_error_code(response)
            if reason and response.status_code != 401:
                code = reason
            logger.warning("joy_convex_gateway_failed operation=%s status=%s code=%s", operation, response.status_code, code)
            raise RHIntegrationError(code, "RH Convex booking service rejected the request", retryable=response.status_code >= 500)
        try:
            return response.json()
        except ValueError as error:
            raise RHIntegrationError("INVALID_RESPONSE", "RH Convex booking service returned invalid JSON", retryable=True) from error


class RHClient:
    _circuit_open_until: dict[str, float] = {}
    _consecutive_failures: dict[str, int] = {}
    _failure_threshold = 3
    _cooldown_seconds = 30.0
    def __init__(self, base_url: str, key_id: str, hmac_secret: str, *, client: httpx.Client | None = None, read_client: RHConvexReadClient | None = None, gateway_client: RHConvexGatewayClient | None = None) -> None:
        if not base_url or not key_id or not hmac_secret:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH integration credentials are not configured")
        self.base_url = base_url.rstrip("/")
        self.key_id = key_id
        self.hmac_secret = hmac_secret.encode("utf-8")
        # Payment initialization may include a cold local Next.js route and a
        # Paystack round trip. The API can complete just after a 20-second
        # client deadline, leaving RH with a successful payment attempt while
        # Joy reports a false failure. Keep connection/pool limits bounded,
        # but allow the payment read to finish.
        self.client = client or httpx.Client(
            timeout=httpx.Timeout(connect=10.0, read=60.0, write=20.0, pool=10.0)
        )
        self.read_client = read_client
        self.gateway_client = gateway_client

    @property
    def uses_direct_convex_gateway(self) -> bool:
        return self.gateway_client is not None

    def _gateway(self, operation: str, payload: dict[str, Any]) -> Any:
        if self.gateway_client is None:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway is not configured")
        return self.gateway_client.call(operation, payload)

    @staticmethod
    def _canonical(method: str, path: str, timestamp: str, request_id: str, idempotency_key: str, actor_context: str, raw_body: bytes) -> bytes:
        body_hash = hashlib.sha256(raw_body).hexdigest()
        return "\n".join([method.upper(), path, timestamp, request_id, idempotency_key, actor_context, body_hash]).encode("utf-8")

    def _request(self, method: str, path: str, *, payload: dict[str, Any] | None = None, idempotency_key: str = "") -> dict[str, Any]:
        started = time.monotonic()
        endpoint = re.sub(r"/[A-Za-z0-9_-]{12,}", "/:id", path.split("?", 1)[0])
        outcome = "success"
        if self._circuit_open_until.get(self.base_url, 0.0) > time.monotonic():
            logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": "circuit_open", "latency_ms": 0})
            raise RHIntegrationError("DEPENDENCY_UNAVAILABLE", "RH integration is temporarily unavailable", retryable=True)
        # HMAC must use the exact URL target sent over HTTP.  In particular,
        # query values such as ``Africa/Lagos`` may be percent-encoded by the
        # HTTP client, and signing the pre-encoded source string would make RH
        # correctly reject an otherwise valid request.
        url = httpx.URL(f"{self.base_url}{path}")
        canonical_path = url.raw_path.decode("ascii")
        raw_body = json.dumps(payload, separators=(",", ":"), ensure_ascii=False).encode("utf-8") if payload is not None else b""
        timestamp = str(int(time.time()))
        request_id = str(uuid4())
        signature = hmac.new(self.hmac_secret, self._canonical(method, canonical_path, timestamp, request_id, idempotency_key, "", raw_body), hashlib.sha256).hexdigest()
        headers = {
            "Content-Type": "application/json",
            "X-Joy-Api-Version": "1",
            "X-Key-Id": self.key_id,
            "X-Timestamp": timestamp,
            "X-Request-Id": request_id,
            "X-Signature": signature,
        }
        if idempotency_key:
            headers["Idempotency-Key"] = idempotency_key
        try:
            response = self.client.request(method, url, content=raw_body, headers=headers)
        except httpx.HTTPError as error:
            self._record_failure()
            logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": "unavailable", "latency_ms": int((time.monotonic() - started) * 1000)})
            raise RHIntegrationError("DEPENDENCY_UNAVAILABLE", "RH integration is unavailable", retryable=True) from error
        try:
            envelope = response.json()
        except ValueError as error:
            logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": "invalid_response", "latency_ms": int((time.monotonic() - started) * 1000)})
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned an invalid integration response", retryable=True) from error
        if not response.is_success:
            error = envelope.get("error", {}) if isinstance(envelope, dict) else {}
            retryable = bool(error.get("retryable")) or response.status_code >= 500
            if retryable:
                self._record_failure()
            else:
                self._record_success()
            logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": "retryable_error" if retryable else "rejected", "latency_ms": int((time.monotonic() - started) * 1000)})
            raise RHIntegrationError(error.get("code", "RH_REQUEST_FAILED"), error.get("message", "RH rejected the request"), retryable=retryable)
        if not isinstance(envelope, dict) or not isinstance(envelope.get("data"), dict):
            self._record_failure()
            logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": "invalid_envelope", "latency_ms": int((time.monotonic() - started) * 1000)})
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned an invalid integration envelope", retryable=True)
        self._record_success()
        logger.info("joy_rh_request", extra={"endpoint": endpoint, "method": method, "outcome": outcome, "latency_ms": int((time.monotonic() - started) * 1000)})
        return envelope["data"]

    def _record_success(self) -> None:
        self._consecutive_failures.pop(self.base_url, None)
        self._circuit_open_until.pop(self.base_url, None)

    def _record_failure(self) -> None:
        failures = self._consecutive_failures.get(self.base_url, 0) + 1
        self._consecutive_failures[self.base_url] = failures
        if failures >= self._failure_threshold:
            self._circuit_open_until[self.base_url] = time.monotonic() + self._cooldown_seconds

    def _read_or_api(self, operation: Literal["resolve_physiotherapist", "find_matches", "availability", "get_booking"], payload: dict[str, Any], *, method: str, path: str, api_payload: dict[str, Any] | None = None) -> Any:
        """Prefer the limited direct read gateway, but never let it block care.

        RH's authenticated API exposes the same authorized projections and is
        the safe compatibility path while the independent Convex gateway is
        unavailable or being rotated.
        """
        if self.read_client:
            try:
                return self.read_client.query(operation, payload)
            except RHIntegrationError as error:
                logger.warning("joy_convex_read_fallback", extra={"operation": operation, "error_code": error.code})
        return self._request(method, path, payload=api_payload)

    def health(self) -> dict[str, Any]:
        return self._request("GET", "/api/v1/joy/health")

    def resolve_patient(self, phone: str, joy_person_id: str, actor: RHActor, *, name: str | None = None, email: str | None = None) -> PatientResolution:
        payload: dict[str, Any] = {"phone": phone, "joy_person_id": joy_person_id, "actor": actor.as_payload()}
        if name: payload["name"] = name
        if email: payload["email"] = email
        if self.gateway_client:
            data = self._gateway("resolve_patient", {key: value for key, value in payload.items() if key != "actor"})
        else:
            data = self._request("POST", "/api/v1/joy/patients/resolve", payload=payload)
        hint = data.get("account_email_hint")
        return PatientResolution(
            resolution=data["resolution"], patient_id=data.get("patient_id"), display_name=data.get("display_name"),
            account_link_available=data.get("account_link_available") is True,
            account_email_hint=hint if isinstance(hint, str) else None,
        )

    def upsert_intake(self, payload: dict[str, Any]) -> dict[str, Any]:
        """The WhatsApp assessment for the physio, attached to the booking (joyHandoff.upsertJoyIntake)."""
        if not self.gateway_client:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway is not configured")
        return self._gateway("upsert_intake", payload)

    def record_journey_event(self, *, patient_id: str, stage: str, event_id: str, booking_id: str | None = None) -> dict[str, Any]:
        """A stage on the patient's tracking timeline (JOY_REPORTED_STAGES in convex/joyHandoff.ts)."""
        if not self.gateway_client:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway is not configured")
        payload: dict[str, Any] = {"patient_id": patient_id, "stage": stage, "event_id": event_id}
        if booking_id:
            payload["booking_id"] = booking_id
        return self._gateway("record_journey_event", payload)

    def dashboard_link(self, *, patient_id: str, sender_phone: str) -> dict[str, Any]:
        """A fresh one-tap /go link into the patient's Rehabify dashboard (RH checks the number)."""
        if not self.gateway_client:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway is not configured")
        return self._gateway("issue_dashboard_link", {"patient_id": patient_id, "sender_phone": sender_phone})

    def place_for_pin(self, latitude: float, longitude: float) -> dict[str, Any]:
        """State, town and area for a shared WhatsApp location pin (coordinates only)."""
        if not self.gateway_client:
            return {"found": False, "reason": "not_configured"}
        return self._gateway("place_for_pin", {"latitude": float(latitude), "longitude": float(longitude)})

    def service_areas(self, *, actor: RHActor) -> dict[str, Any]:
        """Home-visit areas by city from RH's travel zones (no patient data)."""
        return self.operational_query("service_areas", actor=actor, data={})

    def request_account_link(self, *, patient_id: str, actor: RHActor) -> dict[str, Any]:
        """Ask RH to email a one-time code to the website account that uses this WhatsApp number."""
        return self.operational_mutation(
            "patient_link_request", actor=actor, data={"patient_id": patient_id},
            idempotency_key=f"joy-link-request-{uuid4()}",
        )

    def confirm_account_link(self, *, patient_id: str, code: str, actor: RHActor) -> dict[str, Any]:
        """Send the code the patient typed; on success RH returns the linked account's patient_id."""
        return self.operational_mutation(
            "patient_link_confirm", actor=actor, data={"patient_id": patient_id, "code": code},
            idempotency_key=f"joy-link-confirm-{uuid4()}",
        )

    # ── Patients already in care (RH convex/joyConnect.ts) ─────────────────────────────

    def connect_patient(self, *, patient_id: str, code: str, actor: RHActor) -> dict[str, Any]:
        """The "Connect to Joy" code from the patient's physio or clinic: binds this WhatsApp number
        to their Rehabify record. Returns {connected, patient_id, first_name, physio_name, clinic_name}
        or {connected: False, reason}."""
        return self.operational_mutation(
            "patient_connect", actor=actor, data={"patient_id": patient_id, "code": code},
            idempotency_key=f"joy-connect-{uuid4()}",
        )

    def decline_invite(self, *, code: str, actor: RHActor) -> dict[str, Any]:
        """"Not me" to Joy's own invite (RH convex/joyAutoInvite.ts): the code stops working and the
        clinic is told to check the number. Sent from the number the invite went to; the sender
        needs no Rehabify record. Returns {declined} or {declined: False, reason}."""
        return self.operational_mutation(
            "patient_invite_declined", actor=actor, data={"code": code},
            idempotency_key=f"joy-invite-declined-{uuid4()}",
        )

    def care_verify(self, *, code: str, actor: RHActor) -> dict[str, Any]:
        """Rehabify Care "Verify me: CODE" (RH convex/careMember.ts): proves the sender holds the
        phone number the member's check was started for. Returns {verified} or {verified: False, reason}."""
        return self.operational_mutation(
            "care_verify", actor=actor, data={"code": code},
            idempotency_key=f"joy-care-verify-{uuid4()}",
        )

    def care_stop(self, *, actor: RHActor) -> dict[str, Any]:
        """STOP to Rehabify Care check-ins (RH convex/careFollowUps.ts): stops Joy's check-in
        messages for the sender's active plans. Returns {stopped, plans}."""
        return self.operational_mutation(
            "care_stop", actor=actor, data={},
            idempotency_key=f"joy-care-stop-{uuid4()}",
        )

    def care_member_message(self, *, text: str, actor: RHActor) -> dict[str, Any]:
        """A Rehabify Care member's message (RH convex/careJoyChat.ts): fixed answers about the
        plan, or a case for a physiotherapist. Returns {handled, reply?, caseRef?}."""
        return self.operational_mutation(
            "care_member_message", actor=actor, data={"text": text},
            idempotency_key=f"joy-care-message-{uuid4()}",
        )

    def care_summary(self, *, patient_id: str, actor: RHActor) -> dict[str, Any]:
        """Who looks after the patient, today's programme and the next visit."""
        return self.operational_query("patient_care_summary", actor=actor, data={"patient_id": patient_id})

    def wellbeing_status(self, *, patient_id: str, actor: RHActor) -> dict[str, Any]:
        """Joy Wellbeing: eligible / available, and the person's wellbeing profile (RH decides)."""
        return self.operational_query("wellbeing_status", actor=actor, data={"patient_id": patient_id})

    def wellbeing_update(self, *, patient_id: str, action: str, actor: RHActor, fields: dict[str, Any] | None = None) -> dict[str, Any]:
        """consent / profile / activate / pause / resume / stop / inbound on the wellbeing profile."""
        return self.operational_mutation(
            "wellbeing_update", actor=actor, data={**(fields or {}), "patient_id": patient_id, "action": action},
            idempotency_key=f"joy-wellbeing-{action}-{uuid4()}",
        )

    def wellbeing_report(self, items: list[dict[str, Any]]) -> dict[str, Any]:
        """Delivery outcomes of wellbeing sends (sent, skipped, failed, delivered, read, tapped, replied).
        Signed like every other Joy->RH call; one batch of at most 100."""
        batch = list(items)[:100]
        digest = hashlib.sha256(json.dumps(batch, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()[:32]
        return self._request("POST", "/api/v1/joy/wellbeing/report", payload={"items": batch}, idempotency_key=f"joy-wb-report-{digest}")

    def message_physio(self, *, patient_id: str, message: str, actor: RHActor) -> dict[str, Any]:
        """A message into the patient's Messages chat with their physio (the reply comes back here)."""
        return self.operational_mutation(
            "patient_message_physio", actor=actor, data={"patient_id": patient_id, "message": message},
            idempotency_key=f"joy-message-physio-{uuid4()}",
        )

    def request_visit(self, *, patient_id: str, preferred_times: str, actor: RHActor) -> dict[str, Any]:
        """Ask their own physio or clinic for the next visit (never the first-consultation booking)."""
        return self.operational_mutation(
            "patient_request_visit", actor=actor, data={"patient_id": patient_id, "preferred_times": preferred_times},
            idempotency_key=f"joy-request-visit-{uuid4()}",
        )

    def programme_watch_link(self, *, patient_id: str, sender_phone: str) -> dict[str, Any]:
        """A PIN-protected link to the 3D exercise player (PIN: last 4 digits of the WhatsApp number)."""
        if not self.gateway_client:
            raise RHIntegrationError("INTEGRATION_NOT_CONFIGURED", "RH Convex gateway is not configured")
        return self._gateway("programme_watch_link", {"patient_id": patient_id, "sender_phone": sender_phone})

    def resolve_referral_context(
        self, tracking_code: str, *, phone: str, joy_person_id: str, actor: RHActor, confirm_name: str | None = None
    ) -> RHReferralContext:
        """Resolve a referral only for its verified WhatsApp sender.

        RH deliberately returns a small customer-facing projection, not a raw
        Convex referral document or an arbitrary database query result.
        """
        data = self._request(
            "POST",
            "/api/v1/joy/referrals/resolve",
            payload={
                "tracking_code": tracking_code,
                "phone": phone,
                "joy_person_id": joy_person_id,
                "actor": actor.as_payload(),
                # From a different number than the referral's: RH also checks the patient's name
                **({"confirm_name": confirm_name} if confirm_name else {}),
            },
        )
        resolution = data.get("resolution")
        if resolution not in {"MATCH", "NOT_FOUND", "MISMATCH", "CONFLICT"}:
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned an invalid referral resolution", retryable=True)
        referral = data.get("referral")
        if referral is not None and not isinstance(referral, dict):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned invalid referral context", retryable=True)
        return RHReferralContext(resolution=resolution, referral=referral)

    def resolve_partner_attribution(self, *, patient_id: str, public_code: str) -> RHPartnerAttribution:
        """Verify a public partner link and bind it to this RH patient once."""
        if not self.gateway_client:
            raise RHIntegrationError("RH_BOOKING_GATEWAY_UNAVAILABLE", "RH partner attribution gateway is unavailable")
        data = self._gateway("resolve_partner_attribution", {"patient_id": patient_id, "public_code": public_code})
        resolution = data.get("resolution")
        if resolution not in {"MATCH", "NOT_FOUND", "CONFLICT"}:
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned invalid partner attribution", retryable=True)
        return RHPartnerAttribution(
            resolution=resolution,
            partner_id=data.get("partner_id"),
            partner_name=data.get("partner_name"),
            public_code=data.get("public_code"),
        )

    def resolve_physiotherapist(self, phone: str, actor: RHActor) -> PhysiotherapistResolution:
        if self.gateway_client:
            data = self._gateway("resolve_physiotherapist", {"phone": phone})
            return PhysiotherapistResolution(resolution=data["resolution"], physiotherapist_id=data.get("physiotherapist_id"), rh_user_id=data.get("rh_user_id"), display_name=data.get("display_name"), capabilities=data.get("capabilities"))
        data = self._read_or_api(
            "resolve_physiotherapist", {"phone": phone}, method="POST", path="/api/v1/joy/physiotherapists/resolve",
            api_payload={"phone": phone, "actor": actor.as_payload()},
        )
        return PhysiotherapistResolution(resolution=data["resolution"], physiotherapist_id=data.get("physiotherapist_id"), rh_user_id=data.get("rh_user_id"), display_name=data.get("display_name"), capabilities=data.get("capabilities"))

    def current_policy(self, *, service_type: str | None = None, language: str | None = None) -> PolicyDocument:
        query = "&".join(
            f"{key}={value}" for key, value in (("service_type", service_type), ("language", language)) if value
        )
        path = "/api/v1/joy/policy/current" + (f"?{query}" if query else "")
        data = self._request("GET", path)
        required = ("policy_id", "version", "url", "content_sha256", "acceptance_text", "language", "approval_status")
        if any(not isinstance(data.get(key), str) for key in required):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned incomplete policy metadata", retryable=True)
        return PolicyDocument(
            policy_id=data["policy_id"], version=data["version"], url=data["url"],
            content_sha256=data["content_sha256"], effective_at=data.get("effective_at"),
            acceptance_text=data["acceptance_text"], language=data["language"],
            approval_status=data["approval_status"],
        )

    def update_patient_location(self, patient_id: str, *, city: str, area: str, actor: RHActor) -> None:
        if self.gateway_client:
            self._gateway("update_patient_location", {"patient_id": patient_id, "city": city, "area": area})
            return
        self._request(
            "PATCH",
            f"/api/v1/joy/patients/{patient_id}/location",
            payload={"city": city, "area": area, "actor": actor.as_payload()},
            idempotency_key=f"joy-patient-location-{patient_id}-{city.casefold()}-{area.casefold()}",
        )

    def match_physios(self, *, patient_id: str, assessment_id: str, assessment_revision: int, required_specialties: list[str], service_mode: str, actor: RHActor, city: str | None = None, area: str | None = None, latitude: float | None = None, longitude: float | None = None, within_hours: int | None = None, language: str | None = None, duration_minutes: int | None = None, urgent: bool = False, limit: int | None = None, not_before_ms: int | None = None, physio_sex: str | None = None) -> list[RHMatch]:
        payload: dict[str, Any] = {
            "patient_id": patient_id, "assessment_id": assessment_id,
            "assessment_revision": assessment_revision, "required_specialties": required_specialties,
            "service_mode": service_mode, "actor": actor.as_payload(),
        }
        if within_hours:
            # Ranked matching: only physios free within this many hours, best first (joyMatching.ts)
            payload["within_hours"] = int(within_hours)
            payload["urgent"] = bool(urgent)
            if language:
                payload["language"] = language
            if duration_minutes:
                payload["duration_minutes"] = int(duration_minutes)
            if limit:
                payload["limit"] = int(limit)
            # The patient's chosen day, and a female or male physio if they asked (only when set,
            # so an older RH that doesn't know these fields still answers)
            if not_before_ms:
                payload["not_before_ms"] = int(not_before_ms)
            if physio_sex in ("female", "male"):
                payload["physio_sex"] = physio_sex
        if city:
            payload["city"] = city
        if area:
            payload["area"] = area
        if latitude is not None and longitude is not None:
            # The patient's shared pin: RH lists in-person physios nearest first
            payload["latitude"], payload["longitude"] = float(latitude), float(longitude)
        if self.gateway_client:
            direct_payload = {key: value for key, value in payload.items() if key not in {"actor", "assessment_id", "assessment_revision"}}
            data = {"providers": self._gateway("find_matches", direct_payload)}
        elif self.read_client:
            try:
                direct_providers = self.read_client.query("find_matches", {key: value for key, value in payload.items() if key != "actor"})
            except RHIntegrationError as error:
                logger.warning("joy_convex_read_fallback", extra={"operation": "find_matches", "error_code": error.code})
                data = self._request("POST", "/api/v1/joy/matches", payload=payload)
            else:
                data = {"providers": direct_providers}
        else:
            data = self._request("POST", "/api/v1/joy/matches", payload=payload)
        providers = data.get("providers")
        if not isinstance(providers, list):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned invalid match results", retryable=True)
        return [RHMatch(
            physiotherapist_id=item["physiotherapist_id"], display_name=item.get("display_name"),
            specialties=list(item.get("specialties") or []), service_modes=list(item.get("service_modes") or []),
            amount_kobo=int(item["amount_kobo"]), match_reasons=list(item.get("match_reasons") or []),
            distance_km=float(item["distance_km"]) if isinstance(item.get("distance_km"), (int, float)) else None,
            next_slot_start=int(item["next_slot_start"]) if isinstance(item.get("next_slot_start"), (int, float)) else None,
            next_slot_end=int(item["next_slot_end"]) if isinstance(item.get("next_slot_end"), (int, float)) else None,
            specialty_label=str(item["specialty_label"])[:80] if isinstance(item.get("specialty_label"), str) else None,
            photo_url=str(item["photo_url"]) if isinstance(item.get("photo_url"), str) and str(item["photo_url"]).startswith("https://") else None,
            languages=[str(x) for x in item.get("languages") or [] if isinstance(x, str)][:6] or None,
        ) for item in providers if isinstance(item, dict)]

    def availability(self, physiotherapist_id: str, *, start_ms: int, end_ms: int, duration_minutes: int, service_mode: str) -> dict[str, Any]:
        if self.gateway_client:
            return self._gateway("resolve_availability_profile", {
                "physiotherapist_id": physiotherapist_id, "start": start_ms, "end": end_ms,
                "duration_minutes": duration_minutes, "service_mode": service_mode,
            })
        if self.read_client:
            direct_payload = {
                "physiotherapist_id": physiotherapist_id, "start": start_ms, "end": end_ms,
                "duration_minutes": duration_minutes, "service_mode": service_mode,
            }
            return self._read_or_api(
                "availability", direct_payload, method="GET",
                path=(f"/api/v1/joy/physiotherapists/{physiotherapist_id}/availability?from={start_ms}&to={end_ms}"
                      f"&duration_minutes={duration_minutes}&service_mode={service_mode}"),
            )
        path = (
            f"/api/v1/joy/physiotherapists/{physiotherapist_id}/availability?from={start_ms}&to={end_ms}"
            f"&duration_minutes={duration_minutes}&service_mode={service_mode}"
        )
        # RH defaults this server-to-server flow to Africa/Lagos.  Keeping the
        # zone out of the signed query avoids an encoded slash changing the
        # canonical target at a proxy boundary.
        return self._request("GET", path)

    def create_pending_booking(self, *, patient_id: str, physiotherapist_id: str, slot_start: int, duration_minutes: int, service_mode: str, session_type: str, triage_summary_reference: str, assessment_id: str, assessment_revision: int, protocol_version: str, policy_version: str, policy_acceptance_reference: str, conversation_id: str, actor: RHActor, idempotency_key: str, required_specialties: list[str], patient_address: str | None = None, eligibility_reference: str | None = None) -> RHBooking:
        payload: dict[str, Any] = {
            "patient_id": patient_id, "physiotherapist_id": physiotherapist_id, "slot_start": slot_start,
            "duration_minutes": duration_minutes, "service_mode": service_mode, "session_type": session_type,
            "triage_summary_reference": triage_summary_reference, "assessment_id": assessment_id,
            "assessment_revision": assessment_revision, "protocol_version": protocol_version,
            "policy_version": policy_version, "policy_acceptance_reference": policy_acceptance_reference,
            "joy_conversation_id": conversation_id, "required_specialties": required_specialties,
            "actor": actor.as_payload(),
        }
        if patient_address:
            payload["patient_address"] = patient_address
        if self.gateway_client:
            if not eligibility_reference:
                raise RHIntegrationError("SAFETY_ELIGIBILITY_REQUIRED", "A current Joy safety eligibility reference is required")
            direct_payload = {key: value for key, value in payload.items() if key != "actor"}
            direct_payload.update({
                "conversation_id": direct_payload.pop("joy_conversation_id"),
                "eligibility_reference": eligibility_reference,
                "request_id": str(uuid4()),
                "idempotency_key": idempotency_key,
            })
            data = self._gateway("create_pending_booking", direct_payload)
        else:
            data = self._request("POST", "/api/v1/joy/bookings", payload=payload, idempotency_key=idempotency_key)
        return RHBooking(booking_id=data["booking_id"], booking_status=data["booking_status"], payment_status=data["payment_status"], amount_kobo=int(data["amount_kobo"]), hold_expires_at=data.get("hold_expires_at"))

    def create_admin_scheduled_virtual_booking(
        self,
        *,
        patient_id: str,
        consultation_type: str,
        duration_minutes: int,
        amount_kobo: int,
        triage_summary_reference: str,
        assessment_id: str,
        assessment_revision: int,
        policy_version: str,
        policy_acceptance_reference: str,
        conversation_id: str,
        idempotency_key: str,
        partner_referral_code: str | None = None,
    ) -> RHBooking:
        """Create a fixed-price virtual consultation awaiting admin scheduling.

        This narrow gateway call deliberately has no provider or slot input.
        RH owns later allocation and is the only authority allowed to emit the
        appointment-confirmed event once an administrator schedules it.
        """
        if not self.gateway_client:
            raise RHIntegrationError(
                "RH_BOOKING_GATEWAY_UNAVAILABLE",
                "The admin-scheduled virtual consultation gateway is unavailable",
            )
        data = self._gateway(
            "create_admin_scheduled_virtual_booking",
            {
                "patient_id": patient_id,
                "consultation_type": consultation_type,
                "duration_minutes": duration_minutes,
                "amount_kobo": amount_kobo,
                "triage_summary_reference": triage_summary_reference,
                "assessment_id": assessment_id,
                "assessment_revision": assessment_revision,
                "policy_version": policy_version,
                "policy_acceptance_reference": policy_acceptance_reference,
                "conversation_id": conversation_id,
                "request_id": str(uuid4()),
                "idempotency_key": idempotency_key,
                **({"partner_referral_code": partner_referral_code} if partner_referral_code else {}),
            },
        )
        return RHBooking(
            booking_id=data["booking_id"],
            booking_status=data["booking_status"],
            payment_status=data["payment_status"],
            amount_kobo=int(data["amount_kobo"]),
            hold_expires_at=data.get("hold_expires_at"),
        )

    def initialize_booking_payment(self, booking_id: str, *, patient_id: str, email: str, actor: RHActor, idempotency_key: str) -> RHPaymentInitialization:
        data = self._request("POST", f"/api/v1/joy/bookings/{booking_id}/payment", payload={"patient_id": patient_id, "email": email, "actor": actor.as_payload()}, idempotency_key=idempotency_key)
        if not isinstance(data.get("authorization_url"), str) or not isinstance(data.get("reference"), str):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned incomplete payment initialization", retryable=True)
        return RHPaymentInitialization(booking_id=data["booking_id"], reference=data["reference"], authorization_url=data["authorization_url"], payment_status=data["payment_status"])

    def booking_status(self, booking_id: str, *, patient_id: str) -> dict[str, Any]:
        if self.gateway_client:
            return self._gateway("get_booking", {"booking_id": booking_id, "patient_id": patient_id})
        if self.read_client:
            return self._read_or_api(
                "get_booking", {"booking_id": booking_id, "patient_id": patient_id}, method="GET",
                path=f"/api/v1/joy/bookings/{booking_id}?persona=patient&patient_id={patient_id}",
            )
        return self._request("GET", f"/api/v1/joy/bookings/{booking_id}?persona=patient&patient_id={patient_id}")

    def cancel_booking(self, booking_id: str, *, patient_id: str, reason: str, actor: RHActor, idempotency_key: str) -> dict[str, Any]:
        if self.gateway_client:
            return self._gateway("cancel_booking", {"booking_id": booking_id, "patient_id": patient_id, "reason": reason, "idempotency_key": idempotency_key})
        return self._request("POST", f"/api/v1/joy/bookings/{booking_id}/cancel", payload={"patient_id": patient_id, "reason": reason, "actor": actor.as_payload()}, idempotency_key=idempotency_key)

    def replacement_candidates(self, booking_id: str, *, patient_id: str, actor: RHActor) -> list[RHMatch]:
        data = self._request("POST", f"/api/v1/joy/bookings/{booking_id}/replacement-candidates", payload={"patient_id": patient_id, "actor": actor.as_payload()})
        return [RHMatch(physiotherapist_id=item["physiotherapist_id"], display_name=item.get("display_name"), specialties=list(item.get("specialties") or []), service_modes=list(item.get("service_modes") or []), amount_kobo=int(item["amount_kobo"]), match_reasons=[]) for item in data.get("candidates", [])]

    def reassign_booking(self, booking_id: str, *, patient_id: str, physiotherapist_id: str, slot_start: int, actor: RHActor, idempotency_key: str) -> dict[str, Any]:
        return self._request("POST", f"/api/v1/joy/bookings/{booking_id}/reassign", payload={"patient_id": patient_id, "physiotherapist_id": physiotherapist_id, "slot_start": slot_start, "actor": actor.as_payload()}, idempotency_key=idempotency_key)

    def create_specialist_review(self, *, patient_id: str, assessment_id: str, assessment_revision: int, protocol_version: str, policy_version: str, policy_acceptance_reference: str, conversation_id: str, actor: RHActor, idempotency_key: str, eligibility_reference: str | None = None) -> dict[str, Any]:
        if self.gateway_client:
            if not eligibility_reference:
                raise RHIntegrationError("SAFETY_ELIGIBILITY_REQUIRED", "A current safety eligibility reference is required")
            return self._gateway("create_specialist_review", {
                "patient_id": patient_id,
                "assessment_id": assessment_id,
                "assessment_revision": assessment_revision,
                "protocol_version": protocol_version,
                "eligibility_reference": eligibility_reference,
                "policy_version": policy_version,
                "policy_acceptance_reference": policy_acceptance_reference,
                "conversation_id": conversation_id,
                "request_id": str(uuid4()),
                "idempotency_key": idempotency_key,
            })
        payload = {"patient_id": patient_id, "assessment_id": assessment_id, "assessment_revision": assessment_revision, "protocol_version": protocol_version, "policy_version": policy_version, "policy_acceptance_reference": policy_acceptance_reference, "joy_conversation_id": conversation_id, "actor": actor.as_payload()}
        return self._request("POST", "/api/v1/joy/specialist-reviews", payload=payload, idempotency_key=idempotency_key)

    def prepare_specialist_review_payment(self, review_id: str, *, patient_id: str, idempotency_key: str) -> dict[str, Any]:
        """Persist an RH-owned payment attempt before Joy asks Paystack for checkout.

        The direct path intentionally stops before the Paystack request.  RH
        remains the owner of the reference and the only verifier of the
        resulting webhook; Joy merely initializes checkout with that reference.
        """
        if not self.gateway_client:
            raise RHIntegrationError("DIRECT_GATEWAY_REQUIRED", "Direct RH gateway is required for Joy-managed checkout")
        reference = f"JOYREV_{review_id[-8:]}_{hashlib.sha256(idempotency_key.encode()).hexdigest()[:18]}"
        data = self._gateway("prepare_specialist_review_payment", {
            "review_id": review_id,
            "patient_id": patient_id,
            "request_id": str(uuid4()),
            "idempotency_key": idempotency_key,
            "reference": reference,
        })
        if not isinstance(data, dict) or not isinstance(data.get("attempt_id"), str) or not isinstance(data.get("reference"), str) or not isinstance(data.get("amount_kobo"), int):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned an incomplete specialist review payment attempt", retryable=True)
        return data

    def record_specialist_review_payment_initialization(self, attempt_id: str, *, authorization_url: str | None) -> None:
        if not self.gateway_client:
            raise RHIntegrationError("DIRECT_GATEWAY_REQUIRED", "Direct RH gateway is required for Joy-managed checkout")
        self._gateway("record_specialist_review_payment_initialization", {
            "attempt_id": attempt_id,
            "authorization_url": authorization_url,
        })

    def initialize_specialist_review_payment(self, review_id: str, *, patient_id: str, email: str, actor: RHActor, idempotency_key: str) -> RHPaymentInitialization:
        # The legacy RH API route continues to support installations that have
        # not configured the direct Convex gateway.  New production traffic
        # uses prepare_specialist_review_payment above and Paystack from Joy.
        if self.gateway_client:
            raise RHIntegrationError("DIRECT_CHECKOUT_REQUIRED", "Use Joy-managed Paystack checkout with the direct RH gateway")
        data = self._request("POST", f"/api/v1/joy/specialist-reviews/{review_id}/payment", payload={"patient_id": patient_id, "email": email, "actor": actor.as_payload()}, idempotency_key=idempotency_key)
        if not isinstance(data.get("authorization_url"), str) or not isinstance(data.get("reference"), str):
            raise RHIntegrationError("INVALID_RESPONSE", "RH returned incomplete review payment initialization", retryable=True)
        return RHPaymentInitialization(booking_id=review_id, reference=data["reference"], authorization_url=data["authorization_url"], payment_status=data.get("payment_status", "pending"))

    # Phase 4/5 deliberately uses RH as the operational authority.  The
    # endpoint is a fixed RH allowlist; this small client helper keeps callers
    # from constructing raw Convex requests or trusting browser credentials.
    def operational_query(self, operation: str, *, actor: RHActor, data: dict[str, Any]) -> dict[str, Any]:
        if self.gateway_client:
            # RH authorizes every operation from data.actor (the Next route adds it the same way).
            return self._gateway("operational_query", {"operation": operation, "data": {**data, "actor": actor.as_payload()}})
        payload = {"operation": operation, "mutation": False, "actor": actor.as_payload(), "data": data}
        return self._request("POST", "/api/v1/joy/operations", payload=payload)

    def operational_mutation(
        self,
        operation: str,
        *,
        actor: RHActor,
        data: dict[str, Any],
        idempotency_key: str,
    ) -> dict[str, Any]:
        if self.gateway_client:
            return self._gateway("operational_mutation", {"operation": operation, "data": {**data, "actor": actor.as_payload()}, "request_id": str(uuid4())})
        payload = {"operation": operation, "mutation": True, "actor": actor.as_payload(), "data": data}
        return self._request("POST", "/api/v1/joy/operations", payload=payload, idempotency_key=idempotency_key)


def configured_rh_client() -> RHClient:
    """Create the integration client only when all service credentials exist."""
    from app.config import get_settings

    settings = get_settings()
    read_client = (
        RHConvexReadClient(settings.rh_convex_read_base_url, settings.rh_convex_read_hmac_secret)
        if settings.rh_convex_read_base_url and settings.rh_convex_read_hmac_secret else None
    )
    gateway_client = (
        RHConvexGatewayClient(settings.rh_convex_gateway_base_url, settings.rh_convex_gateway_hmac_secret)
        if settings.rh_convex_gateway_base_url and settings.rh_convex_gateway_hmac_secret else None
    )
    return RHClient(
        settings.rh_api_base_url,
        settings.rh_api_key_id,
        settings.rh_api_hmac_secret,
        read_client=read_client,
        gateway_client=gateway_client,
    )
