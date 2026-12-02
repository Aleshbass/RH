"""API resources: one class per group of endpoints."""

import re
import urllib.parse
import warnings
from typing import Any, Dict, Iterator, Mapping, Optional, Type, TypeVar

from ._http import Requestor
from ._objects import BinaryResponse, ListObject, RehabifyObject
from .types import (
    BillingMode,
    CareMode,
    CareParams,
    ClinicalParams,
    CommercialTerms,
    Commission,
    CommissionStatus,
    ConsentParams,
    EligibilityResult,
    PatientParams,
    Provider,
    ProviderMode,
    Referral,
    ReferralLink,
    ReferralStatus,
    Report,
    RequestOptions,
    SandboxAdvanceStatus,
    Session,
    SessionStatus,
    TimestampInput,
    WebhookEventType,
    WebhookTest,
)

O = TypeVar("O", bound=RehabifyObject)


def _segment(value: Any, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("{} must be a non-empty string.".format(name))
    return urllib.parse.quote(value.strip(), safe="")


def _compact(**values: Any) -> Dict[str, Any]:
    return {k: v for k, v in values.items() if v is not None}


class _Resource(object):
    def __init__(self, requestor: Requestor) -> None:
        self._requestor = requestor

    def _object(
        self,
        cls: Type[O],
        method: str,
        path: str,
        *,
        query: Optional[Mapping[str, Any]] = None,
        body: Optional[Mapping[str, Any]] = None,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> O:
        data, meta = self._requestor.request(
            method, path, query=query, body=body, idempotency_key=idempotency_key, options=request_options
        )
        return cls.construct_from(data, meta)

    def _list(
        self,
        item_cls: Type[O],
        path: str,
        query: Dict[str, Any],
        request_options: Optional[RequestOptions],
    ) -> "ListObject[O]":
        def fetch(cursor: Optional[str]) -> "ListObject[Any]":
            params = dict(query)
            if cursor:
                params["cursor"] = cursor
            data, meta = self._requestor.request("GET", path, query=params, options=request_options)
            return ListObject.construct_list(data, item_cls, fetch, meta)

        return fetch(query.get("cursor"))


class Referrals(_Resource):
    """``/partners/referrals``"""

    def create(
        self,
        *,
        patient: PatientParams,
        consent: ConsentParams,
        partner_reference: Optional[str] = None,
        clinical: Optional[ClinicalParams] = None,
        care: Optional[CareParams] = None,
        billing_mode: Optional[BillingMode] = None,
        metadata: Optional[Mapping[str, str]] = None,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> Referral:
        """Creates a referral (``POST /partners/referrals``); it starts with status ``received``.

        An ``Idempotency-Key`` is generated for you and reused if the request is retried. Pass
        ``idempotency_key`` to use your own (store it with your pending record).
        """
        body = _compact(
            partner_reference=partner_reference,
            patient=patient,
            clinical=clinical,
            care=care,
            billing_mode=billing_mode,
            consent=consent,
            metadata=metadata,
        )
        return self._object(
            Referral, "POST", "/partners/referrals", body=body, idempotency_key=idempotency_key, request_options=request_options
        )

    def retrieve(self, id: str, *, request_options: Optional[RequestOptions] = None) -> Referral:
        """Retrieves a referral by ``id``, ``tracking_code`` or your ``partner_reference``."""
        return self._object(Referral, "GET", "/partners/referrals/" + _segment(id, "id"), request_options=request_options)

    def list(
        self,
        *,
        limit: Optional[int] = None,
        cursor: Optional[str] = None,
        status: Optional[ReferralStatus] = None,
        partner_reference: Optional[str] = None,
        created_after: Optional[TimestampInput] = None,
        created_before: Optional[TimestampInput] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> "ListObject[Referral]":
        """One page of referrals, newest first. Use ``.auto_paging_iter()`` or :meth:`list_auto_paging` for all pages."""
        query = _compact(
            limit=limit,
            cursor=cursor,
            status=status,
            partner_reference=partner_reference,
            created_after=created_after,
            created_before=created_before,
        )
        return self._list(Referral, "/partners/referrals", query, request_options)

    def list_auto_paging(self, **params: Any) -> Iterator[Referral]:
        """Yields every referral across all pages. Takes the same arguments as :meth:`list`."""
        return self.list(**params).auto_paging_iter()


class Sessions(_Resource):
    """``/partners/sessions``"""

    def list(
        self,
        *,
        referral_id: Optional[str] = None,
        status: Optional[SessionStatus] = None,
        from_: Optional[TimestampInput] = None,
        to: Optional[TimestampInput] = None,
        limit: Optional[int] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> "ListObject[Session]":
        """Sessions for your referrals, newest first. Single page (``next_cursor`` is always ``None``).

        ``from_`` maps to the ``from`` query parameter.
        """
        query = _compact(referral_id=referral_id, status=status, limit=limit, to=to)
        if from_ is not None:
            query["from"] = from_
        return self._list(Session, "/partners/sessions", query, request_options)


_FILENAME = re.compile(r"filename\*?=(?:UTF-8'')?\"?([^\";]+)\"?", re.IGNORECASE)


class Reports(_Resource):
    """``/partners/reports``"""

    def retrieve(self, id: str, *, request_options: Optional[RequestOptions] = None) -> Report:
        """The progress report for a referral (``GET /partners/reports/{id}``)."""
        return self._object(Report, "GET", "/partners/reports/" + _segment(id, "id"), request_options=request_options)

    def pdf(self, id: str, *, request_options: Optional[RequestOptions] = None) -> BinaryResponse:
        """The progress report as PDF bytes (``GET /partners/reports/{id}/pdf``).

        Returns a ``bytes`` subclass with ``.filename``, ``.content_type``, ``.last_response`` and ``.save(path)``.
        """
        (content, headers), meta = self._requestor.request(
            "GET", "/partners/reports/" + _segment(id, "id") + "/pdf", binary=True, options=request_options
        )
        match = _FILENAME.search(headers.get("content-disposition", ""))
        filename = urllib.parse.unquote(match.group(1)) if match else None
        return BinaryResponse(content, filename=filename, content_type=headers.get("content-type"), last_response=meta)


class Providers(_Resource):
    """``/partners/providers``"""

    def list(
        self,
        *,
        city: Optional[str] = None,
        state: Optional[str] = None,
        specialty: Optional[str] = None,
        mode: Optional[ProviderMode] = None,
        limit: Optional[int] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> "ListObject[Provider]":
        """Approved physiotherapists accepting patients. Single page."""
        query = _compact(city=city, state=state, specialty=specialty, mode=mode, limit=limit)
        return self._list(Provider, "/partners/providers", query, request_options)

    def search(
        self,
        *,
        city: Optional[str] = None,
        state: Optional[str] = None,
        specialty: Optional[str] = None,
        mode: Optional[ProviderMode] = None,
        limit: Optional[int] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> "ListObject[Provider]":
        """Same filters and results as :meth:`list`, via ``GET /partners/providers/search``.

        .. deprecated:: 1.0.0
           The API deprecated this alias on 2 December 2026 (removal no earlier than 1 December 2027).
           Use :meth:`list`, which takes the same parameters.
        """
        warnings.warn(
            "providers.search() calls a deprecated endpoint (removal no earlier than 1 December 2027). "
            "Use providers.list(), which takes the same parameters.",
            DeprecationWarning,
            stacklevel=2,
        )
        query = _compact(city=city, state=state, specialty=specialty, mode=mode, limit=limit)
        return self._list(Provider, "/partners/providers/search", query, request_options)


class ReferralLinks(_Resource):
    """``/partners/referral-links``"""

    def create(
        self,
        *,
        campaign_name: Optional[str] = None,
        service_scope: Optional[str] = None,
        default_care_mode: Optional[CareMode] = None,
        expires_at: Optional[TimestampInput] = None,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> ReferralLink:
        """Creates a no-code referral link in your key's environment."""
        body = _compact(
            campaign_name=campaign_name, service_scope=service_scope, default_care_mode=default_care_mode, expires_at=expires_at
        )
        return self._object(
            ReferralLink,
            "POST",
            "/partners/referral-links",
            body=body,
            idempotency_key=idempotency_key,
            request_options=request_options,
        )

    def list(
        self, *, limit: Optional[int] = None, cursor: Optional[str] = None, request_options: Optional[RequestOptions] = None
    ) -> "ListObject[ReferralLink]":
        """One page of your referral links with stats (cursor-paginated)."""
        return self._list(ReferralLink, "/partners/referral-links", _compact(limit=limit, cursor=cursor), request_options)

    def list_auto_paging(self, **params: Any) -> Iterator[ReferralLink]:
        """Yields every referral link across all pages."""
        return self.list(**params).auto_paging_iter()

    def update(self, id: str, *, status: str, request_options: Optional[RequestOptions] = None) -> ReferralLink:
        """Activates (``status="active"``) or deactivates (``"inactive"``) a link."""
        return self._object(
            ReferralLink,
            "PATCH",
            "/partners/referral-links/" + _segment(id, "id"),
            body={"status": status},
            request_options=request_options,
        )


class Commercial(_Resource):
    """``/partners/commercial``"""

    def retrieve(self, *, request_options: Optional[RequestOptions] = None) -> CommercialTerms:
        """Your contract terms and earnings summary."""
        return self._object(CommercialTerms, "GET", "/partners/commercial", request_options=request_options)


class Commissions(_Resource):
    """``/partners/commissions``"""

    def list(
        self,
        *,
        status: Optional[CommissionStatus] = None,
        billing_period: Optional[str] = None,
        limit: Optional[int] = None,
        cursor: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> "ListObject[Commission]":
        """One page of your commission ledger (live only; empty in sandbox)."""
        query = _compact(status=status, billing_period=billing_period, limit=limit, cursor=cursor)
        return self._list(Commission, "/partners/commissions", query, request_options)

    def list_auto_paging(self, **params: Any) -> Iterator[Commission]:
        """Yields every commission across all pages."""
        return self.list(**params).auto_paging_iter()


class Eligibility(_Resource):
    """``/partners/eligibility``"""

    def check(
        self,
        *,
        member_id: str,
        hmo_code: Optional[str] = None,
        requested_sessions: Optional[int] = None,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> EligibilityResult:
        """Sandbox: a simulated eligibility preview. Live keys get ``APIError`` ``feature_not_available`` (501)."""
        body = _compact(member_id=member_id, hmo_code=hmo_code, requested_sessions=requested_sessions)
        return self._object(
            EligibilityResult,
            "POST",
            "/partners/eligibility",
            body=body,
            idempotency_key=idempotency_key,
            request_options=request_options,
        )


class Sandbox(_Resource):
    """``/sandbox/*`` (``sk_test_`` keys only; live keys get ``PermissionError`` ``sandbox_only``)."""

    def advance_referral(
        self,
        id: str,
        status: SandboxAdvanceStatus,
        *,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> Referral:
        """Moves a sandbox referral forward and fires the matching webhooks."""
        return self._object(
            Referral,
            "POST",
            "/sandbox/referrals/" + _segment(id, "id") + "/advance",
            body={"status": status},
            idempotency_key=idempotency_key,
            request_options=request_options,
        )

    def trigger_webhook(
        self,
        type: WebhookEventType,
        *,
        referral_id: Optional[str] = None,
        idempotency_key: Optional[str] = None,
        request_options: Optional[RequestOptions] = None,
    ) -> WebhookTest:
        """Sends a signed test event (any event type, or ``ping``) to your sandbox webhook endpoint."""
        return self._object(
            WebhookTest,
            "POST",
            "/sandbox/trigger-webhook",
            body=_compact(type=type, referral_id=referral_id),
            idempotency_key=idempotency_key,
            request_options=request_options,
        )
