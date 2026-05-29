from flask import g, request

from app.services.insight_best_check_service import best_check_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_insight_best_check_routes(bp):
    @bp.route("/insights/best-checks", methods=["GET"])
    @require_auth
    def insight_best_checks_route():
        team_id = (request.args.get("team_id") or "").strip() or None
        scopes_raw = (request.args.get("scopes") or "").strip()
        scopes = [s.strip() for s in scopes_raw.split(",") if s.strip()] if scopes_raw else None
        payload, status = best_check_payload(g.scope, team_id=team_id, scopes=scopes)
        return jsonify_safe(payload, status)
