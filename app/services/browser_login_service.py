"""One-time browser login links delivered through the Telegram bot."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit, urlunsplit

from app.db.pg import pg_exec, pg_one
from app.services.view_as_service import format_user_display_name

TOKEN_TTL_MINUTES = 20


def _to_str(v) -> str:
    return str(v) if v is not None else ""


def _miniapp_root_url() -> str:
    from app.bot.keyboards import MINI_APP_URL

    parsed = urlsplit(MINI_APP_URL or "")
    if not parsed.scheme or not parsed.netloc:
        return ""
    path = parsed.path.rstrip("/") or "/miniapp"
    if path.endswith("/miniapp"):
        path = path[: -len("/miniapp")] or ""
    return urlunsplit((parsed.scheme, parsed.netloc, path or "", "", ""))


def build_browser_login_url(token: str, next_path: str = "/miniapp") -> str:
    base = _miniapp_root_url().rstrip("/")
    query = urlencode({"token": token, "next": next_path})
    return f"{base}/auth/bot-login?{query}" if base else f"/auth/bot-login?{query}"


def create_browser_login_token(owner_tg: int) -> dict:
    user = pg_one(
        """SELECT u.id, u.telegram_id, u.role, u.display_name, u.username,
                  o.display_name AS operator_display_name,
                  o.telegram_username
           FROM app_users u
           LEFT JOIN operators o ON o.user_id = u.id AND o.is_active = true
           WHERE u.telegram_id=%s
             AND COALESCE(u.status,'active')='active'
             AND u.role IN ('admin','operator')
           LIMIT 1""",
        (int(owner_tg),),
    )
    if not user:
        raise ValueError("access_denied")

    token = secrets.token_urlsafe(24)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=TOKEN_TTL_MINUTES)
    pg_exec(
        """INSERT INTO miniapp_browser_login_tokens
           (token, owner_tg, user_id, expires_at)
           VALUES (%s, %s, %s, %s)""",
        (token, int(owner_tg), _to_str(user["id"]), expires_at),
    )
    return {
        "token": token,
        "expires_at": expires_at,
        "label": format_user_display_name(
            role=user.get("role") or "",
            display_name=user.get("display_name"),
            operator_display_name=user.get("operator_display_name"),
            username=user.get("username"),
            telegram_username=user.get("telegram_username"),
            telegram_id=int(user.get("telegram_id") or 0),
        ),
    }


def consume_browser_login_token(token: str) -> dict | None:
    raw = str(token or "").strip()
    if not raw:
        return None

    row = pg_exec(
        """UPDATE miniapp_browser_login_tokens
           SET used_at = now()
           WHERE token = %s
             AND used_at IS NULL
             AND expires_at > now()
           RETURNING user_id, owner_tg""",
        (raw,),
    )
    if not row:
        return None

    user = pg_one("SELECT * FROM app_users WHERE id=%s", (_to_str(row.get("user_id")),))
    if not user or (user.get("status") or "active") != "active":
        return None
    if (user.get("role") or "") not in ("admin", "operator"):
        return None
    return user
