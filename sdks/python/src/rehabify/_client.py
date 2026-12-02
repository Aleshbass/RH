"""The Rehabify client."""

import math
import platform
import re
from typing import Any, Mapping, Optional

from ._http import HTTPClient, Requestor, UrllibHTTPClient
from ._resources import (
    Commercial,
    Commissions,
    Eligibility,
    Providers,
    ReferralLinks,
    Referrals,
    Reports,
    Sandbox,
    Sessions,
)
from ._version import DEFAULT_BASE_URL, VERSION
from .errors import ConfigurationError
from .types import Health, RequestOptions
from .webhook import Webhook

__all__ = ["Rehabify"]

_KEY_PREFIX = re.compile(r"\Ask_(test|live)_")


def _validate_api_key(api_key: Any) -> str:
    if api_key is None or (isinstance(api_key, str) and not api_key.strip()):
        raise ConfigurationError(
            "No API key provided. Pass your secret key: Rehabify(os.environ['REHABIFY_API_KEY']). "
            "Create keys in the Partner Portal under Developers → API keys."
        )
    if not isinstance(api_key, str):
        raise ConfigurationError("The API key must be a string, got {}.".format(type(api_key).__name__))
    if api_key.startswith("pk_"):
        raise ConfigurationError(
            "Publishable keys (pk_…) are for the website widget and can't call the partner API. "
            "Use a secret key (sk_test_… or sk_live_…) with the rehabify Python SDK, and only on your server."
        )
    if api_key.startswith("whsec_"):
        raise ConfigurationError(
            "That is a webhook signing secret (whsec_…), not an API key. Pass it to rehabify.Webhook.construct_event instead."
        )
    if re.search(r"\s", api_key):
        raise ConfigurationError("The API key contains whitespace. Check for a stray space or newline when it was copied.")
    if not _KEY_PREFIX.match(api_key):
        raise ConfigurationError("Invalid API key: secret keys start with sk_test_ (sandbox) or sk_live_ (live).")
    return api_key


def _number(value: Any, name: str, allow_zero: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0 or (value == 0 and not allow_zero):
        raise ConfigurationError("{} must be a {} number.".format(name, "non-negative" if allow_zero else "positive"))
    return float(value)


class Rehabify(object):
    """The Rehabify Partner API client.

    ::

        import os
        from rehabify import Rehabify

        client = Rehabify(os.environ["REHABIFY_API_KEY"])
        referral = client.referrals.create(patient={...}, consent={"granted": True})

    :param api_key: Your secret key (``sk_test_…`` or ``sk_live_…``).
    :param base_url: API base URL. Default ``https://api.physioaroundme.com/v1``.
    :param timeout: Socket timeout per attempt, in seconds. Default 30.
    :param max_network_retries: Retries for network errors, 409 ``idempotency_request_in_progress``,
        429 and 5xx (500/502/503/504). Default 2.
    :param http_client: A custom transport (see :class:`rehabify.HTTPClient`).
    :param app_info: ``{"name": ..., "version": ..., "url": ...}`` identifying your integration in the User-Agent.
    :param default_headers: Headers sent with every request.
    :param retry_initial_delay: First retry delay cap in seconds (exponential backoff, full jitter). Default 0.5.
    :param retry_max_delay: Maximum retry delay in seconds. Default 8.
    :param max_retry_after: A 429 whose ``Retry-After`` exceeds this (seconds) is raised instead of retried. Default 60.
    """

    VERSION = VERSION
    #: Webhook helpers (also importable as ``rehabify.Webhook``).
    webhooks = Webhook

    def __init__(
        self,
        api_key: Optional[str],
        *,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 30.0,
        max_network_retries: int = 2,
        http_client: Optional[HTTPClient] = None,
        app_info: Optional[Mapping[str, str]] = None,
        default_headers: Optional[Mapping[str, str]] = None,
        retry_initial_delay: float = 0.5,
        retry_max_delay: float = 8.0,
        max_retry_after: float = 60.0,
    ) -> None:
        key = _validate_api_key(api_key)
        if not isinstance(base_url, str) or not re.match(r"\Ahttps?://", base_url, re.IGNORECASE):
            raise ConfigurationError('base_url must be an absolute http(s) URL, got "{}".'.format(base_url))
        retries = _number(max_network_retries, "max_network_retries", allow_zero=True)

        user_agent = "rehabify-python/{} python/{}".format(VERSION, platform.python_version())
        if app_info and app_info.get("name"):
            user_agent += " " + app_info["name"]
            if app_info.get("version"):
                user_agent += "/" + app_info["version"]
            if app_info.get("url"):
                user_agent += " (" + app_info["url"] + ")"

        #: ``sandbox`` for ``sk_test_`` keys, ``live`` for ``sk_live_`` keys.
        self.environment = "live" if key.startswith("sk_live_") else "sandbox"
        #: The base URL requests are sent to.
        self.base_url = base_url.rstrip("/")
        self._requestor = Requestor(
            api_key=key,
            base_url=self.base_url,
            timeout=_number(timeout, "timeout"),
            max_network_retries=int(retries),
            retry_initial_delay=_number(retry_initial_delay, "retry_initial_delay", allow_zero=True),
            retry_max_delay=_number(retry_max_delay, "retry_max_delay", allow_zero=True),
            max_retry_after=_number(max_retry_after, "max_retry_after", allow_zero=True),
            http_client=http_client or UrllibHTTPClient(),
            user_agent=user_agent,
            client_version="rehabify-python/" + VERSION,
            default_headers=default_headers or {},
        )

        self.referrals = Referrals(self._requestor)
        self.sessions = Sessions(self._requestor)
        self.reports = Reports(self._requestor)
        self.providers = Providers(self._requestor)
        self.referral_links = ReferralLinks(self._requestor)
        self.commercial = Commercial(self._requestor)
        self.commissions = Commissions(self._requestor)
        self.eligibility = Eligibility(self._requestor)
        #: Sandbox-only helpers.
        self.sandbox = Sandbox(self._requestor)

    def health(self, *, request_options: Optional[RequestOptions] = None) -> Health:
        """Checks that the API is up (``GET /health``). Unauthenticated: your key isn't sent.

        Returns ``status == "degraded"`` (HTTP 503) instead of raising when the API answers but a dependency is down.
        """
        data, meta = self._requestor.request(
            "GET", "/health", authenticated=False, options=request_options, accept_statuses=(503,)
        )
        return Health.construct_from(data, meta)

    def __repr__(self) -> str:
        return "Rehabify(environment={!r}, base_url={!r})".format(self.environment, self.base_url)
