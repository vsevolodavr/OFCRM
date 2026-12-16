"""Notification service payloads."""

from datetime import datetime, timezone
import json

from app.db.pg import pg_conn, pg_fetch
from app.db.date_range import coalesce_timestamptz_business_date_sql
from app.repositories import activity_repo
from app.repositories import notifications_repo
from app.repositories import teams_repo
from app.services.activity_service import add_activity_event, big_sale_event_type_for_amount
from app.services.income_split_service import approve_split_notification, reject_split_notification
from app.services.income_delete_service import (
    _collect_payroll_reconcile_targets,
    entry_activity_fields,
    hard_delete_income_entry_in_conn,
    operator_team_id,
    proof_screen_token,
    resolved_by_patch,
)
from app.services.notification_rules_service import dispatch_event
from app.services.payroll_service import reconcile_payroll_after_income_change


def _parse_json_obj(value):
    if isinstance(value, dict):
        return dict(value)
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return {}
        try:
            parsed = json.loads(text)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _notification_entry_ids(row, to_str_fn):
    payload = _parse_json_obj(row.get("payload_json"))
    ids = []
    if row.get("related_entity_type") == "income_entry":
        related_id = to_str_fn(row.get("related_entity_id") or "")
        if related_id:
            ids.append(related_id)
    primary = to_str_fn(payload.get("entry_id") or "")
    if primary:
        ids.append(primary)
    for entry_id in payload.get("entry_ids") or []:
        sid = to_str_fn(entry_id or "")
        if sid:
            ids.append(sid)
    return ids, payload


def enrich_notification_history_model_refs(rows, to_str_fn):
    """Resolve model_id and current model name for journal/history rows."""
    if not rows:
        return rows
    entry_ids = []
    for row in rows:
        ids, _ = _notification_entry_ids(row, to_str_fn)
        entry_ids.extend(ids)
    unique_ids = list(dict.fromkeys(entry_ids))
    if not unique_ids:
        return rows
    placeholders = ",".join(["%s"] * len(unique_ids))
    lookup_rows = pg_fetch(
        f"""SELECT ie.id, ie.model_id, m.name AS model_name
            FROM income_entries ie
            JOIN models m ON m.id = ie.model_id
            WHERE ie.id IN ({placeholders})""",
        tuple(unique_ids),
    )
    lookup = {
        to_str_fn(item.get("id")): {
            "model_id": to_str_fn(item.get("model_id")),
            "model_name": (item.get("model_name") or "").strip() or "-",
        }
        for item in lookup_rows
    }
    for row in rows:
        ids, payload = _notification_entry_ids(row, to_str_fn)
        info = None
        for entry_id in ids:
            info = lookup.get(entry_id)
            if info:
                break
        if not info:
            continue
        payload["model_id"] = info["model_id"]
        payload["model"] = info["model_name"]
        row["payload_json"] = payload
    return rows


HISTORY_ROW_LIMIT = 3000


def _history_kind_sql(kind: str) -> str:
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


def _history_income_kind_sql(kind: str) -> str:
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


def _history_sort_ts(row):
    occurred = row.get("entry_occurred_at") or row.get("occurred_at")
    created = row.get("created_at")
    ts = occurred or created
    if ts is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    return ts


def _collect_notif_income_ids(notif_rows, to_str_fn):
    notif_income_ids = set()
    for row in notif_rows:
        ids, _payload_row = _notification_entry_ids(row, to_str_fn)
        for entry_id in ids:
            if entry_id:
                notif_income_ids.add(entry_id)
    return notif_income_ids


def _build_synthetic_history_rows(income_rows, notif_income_ids, to_str_fn, *, include_split_meta=True):
    synthetic = []
    for row in income_rows:
        entry_id = to_str_fn(row.get("id"))
        if entry_id in notif_income_ids:
            continue
        meta = _parse_json_obj(row.get("meta_json"))
        proof = meta.get("proof") or {}
        split_meta = meta.get("split") or {}
        payload = {
            "entry_id": entry_id,
            "amount": float(row.get("amount") or 0),
            "model": row.get("model_name") or "-",
            "model_id": to_str_fn(row.get("model_id") or ""),
            "type": row.get("entry_type") or "standard",
            "subtype": row.get("entry_subtype") or "",
            "operator_tg_id": row.get("operator_tg_id"),
            "operator_username": row.get("operator_username"),
            "target": "admin",
            "require_action": False,
            "kind": "split_income_record" if include_split_meta and split_meta else "income_record",
        }
        if include_split_meta and split_meta:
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
                "occurred_at": row.get("occurred_at"),
                "operator_name": row.get("operator_name"),
            }
        )
    return synthetic


