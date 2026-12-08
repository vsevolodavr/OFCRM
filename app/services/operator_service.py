"""Operator service payloads."""

from datetime import datetime, timezone

from app.services.payroll_service import seed_operator_payroll_defaults
from app.services.runtime_support_service import notify_operator_invited
from app.repositories import teams_repo
from app.repositories.operators_repo import (
    activate_operator_app_user,
    create_operator_app_user,
    deactivate_operator_by_id,
    disable_operator_app_user,
    find_active_operator_by_user_id,
    get_active_operator_with_user,
    get_active_operators_with_user,
    get_app_user_by_telegram_id,
    get_operator_by_user_id,
    insert_operator,
    list_deactivated_operators_summary,
    update_operator_dynamic,
    upsert_operator_by_user_id,
)


def get_operators_payload():
    ops = get_active_operators_with_user()
    return {"ok": True, "operators": ops}, 200


def get_scoped_operators_payload(scope):
    if bool(getattr(scope, "is_admin", False)):
        return get_operators_payload()
    operator_id = str(getattr(scope, "operator_id", None) or "").strip()
    if not operator_id:
        return {"ok": True, "operators": []}, 200
    row = get_active_operator_with_user(operator_id)
    return {"ok": True, "operators": [row] if row else []}, 200


def get_deactivated_operators_payload(payroll_snapshot_fn=None):
    items = []
    for row in list_deactivated_operators_summary():
        joined = row.get("joined_at")
        deactivated = row.get("deactivated_at")
        days_worked = 0
        if joined and deactivated:
            try:
                days_worked = max(0, (deactivated.date() - joined).days + 1)
            except Exception:
                days_worked = 0
        item = {**row, "days_worked": days_worked}
        if payroll_snapshot_fn:
            try:
                snapshot = payroll_snapshot_fn(str(row.get("id") or "")) or {}
                item["paid_total"] = float(snapshot.get("paid_total", item.get("paid_total") or 0) or 0)
                item["pending_total"] = float(snapshot.get("pending_total", item.get("pending_total") or 0) or 0)
                item["pending_count"] = int(snapshot.get("pending_count", item.get("pending_count") or 0) or 0)
            except Exception:
                pass
        items.append(item)
    return {"ok": True, "operators": items}, 200


def create_operator_payload(
    data: dict,
    to_str_fn,
    fetch_telegram_user_profile_fn,
    clean_name_fn,
    clean_username_fn,
    actor_user_id: str | None = None,
):
    tg_id = data.get("telegram_id")
    display_name = (data.get("display_name") or "").strip()
    color = (data.get("avatar_color") or "").strip() or "#6366f1"
    note = data.get("note") or ""
    link = data.get("other_contact") or ""
    joined_at = data.get("joined_at") or datetime.now(timezone.utc).date().isoformat()

    user_id = None
    tg_username = ""
    tg_id_int = None
    if tg_id:
        tg_id_int = int(tg_id)
        user = get_app_user_by_telegram_id(tg_id_int)
        if not user:
            tg_profile = fetch_telegram_user_profile_fn(tg_id_int) or {}
            auto_name = clean_name_fn(tg_profile.get("display_name"))
            auto_username = (tg_profile.get("username") or "").strip().lstrip("@")
            auto_photo = (tg_profile.get("photo_url") or "").strip()
            user = create_operator_app_user(
                tg_id=tg_id_int,
                display_name=auto_name or f"id:{tg_id_int}",
                username=auto_username or None,
                photo_url=auto_photo or None,
            )
        elif (user.get("role") or "") == "admin":
            return {
                "ok": False,
                "error": "operator_conflict_admin_exists",
                "message": "Этот Telegram ID уже назначен администратором. Сначала удалите его из админов.",
            }, 409

        if user:
            user_id = to_str_fn(user["id"])
            tg_username = clean_username_fn(user.get("username"))
            if not display_name:
                display_name = clean_name_fn(user.get("display_name"))
            if (user.get("status") or "active") != "active" or (user.get("role") or "") != "operator":
                activate_operator_app_user(user_id)

    if not display_name and tg_id:
        display_name = f"id:{int(tg_id)}"
    tg_username_store = tg_username or (
        f"id:{tg_id_int}" if tg_id_int else f"id:{datetime.now(timezone.utc).timestamp()}"
    )

    if user_id:
        existing = get_operator_by_user_id(user_id)
        if existing:
            save_name = clean_name_fn(display_name) or clean_name_fn(existing.get("display_name")) or f"id:{int(tg_id)}"
            op = upsert_operator_by_user_id(
                display_name=save_name,
                telegram_username=tg_username_store,
                avatar_color=color,
                other_contact=link,
                note=note,
                user_id=user_id,
            )
            seed_operator_payroll_defaults(str(op.get("id") or ""), actor_user_id)
            if tg_id_int and not existing.get("is_active"):
                notify_operator_invited(tg_id_int, save_name)
            return {"ok": True, "operator": op}, 200

    op = insert_operator(
        user_id=user_id,
        telegram_username=tg_username_store,
        display_name=display_name or None,
        joined_at=joined_at,
        avatar_color=color,
        other_contact=link,
        note=note,
    )
    seed_operator_payroll_defaults(str(op.get("id") or ""), actor_user_id)
    if tg_id_int:
        notify_operator_invited(tg_id_int, display_name)
    return {"ok": True, "operator": op}, 200


def update_operator_payload(op_id: str, data: dict):
    fields, vals = [], []
    for col in (
        "display_name",
        "goal_amount_month",
        "avatar_color",
        "other_contact",
        "note",
        "is_active",
    ):
        if col in data:
            fields.append(f"{col} = %s")
            vals.append(((data.get(col) or "").strip() or "#6366f1") if col == "avatar_color" else data[col])
    if not fields:
        return {"ok": False, "error": "nothing to update"}, 400
    op = update_operator_dynamic(op_id=op_id, fields_sql=",".join(fields), vals=vals)
    return {"ok": True, "operator": op}, 200


def deactivate_operator_payload(op_id: str, to_str_fn):
    op = deactivate_operator_by_id(op_id)
    if not op:
        return {"ok": False, "error": "not_found"}, 404
    teams_repo.release_operator_memberships(op_id)
    if op.get("user_id"):
        uid = to_str_fn(op["user_id"])
        has_active = find_active_operator_by_user_id(uid)
        if not has_active:
            disable_operator_app_user(uid)
    return {"ok": True, "operator": op}, 200
