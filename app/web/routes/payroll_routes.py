from flask import g, request
import concurrent.futures
import logging
import os
import threading
import time
import json
from pathlib import Path

from app.repositories.operators_repo import list_operators_for_payroll
from app.services.admin_permissions import has_admin_permission
from app.services.miniapp_summary_service import (
    operator_payroll_summary_payload,
    payroll_summary_from_cached_payloads,
)
from app.services.payroll_service import (
    bulk_pay_payouts_payload,
    create_model_payout_payload,
    assign_operator_payout_bonus_payload,
    create_operator_payout_payload,
    ensure_payroll_schema,
    list_bulk_payroll_payload,
    list_operator_model_settings_payload,
    list_model_payroll_payload,
    list_operator_payroll_payload,
    cancel_early_batch_payload,
    materialize_current_period_payout_payload,
    materialize_early_batch_payload,
    materialize_model_payroll_periods,
    materialize_operator_payroll_periods,
    model_payout_history_payload,
    model_period_calc,
    my_operator_payroll_payload,
    operator_period_calc,
    operator_payout_history_payload,
    payroll_period_for,
    payout_status,
    update_model_payroll_payload,
    update_operator_model_setting_payload,
)
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_admin_permission, require_auth


logger = logging.getLogger(__name__)
_PAYROLL_CACHE_TTL_SECONDS = int(os.getenv("PAYROLL_CACHE_TTL_SECONDS", "900") or 900)
_OPERATOR_PAYROLL_CACHE = {"payload": None, "status": None, "ts": 0.0, "loading": False}
_MODEL_PAYROLL_CACHE = {"payload": None, "status": None, "ts": 0.0, "loading": False}
_PAYROLL_CACHE_DIR = Path(os.getenv("PAYROLL_CACHE_DIR", "/tmp/ofbot_payroll_cache"))
_OPERATOR_PAYROLL_CACHE_FILE = _PAYROLL_CACHE_DIR / "operators.json"
_MODEL_PAYROLL_CACHE_FILE = _PAYROLL_CACHE_DIR / "models.json"
_BULK_PAYROLL_CACHES: dict[str, dict] = {}
_BULK_PAYROLL_LOADING: set[str] = set()
_WARM_LOCK = threading.Lock()
_WARM_STATE = {"scheduled": False, "last_at": 0.0}
_WARM_MIN_INTERVAL = float(os.getenv("PAYROLL_WARM_MIN_INTERVAL", "120") or 120)


def _str(v):
    return str(v) if v is not None else None


def _cache_file_get(path, *, allow_stale=False):
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        if not allow_stale and time.monotonic() - float(raw.get("ts") or 0) > _PAYROLL_CACHE_TTL_SECONDS:
            return None
        return raw.get("payload"), int(raw.get("status") or 200)
    except Exception:
        return None


def _cache_file_set(path, payload, status):
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({"payload": payload, "status": status, "ts": time.monotonic()}, ensure_ascii=False, default=str), encoding="utf-8")
    except Exception:
        logger.exception("payroll file cache write failed: %s", path)


def _cache_get(cache):
    if cache.get("payload") is None:
        return None
    if time.monotonic() - float(cache.get("ts") or 0) > _PAYROLL_CACHE_TTL_SECONDS:
        return None
    return cache.get("payload"), int(cache.get("status") or 200)


def _cache_set(cache, payload, status):
    cache["payload"] = payload
    cache["status"] = status
    cache["ts"] = time.monotonic()


def _bulk_cache_key(kind: str, lite: bool) -> str:
    return f"{(kind or 'operators').strip().lower()}:{'lite' if lite else 'full'}"


def _bulk_cache_file(kind: str, lite: bool) -> Path:
    return _PAYROLL_CACHE_DIR / "bulk" / f"{_bulk_cache_key(kind, lite).replace(':', '_')}.json"


