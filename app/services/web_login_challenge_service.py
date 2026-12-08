"""Short-lived Telegram bot confirmation challenges for browser login."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from app.db.pg import pg_conn, pg_exec, pg_one

CHALLENGE_TTL_MINUTES = 10
_ACTIVE = ("pending", "approved")


def _hash_token(token: str) -> str:
    return hashlib.sha256(str(token).encode("utf-8")).hexdigest()


def _expired(row: dict | None) -> bool:
    if not row:
        return True
    expires_at = row.get("expires_at")
    if not expires_at:
        return True
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    return expires_at <= datetime.now(timezone.utc)


def create_challenge(*, user_agent: str = "", ip_address: str = "") -> dict:
    token = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=CHALLENGE_TTL_MINUTES)
    row = pg_exec(
        """INSERT INTO web_login_challenges
           (token_hash, expires_at, user_agent, ip_address)
           VALUES (%s, %s, %s, NULLIF(%s, '')::inet)
           RETURNING id, expires_at""",
        (_hash_token(token), expires_at, user_agent[:512], ip_address),
    )
    return {"challenge_id": str(row["id"]), "token": token, "expires_at": row["expires_at"]}


def get_challenge(token: str) -> dict | None:
    row = pg_one(
        """SELECT id, status, expires_at, telegram_id, username, display_name,
                  approved_at, denied_at, claimed_at
           FROM web_login_challenges
           WHERE token_hash=%s""",
        (_hash_token(token),),
    )
    if row and row["status"] in _ACTIVE and _expired(row):
        pg_exec(
            """UPDATE web_login_challenges
               SET status='expired'
               WHERE id=%s AND status IN ('pending','approved')""",
            (row["id"],),
        )
        row["status"] = "expired"
    return row


def approve_challenge(token: str, telegram_user: dict) -> tuple[bool, str]:
    tg_id = int(telegram_user.get("id") or 0)
    if tg_id <= 0:
        return False, "invalid_telegram_id"
    with pg_conn() as conn:
        row = pg_exec(
            """UPDATE web_login_challenges
               SET status='approved', telegram_id=%s,
                   username=%s, display_name=%s, approved_at=now()
               WHERE token_hash=%s AND status='pending' AND expires_at > now()
               RETURNING id""",
            (
                tg_id,
                str(telegram_user.get("username") or "")[:255],
                str(telegram_user.get("display_name") or "")[:255],
                _hash_token(token),
            ),
            conn=conn,
        )
    return (bool(row), "" if row else "challenge_not_pending")


def deny_challenge(token: str) -> tuple[bool, str]:
    row = pg_exec(
        """UPDATE web_login_challenges
           SET status='denied', denied_at=now()
           WHERE token_hash=%s AND status='pending' AND expires_at > now()
           RETURNING id""",
        (_hash_token(token),),
    )
    return (bool(row), "" if row else "challenge_not_pending")


def claim_challenge(token: str) -> dict | None:
    """Atomically consume an approved challenge and return its Telegram identity."""
    with pg_conn() as conn:
        row = pg_exec(
            """UPDATE web_login_challenges
               SET status='claimed', claimed_at=now()
               WHERE token_hash=%s AND status='approved' AND expires_at > now()
               RETURNING telegram_id, username, display_name""",
            (_hash_token(token),),
            conn=conn,
        )
    return row

