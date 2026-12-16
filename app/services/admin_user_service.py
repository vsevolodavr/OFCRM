from __future__ import annotations

from app.db.pg import pg_exec, pg_fetch, pg_one
from app.services.admin_permissions import get_admin_permissions, upsert_admin_permissions
from app.services.access import OWNER_TELEGRAM_IDS


def _user_is_owner(user: dict) -> bool:
    return int(user.get("telegram_id") or 0) in OWNER_TELEGRAM_IDS


def _forbidden_owner_admin_response():
    return {
        "ok": False,
        "error": "forbidden_owner_admin",
        "message": "Тимлиды не могут изменять owner.",
    }, 403


def list_admin_users_payload():
    users = pg_fetch(
        """SELECT u.id, u.telegram_id, u.role, u.display_name, u.username, u.photo_url,
                  u.avatar_color, u.other_contact, u.note, u.status, u.created_at,
                  COALESCE(s.notifications_enabled, true) AS admin_notifications_enabled,
                  COALESCE(s.can_approve, true) AS admin_can_approve,
                  COALESCE(s.can_manage_admins, true) AS admin_can_manage_admins,
                  COALESCE(s.can_manage_payroll, true) AS admin_can_manage_payroll,
                  COALESCE(s.can_view_other_teams, true) AS admin_can_view_other_teams,
                  COALESCE(s.can_view_analytics, true) AS admin_can_view_analytics,
                  COALESCE(s.can_delete_income, false) AS admin_can_delete_income
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           ORDER BY u.created_at"""
    )
    from app.services.lead_operator_service import lead_operator_map

    lead_ops = lead_operator_map()
    for user in users:
        user["is_owner"] = _user_is_owner(user)
        # Item 27: teamlead who is also an operator (added field).
        user["lead_operator_id"] = lead_ops.get(str(user["id"])) if user.get("role") == "admin" else None
    return {"ok": True, "users": users}, 200


def create_admin_user_payload(
    data: dict,
    *,
    current_user_id: str,
    to_str_fn,
    clean_name_fn,
    clean_username_fn,
    fetch_telegram_user_profile_fn,
):
    tg_id = data.get("telegram_id")
    role = data.get("role", "operator")
    name = clean_name_fn(data.get("display_name"))
    if tg_id is None:
        return {"ok": False, "error": "telegram_id required"}, 400
    try:
        tg_id_int = int(tg_id)
    except Exception:
        return {"ok": False, "error": "telegram_id required"}, 400

    tg_profile = fetch_telegram_user_profile_fn(tg_id_int) or {}
    tg_name = clean_name_fn(tg_profile.get("display_name"))
    tg_username = clean_username_fn(tg_profile.get("username"))
    tg_photo_url = (tg_profile.get("photo_url") or "").strip()

    if role not in ("admin", "operator"):
        return {"ok": False, "error": "invalid role"}, 400

    existing = pg_one("SELECT * FROM app_users WHERE telegram_id = %s", (tg_id_int,))
    promoted_operator_id = None
    if existing and existing.get("role") != role:
        if role == "admin":
            # Item 27 (owner 2026-12-11): an operator is promoted to teamlead and stays an operator
            # ("Сделать оператором" is on): same operator row, team membership, income, payroll and history.
            op_exists = pg_one(
                "SELECT id FROM operators WHERE user_id=%s AND is_active=true",
                (to_str_fn(existing["id"]),),
            )
            if op_exists:
                promoted_operator_id = to_str_fn(op_exists["id"])
        if role == "operator" and existing.get("role") == "admin":
            return {
                "ok": False,
                "error": "operator_conflict_admin_exists",
                "message": "Этот Telegram ID уже назначен администратором. Сначала удалите его из админов.",
            }, 409

    if promoted_operator_id:
        # Keep the name the agency already uses for this person.
        resolved_name = name or clean_name_fn(existing.get("display_name")) or tg_name or f"id:{tg_id_int}"
    else:
        resolved_name = name or tg_name or clean_name_fn(existing.get("display_name") if existing else "") or f"id:{tg_id_int}"
    resolved_username = tg_username or clean_username_fn(existing.get("username") if existing else "") or None

    if existing:
        user = pg_exec(
            """UPDATE app_users
               SET role=%s,
                   status='active',
                   display_name=%s,
                   username=%s,
                   photo_url=COALESCE(NULLIF(%s,''), photo_url),
                   updated_at=now()
               WHERE telegram_id=%s
               RETURNING *""",
            (role, resolved_name, resolved_username, tg_photo_url, tg_id_int),
        )
    else:
        user = pg_exec(
            """INSERT INTO app_users (telegram_id, role, display_name, username, photo_url, status)
               VALUES (%s, %s, %s, %s, %s, 'active')
               RETURNING *""",
            (tg_id_int, role, resolved_name, resolved_username, tg_photo_url or None),
        )
    if role == "admin":
        upsert_admin_permissions(to_str_fn(user["id"]), {}, to_str_fn(current_user_id))
        from app.services.role_service import apply_user_role_permissions

        apply_user_role_permissions(to_str_fn(user["id"]), to_str_fn(current_user_id))
    out = {"ok": True, "user": user}
    if promoted_operator_id:
        out["promoted_operator_id"] = promoted_operator_id
    return out, 200