def _clear_payroll_cache():
    for cache in (_OPERATOR_PAYROLL_CACHE, _MODEL_PAYROLL_CACHE):
        cache["payload"] = None
        cache["status"] = None
        cache["ts"] = 0.0
        cache["loading"] = False
    _BULK_PAYROLL_CACHES.clear()
    _BULK_PAYROLL_LOADING.clear()
    for path in (_OPERATOR_PAYROLL_CACHE_FILE, _MODEL_PAYROLL_CACHE_FILE):
        try:
            path.unlink(missing_ok=True)
        except Exception:
            logger.exception("payroll cache delete failed: %s", path)
    bulk_dir = _PAYROLL_CACHE_DIR / "bulk"
    try:
        if bulk_dir.exists():
            for path in bulk_dir.glob("*.json"):
                path.unlink(missing_ok=True)
    except Exception:
        logger.exception("bulk payroll cache delete failed")


def invalidate_payroll_cache() -> None:
    """Clear in-memory and on-disk payroll list caches."""
    _clear_payroll_cache()
    with _WARM_LOCK:
        _WARM_STATE["last_at"] = 0.0
    try:
        from app.web.snapshot_cache import clear_payroll_file_cache

        clear_payroll_file_cache()
    except Exception:
        logger.exception("payroll file cache clear failed")


def _cached_admin_payroll_pair(*, allow_stale=False):
    operator_payload = _cache_get(_OPERATOR_PAYROLL_CACHE)
    model_payload = _cache_get(_MODEL_PAYROLL_CACHE)
    if operator_payload is not None and model_payload is not None:
        return operator_payload, model_payload
    operator_payload = _cache_file_get(_OPERATOR_PAYROLL_CACHE_FILE, allow_stale=allow_stale)
    model_payload = _cache_file_get(_MODEL_PAYROLL_CACHE_FILE, allow_stale=allow_stale)
    if operator_payload is not None and model_payload is not None:
        _cache_set(_OPERATOR_PAYROLL_CACHE, operator_payload[0], operator_payload[1])
        _cache_set(_MODEL_PAYROLL_CACHE, model_payload[0], model_payload[1])
        return operator_payload, model_payload
    return None


def _build_operator_payroll_payload(*, lightweight=True):
    return list_operator_payroll_payload(
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_operator_periods_fn=materialize_operator_payroll_periods,
        list_active_operators_fn=list_operators_for_payroll,
        to_str_fn=_str,
        payroll_period_for_fn=payroll_period_for,
        operator_period_calc_fn=operator_period_calc,
        lightweight=lightweight,
    )


def _build_model_payroll_payload(*, lightweight=True):
    return list_model_payroll_payload(
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_model_periods_fn=materialize_model_payroll_periods,
        to_str_fn=_str,
        payroll_period_for_fn=payroll_period_for,
        model_period_calc_fn=model_period_calc,
        lightweight=lightweight,
    )


def _cached_operator_payroll_payload(refresh=False, *, lightweight=True):
    if not refresh:
        cached = _cache_get(_OPERATOR_PAYROLL_CACHE)
        if cached is not None:
            return cached
        cached = _cache_file_get(_OPERATOR_PAYROLL_CACHE_FILE)
        if cached is not None:
            _cache_set(_OPERATOR_PAYROLL_CACHE, cached[0], cached[1])
            return cached
    _OPERATOR_PAYROLL_CACHE["loading"] = True
    try:
        payload, status = _build_operator_payroll_payload(lightweight=lightweight)
        _cache_set(_OPERATOR_PAYROLL_CACHE, payload, status)
        _cache_file_set(_OPERATOR_PAYROLL_CACHE_FILE, payload, status)
        return payload, status
    finally:
        _OPERATOR_PAYROLL_CACHE["loading"] = False


def _cached_model_payroll_payload(refresh=False, *, lightweight=True):
    if not refresh:
        cached = _cache_get(_MODEL_PAYROLL_CACHE)
        if cached is not None:
            return cached
        cached = _cache_file_get(_MODEL_PAYROLL_CACHE_FILE)
        if cached is not None:
            _cache_set(_MODEL_PAYROLL_CACHE, cached[0], cached[1])
            return cached
    _MODEL_PAYROLL_CACHE["loading"] = True
    try:
        payload, status = _build_model_payroll_payload(lightweight=lightweight)
        _cache_set(_MODEL_PAYROLL_CACHE, payload, status)
        _cache_file_set(_MODEL_PAYROLL_CACHE_FILE, payload, status)
        return payload, status
    finally:
        _MODEL_PAYROLL_CACHE["loading"] = False


