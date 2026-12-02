"""Exceptions raised by the Rehabify SDK.

Every exception derives from :class:`RehabifyError`. API errors carry the documented
error fields (``type``, ``code``, ``param``, ``request_id``, ``doc_url``) plus the HTTP
status, response headers and raw body.
"""

from typing import Any, Dict, Mapping, Optional, Type

__all__ = [
    "RehabifyError",
    "InvalidRequestError",
    "AuthenticationError",
    "PermissionError",
    "PermissionDeniedError",
    "NotFoundError",
    "ConflictError",
    "RateLimitError",
    "APIError",
    "APIConnectionError",
    "APITimeoutError",
    "ConfigurationError",
    "SignatureVerificationError",
    "error_class_for",
]


class RehabifyError(Exception):
    """Base class of every error raised by the SDK."""

    def __init__(
        self,
        message: str,
        *,
        status: Optional[int] = None,
        type: Optional[str] = None,
        code: Optional[str] = None,
        param: Optional[str] = None,
        request_id: Optional[str] = None,
        doc_url: Optional[str] = None,
        headers: Optional[Mapping[str, str]] = None,
        http_body: Optional[str] = None,
        json_body: Any = None,
        environment: Optional[str] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        #: HTTP status code, when the error came from an API response.
        self.status = status
        #: The error ``type``, e.g. ``invalid_request_error``.
        self.type = type
        #: The stable, machine-readable error ``code``, e.g. ``validation_error``. Branch on this.
        self.code = code
        #: The field or parameter at fault, e.g. ``patient.phone``.
        self.param = param
        #: The request ID (``X-Request-Id``). Quote it to Rehabify support.
        self.request_id = request_id
        #: Link to the documentation for this error code.
        self.doc_url = doc_url
        #: Response headers, with lower-cased names.
        self.headers: Dict[str, str] = dict(headers or {})
        #: The raw response body text.
        self.http_body = http_body
        #: The parsed JSON body, when the body was JSON.
        self.json_body = json_body
        #: The environment that handled the request (``X-Rehabify-Environment``).
        self.environment = environment

    @property
    def http_status(self) -> Optional[int]:
        """Alias of :attr:`status`."""
        return self.status

    def __str__(self) -> str:
        if self.request_id:
            return "{} (request_id={})".format(self.message, self.request_id)
        return self.message

    def __repr__(self) -> str:
        return "{}(message={!r}, status={!r}, code={!r}, request_id={!r})".format(
            type(self).__name__, self.message, self.status, self.code, self.request_id
        )


class InvalidRequestError(RehabifyError):
    """400, 410 and 422 (and any other 4xx without a more specific class): the request needs to change."""


class AuthenticationError(RehabifyError):
    """401: the API key is missing, unknown or revoked."""


class PermissionError(RehabifyError):  # noqa: A001 - mirrors the API's permission_error type
    """403: ``partner_inactive``, ``production_access_required`` or ``sandbox_only``."""


PermissionDeniedError = PermissionError
"""Alias of :class:`PermissionError` that doesn't shadow the built-in name."""


class NotFoundError(RehabifyError):
    """404: the resource doesn't exist in this environment."""


class ConflictError(RehabifyError):
    """409: the request conflicts with existing state."""

    def __init__(self, message: str, *, existing: Optional[Mapping[str, str]] = None, **kwargs: Any) -> None:
        super().__init__(message, **kwargs)
        #: On ``duplicate_partner_reference``: ``{"id": ..., "tracking_code": ...}`` of the existing referral.
        self.existing = dict(existing) if existing else None


class RateLimitError(RehabifyError):
    """429: too many requests."""

    def __init__(self, message: str, *, retry_after: Optional[float] = None, **kwargs: Any) -> None:
        super().__init__(message, **kwargs)
        #: Seconds to wait before retrying (``Retry-After``), when the API sent it.
        self.retry_after = retry_after


class APIError(RehabifyError):
    """5xx: a problem on Rehabify's side, or a feature that isn't available yet (501)."""


class APIConnectionError(RehabifyError):
    """The request never got an HTTP response: DNS, TCP, TLS or a dropped connection."""


class APITimeoutError(APIConnectionError):
    """The request timed out."""


class ConfigurationError(RehabifyError, ValueError):
    """The SDK was configured wrongly, for example with a publishable (``pk_``) key."""


class SignatureVerificationError(RehabifyError):
    """A webhook signature didn't verify. Respond with a 4xx and don't trust the payload."""

    def __init__(self, message: str, sig_header: Optional[str] = None, http_body: Optional[str] = None) -> None:
        super().__init__(message, http_body=http_body)
        #: The ``X-Rehabify-Signature`` header that was checked.
        self.sig_header = sig_header


_TYPE_TO_CLASS: Dict[str, Type[RehabifyError]] = {
    "invalid_request_error": InvalidRequestError,
    "authentication_error": AuthenticationError,
    "permission_error": PermissionError,
    "not_found_error": NotFoundError,
    "conflict_error": ConflictError,
    "rate_limit_error": RateLimitError,
    "api_error": APIError,
}


def error_class_for(status: int, error_type: Optional[str] = None) -> Type[RehabifyError]:
    """Picks the error class for an HTTP status, falling back to the API's error ``type``."""
    if status in (400, 410, 422):
        return InvalidRequestError
    if status == 401:
        return AuthenticationError
    if status == 403:
        return PermissionError
    if status == 404:
        return NotFoundError
    if status == 409:
        return ConflictError
    if status == 429:
        return RateLimitError
    if status >= 500:
        return APIError
    if error_type and error_type in _TYPE_TO_CLASS:
        return _TYPE_TO_CLASS[error_type]
    if status >= 400:
        return InvalidRequestError
    return APIError
