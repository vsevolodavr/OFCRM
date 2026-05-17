from flask import g, request
from uuid import uuid4

from app.web.api_miniapp_legacy import require_admin
from app.services.income_service import create_expense_payload, list_expenses_payload
from app.web.common.responses import jsonify_safe


def register_expense_routes(bp):
    @bp.route("/expenses", methods=["GET"])
    @require_admin
    def list_expenses_route():
        payload, status = list_expenses_payload(request.args.get("month") or "")
        return jsonify_safe(payload, status)

    @bp.route("/expenses", methods=["POST"])
    @require_admin
    def create_expense_route():
        payload, status = create_expense_payload(
            data=request.get_json(silent=True) or {},
            expense_id=str(uuid4()),
            user_id=g.user_id,
        )
        return jsonify_safe(payload, status)
