from flask import g, request
from uuid import uuid4

from app.web.miniapp_auth import require_admin
from app.db.pg import pg_one
from app.services.income_service import create_expense_payload, delete_expense_payload, list_expenses_payload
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

    @bp.route("/expenses/<expense_id>/delete", methods=["POST"])
    @bp.route("/expenses/<expense_id>", methods=["DELETE"])
    @require_admin
    def delete_expense_route(expense_id):
        actor_user = pg_one("SELECT * FROM app_users WHERE id=%s", (g.user_id,))
        if not actor_user:
            return jsonify_safe({"ok": False, "error": "unauthorized"}, 401)
        payload, status = delete_expense_payload(
            expense_id,
            actor_user,
            operator_id=g.operator_id,
        )
        return jsonify_safe(payload, status)
