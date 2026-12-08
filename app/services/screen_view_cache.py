"""In-memory scoped cache for miniapp screen view models."""

from __future__ import annotations

import threading
import time
from typing import Any

_DEFAULT_TTL = 30.0
_lock = threading.Lock()
_entries: dict[str, dict[str, Any]] = {}


def _now() -> float:
    return time.time()


def make_scope_key(scope, route: str, *, period: str = "") -> str:
    bits = [
        str(getattr(scope, "user_id", "") or ""),
        str(getattr(scope, "operator_id", "") or ""),
        str(getattr(scope, "is_admin", False)),
        str(getattr(scope, "is_owner", False)),
        route,
        period or "",
    ]
    return ":".join(bits)


def get_cached(key: str) -> dict | None:
    with _lock:
        entry = _entries.get(key)
        if not entry:
            return None
        if _now() - float(entry.get("created_at") or 0) > float(entry.get("ttl") or _DEFAULT_TTL):
            _entries.pop(key, None)
            return None
        return entry.get("payload")


def set_cached(key: str, payload: dict, *, ttl: float = _DEFAULT_TTL) -> None:
    with _lock:
        _entries[key] = {
            "created_at": _now(),
            "ttl": ttl,
            "payload": payload,
        }


def invalidate_routes(routes: list[str] | tuple[str, ...] | None = None) -> None:
    if not routes:
        with _lock:
            _entries.clear()
        return
    needle = tuple(str(r) for r in routes)
    with _lock:
        doomed = [k for k in _entries if any(f":{r}:" in f":{k}:" or k.endswith(f":{r}") or f":{r}" in k for r in needle)]
        for key in doomed:
            _entries.pop(key, None)


def invalidate_for_write_path(path: str) -> None:
    p = str(path or "")
    if "/income" in p:
        invalidate_routes(["stats", "income", "analytics", "salary", "dashboard"])
    elif "/payroll" in p:
        invalidate_routes(["salary", "analytics", "dashboard"])
    elif "/team" in p or "/goal" in p or "/agency-goal" in p:
        invalidate_routes(["stats", "project", "dashboard"])
    elif "/expenses" in p:
        invalidate_routes(["analytics", "salary", "dashboard"])
    elif "/operators" in p or "/models" in p:
        invalidate_routes(["stats", "project", "salary", "income", "dashboard", "analytics"])
