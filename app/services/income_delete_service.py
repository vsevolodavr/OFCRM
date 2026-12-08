"""Hard delete income/KPI entries and related artifacts."""

from __future__ import annotations

import json
from datetime import datetime, timezone

from app.db.pg import pg_conn
from app.repositories import activity_repo
from app.repositories import notifications_repo
from app.repositories import teams_repo
from app.services.access import resolve_scope
from app.services.activity_service import add_activity_event
from app.services.admin_permissions import get_admin_permissions, has_admin_permission
from app.services.runtime_support_service import cleanup_screen_token


def can_delete_income(scope, settings: dict | None = None) -> bool:
    perms = settings or get_admin_permissions(scope.user_id)
    return has_admin_permission(perms, "can_delete_income", is_owner=scope.is_owner)


def entry_activity_fields(entry: dict | None):
    if not entry:
        return 0.0, 0
    try:
        amount = float(entry.get("amount") or 0)
    except Exception:
        amount = 0.0
    kpi_count = 1 if (entry.get("entry_type") or "") == "kpi" else 0
    return amount, kpi_count


def operator_team_id(operator_id: str | None, conn):
    if not operator_id:
        return None
    return activity_repo.get_operator_primary_team_id(operator_id, conn=conn)


def resolved_by_patch(user_id: str, decided_at: str) -> dict:
    return {
        "resolved_by_user_id": str(user_id or ""),
        "resolved_by_name": teams_repo.get_user_display_name(user_id),
        "decision_at": decided_at,
    }


def proof_screen_token(entry: dict | None) -> str | None:
    if not entry:
        return None
    meta = entry.get("meta_json") or {}
    proof = meta.get("proof") or {}
    token = proof.get("screen_token")
    return str(token) if token else None


def _split_group_entry_ids(entry: dict, conn) -> list[str]:
    meta = entry.get("meta_json") or {}
    split = meta.get("split") or {}
    group_id = str(split.get("group_id") or "").strip()
    if not group_id:
        return [str(entry.get("id") or "")]
    rows = notifications_repo.list_income_entries_by_split_group(group_id, conn=conn)
    ids = [str(r.get("id") or "") for r in rows if r.get("id")]
    return ids or [str(entry.get("id") or "")]


