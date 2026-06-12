from flask import g

from app.services.bootstrap_service import bootstrap_payload
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_auth


def register_bootstrap_routes(bp):
    @bp.route("/bootstrap", methods=["GET"])
    @require_auth
    def bootstrap_route():
        payload, status = bootstrap_payload(g.scope)
        return jsonify_safe(payload, status)
