"""In-memory stand-ins for the Joy Wellbeing tests: Redis (only what the code uses) and RH's ops."""

from __future__ import annotations

import copy
import fnmatch

import redis


class FakeRedis:
    def __init__(self, *, broken: set[str] | None = None):
        self.keys: dict[str, str] = {}
        self.lists: dict[str, list[str]] = {}
        self.broken = broken or set()  # method names that raise a RedisError

    def _check(self, name: str) -> None:
        if name in self.broken:
            raise redis.ConnectionError("redis down")

    # strings
    def get(self, key):
        self._check("get")
        return self.keys.get(key)

    def set(self, key, value, ex=None, nx=False):
        self._check("set")
        if nx and key in self.keys:
            return None
        self.keys[key] = str(value)
        return True

    def exists(self, key):
        self._check("exists")
        return int(key in self.keys)

    def delete(self, *keys):
        self._check("delete")
        removed = 0
        for key in keys:
            removed += int(self.keys.pop(key, None) is not None)
            removed += int(self.lists.pop(key, None) is not None)
        return removed

    def incr(self, key):
        self._check("incr")
        self.keys[key] = str(int(self.keys.get(key) or 0) + 1)
        return int(self.keys[key])

    def expire(self, key, seconds):
        return True

    def scan_iter(self, match="*", count=None):
        return [k for k in list(self.keys) + list(self.lists) if fnmatch.fnmatchcase(k, match)]

    # lists
    def _l(self, key):
        return self.lists.setdefault(key, [])

    def lpush(self, key, *values):
        self._check("lpush")
        for value in values:
            self._l(key).insert(0, value)
        return len(self._l(key))

    def rpush(self, key, *values):
        self._l(key).extend(values)
        return len(self._l(key))

    def rpop(self, key):
        self._check("rpop")
        items = self._l(key)
        return items.pop() if items else None

    def brpop(self, key, timeout=0):
        value = self.rpop(key)
        return (key, value) if value is not None else None

    def lrange(self, key, start, end):
        items = self._l(key)
        n = len(items)
        start = n + start if start < 0 else start
        end = n + end if end < 0 else end
        return items[max(start, 0):end + 1]

    def ltrim(self, key, start, end):
        self.lists[key] = self.lrange(key, start, end)

    def llen(self, key):
        return len(self._l(key))

    def pipeline(self, transaction=True):
        fake = self

        class Pipe:
            def __init__(self):
                self.ops = []

            def __getattr__(self, name):
                return lambda *a, **k: self.ops.append((name, a, k)) or self

            def execute(self):
                return [getattr(fake, name)(*a, **k) for name, a, k in self.ops]

        return Pipe()

    def eval(self, script, numkeys, *args):
        """Only the enqueue-once script in app/queue/tasks.py: SET NX the lock, then LPUSH."""
        lock, queue, payload, _ttl = args
        if lock in self.keys:
            return 0
        self.keys[lock] = "1"
        self.lpush(queue, payload)
        return 1


class FakeRH:
    """RH's wellbeing ops, recording every call."""

    def __init__(self, *, available: bool = True, audience: str = "prospect", profile: dict | None = None,
                 consent_version: str = "wb-1", can_programmes: bool = True):
        self.calls: list[tuple[str, dict]] = []
        self.reports: list[list[dict]] = []
        self.fail_reports = False
        self.status_data = {
            "enabled": True, "eligible": available, "audience": audience, "in_care": False,
            "can_programmes": can_programmes, "available": available, "consent_version": consent_version,
            "profile": copy.deepcopy(profile),
        }

    def wellbeing_status(self, *, patient_id, actor):
        self.calls.append(("status", {"patient_id": patient_id}))
        return copy.deepcopy(self.status_data)

    def wellbeing_update(self, *, patient_id, action, actor, fields=None):
        fields = dict(fields or {})
        self.calls.append((action, fields))
        if not self.status_data["available"] and action != "stop":
            return {"ok": False, "reason": "not_eligible"}
        profile = self.status_data["profile"] or {"status": "invited"}
        if action == "consent":
            profile = {**profile, "status": "onboarding", "consent_at": 1}
        elif action == "profile":
            profile = {**profile, **fields}
            if "city" in fields or "lat" in fields:
                profile["has_location"] = True
        elif action == "activate":
            profile = {**profile, **fields, "status": "active"}
        elif action == "pause":
            profile = {**profile, "status": "paused", "paused_until": 1_900_000_000_000}
        elif action == "resume":
            profile = {**profile, "status": "active"}
        elif action == "stop":
            profile = {**profile, "status": "opted_out"}
        self.status_data["profile"] = profile
        return {"ok": True, "profile": copy.deepcopy(profile)}

    def wellbeing_report(self, items):
        if self.fail_reports:
            from app.integrations.rh_client import RHIntegrationError

            raise RHIntegrationError("DEPENDENCY_UNAVAILABLE", "down", retryable=True)
        self.reports.append(list(items))
        return {"accepted": len(items)}

    # Phase 4 ops (programmes and screening): canned answers per operation, set by each test
    ops: dict

    def _op(self, operation, data):
        self.calls.append((operation, {k: v for k, v in dict(data).items() if k != "patient_id"}))
        answer = getattr(self, "ops", {}).get(operation, {"ok": True})
        return copy.deepcopy(answer(data) if callable(answer) else answer)

    def operational_query(self, operation, *, actor, data):
        return self._op(operation, data)

    def operational_mutation(self, operation, *, actor, data, idempotency_key):
        return self._op(operation, data)

    def actions(self) -> list[str]:
        return [name for name, _ in self.calls if name != "status"]