def hard_delete_income_entry_in_conn(
    entry_id: str,
    actor_user_id: str,
    conn,
    *,
    keep_notification_id: str | None = None,
    cancel_history_payload: dict | None = None,
    cancel_history_title: str | None = None,
    cancel_history_body: str | None = None,
    notify_operator: bool = True,
    cleanup_screen_token_fn=cleanup_screen_token,
    insert_operator_notification_fn=None,
    record_activity_fn=add_activity_event,
    operator_notify_title: str = "Запись удалена",
    operator_notify_body: str = "Администратор удалил запись дохода/KPI из журнала.",
    operator_notify_payload: dict | None = None,
    activity_event_type: str = "income_hard_deleted",
    activity_dedupe_key: str | None = None,
    activity_extra_payload: dict | None = None,
) -> tuple[dict, int]:
    entry = notifications_repo.lock_income_entry(entry_id, conn=conn)
    if not entry:
        return {"ok": False, "error": "entry_not_found"}, 404

    entry_type = str(entry.get("entry_type") or "")
    if entry_type not in ("standard", "alt", "kpi"):
        return {"ok": False, "error": "invalid_entry_type"}, 400

    group_ids = _split_group_entry_ids(entry, conn)
    deleted_ids: list[str] = []
    total_amount = 0.0
    total_kpi = 0
    screen_tokens: list[str] = []
    operator_id = str(entry.get("operator_id") or "")
    reconcile_operator_ids: set[str] = set()
    reconcile_model_ids: set[str] = set()
    team_id = operator_team_id(operator_id, conn)
    meta = entry.get("meta_json") or {}
    decided_at = datetime.now(timezone.utc).isoformat()
    original_created_at = entry.get("created_at")
    original_occurred_at = entry.get("occurred_at")

    for gid in group_ids:
        locked = notifications_repo.lock_income_entry(gid, conn=conn)
        if not locked:
            continue
        amt, kpi_n = entry_activity_fields(locked)
        total_amount += amt
        total_kpi += kpi_n
        op_id = str(locked.get("operator_id") or "").strip()
        if op_id:
            reconcile_operator_ids.add(op_id)
        model_id = str(locked.get("model_id") or "").strip()
        if model_id:
            reconcile_model_ids.add(model_id)
        tok = proof_screen_token(locked)
        if tok:
            screen_tokens.append(tok)
        notifications_repo.delete_income_entry_events(gid, conn=conn)
        notifications_repo.delete_income_entry(gid, conn=conn)
        notifications_repo.delete_other_income_notifications(
            gid,
            keep_notification_id if gid == str(entry_id) else None,
            conn=conn,
        )
        deleted_ids.append(gid)

    amount = total_amount
    kpi_count = total_kpi
    screen_token = screen_tokens[0] if screen_tokens else None

    if keep_notification_id and cancel_history_payload:
        notifications_repo.mark_cancel_notification_approved(
            keep_notification_id,
            cancel_history_title or f"Отмена · {cancel_history_payload.get('model') or '—'} · ${float(cancel_history_payload.get('amount') or amount):.2f}",
            cancel_history_body or "Платеж удален.",
            json.dumps(cancel_history_payload),
            conn=conn,
        )

    activity_payload = {
        "entry_id": entry_id,
        "entry_type": entry_type,
        "model": meta.get("model"),
        "subtype": meta.get("subtype"),
        "amount": amount,
        "status": entry.get("status"),
        "actor_user_id": actor_user_id,
        "deleted_at": decided_at,
        "original_created_at": original_created_at.isoformat() if original_created_at else None,
        "original_occurred_at": original_occurred_at.isoformat() if original_occurred_at else None,
    }
    if activity_extra_payload:
        activity_payload.update(activity_extra_payload)

    record_activity_fn(
        activity_event_type,
        team_id=team_id,
        operator_id=operator_id,
        amount=amount,
        kpi_count=kpi_count,
        payload=activity_payload,
        dedupe_key=activity_dedupe_key or f"income:{entry_id}:{activity_event_type}",
        conn=conn,
    )

    if cleanup_screen_token_fn:
        for tok in screen_tokens:
            if tok:
                cleanup_screen_token_fn(tok)

    if notify_operator and insert_operator_notification_fn and operator_id:
        insert_operator_notification_fn(
            operator_id,
            operator_notify_title,
            operator_notify_body,
            operator_notify_payload
            or {
                "entry_id": entry_id,
                "entry_type": entry_type,
                "model": meta.get("model"),
                "amount": amount,
                "actor_user_id": actor_user_id,
                "deleted_at": decided_at,
            },
            conn=conn,
        )

    return {
        "ok": True,
        "entry_id": entry_id,
        "operator_id": operator_id,
        "deleted_at": decided_at,
        "reconcile_operator_ids": sorted(reconcile_operator_ids),
        "reconcile_model_ids": sorted(reconcile_model_ids),
    }, 200


def _collect_payroll_reconcile_targets(result: dict | None, operator_ids: set[str], model_ids: set[str]) -> None:
    if not result or not result.get("ok"):
        return
    for op_id in result.get("reconcile_operator_ids") or []:
        key = str(op_id or "").strip()
        if key:
            operator_ids.add(key)
    if not result.get("reconcile_operator_ids") and result.get("operator_id"):
        key = str(result.get("operator_id") or "").strip()
        if key:
            operator_ids.add(key)
    for mid in result.get("reconcile_model_ids") or []:
        key = str(mid or "").strip()
        if key:
            model_ids.add(key)


def hard_delete_income_entry(entry_id: str, actor_user_id: str, **kwargs) -> tuple[dict, int]:
    with pg_conn() as conn:
        payload, status = hard_delete_income_entry_in_conn(entry_id, actor_user_id, conn, **kwargs)
    if payload.get("ok"):
        from app.services.payroll_service import reconcile_payroll_after_income_change

        reconcile_payroll_after_income_change(
            operator_ids=payload.get("reconcile_operator_ids") or [payload.get("operator_id")],
            model_ids=payload.get("reconcile_model_ids"),
        )
    return payload, status


def hard_delete_income_payload(
    entry_id: str,
    actor_user: dict,
    operator_id: str | None = None,
    *,
    settings: dict | None = None,
    insert_operator_notification_fn=None,
) -> tuple[dict, int]:
    scope = resolve_scope(actor_user, operator_id)
    if not scope.is_admin:
        return {"ok": False, "error": "forbidden"}, 403
    settings = settings or get_admin_permissions(scope.user_id)
    if not can_delete_income(scope, settings):
        return {"ok": False, "error": "forbidden"}, 403

    return hard_delete_income_entry(
        entry_id,
        scope.user_id,
        notify_operator=True,
        cleanup_screen_token_fn=cleanup_screen_token,
        insert_operator_notification_fn=insert_operator_notification_fn,
    )
