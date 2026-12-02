"""Typed resources, request parameters and webhook events of the Rehabify Partner API (v1).

Response classes are :class:`~rehabify.RehabifyObject` subclasses: real ``dict`` objects
with attribute access. Parameter classes are ``TypedDict`` s for type checkers.
"""

from datetime import datetime
from typing import Any, Dict, List, Literal, Mapping, Optional, TypedDict, Union

from ._objects import RehabifyObject, ResponseMeta

__all__ = [
    "Environment",
    "ReferralStatus",
    "ReferralSource",
    "PreferredLanguage",
    "Priority",
    "CareMode",
    "ContactChannel",
    "BillingMode",
    "SessionStatus",
    "SessionMode",
    "ProviderMode",
    "ReferralLinkStatus",
    "CommissionStatus",
    "ContractModel",
    "SandboxAdvanceStatus",
    "WebhookEventType",
    "ReferralEventType",
    "TimestampInput",
    "ReferralPatient",
    "ReferralClinical",
    "ReferralCare",
    "ReferralProvider",
    "ReferralSessionSummary",
    "ReferralLinks",
    "WebhookReferral",
    "Referral",
    "SessionProvider",
    "Session",
    "ReportReferral",
    "ReportSummary",
    "ReportMilestone",
    "Report",
    "Provider",
    "ReferralLinkStats",
    "ReferralLink",
    "CommercialContract",
    "CommercialEarnings",
    "CommercialTerms",
    "Commission",
    "EligibilityResult",
    "WebhookTest",
    "Health",
    "ReferralEventData",
    "PingEventData",
    "WebhookEvent",
    "PatientParams",
    "ClinicalParams",
    "CareParams",
    "ConsentParams",
    "RequestOptions",
]

Environment = Literal["sandbox", "live"]
ReferralStatus = Literal["received", "contacted", "booked", "in_treatment", "completed", "not_suitable", "cancelled", "closed"]
ReferralSource = Literal["api", "portal", "referral_link", "widget", "doctor"]
PreferredLanguage = Literal["en", "yo", "ig", "ha"]
Priority = Literal["standard", "urgent"]
CareMode = Literal["remote", "in_person", "patient_choice"]
ContactChannel = Literal["whatsapp", "phone", "email", "sms"]
BillingMode = Literal["patient_self_pay", "hmo_direct_billing", "corporate_sponsored"]
SessionStatus = Literal["scheduled", "completed", "cancelled", "no_show"]
SessionMode = Literal["virtual", "in_person"]
ProviderMode = Literal["virtual", "in_person"]
ReferralLinkStatus = Literal["active", "inactive", "expired"]
CommissionStatus = Literal["pending", "approved", "paid", "reversed", "cancelled"]
ContractModel = Literal["fixed_per_patient", "percentage_revenue_share", "hybrid", "tiered_volume"]
SandboxAdvanceStatus = Literal["contacted", "booked", "in_treatment", "completed", "not_suitable", "cancelled", "closed"]
ReferralEventType = Literal[
    "referral.created",
    "referral.contacted",
    "referral.provider_matched",
    "referral.booked",
    "referral.in_treatment",
    "referral.completed",
    "referral.not_suitable",
    "referral.cancelled",
    "referral.closed",
]
WebhookEventType = Literal[
    "referral.created",
    "referral.contacted",
    "referral.provider_matched",
    "referral.booked",
    "referral.in_treatment",
    "referral.completed",
    "referral.not_suitable",
    "referral.cancelled",
    "referral.closed",
    "ping",
]

#: Timestamps you send can be ISO-8601 strings or ``datetime`` objects (naive values are treated as UTC).
TimestampInput = Union[str, datetime]


# ─── Referrals ──────────────────────────────────────────────────────────────────


class ReferralPatient(RehabifyObject):
    first_name: str
    last_name: Optional[str]
    #: Always E.164, e.g. ``+2348012345678``.
    phone: Optional[str]
    email: Optional[str]
    city: Optional[str]
    state: Optional[str]
    area: Optional[str]
    preferred_language: PreferredLanguage


class ReferralClinical(RehabifyObject):
    condition: Optional[str]
    priority: Priority
    recommended_sessions: int
    referring_clinician: Optional[str]


class ReferralCare(RehabifyObject):
    preferred_mode: CareMode
    preferred_contact_channel: ContactChannel


