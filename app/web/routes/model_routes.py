from flask import g, request

from app.web.miniapp_auth import require_admin, require_auth
from app.services.model_service import (
    create_model_payload,
    delete_model_payload,
    get_deactivated_models_payload,
    get_models_payload,
    update_model_payload,
)
from app.web.common.responses import jsonify_safe
from app.services.settings_log_service import record_changes
from app.services import model_group_service, platform_service
from app.services.admin_permissions import has_admin_permission


def _can_manage_payroll() -> bool:
    return has_admin_permission(
        getattr(g, "admin_permissions", None),
        "can_manage_payroll",
        is_owner=bool(getattr(getattr(g, "scope", None), "is_owner", False)),
    )


def _after_group_change(payload):
    record_changes(payload.get("changes"), g.user_id)
    if any(c.get("setting") == "page_percent" for c in payload.get("changes") or []):
        # Page % changed: payroll lists are cached (file + memory), show the new % at once.
        from app.web.routes.payroll_routes import invalidate_payroll_cache
        invalidate_payroll_cache()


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
        return jsonify_safe(payload, status)

    @bp.route("/models/<model_id>", methods=["PUT"])
    @require_admin
    def update_model_route(model_id):
        payload, status = update_model_payload(model_id, request.get_json(silent=True) or {}, actor_user_id=g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/models/<model_id>", methods=["DELETE"])
    @require_admin
    def delete_model_route(model_id):
        payload, status = delete_model_payload(model_id)
        return jsonify_safe(payload, status)

    # Spec item 2: income platforms (Управление → Реквизиты → Площадки).
    @bp.route("/platforms", methods=["GET"])
    @require_admin
    def list_platforms_route():
        payload, status = platform_service.list_platforms_payload()
        return jsonify_safe(payload, status)

    @bp.route("/platforms", methods=["POST"])
    @require_admin
    def create_platform_route():
        payload, status = platform_service.create_platform_payload(request.get_json(silent=True) or {}, g.user_id)
        if status == 200:
            record_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/platforms/<platform_id>", methods=["POST"])
    @require_admin
    def update_platform_route(platform_id):
        payload, status = platform_service.update_platform_payload(platform_id, request.get_json(silent=True) or {})
        if status == 200:
            record_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/platforms/<platform_id>/pages", methods=["POST"])
    @require_admin
    def set_platform_pages_route(platform_id):
        data = request.get_json(silent=True) or {}
        payload, status = platform_service.set_platform_pages_payload(platform_id, data.get("model_ids"))
        if status == 200:
            record_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/platforms/<platform_id>/delete", methods=["POST"])
    @require_admin
    def delete_platform_route(platform_id):
        payload, status = platform_service.delete_platform_payload(platform_id)
        if status == 200:
            record_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)

    # Spec item 17: groups = one model (person) with several pages (Управление → Модели → Группы).
    @bp.route("/model-groups", methods=["GET"])
    @require_admin
    def list_model_groups_route():
        payload, status = model_group_service.list_groups_payload(with_percents=_can_manage_payroll())
        return jsonify_safe(payload, status)

    @bp.route("/model-groups", methods=["POST"])
    @require_admin
    def create_model_group_route():
        payload, status = model_group_service.create_group_payload(
            request.get_json(silent=True) or {}, g.user_id, can_set_percent=_can_manage_payroll())
        if status == 200:
            _after_group_change(payload)
        return jsonify_safe(payload, status)

    @bp.route("/model-groups/<group_id>", methods=["POST"])
    @require_admin
    def update_model_group_route(group_id):
        payload, status = model_group_service.update_group_payload(
            group_id, request.get_json(silent=True) or {}, g.user_id, can_set_percent=_can_manage_payroll())
        if status == 200:
            _after_group_change(payload)
        return jsonify_safe(payload, status)

    @bp.route("/model-groups/<group_id>/delete", methods=["POST"])
    @require_admin
    def delete_model_group_route(group_id):
        payload, status = model_group_service.delete_group_payload(group_id)
        if status == 200:
            record_changes(payload.get("changes"), g.user_id)
        return jsonify_safe(payload, status)
