from flask import g

from app.services.miniapp_summary_service import profile_summary_payload
from app.services.payroll_service import ensure_payroll_schema, materialize_operator_payroll_periods
from app.services.runtime_support_service import admin_settings_for_user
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
