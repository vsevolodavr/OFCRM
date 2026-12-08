from __future__ import annotations

import hashlib
import json
import logging
import os
import shutil
import threading
import time
import urllib.request
from pathlib import Path
from urllib.parse import parse_qsl, urlencode

from flask import has_request_context, make_response, request, session

logger = logging.getLogger(__name__)

CACHE_DIR = Path(os.getenv("MINIAPP_SNAPSHOT_CACHE_DIR", "/tmp/ofbot_miniapp_snapshots"))
PAYROLL_CACHE_DIR = Path(os.getenv("PAYROLL_CACHE_DIR", "/tmp/ofbot_payroll_cache"))
FRESH_SECONDS = int(os.getenv("MINIAPP_SNAPSHOT_FRESH_SECONDS", "30") or 30)
STALE_SECONDS = int(os.getenv("MINIAPP_SNAPSHOT_STALE_SECONDS", "300") or 300)
BACKGROUND_WARM_DEBOUNCE = float(os.getenv("MINIAPP_SNAPSHOT_WARM_DEBOUNCE", "2") or 2)


def _snapshot_cache_enabled() -> bool:
    return os.getenv("MINIAPP_SNAPSHOT_CACHE", "1") != "0"


CACHEABLE_PREFIXES = (
    "/api/miniapp/bootstrap",
    "/api/miniapp/screens/",
    "/api/miniapp/operators",
    "/api/miniapp/models",
    "/api/miniapp/admin/users",
    "/api/miniapp/team-dashboard",
    "/api/miniapp/agency-goal",
    "/api/miniapp/team-goal",
    "/api/miniapp/kpi-goals",
    "/api/miniapp/kpi-subtypes",
    "/api/miniapp/payment-requisites",
    "/api/miniapp/income",
    "/api/miniapp/expenses",
    "/api/miniapp/shifts",
    "/api/miniapp/leaderboard",
    "/api/miniapp/activity/feed",
    "/api/miniapp/risk/summary",
    "/api/miniapp/insights/best-checks",
    "/api/miniapp/teams/archive",
    "/api/miniapp/teams/roster-events",
    "/api/miniapp/admin/notifications",
    "/api/miniapp/payroll/operators",
    "/api/miniapp/payroll/models",
    "/api/miniapp/payroll/bulk",
)
EXCLUDED_PREFIXES = (
    "/api/miniapp/auth",
    "/api/miniapp/income/screens",
    "/api/miniapp/admin/notifications/history",
    "/api/miniapp/operator/notifications/history",
    "/api/miniapp/screens/dashboard",
)
WARM_ENDPOINTS = (
    "/api/miniapp/operators",
    "/api/miniapp/models",
    "/api/miniapp/admin/users",
    "/api/miniapp/agency-goal",
    "/api/miniapp/team-goal",
    "/api/miniapp/team-goal/progress",
    "/api/miniapp/team-dashboard",
    "/api/miniapp/kpi-goals",
    "/api/miniapp/kpi-subtypes?include_inactive=1",
    "/api/miniapp/payment-requisites/tree?include_inactive=1",
    "/api/miniapp/income",
    "/api/miniapp/expenses",
    "/api/miniapp/admin/notifications?status=new",
    "/api/miniapp/leaderboard?period=day&scope=agency",
    "/api/miniapp/activity/feed?limit=25&scope=agency&since=2026-06-01",
    "/api/miniapp/risk/summary",
    "/api/miniapp/insights/best-checks?scopes=agency",
    "/api/miniapp/teams/archive",
    "/api/miniapp/teams/roster-events",
    "/api/miniapp/payroll/models",
    "/api/miniapp/payroll/operators",
    "/api/miniapp/payroll/bulk?kind=operators&lite=1",
)

_last_warm_at = 0.0
_warm_lock = threading.Lock()


def _now() -> float:
    return time.time()


def _ensure_dir() -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)


def _is_cacheable_get() -> bool:
    if request.method != "GET":
        return False
    path = request.path or ""
    if request.headers.get("X-Refresh-Snapshot") == "1":
        return False
    if any(path.startswith(p) for p in EXCLUDED_PREFIXES):
        return False
    if not any(path.startswith(p) for p in CACHEABLE_PREFIXES):
        return False
    if not session.get("ma_user_id"):
        return False
    if request.args.get("refresh") in ("1", "true", "yes"):
        return False
    return True


