from flask import g, request

from app.services.risk_service import risk_summary_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_risk_routes(bp):
    @bp.route("/risk/summary", methods=["GET"])
    @require_auth
    def risk_summary_route():
        team_id = (request.args.get("team_id") or "").strip() or None
        payload, status = risk_summary_payload(g.scope, team_id=team_id)
        return jsonify_safe(payload, status)
