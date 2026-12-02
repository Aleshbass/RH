"""Response objects: dicts with attribute access, typed subclasses and response metadata."""

import typing
from typing import Any, Callable, Dict, Generic, Iterator, List, Mapping, Optional, Type, TypeVar, Union

__all__ = ["RehabifyObject", "ListObject", "ResponseMeta", "RateLimitInfo", "BinaryResponse"]

T = TypeVar("T")
O = TypeVar("O", bound="RehabifyObject")


class RateLimitInfo(object):
    """The ``X-RateLimit-*`` headers. ``reset`` is in Unix seconds."""

    __slots__ = ("limit", "remaining", "reset")

    def __init__(self, limit: Optional[int], remaining: Optional[int], reset: Optional[int]) -> None:
        self.limit = limit
        self.remaining = remaining
        self.reset = reset

    def __repr__(self) -> str:
        return "RateLimitInfo(limit={!r}, remaining={!r}, reset={!r})".format(self.limit, self.remaining, self.reset)


class ResponseMeta(object):
    """Metadata about the HTTP response a value came from (available as ``obj.last_response``)."""

    __slots__ = (
        "status_code",
        "headers",
        "request_id",
        "environment",
        "api_version",
        "idempotency_key",
        "idempotent_replayed",
        "rate_limit",
        "attempts",
    )

    def __init__(
        self,
        status_code: int,
        headers: Mapping[str, str],
        idempotency_key: Optional[str] = None,
        attempts: int = 1,
    ) -> None:
        def _int(name: str) -> Optional[int]:
            value = headers.get(name)
            try:
                return int(float(value)) if value not in (None, "") else None
            except (TypeError, ValueError):
                return None

        env = headers.get("x-rehabify-environment")
        #: HTTP status code.
        self.status_code = status_code
        #: Response headers with lower-cased names.
        self.headers: Dict[str, str] = dict(headers)
        #: The ``X-Request-Id`` header. Quote it to Rehabify support.
        self.request_id: Optional[str] = headers.get("x-request-id")
        #: ``sandbox`` or ``live`` (``X-Rehabify-Environment``).
        self.environment: Optional[str] = env if env in ("sandbox", "live") else None
        #: ``X-Rehabify-Api-Version``, e.g. ``v1``.
        self.api_version: Optional[str] = headers.get("x-rehabify-api-version")
        #: The ``Idempotency-Key`` that was sent (POST requests only).
        self.idempotency_key = idempotency_key
        #: ``True`` when the response was replayed for a repeated ``Idempotency-Key``.
        self.idempotent_replayed = headers.get("idempotent-replayed") == "true"
        #: The ``X-RateLimit-*`` headers.
        self.rate_limit = RateLimitInfo(_int("x-ratelimit-limit"), _int("x-ratelimit-remaining"), _int("x-ratelimit-reset"))
        #: How many HTTP attempts were made (1 means no retries).
        self.attempts = attempts

    def __repr__(self) -> str:
        return "ResponseMeta(status_code={!r}, request_id={!r}, environment={!r}, attempts={!r})".format(
            self.status_code, self.request_id, self.environment, self.attempts
        )


_HINTS: Dict[type, Dict[str, Any]] = {}


def _hints_for(cls: type) -> Dict[str, Any]:
    hints = _HINTS.get(cls)
    if hints is None:
        try:
            hints = typing.get_type_hints(cls)
        except Exception:  # pragma: no cover - defensive: unresolvable annotations
            hints = {}
        _HINTS[cls] = hints
    return hints


def _unwrap_optional(hint: Any) -> Any:
    if getattr(hint, "__origin__", None) is Union:
        args = [a for a in hint.__args__ if a is not type(None)]
        if len(args) == 1:
            return args[0]
    return hint


def _object_class(hint: Any) -> Type["RehabifyObject"]:
    hint = _unwrap_optional(hint)
    if isinstance(hint, type) and issubclass(hint, RehabifyObject):
        return hint
    return RehabifyObject


def _list_item_hint(hint: Any) -> Any:
    hint = _unwrap_optional(hint)
    if getattr(hint, "__origin__", None) in (list, List):
        args = getattr(hint, "__args__", None) or (Any,)
        return args[0]
    return Any


def _convert(value: Any, hint: Any) -> Any:
    if isinstance(value, dict):
        return _object_class(hint).construct_from(value)
    if isinstance(value, list):
        item_hint = _list_item_hint(hint)
        return [_convert(item, item_hint) for item in value]
    return value


