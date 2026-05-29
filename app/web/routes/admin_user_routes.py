from flask import g, request

from app.services.admin_user_service import (
    create_admin_user_payload,
    delete_admin_user_payload,
    list_admin_users_payload,
    update_admin_user_payload,
)
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import (
    clean_name,
    clean_username,
    fetch_telegram_user_profile,
    require_admin_permission,
    to_str,
)


def _actor_is_owner() -> bool:
    return bool(getattr(getattr(g, "scope", None), "is_owner", False))


def register_admin_user_routes(bp):
    @bp.route("/admin/users", methods=["GET"])
    @require_admin_permission("can_manage_admins")
    def list_users_route():
        payload, status = list_admin_users_payload()
        return jsonify_safe(payload, status)

    @bp.route("/admin/users", methods=["POST"])
    @require_admin_permission("can_manage_admins")
    def add_user_route():
        payload, status = create_admin_user_payload(
            request.get_json(silent=True) or {},
            current_user_id=g.user_id,
            to_str_fn=to_str,
            clean_name_fn=clean_name,
            clean_username_fn=clean_username,
            fetch_telegram_user_profile_fn=fetch_telegram_user_profile,
        )
        return jsonify_safe(payload, status)

    @bp.route("/admin/users/<user_id>", methods=["DELETE"])
    @require_admin_permission("can_manage_admins")
    def delete_admin_user_route(user_id):
        payload, status = delete_admin_user_payload(
            user_id,
            current_user_id=g.user_id,
            to_str_fn=to_str,
            actor_is_owner=_actor_is_owner(),
        )
        return jsonify_safe(payload, status)

    @bp.route("/admin/users/<user_id>", methods=["PUT"])
    @require_admin_permission("can_manage_admins")
    def update_admin_user_route(user_id):
        payload, status = update_admin_user_payload(
            user_id,
            request.get_json(silent=True) or {},
            current_user_id=g.user_id,
            to_str_fn=to_str,
            clean_name_fn=clean_name,
            actor_is_owner=_actor_is_owner(),
        )
        return jsonify_safe(payload, status)
