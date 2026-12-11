from flask import g, request
from uuid import uuid4

from app.web.miniapp_auth import require_admin
from app.db.pg import pg_one
from app.services.income_service import create_expense_payload, delete_expense_payload, list_expenses_payload
from app.web.common.responses import jsonify_safe
from app.services.settings_log_service import list_log_payload, record_category_changes
from app.services.expense_category_service import (
    create_category_payload,
    delete_category_payload,
    list_categories_payload,
    reorder_categories_payload,
    update_category_payload,
)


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

    # Spec item 6: expense categories in settings (admins and owner).
    @bp.route("/expense-categories", methods=["GET"])
    @require_admin
    def list_expense_categories_route():
        payload, status = list_categories_payload()
        return jsonify_safe(payload, status)

    @bp.route("/expense-categories", methods=["POST"])
    @require_admin
    def create_expense_category_route():
        payload, status = create_category_payload(request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            record_category_changes([payload.get("change")], g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/expense-categories/order", methods=["POST"])
    @require_admin
    def reorder_expense_categories_route():
        payload, status = reorder_categories_payload(request.get_json(silent=True) or {})
        return jsonify_safe(payload, status)

    @bp.route("/expense-categories/<category_id>", methods=["POST"])
    @require_admin
    def update_expense_category_route(category_id):
        payload, status = update_category_payload(category_id, request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            record_category_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/expense-categories/<category_id>/delete", methods=["POST"])
    @require_admin
    def delete_expense_category_route(category_id):
        payload, status = delete_category_payload(category_id)
        if status == 200:
            record_category_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    # Spec item 26: money settings log (owner, team leads, admins).
    @bp.route("/settings-log", methods=["GET"])
    @require_admin
    def settings_log_route():
        payload, status = list_log_payload(request.args.get("group") or "", request.args.get("user") or "")
        return jsonify_safe(payload, status)