class ReferralProvider(RehabifyObject):
    name: str
    #: MRTBN licence number (``SANDBOX-0001`` in sandbox).
    license_number: Optional[str]


class ReferralSessionSummary(RehabifyObject):
    completed: int
    total: int
    last_session_at: Optional[str]
    next_session_at: Optional[str]


class ReferralLinks(RehabifyObject):
    tracking_url: str
    whatsapp_intake_url: str


class WebhookReferral(RehabifyObject):
    """A referral as sent in webhooks: no ``patient`` block."""

    object: Literal["referral"]
    id: str
    #: ``RHB-`` + 10 digits (older referrals: 5 digits).
    tracking_code: str
    partner_reference: Optional[str]
    environment: Environment
    status: ReferralStatus
    #: How the referral reached Rehabify: ``api``, ``portal``, ``referral_link``, ``widget`` or ``doctor``.
    source: ReferralSource
    clinical: ReferralClinical
    care: ReferralCare
    billing_mode: BillingMode
    #: ``None`` until a physiotherapist is matched.
    provider: Optional[ReferralProvider]
    sessions: ReferralSessionSummary
    links: ReferralLinks
    metadata: Dict[str, str]
    created_at: str
    updated_at: str


class Referral(WebhookReferral):
    """A referral as returned by the API."""

    patient: ReferralPatient


# ─── Sessions ───────────────────────────────────────────────────────────────────


class SessionProvider(RehabifyObject):
    name: str


class Session(RehabifyObject):
    object: Literal["session"]
    id: str
    referral_id: str
    tracking_code: str
    partner_reference: Optional[str]
    sequence: int
    status: SessionStatus
    mode: SessionMode
    scheduled_start: str
    scheduled_end: str
    completed_at: Optional[str]
    provider: Optional[SessionProvider]
    #: ``True`` for sandbox sessions.
    simulated: bool


# ─── Reports ────────────────────────────────────────────────────────────────────


class ReportReferral(RehabifyObject):
    id: str
    tracking_code: str
    partner_reference: Optional[str]
    status: ReferralStatus
    environment: Environment


class ReportSummary(RehabifyObject):
    prescribed_sessions: int
    completed_sessions: int
    upcoming_sessions: int
    cancelled_sessions: int
    first_session_at: Optional[str]
    last_session_at: Optional[str]
    next_session_at: Optional[str]
    discharged: bool
    discharged_at: Optional[str]


class ReportMilestone(RehabifyObject):
    key: Literal["referral_received", "patient_contacted", "provider_matched", "first_session", "treatment_completed"]
    label: str
    status: Literal["completed", "in_progress", "pending"]
    completed_at: Optional[str]


class Report(RehabifyObject):
    object: Literal["report"]
    referral: ReportReferral
    provider: Optional[ReferralProvider]
    summary: ReportSummary
    milestones: List[ReportMilestone]
    #: Needs your API key: download with ``client.reports.pdf(id)``.
    pdf_url: str
    generated_at: str


# ─── Providers ──────────────────────────────────────────────────────────────────


class Provider(RehabifyObject):
    object: Literal["provider"]
    id: str
    name: str
    title: Optional[str]
    license_number: Optional[str]
    city: Optional[str]
    years_of_experience: Optional[int]
    rating: Optional[float]
    review_count: Optional[int]
    specializations: List[str]
    modes: List[ProviderMode]


# ─── Referral links ─────────────────────────────────────────────────────────────


class ReferralLinkStats(RehabifyObject):
    clicks: int
    leads: int
    signups: int
    bookings: int
    payments: int


class ReferralLink(RehabifyObject):
    object: Literal["referral_link"]
    id: str
    public_code: str
    url: str
    campaign_name: Optional[str]
    service_scope: str
    default_care_mode: CareMode
    #: ``expired`` is reported for active links whose ``expires_at`` has passed.
    status: ReferralLinkStatus
    environment: Environment
    expires_at: Optional[str]
    stats: ReferralLinkStats
    created_at: str


# ─── Commercial terms & commissions ─────────────────────────────────────────────


class CommercialContract(RehabifyObject):
    contract_number: Optional[str]
    model: ContractModel
    revenue_share_percent: Optional[float]
    base_fee_per_booking_kobo: Optional[int]
    #: Returned by the API but not yet in the published docs.
    activation_bonus_kobo: Optional[int]
    withholding_tax_percent: Optional[float]
    payment_terms_days: Optional[int]
    currency: Literal["NGN"]
    effective_from: Optional[str]
    is_default: bool