def _refresh_admin_payroll_pair_parallel(*, lightweight=True):
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        op_future = pool.submit(_cached_operator_payroll_payload, True, lightweight=lightweight)
        mod_future = pool.submit(_cached_model_payroll_payload, True, lightweight=lightweight)
        operator_payload, operator_status = op_future.result()
        model_payload, model_status = mod_future.result()
    return operator_payload, operator_status, model_payload, model_status


def _build_bulk_payroll_payload(kind: str, *, lite: bool = True):
    return list_bulk_payroll_payload(
        kind=kind,
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_operator_periods_fn=materialize_operator_payroll_periods,
        materialize_model_periods_fn=materialize_model_payroll_periods,
        lite=lite,
    )


def _cached_bulk_payroll_payload(kind: str, *, lite: bool = True, refresh: bool = False):
    key = _bulk_cache_key(kind, lite)
    if not refresh:
        cached = _cache_get(_BULK_PAYROLL_CACHES.get(key) or {})
        if cached is not None:
            return cached
        cached = _cache_file_get(_bulk_cache_file(kind, lite))
        if cached is not None:
            bucket = _BULK_PAYROLL_CACHES.setdefault(key, {})
            _cache_set(bucket, cached[0], cached[1])
            return cached
    if key in _BULK_PAYROLL_LOADING:
        cached = _cache_get(_BULK_PAYROLL_CACHES.get(key) or {})
        if cached is not None:
            return cached
        cached = _cache_file_get(_bulk_cache_file(kind, lite), allow_stale=True)
        if cached is not None:
            return cached
    _BULK_PAYROLL_LOADING.add(key)
    try:
        payload, status = _build_bulk_payroll_payload(kind, lite=lite)
        bucket = _BULK_PAYROLL_CACHES.setdefault(key, {})
        _cache_set(bucket, payload, status)
        _cache_file_set(_bulk_cache_file(kind, lite), payload, status)
        return payload, status
    finally:
        _BULK_PAYROLL_LOADING.discard(key)


def warm_bulk_payroll_cache_background(delay=0.1):
    schedule_payroll_cache_warm(delay=delay, full=False, include_bulk=True, force=True)


def schedule_payroll_cache_warm(*, delay=2.0, full=False, include_bulk=False, force=False):
    """Debounced background refresh for payroll list/bulk caches."""
    now = time.monotonic()
    with _WARM_LOCK:
        if not force and now - float(_WARM_STATE.get("last_at") or 0) < _WARM_MIN_INTERVAL:
            return False
        if _WARM_STATE.get("scheduled"):
            return False
        _WARM_STATE["scheduled"] = True

    def _worker():
        try:
            if delay:
                time.sleep(float(delay))
            if include_bulk:
                for kind in ("operators", "models"):
                    try:
                        _cached_bulk_payroll_payload(kind, lite=True, refresh=True)
                    except Exception:
                        logger.exception("bulk payroll warm failed for %s", kind)
            if full or not include_bulk:
                _refresh_admin_payroll_pair_parallel(lightweight=not full)
        except Exception:
            logger.exception("payroll cache warm failed")
        finally:
            with _WARM_LOCK:
                _WARM_STATE["scheduled"] = False
                _WARM_STATE["last_at"] = time.monotonic()

    threading.Thread(target=_worker, name="payroll-cache-warm", daemon=True).start()
    return True


def warm_payroll_cache_background(delay=4.0, *, full=False):
    schedule_payroll_cache_warm(delay=delay, full=full, include_bulk=True)


