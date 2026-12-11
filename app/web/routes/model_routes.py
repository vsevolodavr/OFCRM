from flask import g, request

from app.web.miniapp_auth import require_admin, require_auth
from app.services.model_service import (
    create_model_group_payload,
    create_model_payload,
    create_platform_payload,
    delete_model_payload,
    rename_model_group_payload,
    get_deactivated_models_payload,
    get_models_payload,
    update_model_payload,
)
from app.web.common.responses import jsonify_safe
from app.services.settings_log_service import record_model_changes


def register_model_routes(bp):
    @bp.route("/models", methods=["GET"])
    @require_auth
    def list_models_route():
        payload, status = get_models_payload()
        return jsonify_safe(payload, status)

    @bp.route("/models/deactivated", methods=["GET"])
    @require_admin
    def list_deactivated_models_route():
        payload, status = get_deactivated_models_payload()
        return jsonify_safe(payload, status)

    @bp.route("/models", methods=["POST"])
    @require_admin
    def add_model_route():
        payload, status = create_model_payload(request.get_json(silent=True) or {}, actor_user_id=g.user_id)
        if status == 200:
            record_model_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/models/<model_id>", methods=["PUT"])
    @require_admin
    def update_model_route(model_id):
        payload, status = update_model_payload(model_id, request.get_json(silent=True) or {}, actor_user_id=g.user_id)
        if status == 200:
            record_model_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/models/<model_id>", methods=["DELETE"])
    @require_admin
    def delete_model_route(model_id):
        payload, status = delete_model_payload(model_id)
        return jsonify_safe(payload, status)

    # Spec items 2 + 17: platforms and models (persons) that group pages.
    @bp.route("/platforms", methods=["POST"])
    @require_admin
    def create_platform_route():
        payload, status = create_platform_payload(request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            record_model_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/model-groups", methods=["POST"])
    @require_admin
    def create_model_group_route():
        payload, status = create_model_group_payload(request.get_json(silent=True) or {}, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/model-groups/<group_id>", methods=["POST"])
    @require_admin
    def rename_model_group_route(group_id):
        payload, status = rename_model_group_payload(group_id, request.get_json(silent=True) or {})
        if status == 200:
            record_model_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)
