from flask import g, request, session

from app.services.miniapp_summary_service import profile_summary_payload
from app.services.payroll_service import ensure_payroll_schema, materialize_operator_payroll_periods
from app.services.runtime_support_service import admin_settings_for_user
from app.services.ui_prefs_service import get_ui_prefs_payload, save_ui_prefs_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_profile_routes(bp):
    @bp.route("/profile/summary", methods=["GET"])
    @require_auth
    def profile_summary_route():
        payload, status = profile_summary_payload(
            g.scope,
            user_id=getattr(g, "user_id", None),
            admin_settings_fn=admin_settings_for_user,
            ensure_payroll_schema_fn=ensure_payroll_schema,
            materialize_operator_periods_fn=materialize_operator_payroll_periods,
        )
        return jsonify_safe(payload, status)

    @bp.route("/me/ui-prefs", methods=["GET"])
    @require_auth
    def ui_prefs_get_route():
        # "View as" (owner looks at someone's account): keep the owner's own device choice.
        if session.get("ma_view_as_active"):
            return jsonify_safe({"ok": True, "prefs": None, "view_as": True}, 200)
        payload, status = get_ui_prefs_payload(getattr(g, "user_id", None))
        return jsonify_safe(payload, status)

    @bp.route("/me/ui-prefs", methods=["PUT"])
    @require_auth
    def ui_prefs_put_route():
        if session.get("ma_view_as_active"):
            return jsonify_safe({"ok": True, "saved": False, "view_as": True}, 200)
        payload, status = save_ui_prefs_payload(getattr(g, "user_id", None), request.get_json(silent=True) or {})
        return jsonify_safe(payload, status)
