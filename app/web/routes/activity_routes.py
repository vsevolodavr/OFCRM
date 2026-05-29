from flask import g, request

from app.services.activity_service import list_activity_feed_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_activity_routes(bp):
    @bp.route("/activity/feed", methods=["GET"])
    @require_auth
    def activity_feed_route():
        team_id = (request.args.get("team_id") or "").strip() or None
        scope_type = (request.args.get("scope") or "team").strip().lower()
        limit = int((request.args.get("limit") or "50").strip() or "50")
        include_system = ((request.args.get("include_system") or "").strip().lower() in ("1", "true", "yes"))
        since = (request.args.get("since") or "").strip() or None
        payload, status = list_activity_feed_payload(
            g.scope,
            team_id=team_id,
            limit=limit,
            only_achievements=not include_system,
            scope_type=scope_type,
            since=since,
        )
        return jsonify_safe(payload, status)