def fetch_notification_history_rows(
    date_from: str,
    date_to: str,
    kind: str = "all",
    *,
    operator_id: str | None = None,
    limit: int = HISTORY_ROW_LIMIT,
    to_str_fn=str,
    include_split_meta: bool = True,
):
    history_date_sql = coalesce_timestamptz_business_date_sql("ie.occurred_at", "n.created_at")
    income_history_date_sql = coalesce_timestamptz_business_date_sql("ie.occurred_at", "ie.created_at")
    operator_filter_sql = ""
    notif_params = [date_from, date_to]
    income_params = [date_from, date_to]
    if operator_id:
        operator_filter_sql = "AND n.operator_id = %s::uuid"
        notif_params.append(operator_id)
        income_operator_sql = "AND ie.operator_id = %s::uuid"
        income_params.append(operator_id)
    else:
        income_operator_sql = ""

    notif_rows = pg_fetch(
        f"""SELECT n.*, o.display_name AS operator_name,
                   ie.occurred_at AS entry_occurred_at,
                   ie.status AS entry_status
            FROM admin_notifications n
            LEFT JOIN operators o ON o.id = n.operator_id
            LEFT JOIN income_entries ie ON ie.id = COALESCE(
                NULLIF(n.payload_json->>'entry_id','')::uuid,
                CASE WHEN n.related_entity_type = 'income_entry' THEN n.related_entity_id ELSE NULL END
            )
            WHERE n.type = 'payment_confirmation'
              AND COALESCE(n.payload_json->>'target','admin') = 'admin'
              AND n.related_entity_type <> 'shift_submission'
              AND COALESCE(n.payload_json->>'kind','') <> 'shift_request'
              AND (
                COALESCE(n.payload_json->>'cancel','false') <> 'true'
                OR COALESCE(n.payload_json->>'kind','')='cancel_history'
              )
              AND {history_date_sql} BETWEEN %s::date AND %s::date
              {operator_filter_sql}
              {_history_kind_sql(kind)}
            ORDER BY COALESCE(ie.occurred_at, n.created_at) DESC
            LIMIT %s""",
        tuple([*notif_params, limit]),
    )
    income_rows = pg_fetch(
        f"""SELECT ie.id,
                   ie.operator_id,
                   ie.model_id,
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
            WHERE {income_history_date_sql} BETWEEN %s::date AND %s::date
              {income_operator_sql}
              {_history_income_kind_sql(kind)}
            ORDER BY COALESCE(ie.occurred_at, ie.created_at) DESC
            LIMIT %s""",
        tuple([*income_params, limit]),
    )
    notif_income_ids = _collect_notif_income_ids(notif_rows, to_str_fn)
    synthetic = _build_synthetic_history_rows(
        income_rows,
        notif_income_ids,
        to_str_fn,
        include_split_meta=include_split_meta,
    )
    rows = sorted([*notif_rows, *synthetic], key=_history_sort_ts, reverse=True)[:limit]
    return enrich_notification_history_model_refs(rows, to_str_fn)


def _resolved_by_patch(user_id: str, decided_at: str) -> dict:
    return {
        "resolved_by_user_id": str(user_id or ""),
        "resolved_by_name": teams_repo.get_user_display_name(user_id),
        "decision_at": decided_at,
    }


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


def _own_notification_error(notif_id: str, user_id: str):
    """A teamlead who is also a chatter can't approve/reject his own payments (owners can)."""
    from app.services.bonus_service import own_entry_error

    n = notifications_repo.get_admin_notification(notif_id) or {}
    err = own_entry_error(n.get("operator_id"), user_id)
    return ({"ok": False, "error": err}, 403) if err else None


