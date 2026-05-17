from flask import g, request

from app.services.shift_service import (
    close_shift_session_payload,
    get_shift_session_payload,
    list_shifts_payload,
    open_shift_session_payload,
    resolve_shift_submission_payload,
    submit_shift_schedule_payload,
)
from app.services.runtime_support_service import (
    admin_can_approve,
    insert_operator_notification,
    notify_admins_bot,
    parse_iso_date,
    read_screen_meta,
    safe_token,
    shift_submission_payload,
    to_str,
)
from app.web.miniapp_auth import require_admin, require_auth
from app.web.common.responses import jsonify_safe


def register_shift_routes(bp):
    @bp.route("/shifts", methods=["GET"])
    @require_auth
    def list_shifts_route():
        payload, status = list_shifts_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
            date_from=request.args.get("from") or "",
            date_to=request.args.get("to") or "",
            parse_iso_date_fn=parse_iso_date,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/submissions", methods=["POST"])
    @require_auth
    def submit_shift_schedule_route():
        payload, status = submit_shift_schedule_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
            user_id=g.user_id,
            data=request.get_json(silent=True) or {},
            parse_iso_date_fn=parse_iso_date,
            shift_submission_payload_fn=shift_submission_payload,
            notify_admins_fn=notify_admins_bot,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/submissions/<submission_id>/approve", methods=["POST"])
    @require_admin
    def approve_shift_submission_route(submission_id):
        if not admin_can_approve(g.user_id):
            return jsonify_safe({"ok": False, "error": "admin_approve_disabled"}, 403)
        payload, status = resolve_shift_submission_payload(
            submission_id=submission_id,
            approve=True,
            user_id=g.user_id,
            comment="",
            insert_operator_notification_fn=insert_operator_notification,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/submissions/<submission_id>/reject", methods=["POST"])
    @require_admin
    def reject_shift_submission_route(submission_id):
        if not admin_can_approve(g.user_id):
            return jsonify_safe({"ok": False, "error": "admin_approve_disabled"}, 403)
        data = request.get_json(silent=True) or {}
        payload, status = resolve_shift_submission_payload(
            submission_id=submission_id,
            approve=False,
            user_id=g.user_id,
            comment=(data.get("comment") or "").strip(),
            insert_operator_notification_fn=insert_operator_notification,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/session", methods=["GET"])
    @require_auth
    def get_shift_session_route():
        payload, status = get_shift_session_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/session/open", methods=["POST"])
    @require_auth
    def open_shift_session_route():
        payload, status = open_shift_session_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)

    @bp.route("/shifts/session/close", methods=["POST"])
    @require_auth
    def close_shift_session_route():
        data = request.get_json(silent=True) or {}
        payload, status = close_shift_session_payload(
            is_admin=bool(g.is_admin),
            operator_id=g.operator_id,
            screen_token=(data.get("screen_token") or ""),
            safe_token_fn=safe_token,
            read_screen_meta_fn=read_screen_meta,
            to_str_fn=to_str,
        )
        return jsonify_safe(payload, status)
