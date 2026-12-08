from flask import g, request

from app.services.miniapp_view_models import (
    _current_dashboard_period_kind,
    analytics_screen_payload,
    dashboard_screen_payload,
    income_screen_payload,
    profile_screen_payload,
    project_screen_payload,
    salary_screen_payload,
    stats_screen_payload,
)
from app.web.common.responses import jsonify_safe
from app.web.common.timing import attach_server_timing
from app.web.miniapp_auth import require_auth


def _payroll_payload_ready(operator_payload: dict | None, model_payload: dict | None) -> bool:
    ops = (operator_payload or {}).get("operators") or []
    mods = (model_payload or {}).get("models") or []
    return bool(ops or mods)


def _admin_payroll_pair_for_screen(*, force_refresh: bool = False):
    from app.web.routes.payroll_routes import (
        _cached_admin_payroll_pair,
        _refresh_admin_payroll_pair_parallel,
    )

    if force_refresh:
        return (*_refresh_admin_payroll_pair_parallel(lightweight=True), "refresh")

    cached_pair = _cached_admin_payroll_pair(allow_stale=True)
    if cached_pair is not None:
        operator_cached, model_cached = cached_pair
        operator_payload = operator_cached[0] if operator_cached[1] == 200 else None
        model_payload = model_cached[0] if model_cached[1] == 200 else None
        if _payroll_payload_ready(operator_payload, model_payload):
            return operator_payload, operator_cached[1], model_payload, model_cached[1], "cache"

    operator_payload, operator_status, model_payload, model_status = _refresh_admin_payroll_pair_parallel(
        lightweight=True
    )
    return operator_payload, operator_status, model_payload, model_status, "build"


