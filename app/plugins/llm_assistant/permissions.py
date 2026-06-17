"""Access gate: owners only."""
from __future__ import annotations

from app.config import LLM_ASSISTANT_ALLOWED_TG_IDS
from app.db.pg import pg_one
from app.services.access import resolve_scope


def _allowlist_ok(telegram_id: int) -> bool:
    if not LLM_ASSISTANT_ALLOWED_TG_IDS:
        return True
    return int(telegram_id) in LLM_ASSISTANT_ALLOWED_TG_IDS


def _user_by_telegram_id(telegram_id: int) -> dict | None:
    return pg_one(
        """SELECT u.id, u.telegram_id, u.role, u.display_name, u.username, u.status
           FROM app_users u
           WHERE u.telegram_id=%s
             AND COALESCE(u.status, 'active')='active'
           LIMIT 1""",
        (telegram_id,),
    )


def can_use_ai(telegram_id: int) -> bool:
    if not telegram_id or not _allowlist_ok(telegram_id):
        return False
    user = _user_by_telegram_id(telegram_id)
    if not user:
        return False
    scope = resolve_scope(user)
    return bool(scope.is_owner)


def resolve_ai_scope(telegram_id: int):
    if not telegram_id or not _allowlist_ok(telegram_id):
        return None, None
    user = _user_by_telegram_id(telegram_id)
    if not user:
        return None, None
    scope = resolve_scope(user)
    if not scope.is_owner:
        return None, None
    return user, scope
