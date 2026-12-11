"""Split-check income creation and approval."""

from __future__ import annotations

import json
from uuid import uuid4

from app.db.pg import pg_conn
from app.repositories import activity_repo
from app.repositories import income_repo
from app.repositories import notifications_repo
from app.repositories import teams_repo
from app.services.access import primary_team_id


def _payload_dict(raw) -> dict:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _same_primary_team(operator_id: str, partner_id: str) -> bool:
    team_a = primary_team_id(operator_id)
    team_b = primary_team_id(partner_id)
    return bool(team_a and team_b and str(team_a) == str(team_b))


def list_agency_split_candidates(operator_id: str) -> list[dict]:
    """Spec item 11: every active operator of the agency, grouped by team, own team first."""
    from app.db.pg import pg_fetch

    own_team = str(primary_team_id(operator_id) or "")
    rows = pg_fetch(
        """SELECT o.id::text AS operator_id,
                  COALESCE(o.display_name, u.display_name, o.telegram_username, 'Оператор') AS name,
                  u.telegram_id,
                  t.id::text AS team_id, COALESCE(t.name, '') AS team_name
           FROM operators o
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN LATERAL (
               SELECT tm.team_id FROM miniapp_team_members tm
               WHERE tm.operator_id = o.id AND tm.is_active AND tm.left_at IS NULL
               ORDER BY tm.is_primary DESC, tm.created_at LIMIT 1
           ) m ON true
           LEFT JOIN miniapp_teams t ON t.id = m.team_id
           WHERE o.is_active = true AND o.id::text <> %s""",
        (str(operator_id),),
    ) or []
    out = []
    for r in rows:
        team_id = r.get("team_id") or ""
        out.append({
            "operator_id": r["operator_id"],
            "name": r.get("name") or "Оператор",
            "telegram_id": r.get("telegram_id"),
            "team_id": team_id,
            "team_name": r.get("team_name") or "Без команды",
            "own_team": bool(own_team and team_id == own_team),
        })
    out.sort(key=lambda x: (not x["own_team"], not x["team_id"], x["team_name"].lower(), x["name"].lower()))
    return out


def list_split_candidates(operator_id: str) -> list[dict]:
    team_id = primary_team_id(operator_id)
    if not team_id:
        return []
    rows = teams_repo.list_team_members([team_id])
    out = []
    for row in rows or []:
        oid = str(row.get("operator_id") or "")
        if not oid or oid == str(operator_id):
            continue
        out.append(
            {
                "operator_id": oid,
                "name": row.get("display_name") or "Оператор",
                "telegram_id": row.get("telegram_id"),
                "username": (row.get("telegram_username") or "").lstrip("@"),
            }
        )
    return out


def create_split_income_entries(
    *,
    primary_operator_id: str,
    partner_operator_id: str,
    model_id: str,
    model_name: str,
    entry_type: str,
    entry_subtype: str,
    total_amount: float,
    meta_base: dict,
    screen_token: str | None,
    actor_user_id: str,
    insert_admin_notification_fn,
    notify_admins_bot_fn,
    operator_telegram_info_fn,
) -> tuple[dict, int]:
    if entry_type not in ("standard", "alt"):
        return {"ok": False, "error": "split_only_standard_alt"}, 400
    if total_amount <= 0:
        return {"ok": False, "error": "amount_must_be_positive"}, 400
    if str(primary_operator_id) == str(partner_operator_id):
        return {"ok": False, "error": "split_same_operator"}, 400
    from app.services.payout_extras_service import split_any_team_enabled

    if split_any_team_enabled():
        # Spec item 11: any operator of the agency; each one's half counts for their own team.
        if not any(c["operator_id"] == str(partner_operator_id) for c in list_agency_split_candidates(primary_operator_id)):
            return {"ok": False, "error": "split_partner_not_found"}, 404
    elif not _same_primary_team(primary_operator_id, partner_operator_id):
        return {"ok": False, "error": "split_partner_not_in_team"}, 403

    half = round(float(total_amount) / 2.0, 2)
    group_id = str(uuid4())
    op_data = operator_telegram_info_fn(primary_operator_id) or {}
    partner_data = operator_telegram_info_fn(partner_operator_id) or {}
    op_name = op_data.get("display_name") or "Operator"
    partner_name = partner_data.get("display_name") or "Operator"

    entries = []
    with pg_conn() as conn:
        for role, operator_id, partner_id in (
            ("primary", primary_operator_id, partner_operator_id),
            ("partner", partner_operator_id, primary_operator_id),
        ):
            meta = dict(meta_base or {})
            meta["split"] = {
                "group_id": group_id,
                "role": role,
                "with_operator_id": str(partner_id),
                "with_operator_name": partner_name if role == "primary" else op_name,
                "share": 0.5,
                "total_amount": float(total_amount),
            }
            if screen_token and role == "primary":
                proof = dict((meta.get("proof") or {}))
                proof["screen_token"] = screen_token
                meta["proof"] = proof

            entry = income_repo.insert_income_entry(
                operator_id,
                str(model_id),
                entry_type,
                entry_subtype,
                half,
                json.dumps(meta),
                "pending_admin",
                meta_base.get("occurred_at_override"),
                conn=conn,
            )
            income_repo.insert_income_event(str(entry["id"]), actor_user_id, "created", None, conn=conn)
            entries.append(entry)

        primary_id = str(entries[0]["id"])
        partner_id_entry = str(entries[1]["id"])
        payload = {
            "kind": "split_income_review",
            "entry_id": primary_id,
            "operator_id": str(primary_operator_id),
            "entry_ids": [primary_id, partner_id_entry],
            "amount": float(total_amount),
            "half_amount": half,
            "model": model_name,
            "type": entry_type,
            "subtype": entry_subtype,
            "operator_tg_id": op_data.get("telegram_id"),
            "operator_username": op_data.get("username"),
            "split_with_operator_id": str(partner_operator_id),
            "split_with_name": partner_name,
            "target": "admin",
            "require_action": True,
        }
        if screen_token:
            payload["screen_token"] = screen_token
        if meta_base.get("note"):
            payload["note"] = meta_base.get("note")
        if meta_base.get("requisite"):
            payload["requisite"] = meta_base.get("requisite")
        if meta_base.get("late_income"):
            payload["late_income"] = True
            payload["late_income_occurred_at"] = meta_base.get("late_income_occurred_at") or ""

        prefix = "Долет · " if meta_base.get("late_income") else ""
        title = f"{prefix}Разделённый чек · {op_name} + {partner_name} → {model_name} · ${total_amount:.2f}"
        income_repo.insert_admin_income_notification(
            primary_id,
            primary_operator_id,
            title,
            f"Split ${half:.2f} + ${half:.2f}",
            json.dumps(payload),
            conn=conn,
        )
        notify_admins_bot_fn(title, f"Split check from {op_name}", payload)

    return {"ok": True, "entries": entries, "split_group_id": group_id}, 200