def _normalized_query() -> str:
    pairs = []
    for k, v in parse_qsl(request.query_string.decode("utf-8", "ignore"), keep_blank_values=True):
        if k == "_ts":
            continue
        pairs.append((k, v))
    pairs.sort()
    return urlencode(pairs)


def _scope_key() -> str:
    bits = [
        str(session.get("ma_user_id") or ""),
        str(session.get("ma_operator_id") or ""),
        "admin" if session.get("ma_is_admin") else "operator",
        "viewas" if session.get("ma_view_as_active") else "normal",
        str(session.get("ma_view_as_owner_tg") or ""),
    ]
    return ":".join(bits)


def _cache_key() -> str:
    raw = "|".join([_scope_key(), request.method, request.path or "", _normalized_query()])
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _cache_path_for_key(key: str) -> Path:
    return CACHE_DIR / f"{key}.json"


def _read_entry(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def _write_entry(key: str, response) -> None:
    try:
        _ensure_dir()
        entry = {
            "created_at": _now(),
            "status": int(response.status_code),
            "content_type": response.headers.get("Content-Type") or "application/json; charset=utf-8",
            "body": response.get_data(as_text=True),
            "path": request.path if has_request_context() else "",
            "scope": _scope_key() if has_request_context() else "",
        }
        _cache_path_for_key(key).write_text(json.dumps(entry, ensure_ascii=False), encoding="utf-8")
    except Exception:
        logger.exception("snapshot cache write failed")


def _response_from_entry(entry: dict, state: str):
    resp = make_response(entry.get("body") or "", int(entry.get("status") or 200))
    resp.headers["Content-Type"] = entry.get("content_type") or "application/json; charset=utf-8"
    resp.headers["X-Miniapp-Snapshot"] = state
    resp.headers["Cache-Control"] = "no-store"
    return resp


def _local_base_url() -> str:
    return f"http://127.0.0.1:{os.getenv('WEB_PORT', '5001')}"


def _spawn_warm(paths: tuple[str, ...] | list[str] | None = None, *, cookie: str = "", reason: str = "manual", delay: float = 0.0) -> None:
    global _last_warm_at
    with _warm_lock:
        t = _now()
        if t - _last_warm_at < BACKGROUND_WARM_DEBOUNCE:
            return
        _last_warm_at = t
    selected = list(paths or WARM_ENDPOINTS)

    def _worker():
        try:
            if delay:
                time.sleep(delay)
            base = _local_base_url()
            for path in selected:
                try:
                    req = urllib.request.Request(base + path, headers={"X-Refresh-Snapshot": "1"})
                    if cookie:
                        req.add_header("Cookie", cookie)
                    urllib.request.urlopen(req, timeout=25).read()
                except Exception:
                    logger.debug("snapshot warm failed for %s (%s)", path, reason, exc_info=True)
        except Exception:
            logger.exception("snapshot warm worker failed")

    threading.Thread(target=_worker, name=f"snapshot-warm-{reason}", daemon=True).start()


def maybe_serve_snapshot():
    if not _snapshot_cache_enabled():
        return None
    if not _is_cacheable_get():
        return None
    key = _cache_key()
    request.environ["miniapp_snapshot_key"] = key
    entry = _read_entry(_cache_path_for_key(key))
    if not entry:
        return None
    age = _now() - float(entry.get("created_at") or 0)
    if age <= FRESH_SECONDS:
        return _response_from_entry(entry, "hit")
    if age <= STALE_SECONDS:
        cookie = request.headers.get("Cookie", "")
        path = request.full_path if request.query_string else request.path
        _spawn_warm([path], cookie=cookie, reason="stale")
        return _response_from_entry(entry, "stale")
    return None


def store_snapshot(response):
    if not _snapshot_cache_enabled():
        return response
    if request.method == "GET" and response.status_code == 200 and request.environ.get("miniapp_snapshot_key"):
        ctype = (response.headers.get("Content-Type") or "").lower()
        if "application/json" in ctype:
            _write_entry(request.environ["miniapp_snapshot_key"], response)
            response.headers["X-Miniapp-Snapshot"] = response.headers.get("X-Miniapp-Snapshot", "miss")
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.path.startswith("/api/miniapp/"):
        if response.status_code < 400:
            invalidate_snapshots_async(reason=f"write:{request.path}")
    return response


def clear_snapshots() -> None:
    try:
        if CACHE_DIR.exists():
            shutil.rmtree(CACHE_DIR)
        if PAYROLL_CACHE_DIR.exists():
            shutil.rmtree(PAYROLL_CACHE_DIR)
    except Exception:
        logger.exception("snapshot cache clear failed")


def _prefixes_for_write_path(path: str) -> tuple[str, ...]:
    p = str(path or "")
    if "/income" in p:
        return (
            "/api/miniapp/income",
            "/api/miniapp/bootstrap",
            "/api/miniapp/screens/stats",
            "/api/miniapp/screens/analytics",
            "/api/miniapp/screens/salary",
            "/api/miniapp/team-dashboard",
            "/api/miniapp/team-goal",
            "/api/miniapp/agency-goal",
            "/api/miniapp/leaderboard",
        )
    if "/payroll" in p:
        return (
            "/api/miniapp/payroll/",
            "/api/miniapp/screens/salary",
            "/api/miniapp/screens/analytics",
        )
    if "/expenses" in p:
        return (
            "/api/miniapp/expenses",
            "/api/miniapp/screens/analytics",
            "/api/miniapp/screens/salary",
        )
    if "/team" in p or "/goal" in p or "/agency-goal" in p or "/kpi-goals" in p:
        return (
            "/api/miniapp/bootstrap",
            "/api/miniapp/screens/stats",
            "/api/miniapp/team-dashboard",
            "/api/miniapp/team-goal",
            "/api/miniapp/agency-goal",
            "/api/miniapp/kpi-goals",
        )
    if "/operators" in p or "/models" in p or "/admin/users" in p:
        return (
            "/api/miniapp/bootstrap",
            "/api/miniapp/operators",
            "/api/miniapp/models",
            "/api/miniapp/team-dashboard",
            "/api/miniapp/screens/project",
            "/api/miniapp/screens/stats",
            "/api/miniapp/screens/salary",
            "/api/miniapp/screens/analytics",
            "/api/miniapp/screens/dashboard",
            "/api/miniapp/screens/income",
        )
    return ("/api/miniapp/bootstrap",)


def invalidate_snapshots_by_prefixes(prefixes: tuple[str, ...] | list[str], *, scope: str = "") -> int:
    if not CACHE_DIR.exists():
        return 0
    needles = tuple(prefixes or ())
    if not needles:
        return 0
    removed = 0
    scope_key = str(scope or "")
    for cache_file in CACHE_DIR.glob("*.json"):
        entry = _read_entry(cache_file)
        if not entry:
            try:
                cache_file.unlink()
                removed += 1
            except Exception:
                logger.debug("snapshot cache unlink failed", exc_info=True)
            continue
        entry_path = str(entry.get("path") or "")
        entry_scope = str(entry.get("scope") or "")
        if scope_key and entry_scope and entry_scope != scope_key:
            continue
        if entry_path and any(entry_path.startswith(prefix) for prefix in needles):
            try:
                cache_file.unlink()
                removed += 1
            except Exception:
                logger.debug("snapshot cache unlink failed", exc_info=True)
    return removed


def clear_payroll_file_cache() -> None:
    try:
        if PAYROLL_CACHE_DIR.exists():
            shutil.rmtree(PAYROLL_CACHE_DIR)
    except Exception:
        logger.exception("payroll file cache clear failed")


def invalidate_snapshots_async(reason: str = "write") -> None:
    cookie = request.headers.get("Cookie", "") if has_request_context() else ""
    path = request.path if has_request_context() else ""
    scope = _scope_key() if has_request_context() else ""
    try:
        from app.services.screen_view_cache import invalidate_for_write_path

        invalidate_for_write_path(path)
    except Exception:
        logger.debug("screen view cache invalidate failed", exc_info=True)
    prefixes = _prefixes_for_write_path(path)
    removed = invalidate_snapshots_by_prefixes(prefixes, scope=scope)
    if removed == 0 and CACHE_DIR.exists() and any(CACHE_DIR.glob("*.json")):
        clear_snapshots()
    if "/payroll" in path or "/income" in path:
        try:
            from app.web.routes.payroll_routes import invalidate_payroll_cache

            invalidate_payroll_cache()
        except Exception:
            clear_payroll_file_cache()
    _spawn_warm(cookie=cookie, reason=reason, delay=0.25)


def warm_snapshots_background(delay: float = 3.0) -> None:
    if not _snapshot_cache_enabled():
        return
    cookie = os.getenv("MINIAPP_STARTUP_WARM_COOKIE", "")
    if not cookie:
        return
    _spawn_warm(cookie=cookie, reason="startup", delay=delay)
