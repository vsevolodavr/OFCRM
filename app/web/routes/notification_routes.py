import re

from flask import g, request
from app.services.notification_service import (
    admin_notifications_payload,
    approve_notification_payload,
    dismiss_admin_notification_payload,
    fetch_notification_history_rows,
    operator_notifications_payload,
    read_all_operator_notifications_payload,
    read_operator_notification_payload,
    reject_notification_payload,
)
from app.services.runtime_support_service import (
    admin_can_approve,
    admin_settings_for_user,
    cleanup_screen_token,
    insert_operator_notification,
    maybe_send_goal_milestone_bot,
    to_str,
)
from app.services.shift_service import resolve_shift_submission_payload
from app.web.miniapp_auth import require_admin, require_auth
from app.web.common.responses import jsonify_safe


def _validate_history_args():
    date_from = (request.args.get("date_from") or "").strip()
    date_to = (request.args.get("date_to") or date_from).strip()
    kind = (request.args.get("kind") or "all").strip()
    operator_id = (request.args.get("operator_id") or "").strip() or None
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return None, jsonify_safe({"ok": False, "error": "invalid_date_from"}, 400)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return None, jsonify_safe({"ok": False, "error": "invalid_date_to"}, 400)
    if kind not in {"all", "standard", "alt", "kpi", "late", "cancel", "split"}:
        return None, jsonify_safe({"ok": False, "error": "invalid_kind"}, 400)
    if operator_id and not re.match(
        r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
        operator_id,
        re.I,
    ):
        return None, jsonify_safe({"ok": False, "error": "invalid_operator_id"}, 400)
    return (date_from, date_to, kind, operator_id), None


def _resolve_shift_submission(submission_id: str, approve: bool, comment: str = "") -> dict | None:
    payload, status = resolve_shift_submission_payload(
        submission_id=submission_id,
        approve=approve,
        user_id=g.user_id,
        comment=comment,
        insert_operator_notification_fn=insert_operator_notification,
        to_str_fn=to_str,
    )
    if status == 404:
        return None
    return payload.get("submission")


def register_notification_routes(bp):
    @bp.route("/admin/notifications", methods=["GET"])
    @require_admin
    def admin_notifications_route():
        status_filter = request.args.get("status", "new")
        settings = admin_settings_for_user(g.user_id)
        payload, status = admin_notifications_payload(status_filter, settings, g.user_id)
        return jsonify_safe(payload, status)

    @bp.route("/admin/notifications/history", methods=["GET"])
    @require_admin
    def admin_notifications_history_route():
        parsed, error = _validate_history_args()
        if error:
            return error
        date_from, date_to, kind, operator_id = parsed
        rows = fetch_notification_history_rows(
            date_from,
            date_to,
            kind,
            operator_id=operator_id,
            to_str_fn=to_str,
        )
        return jsonify_safe({"ok": True, "notifications": rows}, 200)

    @bp.route("/admin/notifications/<notif_id>/approve", methods=["POST"])
    @require_admin
    def approve_notification_route(notif_id):
        if not admin_can_approve(g.user_id):
            return jsonify_safe({"ok": False, "error": "admin_approve_disabled"}, 403)
        payload, status = approve_notification_payload(
            notif_id=notif_id,
            user_id=g.user_id,
            tg_id=g.tg_id,
            resolve_shift_submission_fn=_resolve_shift_submission,
            insert_operator_notification_fn=insert_operator_notification,
            maybe_send_goal_milestone_fn=maybe_send_goal_milestone_bot,
            cleanup_screen_token_fn=cleanup_screen_token,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/admin/notifications/<notif_id>/reject", methods=["POST"])
    @require_admin
    def reject_notification_route(notif_id):
        if not admin_can_approve(g.user_id):
            return jsonify_safe({"ok": False, "error": "admin_approve_disabled"}, 403)
        payload, status = reject_notification_payload(
            notif_id=notif_id,
            data=request.get_json(silent=True) or {},
            user_id=g.user_id,
            tg_id=g.tg_id,
            resolve_shift_submission_fn=_resolve_shift_submission,
            insert_operator_notification_fn=insert_operator_notification,
            cleanup_screen_token_fn=cleanup_screen_token,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/admin/notifications/<notif_id>/dismiss", methods=["POST"])
    @require_admin
    def dismiss_notification_route(notif_id):
        payload, status = dismiss_admin_notification_payload(notif_id)
        return jsonify_safe(payload, status)

    @bp.route("/operator/notifications", methods=["GET"])
    @require_auth
    def operator_notifications_route():
        status_filter = request.args.get("status", "all")
        payload, status = operator_notifications_payload(bool(g.is_admin), g.operator_id, status_filter)
        return jsonify_safe(payload, status)

    @bp.route("/operator/notifications/history", methods=["GET"])
    @require_auth
    def operator_notifications_history_route():
        if g.is_admin or not g.operator_id:
            return jsonify_safe({"ok": False, "error": "forbidden"}, 403)
        parsed, error = _validate_history_args()
        if error:
            return error
        date_from, date_to, kind, _operator_id = parsed
        rows = fetch_notification_history_rows(
            date_from,
            date_to,
            kind,
            operator_id=g.operator_id,
            to_str_fn=to_str,
            include_split_meta=False,
        )
        return jsonify_safe({"ok": True, "notifications": rows}, 200)

    @bp.route("/operator/notifications/<notif_id>/read", methods=["POST"])
    @require_auth
    def operator_notification_read_route(notif_id):
        payload, status = read_operator_notification_payload(bool(g.is_admin), g.operator_id, notif_id)
        return jsonify_safe(payload, status)

    @bp.route("/operator/notifications/read-all", methods=["POST"])
    @require_auth
    def operator_notifications_read_all_route():
        payload, status = read_all_operator_notifications_payload(bool(g.is_admin), g.operator_id)
        return jsonify_safe(payload, status)
