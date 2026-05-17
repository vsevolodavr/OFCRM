from flask import g, request, session

from app.db.pg import pg_fetch
from app.web.api_miniapp_legacy import _maybe_auto_fix_expired_goal
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import auth_payload, require_auth, to_str
from app.web.routes.miniapp_goal_read import register_miniapp_goal_read_routes
from app.web.routes.miniapp_read import register_miniapp_read_routes


def register_auth_routes(bp):
    def _can_edit_agency_goal():
        return bool(getattr(getattr(g, "scope", None), "is_owner", False))

    @bp.route("/auth", methods=["POST"])
    def auth_route():
        payload, status = auth_payload(request.get_json(silent=True) or {})
        return jsonify_safe(payload, status)

    register_miniapp_read_routes(
        bp,
        require_auth=require_auth,
        jsonify_fn=jsonify_safe,
        pg_fetch=pg_fetch,
        g_obj=g,
        session_obj=session,
    )
    register_miniapp_goal_read_routes(
        bp,
        require_auth=require_auth,
        jsonify_fn=jsonify_safe,
        to_str_fn=to_str,
        can_edit_agency_goal_fn=_can_edit_agency_goal,
        maybe_auto_fix_expired_goal_fn=_maybe_auto_fix_expired_goal,
    )