class CommercialEarnings(RehabifyObject):
    earned_kobo: int
    pending_payout_kobo: int
    paid_out_kobo: int
    reversed_kobo: int
    currency: Literal["NGN"]


class CommercialTerms(RehabifyObject):
    object: Literal["commercial_terms"]
    contract: CommercialContract
    #: Always zero in sandbox.
    earnings: CommercialEarnings


class Commission(RehabifyObject):
    object: Literal["commission"]
    id: str
    referral_id: Optional[str]
    tracking_code: Optional[str]
    event_type: Literal["payment", "refund_adjustment"]
    gross_amount_kobo: int
    commission_amount_kobo: int
    #: Commission after withholding tax.
    net_payable_kobo: int
    currency: Literal["NGN"]
    status: CommissionStatus
    billing_period: Optional[str]
    earned_at: Optional[str]
    paid_at: Optional[str]


# ─── Eligibility, sandbox, health ───────────────────────────────────────────────


class EligibilityResult(RehabifyObject):
    object: Literal["eligibility_check"]
    #: Always ``True`` today: only the sandbox preview exists.
    simulated: bool
    eligible: bool
    member_id: str
    approved_sessions: int
    #: ``policy_inactive`` when not eligible.
    reason: Optional[str]


class WebhookTest(RehabifyObject):
    object: Literal["webhook_test"]
    event_id: Optional[str]
    type: WebhookEventType
    status: Literal["queued"]
    endpoint: str


class Health(RehabifyObject):
    """``GET /health``. ``degraded`` comes with HTTP 503; ``health()`` returns it instead of raising."""

    object: Literal["health"]
    status: Literal["ok", "degraded"]
    time: str
    version: str
    latency_ms: float


# ─── Webhook events ─────────────────────────────────────────────────────────────


class ReferralEventData(RehabifyObject):
    #: ``None`` for ``referral.created`` and test events.
    previous_status: Optional[ReferralStatus]
    #: Increases by 1 for every event of the same referral (0 for test events).
    sequence: int
    #: Present (``True``) only on test events.
    test: bool
    referral: WebhookReferral


class PingEventData(RehabifyObject):
    message: str
    referral: WebhookReferral


class WebhookEvent(RehabifyObject):
    """A webhook event. ``data`` is :class:`PingEventData` for ``ping``, else :class:`ReferralEventData`."""

    #: ``evt_…``. Stable across retries: deduplicate on it.
    id: str
    object: Literal["event"]
    type: WebhookEventType
    api_version: str
    created_at: str
    environment: Environment
    data: Union[ReferralEventData, PingEventData]

    @classmethod
    def construct_from(cls, values: Mapping[str, Any], last_response: Optional[ResponseMeta] = None) -> "WebhookEvent":
        event = super().construct_from({k: v for k, v in values.items() if k != "data"}, last_response)
        data = values.get("data")
        if isinstance(data, dict):
            data_cls = PingEventData if values.get("type") == "ping" else ReferralEventData
            dict.__setitem__(event, "data", data_cls.construct_from(data))
        elif "data" in values:
            dict.__setitem__(event, "data", data)
        return event


# ─── Request parameters ─────────────────────────────────────────────────────────


class _PatientRequired(TypedDict):
    first_name: str
    #: E.164 (``+2348012345678``) or Nigerian local format (``08012345678``).
    phone: str


class PatientParams(_PatientRequired, total=False):
    last_name: str
    email: str
    city: str
    state: str
    area: str
    preferred_language: PreferredLanguage


class ClinicalParams(TypedDict, total=False):
    condition: str
    #: Write-only: never returned by the API or webhooks.
    notes: str
    priority: Priority
    #: 1–52. Default 4.
    recommended_sessions: int
    referring_clinician: str


class CareParams(TypedDict, total=False):
    preferred_mode: CareMode
    preferred_contact_channel: ContactChannel


class _ConsentRequired(TypedDict):
    #: Must be ``True``: the patient agreed to be contacted by Rehabify.
    granted: bool


class ConsentParams(_ConsentRequired, total=False):
    method: str
    captured_at: TimestampInput
    privacy_notice_version: str


class RequestOptions(TypedDict, total=False):
    """Per-request overrides."""

    #: Timeout for this request, in seconds.
    timeout: float
    #: Maximum retries for this request.
    max_network_retries: int
    #: Extra headers for this request.
    headers: Mapping[str, str]