class RehabifyObject(Dict[str, Any]):
    """A JSON object from the API.

    It is a ``dict`` (``obj["tracking_code"]``, ``json.dumps(obj)``) that also allows
    attribute access (``obj.tracking_code``). Typed subclasses such as :class:`rehabify.types.Referral`
    declare the documented fields for editors and type checkers.
    """

    #: Metadata about the HTTP response (request id, environment, headers…). ``None`` for nested objects.
    last_response: Optional[ResponseMeta] = None

    def __getattr__(self, name: str) -> Any:
        if name.startswith("_"):
            raise AttributeError(name)
        try:
            return self[name]
        except KeyError:
            raise AttributeError("{} has no field {!r}".format(type(self).__name__, name)) from None

    def __dir__(self) -> List[str]:
        return sorted(set(super().__dir__()) | {k for k in self.keys() if isinstance(k, str) and k.isidentifier()})

    def __repr__(self) -> str:
        return "{}({})".format(type(self).__name__, dict.__repr__(self))

    @classmethod
    def construct_from(cls: Type[O], values: Mapping[str, Any], last_response: Optional[ResponseMeta] = None) -> O:
        """Builds an object (and its nested objects) from decoded JSON."""
        obj = cls()
        hints = _hints_for(cls)
        for key, value in values.items():
            dict.__setitem__(obj, key, _convert(value, hints.get(key, Any)))
        if last_response is not None:
            object.__setattr__(obj, "last_response", last_response)
        return obj

    def to_dict(self) -> Dict[str, Any]:
        """A deep copy as plain ``dict``/``list`` values."""

        def plain(value: Any) -> Any:
            if isinstance(value, dict):
                return {k: plain(v) for k, v in value.items()}
            if isinstance(value, list):
                return [plain(v) for v in value]
            return value

        result: Dict[str, Any] = plain(self)
        return result


class ListObject(RehabifyObject, Generic[T]):
    """A page of results: ``object``, ``data``, ``has_more`` and ``next_cursor``.

    Iterate across every page with :meth:`auto_paging_iter`.
    """

    object: str
    data: List[T]
    has_more: bool
    #: Pass as ``cursor`` to get the next page. ``None`` on the last page and on single-page endpoints.
    next_cursor: Optional[str]

    _fetch_next: Optional[Callable[[str], "ListObject[T]"]] = None

    @classmethod
    def construct_list(
        cls,
        values: Mapping[str, Any],
        item_cls: Type[RehabifyObject],
        fetch_next: Optional[Callable[[str], "ListObject[Any]"]],
        last_response: Optional[ResponseMeta],
    ) -> "ListObject[Any]":
        obj: ListObject[Any] = cls()
        for key, value in values.items():
            if key == "data" and isinstance(value, list):
                dict.__setitem__(obj, key, [_convert(item, item_cls) for item in value])
            else:
                dict.__setitem__(obj, key, _convert(value, Any))
        object.__setattr__(obj, "_fetch_next", fetch_next)
        if last_response is not None:
            object.__setattr__(obj, "last_response", last_response)
        return obj

    def auto_paging_iter(self) -> Iterator[T]:
        """Yields every item on this page and on every following page (fetched lazily)."""
        page: ListObject[T] = self
        previous_cursor: Optional[str] = None
        while True:
            for item in page.get("data") or []:
                yield item
            cursor = page.get("next_cursor")
            fetch_next = page._fetch_next
            # Single-page endpoints (sessions, providers) always return next_cursor: None.
            if not page.get("has_more") or not cursor or cursor == previous_cursor or fetch_next is None:
                return
            previous_cursor = cursor
            page = fetch_next(cursor)


class BinaryResponse(bytes):
    """Raw bytes from the API (the progress report PDF), with response metadata attached."""

    #: File name from ``Content-Disposition``, e.g. ``rehabify-report-RHB-4829173655.pdf``.
    filename: Optional[str]
    #: The ``Content-Type`` header, e.g. ``application/pdf``.
    content_type: Optional[str]
    #: Metadata about the HTTP response.
    last_response: Optional[ResponseMeta]

    def __new__(
        cls,
        content: bytes,
        filename: Optional[str] = None,
        content_type: Optional[str] = None,
        last_response: Optional[ResponseMeta] = None,
    ) -> "BinaryResponse":
        obj = super().__new__(cls, content)
        obj.filename = filename
        obj.content_type = content_type
        obj.last_response = last_response
        return obj

    def save(self, path: str) -> None:
        """Writes the bytes to ``path``."""
        with open(path, "wb") as handle:
            handle.write(bytes(self))
