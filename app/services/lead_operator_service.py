"""Item 27, part 2 (owner's design): a teamlead (admin account) can also be an operator ("Сделать оператором").

The admin keeps his account and his teamlead screens. With the box ticked he gets an active `operators` row
linked to the same app user (the link already used by resolve_scope / require_auth), is put into the team he
leads, and can switch the app into operator mode to enter income and see his operator profile. Unticking
deactivates that operator row (history and payroll stay); the admin account is never disabled here.
"""

from datetime import datetime, timezone

from app.db.pg import pg_fetch, pg_one
from app.repositories import teams_repo
from app.repositories.operators_repo import (
    deactivate_operator_by_id,
    get_operator_by_user_id,
    insert_operator,
    upsert_operator_by_user_id,
)


def lead_operator_map() -> dict:
    """{admin user_id: active operator_id} for admins that are also operators."""
    rows = pg_fetch(
        """SELECT u.id::text AS user_id, o.id::text AS operator_id
           FROM app_users u JOIN operators o ON o.user_id = u.id AND o.is_active = true
           WHERE u.role = 'admin'"""
    )
    return {r["user_id"]: r["operator_id"] for r in rows}


def _team_of(operator_id: str):
    return pg_one(
        """SELECT t.id::text AS id, t.name FROM miniapp_team_members m
           JOIN miniapp_teams t ON t.id = m.team_id AND t.is_active = true
           WHERE m.operator_id = %s AND m.is_active = true
           ORDER BY m.is_primary DESC LIMIT 1""",
        (operator_id,),
    )


def set_lead_operator_payload(user_id: str, data: dict, actor_user_id: str):
    from app.services.payroll_service import seed_operator_payroll_defaults
    from app.services.team_service import _replace_team_members_with_roster_events

    user = pg_one("SELECT * FROM app_users WHERE id::text=%s", (str(user_id),))
    if not user:
        return {"ok": False, "error": "not_found"}, 404
    if (user.get("role") or "") != "admin":
        return {"ok": False, "error": "not_admin"}, 400
    enabled = bool((data or {}).get("enabled"))
    existing = get_operator_by_user_id(str(user["id"]))

    if not enabled:
        if existing and existing.get("is_active"):
            deactivate_operator_by_id(str(existing["id"]))
            teams_repo.release_operator_memberships(str(existing["id"]))
        return {"ok": True, "operator_id": None, "team": None}, 200

    name = (user.get("display_name") or "").strip() or f"id:{user.get('telegram_id')}"
    username = (user.get("username") or "").strip().lstrip("@")
    if existing:
        op = upsert_operator_by_user_id(
            display_name=existing.get("display_name") or name,
            telegram_username=existing.get("telegram_username") or username or f"id:{user.get('telegram_id')}",
            avatar_color=existing.get("avatar_color") or user.get("avatar_color") or "#6366f1",
            other_contact=existing.get("other_contact") or "",
            note=existing.get("note") or "",
            user_id=str(user["id"]),
        )
    else:
        op = insert_operator(
            user_id=str(user["id"]),
            telegram_username=username or f"id:{user.get('telegram_id')}",
            display_name=name,
            joined_at=datetime.now(timezone.utc).date().isoformat(),
            avatar_color=user.get("avatar_color") or "#6366f1",
            other_contact="",
            note="",
        )
    op_id = str(op["id"])
    seed_operator_payroll_defaults(op_id, actor_user_id)

    team = _team_of(op_id)
    if not team:
        wanted = str((data or {}).get("team_id") or "").strip()
        led = teams_repo.list_team_ids_for_teamlead_user(str(user["id"]))
        team_id = wanted or (led[0] if led else "")
        if team_id:
            row = pg_one("SELECT id::text AS id, name FROM miniapp_teams WHERE id::text=%s AND is_active=true", (team_id,))
            if row:
                members = teams_repo.list_active_member_operator_ids(row["id"])
                if op_id not in members:
                    _replace_team_members_with_roster_events(
                        row["id"], row["name"], list(members) + [op_id], actor_user_id, emit_roster=True)
                team = row
    return {"ok": True, "operator_id": op_id, "team": team}, 200
