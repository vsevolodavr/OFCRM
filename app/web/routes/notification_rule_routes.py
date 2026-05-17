from flask import g, request

from app.services.notification_rules_service import (
    delete_rule_payload,
    dispatch_event,
    list_rules_payload,
    save_rule_payload,
)
from app.web.common.responses import jsonify_safe
from app.web.miniapp_auth import require_admin


def register_notification_rule_routes(bp):
    @bp.route("/notification-rules", methods=["GET"])
    @require_admin
    def list_notification_rules_route():
        payload, status = list_rules_payload()
        return jsonify_safe(payload, status)

    @bp.route("/notification-rules", methods=["POST"])
    @require_admin
    def save_notification_rule_route():
        payload, status = save_rule_payload(request.get_json(silent=True) or {}, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/notification-rules/<rule_id>", methods=["DELETE"])
    @require_admin
    def delete_notification_rule_route(rule_id):
        payload, status = delete_rule_payload(rule_id)
        return jsonify_safe(payload, status)

    @bp.route("/notification-rules/dispatch/<event_id>", methods=["POST"])
    @require_admin
    def dispatch_notification_event_route(event_id):
        payload, status = dispatch_event(event_id)
        return jsonify_safe(payload, status)
