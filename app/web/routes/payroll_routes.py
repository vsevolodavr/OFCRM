from flask import g, request
import logging
import os
import threading
import time
import json
from pathlib import Path

from app.repositories.operators_repo import list_active_operators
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
_PAYROLL_CACHE_DIR = Path("/tmp/ofbot_payroll_cache")
_OPERATOR_PAYROLL_CACHE_FILE = _PAYROLL_CACHE_DIR / "operators.json"
_MODEL_PAYROLL_CACHE_FILE = _PAYROLL_CACHE_DIR / "models.json"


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
        _PAYROLL_CACHE_DIR.mkdir(parents=True, exist_ok=True)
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


def _build_operator_payroll_payload():
    return list_operator_payroll_payload(
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_operator_periods_fn=materialize_operator_payroll_periods,
        list_active_operators_fn=list_active_operators,
        to_str_fn=_str,
        payroll_period_for_fn=payroll_period_for,
        operator_period_calc_fn=operator_period_calc,
    )


def _build_model_payroll_payload():
    return list_model_payroll_payload(
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_model_periods_fn=materialize_model_payroll_periods,
        to_str_fn=_str,
        payroll_period_for_fn=payroll_period_for,
        model_period_calc_fn=model_period_calc,
    )


def _cached_operator_payroll_payload(refresh=False):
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
        payload, status = _build_operator_payroll_payload()
        _cache_set(_OPERATOR_PAYROLL_CACHE, payload, status)
        _cache_file_set(_OPERATOR_PAYROLL_CACHE_FILE, payload, status)
        return payload, status
    finally:
        _OPERATOR_PAYROLL_CACHE["loading"] = False


def _cached_model_payroll_payload(refresh=False):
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
        payload, status = _build_model_payroll_payload()
        _cache_set(_MODEL_PAYROLL_CACHE, payload, status)
        _cache_file_set(_MODEL_PAYROLL_CACHE_FILE, payload, status)
        return payload, status
    finally:
        _MODEL_PAYROLL_CACHE["loading"] = False


def warm_payroll_cache_background(delay=4.0):
    if _OPERATOR_PAYROLL_CACHE.get("loading") or _MODEL_PAYROLL_CACHE.get("loading"):
        return

    def _worker():
        try:
            if delay:
                time.sleep(float(delay))
            _cached_model_payroll_payload(refresh=True)
            _cached_operator_payroll_payload(refresh=True)
        except Exception:
            logger.exception("payroll cache warm failed")

    threading.Thread(target=_worker, name="payroll-cache-warm", daemon=True).start()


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
                warm_payroll_cache_background(delay=0.1)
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
        return jsonify_safe(payload, status)

    @bp.route("/payroll/bulk", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_bulk_payroll_route():
        kind = (request.args.get("kind") or "operators").strip().lower()
        lite_raw = (request.args.get("lite") or "").strip().lower()
        lite = lite_raw in ("1", "true", "yes")
        payload, status = list_bulk_payroll_payload(
            kind=kind,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            materialize_model_periods_fn=materialize_model_payroll_periods,
            lite=lite,
        )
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
        return jsonify_safe(payload, status)
