from flask import g, request

from app.repositories.operators_repo import list_active_operators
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


def register_payroll_routes(bp):
    def _str(v):
        return str(v) if v is not None else None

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

    @bp.route("/payroll/operators", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def list_operator_payroll_route():
        payload, status = list_operator_payroll_payload(
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            list_active_operators_fn=list_active_operators,
            to_str_fn=_str,
            payroll_period_for_fn=payroll_period_for,
            operator_period_calc_fn=operator_period_calc,
        )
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
        payload, status = list_model_payroll_payload(
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_model_periods_fn=materialize_model_payroll_periods,
            to_str_fn=_str,
            payroll_period_for_fn=payroll_period_for,
            model_period_calc_fn=model_period_calc,
        )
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
        payload, status = list_bulk_payroll_payload(
            kind=kind,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
            materialize_model_periods_fn=materialize_model_payroll_periods,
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
