"""Notification service payloads."""

from datetime import datetime, timezone
import json

from app.db.pg import pg_conn
from app.repositories import activity_repo
from app.repositories import notifications_repo
from app.services.activity_service import add_activity_event
from app.services.notification_rules_service import dispatch_event


def _entry_activity_fields(entry: dict | None):
    if not entry:
        return 0.0, 0
    try:
        amount = float(entry.get("amount") or 0)
    except Exception:
        amount = 0.0
    kpi_count = 1 if (entry.get("entry_type") or "") == "kpi" else 0
    return amount, kpi_count


def _operator_team_id(operator_id: str | None, conn):
    if not operator_id:
        return None
    return activity_repo.get_operator_primary_team_id(operator_id, conn=conn)


def admin_notifications_payload(status_filter: str, settings: dict):
    if not settings.get("notifications_enabled", True):
        return {
            "ok": True,
            "notifications": [],
            "count_new": 0,
            "can_approve": bool(settings.get("can_approve", True)),
            "notifications_enabled": False,
        }, 200
    rows = notifications_repo.list_admin_payment_notifications(status_filter or "new")
    count = notifications_repo.count_new_admin_payment_notifications()
    return {
        "ok": True,
        "notifications": rows,
        "count_new": count["c"] if count else 0,
        "can_approve": bool(settings.get("can_approve", True)),
        "notifications_enabled": True,
    }, 200


def dismiss_admin_notification_payload(notif_id: str):
    notifications_repo.dismiss_admin_notification(notif_id)
    return {"ok": True}, 200


def operator_notifications_payload(is_admin: bool, operator_id: str | None, status_filter: str):
    if is_admin:
        return {"ok": False, "error": "forbidden"}, 403
    if not operator_id:
        return {"ok": False, "error": "forbidden"}, 403
    rows = notifications_repo.list_operator_notifications(operator_id, status_filter or "all")
    count = notifications_repo.count_new_operator_notifications(operator_id)
    return {"ok": True, "notifications": rows, "count_new": (count or {}).get("c", 0)}, 200


def read_operator_notification_payload(is_admin: bool, operator_id: str | None, notif_id: str):
    if is_admin or not operator_id:
        return {"ok": False, "error": "forbidden"}, 403
    notifications_repo.dismiss_operator_notification(notif_id, operator_id)
    return {"ok": True}, 200


def read_all_operator_notifications_payload(is_admin: bool, operator_id: str | None):
    if is_admin or not operator_id:
        return {"ok": False, "error": "forbidden"}, 403
    notifications_repo.dismiss_all_operator_notifications(operator_id)
    return {"ok": True}, 200


def _validate_action_notification(n: dict | None):
    if not n:
        return {"ok": False, "error": "not found"}, 404
    if n.get("type") != "payment_confirmation":
        return {"ok": False, "error": "invalid_notification_type"}, 400
    if n.get("status") != "new":
        return {"ok": False, "error": "notification_already_resolved"}, 409
    payload = n.get("payload_json") or {}
    if (payload.get("target") or "admin") != "admin":
        return {"ok": False, "error": "forbidden"}, 403
    if not bool(payload.get("require_action", True)):
        return {"ok": False, "error": "notification_has_no_action"}, 400
    return None, None


def _maybe_resolve_shift_notification(notif_id: str, approve: bool, comment: str, resolve_shift_submission_fn, to_str_fn):
    pre = notifications_repo.get_admin_notification(notif_id)
    if not pre or pre.get("type") != "payment_confirmation" or pre.get("status") != "new":
        return None
    payload = pre.get("payload_json") or {}
    if (
        (payload.get("target") or "admin") == "admin"
        and bool(payload.get("require_action", True))
        and pre.get("related_entity_type") == "shift_submission"
        and pre.get("related_entity_id")
    ):
        row = resolve_shift_submission_fn(to_str_fn(pre["related_entity_id"]), approve=approve, comment=comment)
        if row is None:
            return {"ok": False, "error": "submission_not_found"}, 404
        return {"ok": True}, 200
    return None


