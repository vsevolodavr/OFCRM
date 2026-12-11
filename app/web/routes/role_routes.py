"""Spec item 27: roles (Управление → Команда → Роли → «Список ролей») and role payroll."""

from flask import g, request

from app.services import role_service
from app.services.admin_permissions import has_admin_permission
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_admin_permission


def _can_manage_payroll() -> bool:
    return has_admin_permission(
        getattr(g, "admin_permissions", None),
        "can_manage_payroll",
        is_owner=bool(getattr(getattr(g, "scope", None), "is_owner", False)),
    )


def _body() -> dict:
    return request.get_json(silent=True) or {}


def register_role_routes(bp):
    @bp.route("/roles", methods=["GET"])
    @require_admin_permission("can_manage_admins")
    def roles_list_route():
        return jsonify_safe(*role_service.list_payload(_can_manage_payroll()))

    @bp.route("/roles", methods=["POST"])
    @require_admin_permission("can_manage_admins")
    def roles_create_route():
        return jsonify_safe(*role_service.create_role_payload(_body(), g.user_id, _can_manage_payroll()))

    @bp.route("/roles/<role_id>", methods=["PUT"])
    @require_admin_permission("can_manage_admins")
    def roles_update_route(role_id):
        return jsonify_safe(*role_service.update_role_payload(role_id, _body(), g.user_id, _can_manage_payroll()))

    @bp.route("/roles/<role_id>", methods=["DELETE"])
    @require_admin_permission("can_manage_admins")
    def roles_delete_route(role_id):
        return jsonify_safe(*role_service.delete_role_payload(role_id, g.user_id))

    @bp.route("/roles/people", methods=["POST"])
    @require_admin_permission("can_manage_admins")
    def role_people_create_route():
        return jsonify_safe(*role_service.create_person_payload(_body(), g.user_id, _can_manage_payroll()))

    @bp.route("/roles/people/<person_id>", methods=["PUT"])
    @require_admin_permission("can_manage_admins")
    def role_people_update_route(person_id):
        return jsonify_safe(*role_service.update_person_payload(person_id, _body(), g.user_id, _can_manage_payroll()))

    @bp.route("/roles/people/<person_id>", methods=["DELETE"])
    @require_admin_permission("can_manage_admins")
    def role_people_delete_route(person_id):
        return jsonify_safe(*role_service.delete_person_payload(person_id, g.user_id))

    @bp.route("/roles/assign", methods=["POST"])
    @require_admin_permission("can_manage_admins")
    def roles_assign_route():
        d = _body()
        return jsonify_safe(*role_service.assign_user_role_payload(d.get("user_id"), d.get("role_id"), g.user_id))

    @bp.route("/roles/payroll-enabled", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def roles_payroll_enabled_route():
        payload, status = role_service.set_payroll_enabled_payload(bool(_body().get("enabled")), g.user_id)
        from app.web.routes.payroll_routes import invalidate_payroll_cache
        invalidate_payroll_cache()
        return jsonify_safe(payload, status)

    @bp.route("/roles/payroll", methods=["GET"])
    @require_admin_permission("can_manage_payroll")
    def roles_payroll_route():
        from app.services.role_payroll_service import payroll_payload

        return jsonify_safe(*payroll_payload())

    @bp.route("/roles/payroll/pay", methods=["POST"])
    @require_admin_permission("can_manage_payroll")
    def roles_payroll_pay_route():
        from app.services.role_payroll_service import pay_payload

        d = _body()
        return jsonify_safe(*pay_payload(d.get("person_id"), d.get("period_from"), g.user_id))
