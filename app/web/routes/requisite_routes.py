from flask import g, request
from uuid import uuid4

from app.services.runtime_support_service import to_str
from app.web.miniapp_auth import require_admin, require_auth
from app.services.requisite_service import (
    create_payment_requisite_payload,
    delete_payment_requisite_payload,
    get_payment_requisites_payload,
    update_payment_requisite_payload,
)
from app.web.common.responses import jsonify_safe


def register_requisite_routes(bp):
    @bp.route("/payment-requisites", methods=["GET"])
    @require_auth
    def list_payment_requisites_route():
        payload, status = get_payment_requisites_payload(
            is_admin=bool(g.is_admin),
            include_inactive_query=request.args.get("include_inactive"),
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisites", methods=["POST"])
    @require_admin
    def create_payment_requisite_route():
        payload, status = create_payment_requisite_payload(
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            req_id=str(uuid4()),
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisites/<req_id>", methods=["PUT"])
    @require_admin
    def update_payment_requisite_route(req_id):
        payload, status = update_payment_requisite_payload(
            req_id=req_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisites/<req_id>", methods=["DELETE"])
    @require_admin
    def delete_payment_requisite_route(req_id):
        payload, status = delete_payment_requisite_payload(req_id=req_id, user_id=g.user_id, to_str_fn=to_str)
        return jsonify_safe(payload, status)