def approve_notification_payload(
    notif_id: str,
    user_id: str,
    tg_id,
    resolve_shift_submission_fn,
    insert_operator_notification_fn,
    maybe_send_goal_milestone_fn,
    cleanup_screen_token_fn,
    to_str_fn,
):
    shifted = _maybe_resolve_shift_notification(notif_id, True, "", resolve_shift_submission_fn, to_str_fn)
    if shifted:
        return shifted

    pending_activity_event_ids = []

    def _record_activity_event(*args, **kwargs):
        row = add_activity_event(*args, **kwargs)
        if row and row.get("id"):
            pending_activity_event_ids.append(str(row.get("id")))
        return row

    with pg_conn() as conn:
        n = notifications_repo.lock_admin_notification(notif_id, conn=conn)
        validation, status = _validate_action_notification(n)
        if validation:
            return validation, status

        payload = n.get("payload_json") or {}
        decided_at = datetime.now(timezone.utc).isoformat()
        requested_at = n.get("created_at").isoformat() if n.get("created_at") else None

        if n["related_entity_type"] == "income_entry" and n["related_entity_id"]:
            eid = to_str_fn(n["related_entity_id"])
            operator_id = to_str_fn(n.get("operator_id"))
            entry = notifications_repo.lock_income_entry(eid, conn=conn)
            if not entry:
                return {"ok": False, "error": "entry_not_found"}, 404

            if payload.get("cancel"):
                meta = entry.get("meta_json") or {}
                proof = meta.get("proof") or {}
                screen_token = proof.get("screen_token") if entry.get("entry_type") == "standard" else None
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                original_created_at = entry.get("created_at").isoformat() if entry.get("created_at") else None
                original_occurred_at = entry.get("occurred_at").isoformat() if entry.get("occurred_at") else None
                cancel_history_payload = {
                    "entry_id": eid,
                    "amount": payload.get("amount"),
                    "model": payload.get("model"),
                    "type": payload.get("type"),
                    "subtype": payload.get("subtype"),
                    "operator_tg_id": payload.get("operator_tg_id"),
                    "operator_username": payload.get("operator_username"),
                    "target": "admin",
                    "require_action": False,
                    "kind": "cancel_history",
                    "cancel": True,
                    "note": payload.get("note"),
                    "original_created_at": original_created_at,
                    "original_occurred_at": original_occurred_at,
                    "cancel_requested_at": requested_at,
                    "cancelled_at": decided_at,
                }
                notifications_repo.delete_income_entry_events(eid, conn=conn)
                notifications_repo.delete_income_entry(eid, conn=conn)
                notifications_repo.delete_other_income_notifications(eid, notif_id, conn=conn)
                notifications_repo.mark_cancel_notification_approved(
                    notif_id,
                    f"Отмена · {payload.get('model') or '—'} · ${float(payload.get('amount') or 0):.2f}",
                    "Платеж удален после подтверждения отмены.",
                    json.dumps(cancel_history_payload),
                    conn=conn,
                )
                _record_activity_event(
                    "income_cancel_approved",
                    team_id=team_id,
                    operator_id=operator_id,
                    amount=amount,
                    kpi_count=kpi_count,
                    payload={
                        "notification_id": notif_id,
                        "entry_id": eid,
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                    },
                    dedupe_key=f"notif:{notif_id}:cancel_approved",
                    conn=conn,
                )
                insert_operator_notification_fn(
                    operator_id,
                    "Отмена платежа подтверждена",
                    "Администратор подтвердил удаление платежа.",
                    {
                        "entry_id": eid,
                        "kind": "cancel_approved",
                        "amount": payload.get("amount"),
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                        "note": payload.get("note"),
                        "requested_at": requested_at,
                        "decision_at": decided_at,
                        "operator_tg_id": tg_id,
                    },
                    conn=conn,
                )
                if screen_token:
                    cleanup_screen_token_fn(screen_token)
            else:
                notifications_repo.approve_income_entry(eid, conn=conn)
                entry = notifications_repo.get_income_entry(eid, conn=conn) or entry
                maybe_send_goal_milestone_fn(entry, conn=conn)
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                notifications_repo.insert_income_event(eid, user_id, "approved", None, conn=conn)
                notifications_repo.mark_admin_notification_status(notif_id, "approved", conn=conn)
                _record_activity_event(
                    "income_approved",
                    team_id=team_id,
                    operator_id=operator_id,
                    income_entry_id=eid,
                    amount=amount,
                    kpi_count=kpi_count,
                    payload={
                        "notification_id": notif_id,
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                    },
                    dedupe_key=f"notif:{notif_id}:approved",
                    conn=conn,
                )
                if kpi_count > 0:
                    _record_activity_event(
                        "kpi_goal_hit",
                        team_id=team_id,
                        operator_id=operator_id,
                        income_entry_id=eid,
                        amount=amount,
                        kpi_count=kpi_count,
                        payload={"notification_id": notif_id},
                        dedupe_key=f"notif:{notif_id}:kpi_goal_hit",
                        conn=conn,
                    )
                    occurred = entry.get("occurred_at")
                    day_iso = occurred.date().isoformat() if occurred and hasattr(occurred, "date") else None
                    if day_iso:
                        kpi_day = notifications_repo.count_operator_kpi_for_day(operator_id, day_iso, conn=conn) or {}
                        if int(kpi_day.get("c") or 0) >= 3:
                            _record_activity_event(
                                "kpi_day_3_plus",
                                team_id=team_id,
                                operator_id=operator_id,
                                income_entry_id=eid,
                                amount=amount,
                                kpi_count=int(kpi_day.get("c") or 0),
                                payload={"notification_id": notif_id, "day": day_iso},
                                dedupe_key=f"kpi3:{operator_id}:{day_iso}",
                                conn=conn,
                            )
                if amount >= 500:
                    _record_activity_event(
                        "big_sale_500_plus",
                        team_id=team_id,
                        operator_id=operator_id,
                        income_entry_id=eid,
                        amount=amount,
                        payload={"notification_id": notif_id},
                        dedupe_key=f"notif:{notif_id}:big_sale_500",
                        conn=conn,
                    )
                if amount >= 600:
                    _record_activity_event(
                        "big_sale_600_plus",
                        team_id=team_id,
                        operator_id=operator_id,
                        income_entry_id=eid,
                        amount=amount,
                        payload={"notification_id": notif_id},
                        dedupe_key=f"notif:{notif_id}:big_sale_600",
                        conn=conn,
                    )
                if amount >= 1000:
                    _record_activity_event(
                        "big_sale_1000_plus",
                        team_id=team_id,
                        operator_id=operator_id,
                        income_entry_id=eid,
                        amount=amount,
                        payload={"notification_id": notif_id},
                        dedupe_key=f"notif:{notif_id}:big_sale_1000",
                        conn=conn,
                    )
                insert_operator_notification_fn(
                    operator_id,
                    "Платеж подтвержден",
                    "Администратор подтвердил платеж.",
                    {
                        "entry_id": eid,
                        "kind": "payment_approved",
                        "amount": payload.get("amount"),
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                        "note": payload.get("note"),
                        "screen_token": payload.get("screen_token"),
                        "requested_at": requested_at,
                        "decision_at": decided_at,
                        "operator_tg_id": tg_id,
                    },
                    conn=conn,
                )
        else:
            notifications_repo.mark_admin_notification_status(notif_id, "approved", conn=conn)
    for event_id in pending_activity_event_ids:
        dispatch_event(event_id)
    return {"ok": True}, 200


