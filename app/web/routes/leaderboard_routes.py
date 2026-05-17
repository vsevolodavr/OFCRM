from flask import g, request

from app.services.leaderboard_service import leaderboard_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_leaderboard_routes(bp):
    @bp.route("/leaderboard", methods=["GET"])
    @require_auth
    def leaderboard_route():
        period = (request.args.get("period") or "day").strip().lower()
        scope_type = (request.args.get("scope") or "agency").strip().lower()
        team_id = (request.args.get("team_id") or "").strip() or None
        payload, status = leaderboard_payload(g.scope, period=period, scope_type=scope_type, team_id=team_id)
        return jsonify_safe(payload, status)
