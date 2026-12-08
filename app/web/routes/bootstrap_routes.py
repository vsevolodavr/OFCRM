from flask import g, request

from app.services.bootstrap_service import bootstrap_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_bootstrap_routes(bp):
    @bp.route("/bootstrap", methods=["GET"])
    @require_auth
    def bootstrap_route():
        critical = (request.args.get("critical") or "").strip().lower() in ("1", "true", "yes")
        payload, status = bootstrap_payload(g.scope, include_notifications=not critical)
        return jsonify_safe(payload, status)
