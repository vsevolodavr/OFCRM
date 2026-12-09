from flask import g, request

from app.db.pg import pg_one
from app.services.income_delete_service import hard_delete_income_payload
from app.services.income_legacy_bridge import (
    cancel_income_handler,
    create_income_handler,
    list_admin_screens_handler,
    upload_income_screen_handler,
    view_income_screen_handler,
)
from app.services.income_service import list_income_payload, list_my_pending_income_payload
from app.services.miniapp_summary_service import income_summary_payload
from app.services.payroll_service import late_income_bounds_payload
from app.web.common.responses import jsonify_safe
from app.services.runtime_support_service import insert_operator_notification
from app.web.miniapp_auth import require_admin, require_auth


def register_income_routes(bp):
    @bp.route("/income/screens/upload", methods=["POST"])
    @require_auth
    def upload_income_screen_route():
        return upload_income_screen_handler()

    @bp.route("/income/screens/<token>", methods=["GET"])
    @require_auth
    def view_income_screen_route(token):
        return view_income_screen_handler(token)

    @bp.route("/admin/screens", methods=["GET"])
    @require_admin
    def list_admin_screens_route():
        return list_admin_screens_handler()

    @bp.route("/income/late-income-bounds", methods=["GET"])
    @require_auth
    def late_income_bounds_route():
        payload, status = late_income_bounds_payload()
        return jsonify_safe(payload, status)

    @bp.route("/income", methods=["GET"])
    @require_auth
    def list_income_route():
        payload, status = list_income_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
            date_from=request.args.get("from") or "",
            date_to=request.args.get("to") or "",
        )
        return jsonify_safe(payload, status)

    @bp.route("/income/pending", methods=["GET"])
    @require_auth
    def list_my_pending_income_route():
        payload, status = list_my_pending_income_payload(is_admin=bool(g.is_admin), operator_id=g.operator_id)
        return jsonify_safe(payload, status)

    @bp.route("/income/summary", methods=["GET"])
    @require_auth
    def income_summary_route():
        payload, status = income_summary_payload(g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/income", methods=["POST"])
    @require_auth
    def create_income_route():
        return create_income_handler()

    @bp.route("/income/<entry_id>/cancel", methods=["POST"])
    @require_auth
    def cancel_income_route(entry_id):
        return cancel_income_handler(entry_id)

    @bp.route("/income/<entry_id>/delete", methods=["POST", "DELETE"])
    @require_admin
    def delete_income_route(entry_id):
        actor_user = pg_one("SELECT * FROM app_users WHERE id=%s", (g.user_id,))
        if not actor_user:
            return jsonify_safe({"ok": False, "error": "unauthorized"}, 401)
        payload, status = hard_delete_income_payload(
            entry_id,
            actor_user,
            operator_id=g.operator_id,
            settings=getattr(g, "admin_permissions", None),
            insert_operator_notification_fn=insert_operator_notification,
        )
        return jsonify_safe(payload, status)
