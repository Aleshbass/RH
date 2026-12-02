"""Official Python SDK for the Rehabify Partner API (v1).

::

    import os
    import rehabify

    client = rehabify.Rehabify(os.environ["REHABIFY_API_KEY"])
    page = client.referrals.list(limit=50)
    event = rehabify.Webhook.construct_event(raw_body, signature_header, webhook_secret)
"""

from ._client import Rehabify
from ._http import HTTPClient, UrllibHTTPClient
from ._objects import BinaryResponse, ListObject, RateLimitInfo, RehabifyObject, ResponseMeta
from ._version import API_VERSION, DEFAULT_BASE_URL, VERSION
from .errors import (
    APIConnectionError,
    APIError,
    APITimeoutError,
    AuthenticationError,
    ConfigurationError,
    ConflictError,
    InvalidRequestError,
    NotFoundError,
    PermissionDeniedError,
    PermissionError,
    RateLimitError,
    RehabifyError,
    SignatureVerificationError,
)
from .webhook import Webhook, WebhookSignature

__version__ = VERSION

__all__ = [
    "Rehabify",
    "Webhook",
    "WebhookSignature",
    "RehabifyObject",
    "ListObject",
    "ResponseMeta",
    "RateLimitInfo",
    "BinaryResponse",
    "HTTPClient",
    "UrllibHTTPClient",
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
    "VERSION",
    "API_VERSION",
    "DEFAULT_BASE_URL",
    "__version__",
]