def delete_admin_user_payload(user_id: str, *, current_user_id: str, to_str_fn, actor_is_owner: bool = False):
    user = pg_one("SELECT * FROM app_users WHERE id = %s", (user_id,))
    if not user:
        return {"ok": False, "error": "not_found"}, 404
    if user.get("role") != "admin":
        return {"ok": False, "error": "not_admin_user"}, 400
    if _user_is_owner(user) and not actor_is_owner:
        return _forbidden_owner_admin_response()
    if to_str_fn(user.get("id")) == to_str_fn(current_user_id):
        return {
            "ok": False,
            "error": "cannot_delete_self",
            "message": "Нельзя удалить самого себя из админов.",
        }, 400
    operator = pg_one("SELECT id FROM operators WHERE user_id=%s AND is_active=true", (user_id,))
    if operator:
        pg_exec("UPDATE app_users SET role='operator', status='active', updated_at=now() WHERE id=%s", (user_id,))
    else:
        pg_exec("UPDATE app_users SET role='operator', status='disabled', updated_at=now() WHERE id=%s", (user_id,))
    _end_teamlead_links(user, to_str_fn(current_user_id))
    return {"ok": True}, 200


def _end_teamlead_links(user: dict, actor_user_id: str | None):
    """A removed teamlead leaves the teams he led and his role card ends (role pay stops from now on)."""
    from app.repositories import roles_repo, teams_repo
    from app.services.settings_log_service import record

    uid = str(user["id"])
    name = user.get("display_name") or ""
    for team_id in teams_repo.remove_lead_from_all_teams(uid):
        t = pg_one("SELECT name FROM miniapp_teams WHERE id::text=%s", (team_id,)) or {}
        record("team_lead", t.get("name") or "", name, "", actor_user_id)
    for p in roles_repo.deactivate_people_of_user(uid):
        record("role_person", p.get("name") or name, "есть", "", actor_user_id)


def update_admin_user_payload(
    user_id: str,
    data: dict,
    *,
    current_user_id: str,
    to_str_fn,
    clean_name_fn,
    actor_is_owner: bool = False,
):
    user = pg_one("SELECT * FROM app_users WHERE id = %s", (user_id,))
    if not user:
        return {"ok": False, "error": "not_found"}, 404
    if user.get("role") != "admin":
        return {"ok": False, "error": "not_admin_user"}, 400
    if _user_is_owner(user) and not actor_is_owner:
        return _forbidden_owner_admin_response()

    fields = []
    vals = []
    if "display_name" in data:
        fields.append("display_name=%s")
        vals.append(clean_name_fn(data.get("display_name")) or user.get("display_name") or "Администратор")
    if "avatar_color" in data:
        fields.append("avatar_color=%s")
        vals.append((data.get("avatar_color") or "").strip() or user.get("avatar_color") or "#2563eb")
    if "other_contact" in data:
        fields.append("other_contact=%s")
        vals.append((data.get("other_contact") or "").strip() or None)
    if "note" in data:
        fields.append("note=%s")
        vals.append((data.get("note") or "").strip() or None)
    permission_keys = (
        "admin_notifications_enabled",
        "admin_can_approve",
        "admin_can_manage_admins",
        "admin_can_manage_payroll",
        "admin_can_view_other_teams",
        "admin_can_view_analytics",
        "admin_can_delete_income",
    )
    if any(key in data for key in permission_keys):
        cur = get_admin_permissions(to_str_fn(user_id))
        upsert_admin_permissions(
            user_id,
            {
                "notifications_enabled": bool(data.get("admin_notifications_enabled", cur.get("notifications_enabled", True))),
                "can_approve": bool(data.get("admin_can_approve", cur.get("can_approve", True))),
                "can_manage_admins": bool(data.get("admin_can_manage_admins", cur.get("can_manage_admins", True))),
                "can_manage_payroll": bool(data.get("admin_can_manage_payroll", cur.get("can_manage_payroll", True))),
                "can_view_other_teams": bool(data.get("admin_can_view_other_teams", cur.get("can_view_other_teams", True))),
                "can_view_analytics": bool(data.get("admin_can_view_analytics", cur.get("can_view_analytics", True))),
                "can_delete_income": bool(data.get("admin_can_delete_income", cur.get("can_delete_income", False))),
            },
            to_str_fn(current_user_id),
        )
    if fields:
        vals.append(user_id)
        pg_exec(
            f"UPDATE app_users SET {','.join(fields)}, updated_at=now() WHERE id=%s RETURNING *",
            vals,
        )
    updated = pg_one(
        """SELECT u.*, COALESCE(s.notifications_enabled, true) AS admin_notifications_enabled,
                  COALESCE(s.can_approve, true) AS admin_can_approve,
                  COALESCE(s.can_manage_admins, true) AS admin_can_manage_admins,
                  COALESCE(s.can_manage_payroll, true) AS admin_can_manage_payroll,
                  COALESCE(s.can_view_other_teams, true) AS admin_can_view_other_teams,
                  COALESCE(s.can_view_analytics, true) AS admin_can_view_analytics,
                  COALESCE(s.can_delete_income, false) AS admin_can_delete_income
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id=u.id
           WHERE u.id=%s""",
        (user_id,),
    )
    return {"ok": True, "user": updated}, 200