def reject_notification_payload(
    notif_id: str,
    data: dict,
    user_id: str,
    tg_id,
    resolve_shift_submission_fn,
    insert_operator_notification_fn,
    to_str_fn,
):
    comment = (data.get("comment", "") or "").strip()
    shifted = _maybe_resolve_shift_notification(notif_id, False, comment, resolve_shift_submission_fn, to_str_fn)
    if shifted:
        return shifted

    pending_activity_event_ids = []

    def _record_activity_event(*args, **kwargs):
        row = add_activity_event(*args, **kwargs)
        if row and row.get("id"):
            pending_activity_event_ids.append(str(row.get("id")))
        return row

    with pg_conn() as conn:
        n = notifications_repo.lock_admin_notification(notif_id, conn=conn)
        validation, status = _validate_action_notification(n)
        if validation:
            return validation, status

        payload = n.get("payload_json") or {}
        decided_at = datetime.now(timezone.utc).isoformat()
        requested_at = n.get("created_at").isoformat() if n.get("created_at") else None

        if n["related_entity_type"] == "income_entry" and n["related_entity_id"]:
            eid = to_str_fn(n["related_entity_id"])
            operator_id = to_str_fn(n.get("operator_id"))
            entry = notifications_repo.lock_income_entry(eid, conn=conn)
            if not entry:
                return {"ok": False, "error": "entry_not_found"}, 404

            if payload.get("cancel"):
                previous_status = (payload.get("previous_status") or "approved").strip()
                if previous_status not in ("approved", "pending_admin"):
                    previous_status = "approved"
                notifications_repo.restore_income_status(eid, previous_status, conn=conn)
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                notifications_repo.insert_income_event(eid, user_id, "cancel_rejected", comment, conn=conn)
                notifications_repo.delete_admin_notification(notif_id, conn=conn)
                _record_activity_event(
                    "income_cancel_rejected",
                    team_id=team_id,
                    operator_id=operator_id,
                    income_entry_id=eid,
                    amount=amount,
                    kpi_count=kpi_count,
                    payload={
                        "notification_id": notif_id,
                        "comment": comment,
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                    },
                    dedupe_key=f"notif:{notif_id}:cancel_rejected",
                    conn=conn,
                )
                insert_operator_notification_fn(
                    operator_id,
                    "Отмена платежа отклонена",
                    "Администратор отклонил запрос на отмену.",
                    {
                        "entry_id": eid,
                        "kind": "cancel_rejected",
                        "amount": payload.get("amount"),
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                        "note": payload.get("note"),
                        "screen_token": payload.get("screen_token"),
                        "comment": comment,
                        "requested_at": requested_at,
                        "decision_at": decided_at,
                        "operator_tg_id": tg_id,
                    },
                    conn=conn,
                )
            else:
                notifications_repo.reject_income_entry(eid, conn=conn)
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                notifications_repo.insert_income_event(eid, user_id, "rejected", comment, conn=conn)
                notifications_repo.mark_admin_notification_status(notif_id, "rejected", conn=conn)
                _record_activity_event(
                    "income_rejected",
                    team_id=team_id,
                    operator_id=operator_id,
                    income_entry_id=eid,
                    amount=amount,
                    kpi_count=kpi_count,
                    payload={
                        "notification_id": notif_id,
                        "comment": comment,
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                    },
                    dedupe_key=f"notif:{notif_id}:rejected",
                    conn=conn,
                )
                insert_operator_notification_fn(
                    operator_id,
                    "Платеж отклонен",
                    "Администратор отклонил платеж.",
                    {
                        "entry_id": eid,
                        "kind": "payment_rejected",
                        "amount": payload.get("amount"),
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                        "note": payload.get("note"),
                        "screen_token": payload.get("screen_token"),
                        "comment": comment,
                        "requested_at": requested_at,
                        "decision_at": decided_at,
                        "operator_tg_id": tg_id,
                    },
                    conn=conn,
                )
        else:
            notifications_repo.mark_admin_notification_status(notif_id, "rejected", conn=conn)
    for event_id in pending_activity_event_ids:
        dispatch_event(event_id)
    return {"ok": True}, 200


