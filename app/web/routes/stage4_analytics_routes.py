from flask import g, request

from app.services.miniapp_summary_service import analytics_summary_payload
from app.services.stage4_analytics_service import analytics_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_admin_permission


def register_stage4_analytics_routes(bp):
    @bp.route("/analytics/summary", methods=["GET"])
    @require_admin_permission("can_view_analytics")
    def analytics_summary_route():
        payload, status = analytics_summary_payload(g.scope)
        return jsonify_safe(payload, status)

    @bp.route("/stage4/analytics", methods=["GET"])
    @require_admin_permission("can_view_analytics")
    def stage4_analytics_route():
        period = (request.args.get("period") or "month").strip().lower()
        payload, status = analytics_payload(g.scope, period=period)
        return jsonify_safe(payload, status)
