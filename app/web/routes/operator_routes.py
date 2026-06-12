from flask import g, request

from app.services.runtime_support_service import clean_name, clean_username, fetch_telegram_user_profile, to_str
from app.web.miniapp_auth import require_admin, require_auth
from app.services.operator_service import (
    create_operator_payload,
    deactivate_operator_payload,
    get_deactivated_operators_payload,
    get_operators_payload,
    update_operator_payload,
)
from app.repositories import payroll_repo
from app.services.payroll_service import ensure_payroll_schema, materialize_operator_payroll_periods
from app.web.common.responses import jsonify_safe


def register_operator_routes(bp):
    @bp.route("/operators", methods=["GET"])
    @require_auth
    def list_operators_route():
        payload, status = get_operators_payload()
        return jsonify_safe(payload, status)

    @bp.route("/operators", methods=["POST"])
    @require_admin
    def add_operator_route():
        payload, status = create_operator_payload(
            data=request.get_json(silent=True) or {},
            to_str_fn=to_str,
            fetch_telegram_user_profile_fn=fetch_telegram_user_profile,
            clean_name_fn=clean_name,
            clean_username_fn=clean_username,
            actor_user_id=g.user_id,
        )
        return jsonify_safe(payload, status)

    @bp.route("/operators/deactivated", methods=["GET"])
    @require_admin
    def list_deactivated_operators_route():
        def _payroll_snapshot(operator_id: str):
            if not operator_id:
                return {}
            ensure_payroll_schema()
            materialize_operator_payroll_periods(operator_id)
            pending = payroll_repo.get_operator_pending_summary(operator_id) or {}
            rows = payroll_repo.list_operator_payout_rows(operator_id, limit=200) or []
            paid_total = 0.0
            for row in rows:
                payload = row.get("payload_json") or {}
                status = payload.get("status") or ("paid" if row.get("created_by_user_id") else "pending")
                if status == "paid":
                    paid_total += float(row.get("total_amount") or 0)
            return {
                "paid_total": paid_total,
                "pending_total": float((pending or {}).get("total") or 0),
                "pending_count": int((pending or {}).get("c") or 0),
            }

        payload, status = get_deactivated_operators_payload(payroll_snapshot_fn=_payroll_snapshot)
        return jsonify_safe(payload, status)

    @bp.route("/operators/<op_id>", methods=["PUT"])
    @require_admin
    def update_operator_route(op_id):
        payload, status = update_operator_payload(op_id, request.get_json(silent=True) or {})
        return jsonify_safe(payload, status)

    @bp.route("/operators/<op_id>", methods=["DELETE"])
    @require_admin
    def deactivate_operator_route(op_id):
        payload, status = deactivate_operator_payload(op_id, to_str_fn=to_str)
        return jsonify_safe(payload, status)
