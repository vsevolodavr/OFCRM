"""One-time tokens for opening Mini App as another user (bot flow only)."""
from __future__ import annotations

import re
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from app.db.pg import pg_exec, pg_fetch, pg_one
from app.services.access import OWNER_TELEGRAM_IDS

VIEW_AS_ALLOWED_TG = {8325953717}
TOKEN_TTL_MINUTES = 15


def can_use_view_as(owner_tg: int) -> bool:
    try:
        return int(owner_tg) in VIEW_AS_ALLOWED_TG
    except Exception:
        return False


def _to_str(v) -> str:
    return str(v) if v is not None else ""


def _valid_tg_username(value: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{4,31}", value or ""))


def format_user_display_name(
    *,
    role: str,
    display_name: str | None = None,
    operator_display_name: str | None = None,
    username: str | None = None,
    telegram_username: str | None = None,
    telegram_id: int | None = None,
) -> str:
    uname = (username or "").strip().lstrip("@")
    if not _valid_tg_username(uname):
        uname = (telegram_username or "").strip().lstrip("@")
    if not _valid_tg_username(uname):
        uname = ""

    raw = (operator_display_name or display_name or "").strip().lstrip("@")
    is_id_fallback = bool(re.fullmatch(r"(id:)?\d+", raw))
    is_username_duplicate = bool(uname and raw.replace("@", "").lower() == uname.lower())

    if role == "admin":
        if int(telegram_id or 0) in OWNER_TELEGRAM_IDS:
            return raw if raw and not is_id_fallback else "Owner"
        if raw and not is_id_fallback and not is_username_duplicate:
            return raw
        return f"@{uname}" if uname else "Тимлид"

    if not raw or is_id_fallback or is_username_duplicate:
        return f"@{uname}" if uname else "Оператор"
    return raw


def list_view_as_targets() -> list[dict]:
    rows = pg_fetch(
        """SELECT u.id, u.telegram_id, u.role, u.display_name, u.username,
                  o.display_name AS operator_display_name,
                  o.telegram_username
           FROM app_users u
           LEFT JOIN operators o ON o.user_id = u.id AND o.is_active = true
           WHERE u.status = 'active' AND u.role IN ('admin', 'operator')
           ORDER BY u.role DESC, u.display_name NULLS LAST, u.created_at"""
    )
    users: list[dict] = []
    for row in rows:
        tg_id = int(row.get("telegram_id") or 0)
        if not tg_id:
            continue
        role = row.get("role") or ""
        label = format_user_display_name(
            role=role,
            display_name=row.get("display_name"),
            operator_display_name=row.get("operator_display_name"),
            username=row.get("username"),
            telegram_username=row.get("telegram_username"),
            telegram_id=tg_id,
        )
        users.append(
            {
                "id": _to_str(row.get("id")),
                "telegram_id": tg_id,
                "role": role,
                "label": label,
            }
        )
    return users


def create_token(owner_tg: int, target_user_id: str) -> str:
    if not can_use_view_as(owner_tg):
        raise PermissionError("view_as_forbidden")

    target = pg_one(
        """SELECT u.*
           FROM app_users u
           WHERE u.id=%s
             AND u.status = 'active'
             AND u.role IN ('admin', 'operator')""",
        (_to_str(target_user_id),),
    )
    if not target:
        raise ValueError("target_not_found")

    token = secrets.token_urlsafe(24)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=TOKEN_TTL_MINUTES)
    pg_exec(
        """INSERT INTO miniapp_view_as_tokens
           (token, owner_tg, target_user_id, expires_at)
           VALUES (%s, %s, %s, %s)""",
        (token, int(owner_tg), _to_str(target_user_id), expires_at),
    )
    return token


def consume_token(token: str, owner_tg: int) -> dict | None:
    if not token or not can_use_view_as(owner_tg):
        return None

    row = pg_one(
        """SELECT t.token, t.owner_tg, t.target_user_id, t.expires_at, t.used_at
           FROM miniapp_view_as_tokens t
           WHERE t.token = %s""",
        (str(token).strip(),),
    )
    if not row:
        return None
    if int(row.get("owner_tg") or 0) != int(owner_tg):
        return None
    if row.get("used_at"):
        return None

    expires_at = row.get("expires_at")
    if expires_at and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at and expires_at < datetime.now(timezone.utc):
        return None

    target_user_id = _to_str(row.get("target_user_id"))
    try:
        UUID(target_user_id)
    except Exception:
        return None

    updated = pg_exec(
        """UPDATE miniapp_view_as_tokens
           SET used_at = now()
           WHERE token = %s
             AND owner_tg = %s
             AND used_at IS NULL
             AND expires_at > now()
           RETURNING token""",
        (str(token).strip(), int(owner_tg)),
    )
    if not updated:
        return None

    user = pg_one("SELECT * FROM app_users WHERE id=%s", (target_user_id,))
    if not user or (user.get("status") or "active") != "active":
        return None
    if (user.get("role") or "") not in ("admin", "operator"):
        return None
    return user


def resolve_session_token(token: str, owner_tg: int) -> dict | None:
    """Resolve an already-consumed view-as token for API calls in the same WebApp session.

    The WebApp still sends the real owner's Telegram initData on every request. This
    helper keeps the target access context stable even when Telegram WebView does not
    preserve the Flask session cookie reliably.
    """
    if not token or not can_use_view_as(owner_tg):
        return None

    row = pg_one(
        """SELECT t.target_user_id
           FROM miniapp_view_as_tokens t
           WHERE t.token = %s
             AND t.owner_tg = %s
             AND t.used_at IS NOT NULL
             AND t.expires_at > now()""",
        (str(token).strip(), int(owner_tg)),
    )
    if not row:
        return None

    user = pg_one("SELECT * FROM app_users WHERE id=%s", (_to_str(row.get("target_user_id")),))
    if not user or (user.get("status") or "active") != "active":
        return None
    if (user.get("role") or "") not in ("admin", "operator"):
        return None
    return user
