import json
import re
from datetime import datetime, timezone

from flask import g, request

from app.db.pg import pg_fetch
from app.services.notification_service import (
    admin_notifications_payload,
    approve_notification_payload,
    dismiss_admin_notification_payload,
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


def _kind_sql(kind: str) -> str:
    if kind == "standard":
        return (
            "AND COALESCE(n.payload_json->>'type','')='standard' "
            "AND COALESCE(n.payload_json->>'cancel','false') <> 'true' "
            "AND COALESCE(n.payload_json->>'kind','') NOT IN "
            "('split_income_review','split_history','split_income_record')"
        )
    if kind == "alt":
        return (
            "AND COALESCE(n.payload_json->>'type','')='alt' "
            "AND COALESCE(n.payload_json->>'cancel','false') <> 'true' "
            "AND COALESCE(n.payload_json->>'kind','') NOT IN "
            "('split_income_review','split_history','split_income_record')"
        )
    if kind == "kpi":
        return (
            "AND (COALESCE(n.payload_json->>'kind','') IN ('kpi_info','kpi_review') "
            "OR COALESCE(n.payload_json->>'type','')='kpi')"
        )
    if kind == "late":
        return "AND COALESCE(n.payload_json->>'late_income','false')='true'"
    if kind == "cancel":
        return "AND COALESCE(n.payload_json->>'kind','')='cancel_history'"
    if kind == "split":
        return (
            "AND COALESCE(n.payload_json->>'kind','') IN "
            "('split_income_review','split_history')"
        )
    return ""


def _income_kind_sql(kind: str) -> str:
    if kind == "standard":
        return (
            "AND ie.entry_type='standard' "
            "AND COALESCE(ie.meta_json->'split'->>'group_id', '') = ''"
        )
    if kind == "alt":
        return (
            "AND ie.entry_type='alt' "
            "AND COALESCE(ie.meta_json->'split'->>'group_id', '') = ''"
        )
    if kind == "kpi":
        return "AND ie.entry_type='kpi'"
    if kind == "late":
        return "AND COALESCE(ie.meta_json->>'late_income','false')='true'"
    if kind == "cancel":
        return "AND false"
    if kind == "split":
        return "AND COALESCE(ie.meta_json->'split'->>'group_id', '') <> ''"
    return ""


def _validate_history_args():
    date_from = (request.args.get("date_from") or "").strip()
    date_to = (request.args.get("date_to") or date_from).strip()
    kind = (request.args.get("kind") or "all").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_from):
        return None, jsonify_safe({"ok": False, "error": "invalid_date_from"}, 400)
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_to):
        return None, jsonify_safe({"ok": False, "error": "invalid_date_to"}, 400)
    if kind not in {"all", "standard", "alt", "kpi", "late", "cancel", "split"}:
        return None, jsonify_safe({"ok": False, "error": "invalid_kind"}, 400)
    return (date_from, date_to, kind), None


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
        payload, status = admin_notifications_payload(status_filter, settings)
        return jsonify_safe(payload, status)

    @bp.route("/admin/notifications/history", methods=["GET"])
    @require_admin
    def admin_notifications_history_route():
        parsed, error = _validate_history_args()
        if error:
            return error
        date_from, date_to, kind = parsed
        notif_rows = pg_fetch(
            f"""SELECT n.*, o.display_name AS operator_name
                FROM admin_notifications n
                LEFT JOIN operators o ON o.id = n.operator_id
                WHERE n.type = 'payment_confirmation'
                  AND COALESCE(n.payload_json->>'target','admin') = 'admin'
                  AND n.related_entity_type <> 'shift_submission'
                  AND COALESCE(n.payload_json->>'kind','') <> 'shift_request'
                  AND (
                    COALESCE(n.payload_json->>'cancel','false') <> 'true'
                    OR COALESCE(n.payload_json->>'kind','')='cancel_history'
                  )
                  AND n.created_at::date BETWEEN %s::date AND %s::date
                  {_kind_sql(kind)}
                ORDER BY n.created_at DESC
                LIMIT 500""",
            (date_from, date_to),
        )
        income_rows = pg_fetch(
            f"""SELECT ie.id,
                      ie.operator_id,
                      ie.status,
                      ie.created_at,
                      ie.updated_at,
                      ie.occurred_at,
                      ie.entry_type,
                      ie.entry_subtype,
                      ie.amount,
                      ie.meta_json,
                      COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                      u.telegram_id AS operator_tg_id,
                      u.username AS operator_username,
                      m.name AS model_name
               FROM income_entries ie
               JOIN operators o ON o.id=ie.operator_id
               JOIN app_users u ON u.id=o.user_id
               JOIN models m ON m.id=ie.model_id
               WHERE ie.created_at::date BETWEEN %s::date AND %s::date
                 {_income_kind_sql(kind)}
               ORDER BY ie.created_at DESC
               LIMIT 500""",
            (date_from, date_to),
        )
        notif_income_ids = set()
        for r in notif_rows:
            payload_row = r.get("payload_json") or {}
            if isinstance(payload_row, str):
                try:
                    payload_row = json.loads(payload_row) if payload_row.strip() else {}
                except Exception:
                    payload_row = {}
            for eid in payload_row.get("entry_ids") or []:
                if eid:
                    notif_income_ids.add(to_str(eid))
            primary = to_str(payload_row.get("entry_id") or r.get("related_entity_id") or "")
            if primary:
                notif_income_ids.add(primary)
        synthetic = []
        for row in income_rows:
            entry_id = to_str(row.get("id"))
            if entry_id in notif_income_ids:
                continue
            meta = row.get("meta_json") or {}
            if isinstance(meta, str):
                try:
                    meta = json.loads(meta) if meta.strip() else {}
                except Exception:
                    meta = {}
            proof = meta.get("proof") or {}
            split_meta = meta.get("split") or {}
            payload = {
                "entry_id": entry_id,
                "amount": float(row.get("amount") or 0),
                "model": row.get("model_name") or "—",
                "type": row.get("entry_type") or "standard",
                "subtype": row.get("entry_subtype") or "",
                "operator_tg_id": row.get("operator_tg_id"),
                "operator_username": row.get("operator_username"),
                "target": "admin",
                "require_action": False,
                "kind": "split_income_record" if split_meta else "income_record",
            }
            if split_meta:
                payload["split_with_name"] = split_meta.get("with_operator_name") or ""
                payload["split_with_operator_id"] = split_meta.get("with_operator_id") or ""
                payload["split_total_amount"] = float(split_meta.get("total_amount") or 0)
                payload["half_amount"] = float(row.get("amount") or 0)
            if meta.get("note"):
                payload["note"] = meta.get("note")
            if meta.get("requisite"):
                payload["requisite"] = meta.get("requisite")
            if meta.get("late_income"):
                payload["late_income"] = True
                payload["late_income_occurred_at"] = meta.get("late_income_occurred_at")
            if proof.get("screen_token"):
                payload["screen_token"] = proof.get("screen_token")
            synthetic.append(
                {
                    "id": f"income:{entry_id}",
                    "type": "payment_confirmation",
                    "related_entity_type": "income_entry",
                    "related_entity_id": entry_id,
                    "operator_id": row.get("operator_id"),
                    "status": row.get("status") or "approved",
                    "title": "Доход",
                    "body": "Запись дохода",
                    "payload_json": payload,
                    "created_at": row.get("created_at"),
                    "resolved_at": row.get("updated_at"),
                    "operator_name": row.get("operator_name"),
                }
            )
        rows = sorted(
            [*notif_rows, *synthetic],
            key=lambda item: item.get("created_at") or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )[:500]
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
        date_from, date_to, kind = parsed
        notif_rows = pg_fetch(
            f"""SELECT n.*, o.display_name AS operator_name
                FROM admin_notifications n
                LEFT JOIN operators o ON o.id = n.operator_id
                WHERE n.type = 'payment_confirmation'
                  AND n.operator_id = %s
                  AND COALESCE(n.payload_json->>'target','admin') = 'admin'
                  AND n.related_entity_type <> 'shift_submission'
                  AND COALESCE(n.payload_json->>'kind','') <> 'shift_request'
                  AND (
                    COALESCE(n.payload_json->>'cancel','false') <> 'true'
                    OR COALESCE(n.payload_json->>'kind','')='cancel_history'
                  )
                  AND n.created_at::date BETWEEN %s::date AND %s::date
                  {_kind_sql(kind)}
                ORDER BY n.created_at DESC
                LIMIT 500""",
            (g.operator_id, date_from, date_to),
        )
        income_rows = pg_fetch(
            f"""SELECT ie.id,
                      ie.operator_id,
                      ie.status,
                      ie.created_at,
                      ie.updated_at,
                      ie.occurred_at,
                      ie.entry_type,
                      ie.entry_subtype,
                      ie.amount,
                      ie.meta_json,
                      COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                      u.telegram_id AS operator_tg_id,
                      u.username AS operator_username,
                      m.name AS model_name
               FROM income_entries ie
               JOIN operators o ON o.id=ie.operator_id
               JOIN app_users u ON u.id=o.user_id
               JOIN models m ON m.id=ie.model_id
               WHERE ie.operator_id=%s
                 AND ie.created_at::date BETWEEN %s::date AND %s::date
                 {_income_kind_sql(kind)}
               ORDER BY ie.created_at DESC
               LIMIT 500""",
            (g.operator_id, date_from, date_to),
        )
        notif_income_ids = {
            to_str((r.get("payload_json") or {}).get("entry_id") or r.get("related_entity_id") or "")
            for r in notif_rows
            if r.get("related_entity_type") == "income_entry" or (r.get("payload_json") or {}).get("entry_id")
        }
        synthetic = []
        for row in income_rows:
            entry_id = to_str(row.get("id"))
            if entry_id in notif_income_ids:
                continue
            meta = row.get("meta_json") or {}
            proof = meta.get("proof") or {}
            payload = {
                "entry_id": entry_id,
                "amount": float(row.get("amount") or 0),
                "model": row.get("model_name") or "—",
                "type": row.get("entry_type") or "standard",
                "subtype": row.get("entry_subtype") or "",
                "operator_tg_id": row.get("operator_tg_id"),
                "operator_username": row.get("operator_username"),
                "target": "admin",
                "require_action": False,
                "kind": "income_record",
            }
            if meta.get("note"):
                payload["note"] = meta.get("note")
            if meta.get("requisite"):
                payload["requisite"] = meta.get("requisite")
            if meta.get("late_income"):
                payload["late_income"] = True
                payload["late_income_occurred_at"] = meta.get("late_income_occurred_at")
            if proof.get("screen_token"):
                payload["screen_token"] = proof.get("screen_token")
            synthetic.append(
                {
                    "id": f"income:{entry_id}",
                    "type": "payment_confirmation",
                    "related_entity_type": "income_entry",
                    "related_entity_id": entry_id,
                    "operator_id": row.get("operator_id"),
                    "status": row.get("status") or "approved",
                    "title": "Доход",
                    "body": "Запись дохода",
                    "payload_json": payload,
                    "created_at": row.get("created_at"),
                    "resolved_at": row.get("updated_at"),
                    "operator_name": row.get("operator_name"),
                }
            )
        rows = sorted(
            [*notif_rows, *synthetic],
            key=lambda item: item.get("created_at") or datetime.min.replace(tzinfo=timezone.utc),
            reverse=True,
        )[:500]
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
