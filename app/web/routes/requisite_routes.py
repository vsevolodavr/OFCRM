from flask import g, request
from uuid import uuid4

from app.services.runtime_support_service import to_str
from app.web.miniapp_auth import require_admin, require_auth
from app.services.kpi_subtype_service import (
    create_kpi_subtype_payload,
    delete_kpi_subtype_payload,
    get_kpi_subtypes_payload,
    update_kpi_subtype_payload,
)
from app.services.requisite_service import (
    create_payment_requisite_payload,
    create_requisite_group_payload,
    delete_payment_requisite_payload,
    delete_requisite_group_payload,
    get_payment_requisites_payload,
    get_payment_requisites_tree_payload,
    restore_payment_requisite_payload,
    restore_requisite_group_payload,
    update_payment_requisite_payload,
    update_requisite_group_payload,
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

    @bp.route("/payment-requisites/tree", methods=["GET"])
    @require_auth
    def list_payment_requisites_tree_route():
        payload, status = get_payment_requisites_tree_payload(
            is_admin=bool(g.is_admin),
            include_inactive_query=request.args.get("include_inactive"),
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisite-groups", methods=["POST"])
    @require_admin
    def create_payment_requisite_group_route():
        payload, status = create_requisite_group_payload(
            data=request.get_json(silent=True) or {},
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisite-groups/<group_id>", methods=["PUT"])
    @require_admin
    def update_payment_requisite_group_route(group_id):
        payload, status = update_requisite_group_payload(
            group_id=group_id,
            data=request.get_json(silent=True) or {},
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisite-groups/<group_id>", methods=["DELETE"])
    @require_admin
    def delete_payment_requisite_group_route(group_id):
        cascade = request.args.get("cascade") == "1"
        payload, status = delete_requisite_group_payload(
            group_id=group_id,
            to_str_fn=to_str,
            cascade=cascade,
            user_id=g.user_id,
        )
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisite-groups/<group_id>/restore", methods=["POST"])
    @require_admin
    def restore_payment_requisite_group_route(group_id):
        payload, status = restore_requisite_group_payload(group_id=group_id, to_str_fn=to_str)
        return jsonify_safe(payload, status)

    @bp.route("/payment-requisites/<req_id>/restore", methods=["POST"])
    @require_admin
    def restore_payment_requisite_route(req_id):
        payload, status = restore_payment_requisite_payload(
            req_id=req_id,
            user_id=g.user_id,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/kpi-subtypes", methods=["GET"])
    @require_auth
    def list_kpi_subtypes_route():
        payload, status = get_kpi_subtypes_payload(
            include_inactive_query=request.args.get("include_inactive"),
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/kpi-subtypes", methods=["POST"])
    @require_admin
    def create_kpi_subtype_route():
        payload, status = create_kpi_subtype_payload(
            data=request.get_json(silent=True) or {},
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/kpi-subtypes/<subtype_id>", methods=["PUT"])
    @require_admin
    def update_kpi_subtype_route(subtype_id):
        payload, status = update_kpi_subtype_payload(
            subtype_id=subtype_id,
            data=request.get_json(silent=True) or {},
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/kpi-subtypes/<subtype_id>", methods=["DELETE"])
    @require_admin
    def delete_kpi_subtype_route(subtype_id):
        payload, status = delete_kpi_subtype_payload(subtype_id=subtype_id, to_str_fn=to_str)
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