def register_payroll_routes(bp):

    @bp.route("/payroll/me", methods=["GET"])
    @require_auth
    def my_operator_payroll_route():
        payload, status = my_operator_payroll_payload(
            operator_id=g.operator_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            operator_payout_calc_fn=lambda operator_id: operator_period_calc(operator_id, payroll_period_for()),
        )
        return jsonify_safe(payload, status)

    @bp.route("/payroll/summary", methods=["GET"])
    @require_auth
    def payroll_summary_route():
        if bool(g.is_admin):
            allowed = has_admin_permission(
                getattr(g, "admin_permissions", None),
                "can_manage_payroll",
                is_owner=bool(getattr(getattr(g, "scope", None), "is_owner", False)),
            )
            if not allowed:
                return jsonify_safe({"ok": False, "error": "can_manage_payroll_disabled"}, 403)

            cached_pair = _cached_admin_payroll_pair(allow_stale=True)
            if cached_pair is not None:
                operator_cached, model_cached = cached_pair
                schedule_payroll_cache_warm(delay=0.5, full=True)
                operator_payload, operator_status = operator_cached
                model_payload, model_status = model_cached
            else:
                operator_payload, operator_status = _cached_operator_payroll_payload(refresh=False)
                model_payload, model_status = _cached_model_payroll_payload(refresh=False)
            if operator_status != 200:
                return jsonify_safe(operator_payload, operator_status)
            if model_status != 200:
                return jsonify_safe(model_payload, model_status)
            payload, status = payroll_summary_from_cached_payloads(g.scope, operator_payload, model_payload)
            return jsonify_safe(payload, status)

        payload, status = operator_payroll_summary_payload(
            operator_id=g.operator_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_operator_payroll_route():
        refresh = (request.args.get("refresh") or "").strip() in ("1", "true", "yes")
        payload, status = _cached_operator_payroll_payload(refresh=refresh)
        if status == 200 and isinstance(payload, dict):
            from app.services.role_payroll_service import attach_role_pay

            payload = {**payload, "operators": attach_role_pay(payload.get("operators") or [])}
        return jsonify_safe(payload, status)

    @bp.route("/payroll/history/all", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def payroll_history_all_route():
        from app.services.payroll_history_service import all_history_payload

        payload, status = all_history_payload()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/history", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def operator_payout_history_route(operator_id):
        payload, status = operator_payout_history_payload(
            operator_id=operator_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/payouts/<payout_id>/bonus", methods=["PUT"])
    @require_admin_permission("can_manage_payroll")
    def assign_operator_payout_bonus_route(operator_id, payout_id):
        payload, status = assign_operator_payout_bonus_payload(
            operator_id=operator_id,
            payout_id=payout_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            to_str_fn=_str,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    # Spec items 4, 11, 24: commission setting, "Без комиссии"/requisites per operator,
    # manual bonuses and deductions of a pending payout.
    @bp.route("/payroll/settings", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def payroll_settings_route():
        from app.services.payout_extras_service import settings_payload

        payload, status = settings_payload()
        payload["can_edit"] = True  # owners and teamleads with payroll access (owner, 2026-12-11)
        return jsonify_safe(payload, status)

    @bp.route("/payroll/settings", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def payroll_settings_update_route():
        from app.services.payout_extras_service import update_settings_payload

        payload, status = update_settings_payload(request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/flags", methods=["GET", "POST"])
    @require_admin_permission("can_manage_payroll")
    def operator_payroll_flags_route(operator_id):
        from app.services.payout_extras_service import operator_flag, update_operator_flags_payload

        if request.method == "GET":
            flag = operator_flag(operator_id)
            return jsonify_safe({"ok": True, "no_commission": bool(flag.get("no_commission")),
                                 "payout_requisites": flag.get("payout_requisites") or ""}, 200)
        payload, status = update_operator_flags_payload(operator_id, request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/payouts/<payout_id>/message", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def operator_payout_message_route(operator_id, payout_id):
        from app.services.payout_extras_service import payout_message_payload

        payload, status = payout_message_payload(operator_id, payout_id)
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/payouts/<payout_id>/extras", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def add_operator_payout_extra_route(operator_id, payout_id):
        from app.services.payout_extras_service import add_extra_payload

        payload, status = add_extra_payload(operator_id, payout_id, request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/payouts/<payout_id>/extras/<extra_id>", methods=["DELETE"])
    @require_admin_permission("can_manage_payroll")
    def remove_operator_payout_extra_route(operator_id, payout_id, extra_id):
        from app.services.payout_extras_service import remove_extra_payload

        payload, status = remove_extra_payload(operator_id, payout_id, extra_id, g.user_id)
        if status == 200:
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/pay", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def create_operator_payout_route(operator_id):
        payload, status = create_operator_payout_payload(
            operator_id=operator_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            to_str_fn=_str,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operator-model-settings", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_operator_model_settings_route():
        from flask import request

        operator_id = (request.args.get("operator_id") or "").strip() or None
        payload, status = list_operator_model_settings_payload(operator_id=operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/payroll/operators/<operator_id>/models/<model_id>", methods=["PUT"])
    @require_admin_permission("can_manage_payroll")
    def update_operator_model_setting_route(operator_id, model_id):
        from flask import g, request

        payload, status = update_operator_model_setting_payload(
            operator_id,
            model_id,
            request.get_json(silent=True) or {},
            getattr(g, "user_id", None),
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/models", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_model_payroll_route():
        refresh = (request.args.get("refresh") or "").strip() in ("1", "true", "yes")
        payload, status = _cached_model_payroll_payload(refresh=refresh)
        return jsonify_safe(payload, status)

    @bp.route("/payroll/models/<model_id>", methods=["PUT"])
    @require_admin_permission("can_manage_payroll")
    def update_model_payroll_route(model_id):
        payload, status = update_model_payroll_payload(
            model_id=model_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/models/<model_id>/history", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def model_payout_history_route(model_id):
        payload, status = model_payout_history_payload(
            model_id=model_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_model_periods_fn=materialize_model_payroll_periods,
            payout_status_fn=payout_status,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payroll/models/<model_id>/pay", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def create_model_payout_route(model_id):
        payload, status = create_model_payout_payload(
            model_id=model_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_model_periods_fn=materialize_model_payroll_periods,
            to_str_fn=_str,
            payout_status_fn=payout_status,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_bulk_payroll_route():
        kind = (request.args.get("kind") or "operators").strip().lower()
        lite_raw = (request.args.get("lite") or "").strip().lower()
        lite = lite_raw in ("1", "true", "yes")
        refresh = (request.args.get("refresh") or "").strip().lower() in ("1", "true", "yes")
        payload, status = _cached_bulk_payroll_payload(kind, lite=lite, refresh=refresh)
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk/pay", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def bulk_pay_payouts_route():
        data = request.get_json(silent=True) or {}
        kind = (data.get("kind") or request.args.get("kind") or "operators").strip().lower()
        payload, status = bulk_pay_payouts_payload(
            kind=kind,
            data=data,
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            materialize_model_periods_fn=materialize_model_payroll_periods,
            to_str_fn=_str,
            payout_status_fn=payout_status,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk/materialize-current", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def materialize_current_payout_route():
        data = request.get_json(silent=True) or {}
        kind = (data.get("kind") or "operators").strip().lower()
        payload, status = materialize_current_period_payout_payload(
            kind=kind,
            data=data,
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            to_str_fn=_str,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk/materialize-early-batch", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def materialize_early_batch_route():
        data = request.get_json(silent=True) or {}
        kind = (data.get("kind") or "operators").strip().lower()
        payload, status = materialize_early_batch_payload(
            kind=kind,
            data=data,
            user_id=g.user_id,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            to_str_fn=_str,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk/cancel-early-batch", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def cancel_early_batch_route():
        data = request.get_json(silent=True) or {}
        kind = (data.get("kind") or "operators").strip().lower()
        payload, status = cancel_early_batch_payload(
            kind=kind,
            data=data,
            ensure_payroll_schema_fn=ensure_payroll_schema,
        )
        if status == 200 and (payload or {}).get("ok"):
            _clear_payroll_cache()
        return jsonify_safe(payload, status)