def register_screen_routes(bp):
    @bp.route("/screens/stats", methods=["GET"])
    @require_auth
    def stats_screen_route():
        payload, status, phases = stats_screen_payload(g.scope)
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/salary", methods=["GET"])
    @require_auth
    def salary_screen_route():
        operator_payload = None
        model_payload = None
        payroll_source = "none"
        if bool(g.is_admin):
            force_refresh = (request.args.get("refresh") or "").strip().lower() in ("1", "true", "yes")
            (
                operator_payload,
                operator_status,
                model_payload,
                model_status,
                payroll_source,
            ) = _admin_payroll_pair_for_screen(force_refresh=force_refresh)
            if operator_status != 200:
                resp, status_code = jsonify_safe(operator_payload, operator_status)
                return attach_server_timing(resp, {"payroll": 0.0}), status_code
            if model_status != 200:
                resp, status_code = jsonify_safe(model_payload, model_status)
                return attach_server_timing(resp, {"payroll": 0.0}), status_code
        payload, status, phases = salary_screen_payload(
            g.scope,
            operator_payload=operator_payload,
            model_payload=model_payload,
        )
        if status == 200 and isinstance(payload, dict):
            payload = dict(payload)
            meta = dict(payload.get("meta") or {})
            ops = payload.get("operators") or []
            mods = payload.get("models") or []
            meta["payroll_ready"] = bool(
                _payroll_payload_ready(operator_payload, model_payload)
                or payload.get("payroll")
                or ops
                or mods
            )
            meta["payroll_source"] = payroll_source
            payload["meta"] = meta
        resp, status_code = jsonify_safe(payload, status)
        if status_code == 200 and bool(g.is_admin) and payroll_source in ("cache", "build", "refresh"):
            try:
                from app.web.routes.payroll_routes import schedule_payroll_cache_warm

                schedule_payroll_cache_warm(delay=1.0, full=True, include_bulk=True)
            except Exception:
                pass
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/analytics", methods=["GET"])
    @require_auth
    def analytics_screen_route():
        period = (request.args.get("period") or "month").strip() or "month"
        date_from = (request.args.get("from") or "").strip() or None
        date_to = (request.args.get("to") or "").strip() or None
        operator_payload = None
        model_payload = None
        if bool(g.is_admin):
            force_refresh = (request.args.get("refresh") or "").strip().lower() in ("1", "true", "yes")
            (
                operator_payload,
                operator_status,
                model_payload,
                model_status,
                _payroll_source,
            ) = _admin_payroll_pair_for_screen(force_refresh=force_refresh)
            if operator_status != 200:
                resp, status_code = jsonify_safe(operator_payload, operator_status)
                return attach_server_timing(resp, {"payroll": 0.0}), status_code
            if model_status != 200:
                resp, status_code = jsonify_safe(model_payload, model_status)
                return attach_server_timing(resp, {"payroll": 0.0}), status_code
        payload, status, phases = analytics_screen_payload(
            g.scope,
            period=period,
            date_from=date_from,
            date_to=date_to,
            operator_payload=operator_payload,
            model_payload=model_payload,
        )
        if status == 200 and isinstance(payload, dict) and bool(g.is_admin):
            payload = dict(payload)
            meta = dict(payload.get("meta") or {})
            finance = (payload.get("finance") or {}) if isinstance(payload.get("finance"), dict) else {}
            meta["finance_ready"] = bool(
                _payroll_payload_ready(operator_payload, model_payload)
                and finance.get("net_profit") is not None
                and finance.get("payroll_total") is not None
            )
            payload["meta"] = meta
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/income", methods=["GET"])
    @require_auth
    def income_screen_route():
        payload, status, phases = income_screen_payload(g.scope)
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/profile", methods=["GET"])
    @require_auth
    def profile_screen_route():
        payload, status, phases = profile_screen_payload(g.scope, user_id=getattr(g, "user_id", None))
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/project", methods=["GET"])
    @require_auth
    def project_screen_route():
        payload, status, phases = project_screen_payload(g.scope)
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code

    @bp.route("/screens/dashboard", methods=["GET"])
    @require_auth
    def dashboard_screen_route():
        requested_period = (request.args.get("period") or "").strip().lower()
        if not requested_period:
            requested_period = _current_dashboard_period_kind()
        period_month = (request.args.get("period_month") or "").strip() or None
        custom_from = (request.args.get("from") or "").strip() or None
        custom_to = (request.args.get("to") or "").strip() or None
        force_refresh = (request.args.get("refresh") or "").strip().lower() in ("1", "true", "yes")
        operator_payload = None
        model_payload = None
        payroll_source = "none"
        if bool(g.is_admin):
            from app.web.routes.payroll_routes import _cached_admin_payroll_pair
            cached_pair = _cached_admin_payroll_pair(allow_stale=True)
            if cached_pair is not None:
                operator_cached, model_cached = cached_pair
                operator_payload = operator_cached[0] if operator_cached[1] == 200 else None
                model_payload = model_cached[0] if model_cached[1] == 200 else None
                payroll_source = "cache"
            elif force_refresh:
                (
                    operator_payload,
                    operator_status,
                    model_payload,
                    model_status,
                    payroll_source,
                ) = _admin_payroll_pair_for_screen(force_refresh=True)
                if operator_status != 200:
                    operator_payload = None
                if model_status != 200:
                    model_payload = None
        payload, status, phases = dashboard_screen_payload(
            g.scope,
            operator_payload=operator_payload,
            model_payload=model_payload,
            period=requested_period,
            period_month=period_month,
            custom_from=custom_from,
            custom_to=custom_to,
            use_cache=not force_refresh,
        )
        if status == 200 and isinstance(payload, dict) and bool(g.is_admin):
            payload = dict(payload)
            meta = dict(payload.get("meta") or {})
            meta["finance_ready"] = bool(
                _payroll_payload_ready(operator_payload, model_payload)
                and (payload.get("snapshot") or {}).get("net_profit") is not None
            )
            meta["payroll_source"] = payroll_source
            payload["meta"] = meta
        resp, status_code = jsonify_safe(payload, status)
        return attach_server_timing(resp, phases), status_code