def resolve_split_entry_ids(payload: dict, conn) -> list[str]:
    """All income rows in a split group (fallback when payload entry_ids is incomplete)."""
    payload = _payload_dict(payload)
    ids = [str(x).strip() for x in (payload.get("entry_ids") or []) if str(x).strip()]
    if not ids and payload.get("entry_id"):
        ids = [str(payload["entry_id"]).strip()]
    if len(ids) >= 2:
        return ids
    if not ids:
        return []
    entry = notifications_repo.get_income_entry(ids[0], conn=conn)
    if not entry:
        return ids
    meta = _payload_dict(entry.get("meta_json"))
    group_id = str((meta.get("split") or {}).get("group_id") or "").strip()
    if not group_id:
        return ids
    rows = notifications_repo.list_income_entries_by_split_group(group_id, conn=conn) or []
    resolved = [str(r.get("id") or "").strip() for r in rows if str(r.get("id") or "").strip()]
    return resolved or ids


def approve_split_notification(
    notif_id: str,
    payload: dict,
    user_id: str,
    *,
    maybe_send_goal_milestone_fn,
    record_activity_fn,
    to_str_fn,
    conn,
) -> tuple[dict, int]:
    payload = _payload_dict(payload)
    entry_ids = resolve_split_entry_ids(payload, conn)
    if not entry_ids:
        return {"ok": False, "error": "split_entries_missing"}, 400

    from app.services.payroll_service import reconcile_payroll_after_income_change

    approved_ids = []
    reconcile_operator_ids = set()
    reconcile_model_ids = set()
    for eid in entry_ids:
        entry = notifications_repo.lock_income_entry(eid, conn=conn)
        if not entry:
            return {"ok": False, "error": "entry_not_found"}, 404
        notifications_repo.approve_income_entry(eid, conn=conn)
        entry = notifications_repo.get_income_entry(eid, conn=conn) or entry
        maybe_send_goal_milestone_fn(entry, conn=conn)
        operator_id = to_str_fn(entry.get("operator_id"))
        if operator_id:
            reconcile_operator_ids.add(operator_id)
        model_id = to_str_fn(entry.get("model_id"))
        if model_id:
            reconcile_model_ids.add(model_id)
        team_id = activity_repo.get_operator_primary_team_id(operator_id, conn=conn)
        amount = float(entry.get("amount") or 0)
        kpi_count = 1 if (entry.get("entry_type") or "") == "kpi" else 0
        notifications_repo.insert_income_event(eid, user_id, "approved", None, conn=conn)
        record_activity_fn(
            "income_approved",
            team_id=team_id,
            operator_id=operator_id,
            income_entry_id=eid,
            amount=amount,
            kpi_count=kpi_count,
            payload={"notification_id": notif_id, "split": True},
            dedupe_key=f"notif:{notif_id}:split:{eid}",
            conn=conn,
        )

    notifications_repo.mark_admin_notification_status(notif_id, "approved", conn=conn)
    reconcile_payroll_after_income_change(
        operator_ids=reconcile_operator_ids,
        model_ids=reconcile_model_ids,
    )
    return {"ok": True}, 200


def reject_split_notification(
    notif_id: str,
    payload: dict,
    user_id: str,
    comment: str,
    *,
    cleanup_screen_token_fn,
    to_str_fn,
    conn,
) -> tuple[dict, int]:
    payload = _payload_dict(payload)
    entry_ids = resolve_split_entry_ids(payload, conn)
    screen_token = payload.get("screen_token")
    for eid in entry_ids:
        entry = notifications_repo.lock_income_entry(eid, conn=conn)
        if entry:
            notifications_repo.delete_income_entry_events(eid, conn=conn)
            notifications_repo.delete_income_entry(eid, conn=conn)
    notifications_repo.delete_other_income_notifications(entry_ids[0] if entry_ids else "", notif_id, conn=conn)
    notifications_repo.mark_admin_notification_status(notif_id, "rejected", conn=conn)
    if screen_token:
        cleanup_screen_token_fn(screen_token)
    return {"ok": True}, 200
