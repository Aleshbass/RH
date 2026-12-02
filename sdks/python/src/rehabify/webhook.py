"""Webhook signature verification.

Rehabify signs every delivery with your environment's ``whsec_`` secret::

    X-Rehabify-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">

Verify it against the **raw** request body before trusting the payload::

    event = rehabify.Webhook.construct_event(raw_body, request.headers.get("X-Rehabify-Signature"), secret)
"""

import hashlib
import hmac
import json
import re
import time
from typing import List, Optional, Sequence, Tuple, Union

from .errors import SignatureVerificationError
from .types import WebhookEvent

__all__ = ["Webhook", "WebhookSignature", "SIGNATURE_HEADER", "DEFAULT_TOLERANCE"]

#: Name of the signature header.
SIGNATURE_HEADER = "X-Rehabify-Signature"
#: Default tolerance for the signature timestamp, in seconds (either direction).
DEFAULT_TOLERANCE = 300

_DIGITS = re.compile(r"\A[0-9]+\Z")

Payload = Union[bytes, bytearray, memoryview, str]
Secret = Union[str, Sequence[str]]


def _payload_bytes(payload: Payload) -> bytes:
    if isinstance(payload, str):
        return payload.encode("utf-8")
    if isinstance(payload, (bytes, bytearray, memoryview)):
        return bytes(payload)
    raise SignatureVerificationError(
        "Webhook payload must be the raw request body (bytes or str). It looks like the body was already "
        "parsed: use request.get_data() in Flask, await request.body() in FastAPI, or request.body in Django."
    )


def _secrets(secret: Secret) -> List[str]:
    values = [secret] if isinstance(secret, str) else list(secret)
    values = [s for s in values if isinstance(s, str) and s]
    if not values:
        raise SignatureVerificationError(
            "No webhook signing secret provided. Reveal it in the Partner Portal under Developers → Webhooks (whsec_…)."
        )
    return values


class WebhookSignature(object):
    """Low-level signature helpers."""

    @staticmethod
    def compute_signature(payload: Payload, secret: str, timestamp: int) -> str:
        """Hex HMAC-SHA256 of ``"<timestamp>.<payload>"``, exactly as Rehabify signs deliveries."""
        message = str(int(timestamp)).encode("ascii") + b"." + _payload_bytes(payload)
        return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()

    @staticmethod
    def parse_header(header: str) -> Tuple[Optional[int], List[str]]:
        """Splits ``t=<ts>,v1=<hex>[,v1=<hex>…]`` into the timestamp and every v1 signature."""
        timestamp: Optional[int] = None
        signatures: List[str] = []
        for part in header.split(","):
            key, sep, value = part.partition("=")
            if not sep:
                continue
            key, value = key.strip(), value.strip()
            if key == "t" and _DIGITS.match(value):
                timestamp = int(value)
            elif key == "v1" and value:
                signatures.append(value)
        return timestamp, signatures

    @classmethod
    def verify_header(
        cls,
        payload: Payload,
        header: Optional[str],
        secret: Secret,
        tolerance: int = DEFAULT_TOLERANCE,
        *,
        now: Optional[float] = None,
    ) -> bool:
        """Returns ``True`` or raises :class:`SignatureVerificationError`.

        ``tolerance`` is the maximum age (and clock skew) of the timestamp in seconds; pass 0 to
        skip the check (only for fixed test vectors). ``secret`` may be a list while you rotate.
        """
        body = _payload_bytes(payload)
        keys = _secrets(secret)
        text = body.decode("utf-8", errors="replace")
        if not header:
            raise SignatureVerificationError("Missing {} header.".format(SIGNATURE_HEADER), header, text)
        timestamp, signatures = cls.parse_header(header)
        if timestamp is None or not signatures:
            raise SignatureVerificationError(
                'Malformed {} header: expected "t=<unix seconds>,v1=<hex signature>".'.format(SIGNATURE_HEADER), header, text
            )
        current = time.time() if now is None else now
        if tolerance and tolerance > 0 and abs(current - timestamp) > tolerance:
            raise SignatureVerificationError(
                "Signature timestamp is outside the {}s tolerance (t={}, now={}). Check your server clock, "
                "and never replay old deliveries.".format(tolerance, timestamp, int(current)),
                header,
                text,
            )
        for key in keys:
            expected = cls.compute_signature(body, key, timestamp).encode("ascii")
            for signature in signatures:
                # compare_digest is constant-time for equal lengths and safe for unequal ones.
                if hmac.compare_digest(expected, signature.lower().encode("utf-8")):
                    return True
        raise SignatureVerificationError(
            "No signature matches the expected signature for this payload. Use the raw request body and "
            "this environment's whsec_ secret.",
            header,
            text,
        )


class Webhook(object):
    """Webhook helpers: ``Webhook.construct_event`` and ``Webhook.generate_test_header``."""

    SIGNATURE_HEADER = SIGNATURE_HEADER
    DEFAULT_TOLERANCE = DEFAULT_TOLERANCE

    @staticmethod
    def construct_event(
        payload: Payload,
        sig_header: Optional[str],
        secret: Secret,
        tolerance: int = DEFAULT_TOLERANCE,
        *,
        now: Optional[float] = None,
    ) -> WebhookEvent:
        """Verifies the signature, then parses and returns the event."""
        WebhookSignature.verify_header(payload, sig_header, secret, tolerance, now=now)
        values = json.loads(_payload_bytes(payload).decode("utf-8"))
        return WebhookEvent.construct_from(values)

    @staticmethod
    def generate_test_header(payload: Payload, secret: str, timestamp: Optional[int] = None) -> str:
        """Builds a valid ``X-Rehabify-Signature`` header, for your own tests."""
        ts = int(time.time()) if timestamp is None else int(timestamp)
        return "t={},v1={}".format(ts, WebhookSignature.compute_signature(payload, secret, ts))
