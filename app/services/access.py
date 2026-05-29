"""Mini App access scope helpers.

This module is the first step toward team-scoped access.  It is intentionally
read-only and additive: existing admin/operator checks still work, while new
team-aware endpoints can consume the resolved scope.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict
from typing import Any

from app.db.pg import pg_fetch, pg_one
from app.repositories import teams_repo
from app.services.admin_permissions import get_admin_permissions, has_admin_permission

OWNER_TELEGRAM_IDS = {8325953717, 8308807528, 5521486242}


@dataclass(frozen=True)
class AccessScope:
    user_id: str
    telegram_id: int
    role: str
    operator_id: str | None
    is_owner: bool
    is_admin: bool
    is_teamlead: bool
    own_team_ids: tuple[str, ...]
    visible_team_ids: tuple[str, ...]
    editable_team_ids: tuple[str, ...]
    can_view_all_teams: bool
    can_edit_all_teams: bool

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["own_team_ids"] = list(self.own_team_ids)
        data["visible_team_ids"] = list(self.visible_team_ids)
        data["editable_team_ids"] = list(self.editable_team_ids)
        return data


def _str(v) -> str | None:
    return str(v) if v is not None else None


def _active_team_ids() -> tuple[str, ...]:
    rows = pg_fetch("SELECT id FROM miniapp_teams WHERE is_active=true ORDER BY sort_order, name")
    return tuple(_str(r.get("id")) for r in rows if r.get("id") is not None)


def _resolve_memberships(operator_id: str | None) -> tuple[tuple[str, ...], tuple[str, ...]]:
    if not operator_id:
        return (), ()
    memberships = pg_fetch(
        """SELECT team_id, role
           FROM miniapp_team_members
           WHERE operator_id=%s
             AND is_active=true
             AND left_at IS NULL
           ORDER BY is_primary DESC, created_at""",
        (operator_id,),
    )
    own_team_ids = tuple(_str(r.get("team_id")) for r in memberships if r.get("team_id") is not None)
    lead_team_ids = tuple(
        _str(r.get("team_id"))
        for r in memberships
        if r.get("team_id") is not None and (r.get("role") or "") == "teamlead"
    )
    return own_team_ids, lead_team_ids


def resolve_scope(user: dict, operator_id: str | None = None) -> AccessScope:
    """Resolve current user's team visibility/editability.

    Current production roles only know `admin` and `operator`. During the
    staging refactor, owner is an explicit Telegram allow-list while regular
    admins keep global read access for operational screens.
    """
    user_id = _str(user.get("id")) or ""
    telegram_id = int(user.get("telegram_id") or 0)
    role = str(user.get("role") or "")
    is_admin = role == "admin"
    is_owner = telegram_id in OWNER_TELEGRAM_IDS
    admin_permissions = get_admin_permissions(user_id) if is_admin else {}
    linked_operator_id = _str(operator_id)
    if not linked_operator_id:
        op_row = pg_one(
            "SELECT id FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
            (user_id,),
        )
        linked_operator_id = _str(op_row.get("id")) if op_row else None
    own_team_ids, lead_team_ids = _resolve_memberships(linked_operator_id)
    admin_team_ids = teams_repo.list_team_ids_for_teamlead_user(user_id) if is_admin and not is_owner else ()
    if admin_team_ids:
        own_team_ids = tuple(dict.fromkeys([*own_team_ids, *admin_team_ids]))
        lead_team_ids = tuple(dict.fromkeys([*lead_team_ids, *admin_team_ids]))
    is_teamlead = bool(lead_team_ids)

    if is_admin:
        can_view_other_teams = has_admin_permission(
            admin_permissions,
            "can_view_other_teams",
            is_owner=is_owner,
        )
        visible_team_ids = _active_team_ids() if can_view_other_teams else lead_team_ids
        return AccessScope(
            user_id=user_id,
            telegram_id=telegram_id,
            role="owner" if is_owner else "teamlead",
            operator_id=linked_operator_id,
            is_owner=is_owner,
            is_admin=is_admin,
            is_teamlead=is_teamlead,
            own_team_ids=own_team_ids,
            visible_team_ids=visible_team_ids,
            editable_team_ids=visible_team_ids if is_owner else lead_team_ids,
            can_view_all_teams=bool(is_owner or can_view_other_teams),
            can_edit_all_teams=is_owner,
        )

    return AccessScope(
        user_id=user_id,
        telegram_id=telegram_id,
        role="teamlead" if is_teamlead else "operator",
        operator_id=linked_operator_id,
        is_owner=False,
        is_admin=False,
        is_teamlead=is_teamlead,
        own_team_ids=own_team_ids,
        visible_team_ids=own_team_ids,
        editable_team_ids=lead_team_ids,
        can_view_all_teams=False,
        can_edit_all_teams=False,
    )


def primary_team_id(operator_id: str | None) -> str | None:
    if not operator_id:
        return None
    row = pg_one(
        """SELECT team_id
           FROM miniapp_team_members
           WHERE operator_id=%s
             AND is_active=true
             AND left_at IS NULL
           ORDER BY is_primary DESC, created_at
           LIMIT 1""",
        (operator_id,),
    )
    return _str(row.get("team_id")) if row else None