def admin_notifications_payload(status_filter: str, settings: dict, user_id: str | None = None):
    if not settings.get("notifications_enabled", True):
        return {
            "ok": True,
            "notifications": [],
            "count_new": 0,
        "can_approve": bool(settings.get("can_approve", True)),
        "can_delete_income": bool(settings.get("can_delete_income", False)),
        "notifications_enabled": False,
    }, 200
    from app.services.bonus_service import hidden_queue_ids

    hidden = hidden_queue_ids(user_id)
    rows = notifications_repo.list_admin_payment_notifications(status_filter or "new", hidden)
    count = notifications_repo.count_new_admin_payment_notifications(hidden)
    return {
        "ok": True,
        "notifications": rows,
        "count_new": count["c"] if count else 0,
        "can_approve": bool(settings.get("can_approve", True)),
        "can_delete_income": bool(settings.get("can_delete_income", False)),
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
    own = _own_notification_error(notif_id, user_id)
    if own:
        return own
    shifted = _maybe_resolve_shift_notification(notif_id, True, "", resolve_shift_submission_fn, to_str_fn)
    if shifted:
        return shifted

    pending_activity_event_ids = []
    bonus_decided = []
    payroll_reconcile_operator_ids = set()
    payroll_reconcile_model_ids = set()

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

            if payload.get("kind") == "split_income_review":
                result, status = approve_split_notification(
                    notif_id,
                    payload,
                    user_id,
                    maybe_send_goal_milestone_fn=maybe_send_goal_milestone_fn,
                    record_activity_fn=_record_activity_event,
                    to_str_fn=to_str_fn,
                    conn=conn,
                )
                if not result.get("ok"):
                    return result, status
                notifications_repo.patch_admin_notification_payload(
                    notif_id, _resolved_by_patch(user_id, decided_at), conn=conn
                )
                for event_id in pending_activity_event_ids:
                    dispatch_event(event_id)
                return {"ok": True}, 200

            entry = notifications_repo.lock_income_entry(eid, conn=conn)
            if not entry:
                return {"ok": False, "error": "entry_not_found"}, 404
            if not payload.get("cancel") and entry.get("entry_type") == "kpi":
                # Spec item 9: bonus events - a teamlead of the chatter's team (King: its teamlead = Head) or an owner.
                from app.services.bonus_service import approver_error

                bonus_err = approver_error(entry, user_id, conn=conn)
                if bonus_err:
                    return {"ok": False, "error": bonus_err}, 403

            if payload.get("cancel"):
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
                    **resolved_by_patch(user_id, decided_at),
                }
                result, status = hard_delete_income_entry_in_conn(
                    eid,
                    user_id,
                    conn,
                    keep_notification_id=notif_id,
                    cancel_history_payload=cancel_history_payload,
                    cancel_history_title=f"Отмена · {payload.get('model') or '-'} · ${float(payload.get('amount') or 0):.2f}",
                    cancel_history_body="Платеж удален после подтверждения отмены.",
                    cleanup_screen_token_fn=cleanup_screen_token_fn,
                    insert_operator_notification_fn=insert_operator_notification_fn,
                    record_activity_fn=_record_activity_event,
                    notify_operator=True,
                    operator_notify_title="Отмена платежа подтверждена",
                    operator_notify_body="Администратор подтвердил удаление платежа.",
                    operator_notify_payload={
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
                    activity_event_type="income_cancel_approved",
                    activity_dedupe_key=f"notif:{notif_id}:cancel_approved",
                    activity_extra_payload={
                        "notification_id": notif_id,
                        "model": payload.get("model"),
                        "type": payload.get("type"),
                        "subtype": payload.get("subtype"),
                    },
                )
                if not result.get("ok"):
                    return result, status
                bonus_decided.append((entry, "cancelled"))
                _collect_payroll_reconcile_targets(
                    result,
                    payroll_reconcile_operator_ids,
                    payroll_reconcile_model_ids,
                )
            else:
                notifications_repo.approve_income_entry(eid, conn=conn)
                entry = notifications_repo.get_income_entry(eid, conn=conn) or entry
                bonus_decided.append((entry, "approved"))
                maybe_send_goal_milestone_fn(entry, conn=conn)
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                notifications_repo.insert_income_event(eid, user_id, "approved", None, conn=conn)
                notifications_repo.patch_admin_notification_payload(
                    notif_id, _resolved_by_patch(user_id, decided_at), conn=conn
                )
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
                big_sale_event = big_sale_event_type_for_amount(amount)
                if big_sale_event:
                    _record_activity_event(
                        big_sale_event,
                        team_id=team_id,
                        operator_id=operator_id,
                        income_entry_id=eid,
                        amount=amount,
                        payload={"notification_id": notif_id},
                        dedupe_key=f"notif:{notif_id}:big_sale",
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
                entry_op_id = to_str_fn(entry.get("operator_id")) or operator_id
                if entry_op_id:
                    payroll_reconcile_operator_ids.add(entry_op_id)
                entry_model_id = to_str_fn(entry.get("model_id"))
                if entry_model_id:
                    payroll_reconcile_model_ids.add(entry_model_id)
        else:
            notifications_repo.patch_admin_notification_payload(
                notif_id, _resolved_by_patch(user_id, decided_at), conn=conn
            )
            notifications_repo.mark_admin_notification_status(notif_id, "approved", conn=conn)
    _bonus_after_decisions(bonus_decided, user_id)
    reconcile_payroll_after_income_change(
        operator_ids=payroll_reconcile_operator_ids,
        model_ids=payroll_reconcile_model_ids,
    )
    for event_id in pending_activity_event_ids:
        dispatch_event(event_id)
    return {"ok": True}, 200


# Spec item 25: rejecting an income entry (income, KPI, late income, split) needs a reason.
REJECT_REASONS = {
    "no_screen": "Нет скрина",
    "amount_mismatch": "Сумма не сходится",
    "duplicate": "Дубль",
    "wrong_model": "Не та модель",
    "other": "Прочее",
}


def parse_reject_reason(data: dict):
    """Returns (reason, None) or (None, error). reason = {code, label, comment, text}."""
    data = data or {}
    code = str(data.get("reason") or "").strip()
    comment = " ".join(str(data.get("comment") or "").split())[:500]
    if code not in REJECT_REASONS:
        return None, "reason_required"
    if code == "other" and not comment:
        return None, "comment_required"
    label = REJECT_REASONS[code]
    if code == "other":
        text = comment
    else:
        text = f"{label}: {comment}" if comment else label
    return {"code": code, "label": label, "comment": comment, "text": text}, None


def _rejected_body(payload: dict, reason_text: str) -> str:
    type_labels = {"standard": "OnlyFans", "alt": "Crypto", "kpi": "KPI"}
    raw_type = str(payload.get("type") or "").strip()
    subtype = str(payload.get("subtype") or "").strip()
    type_label = type_labels.get(raw_type.lower(), raw_type)
    if raw_type.lower() == "standard" and subtype:
        type_label, subtype = subtype, ""  # spec item 2: platform name (Fansly, ...) instead of OnlyFans
    parts = [
        str(payload.get("model") or "").strip(),
        type_label,
        subtype,
    ]
    what = " · ".join(p for p in parts if p)
    try:
        amount = float(payload.get("amount") or 0)
    except (TypeError, ValueError):
        amount = 0.0
    if amount > 0:
        money = f"${amount:,.2f}".replace(",", " ")
        what = f"{what} · {money}" if what else money
    head_line = f"Администратор отклонил платеж: {what}" if what else "Администратор отклонил платеж."
    return f"{head_line}\nПричина: {reason_text}"


def reject_notification_payload(
    notif_id: str,
    data: dict,
    user_id: str,
    tg_id,
    resolve_shift_submission_fn,
    insert_operator_notification_fn,
    cleanup_screen_token_fn,
    to_str_fn,
):
    comment = (data.get("comment", "") or "").strip()
    own = _own_notification_error(notif_id, user_id)
    if own:
        return own
    shifted = _maybe_resolve_shift_notification(notif_id, False, comment, resolve_shift_submission_fn, to_str_fn)
    if shifted:
        return shifted

    pending_activity_event_ids = []
    bonus_decided = []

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
            reason = None
            if not payload.get("cancel"):
                reason, reason_error = parse_reject_reason(data)
                if reason_error:
                    return {"ok": False, "error": reason_error}, 400
                comment = reason["text"]

            if payload.get("kind") == "split_income_review":
                result, status = reject_split_notification(
                    notif_id,
                    payload,
                    user_id,
                    comment,
                    cleanup_screen_token_fn=cleanup_screen_token_fn,
                    to_str_fn=to_str_fn,
                    conn=conn,
                )
                if not result.get("ok"):
                    return result, status
                notifications_repo.patch_admin_notification_payload(
                    notif_id, {**_resolved_by_patch(user_id, decided_at), "reject_reason": reason}, conn=conn
                )
                if operator_id:
                    insert_operator_notification_fn(
                        operator_id,
                        "Разделение платежа отклонено",
                        _rejected_body(payload, reason["text"]),
                        {
                            "entry_id": eid,
                            "kind": "payment_rejected",
                            "amount": payload.get("amount"),
                            "model": payload.get("model"),
                            "type": payload.get("type"),
                            "subtype": payload.get("subtype"),
                            "comment": comment,
                            "reason": reason["code"],
                            "reason_label": reason["label"],
                            "requested_at": requested_at,
                            "decision_at": decided_at,
                            "operator_tg_id": tg_id,
                        },
                        conn=conn,
                    )
                for event_id in pending_activity_event_ids:
                    dispatch_event(event_id)
                return {"ok": True}, 200

            entry = notifications_repo.lock_income_entry(eid, conn=conn)
            if not entry:
                return {"ok": False, "error": "entry_not_found"}, 404
            if not payload.get("cancel") and entry.get("entry_type") == "kpi":
                # Spec item 9: bonus events - a teamlead of the chatter's team (King: its teamlead = Head) or an owner.
                from app.services.bonus_service import approver_error

                bonus_err = approver_error(entry, user_id, conn=conn)
                if bonus_err:
                    return {"ok": False, "error": bonus_err}, 403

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
                bonus_decided.append((entry, "rejected"))
                notifications_repo.set_income_rejection(
                    eid,
                    {**reason, "by_user_id": to_str_fn(user_id), "at": decided_at},
                    conn=conn,
                )
                amount, kpi_count = _entry_activity_fields(entry)
                team_id = _operator_team_id(operator_id, conn)
                notifications_repo.insert_income_event(eid, user_id, "rejected", comment, conn=conn)
                notifications_repo.patch_admin_notification_payload(
                    notif_id, {**_resolved_by_patch(user_id, decided_at), "reject_reason": reason}, conn=conn
                )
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
                        "reason": reason["code"],
                        "reason_label": reason["label"],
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
                    _rejected_body(payload, reason["text"]),
                    {
                        "entry_id": eid,
                        "kind": "payment_rejected",
                        "reason": reason["code"],
                        "reason_label": reason["label"],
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
            notifications_repo.patch_admin_notification_payload(
                notif_id, _resolved_by_patch(user_id, decided_at), conn=conn
            )
            notifications_repo.mark_admin_notification_status(notif_id, "rejected", conn=conn)
    _bonus_after_decisions(bonus_decided, user_id)
    for event_id in pending_activity_event_ids:
        dispatch_event(event_id)
    return {"ok": True}, 200


def _bonus_after_decisions(decided, user_id):
    """Spec item 9: fixation status, shift KPI recheck and tiger messages after the decision is committed."""
    if not decided:
        return
    from app.services.bonus_service import on_entry_cancelled, on_entry_decided

    for entry, decision in decided:
        if decision == "cancelled":
            # The entry is deleted: fixation goes back, a lower shift total may lower the shift KPI.
            if entry.get("entry_type") == "kpi":
                on_entry_cancelled(entry)
            else:
                on_entry_decided(entry, "rejected", user_id)
        else:
            on_entry_decided(entry, decision, user_id)

