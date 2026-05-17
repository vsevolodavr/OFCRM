"""PostgreSQL access for Telegram Aggregator plugin."""
from __future__ import annotations

import json
from uuid import uuid4

from app.plugins.telegram_aggregator.db import tgagg_exec as pg_exec
from app.plugins.telegram_aggregator.db import tgagg_fetch as pg_fetch
from app.plugins.telegram_aggregator.db import tgagg_one as pg_one


def _str(value) -> str | None:
    return str(value) if value is not None else None


def get_user(telegram_id: int) -> dict | None:
    return pg_one(
        """SELECT telegram_id, role, status, display_name, username, avatar_url
           FROM tgagg_users
           WHERE telegram_id=%s""",
        (int(telegram_id),),
    )


def list_users() -> list[dict]:
    return pg_fetch(
        """SELECT telegram_id, role, status, display_name, username, avatar_url, created_at, updated_at
           FROM tgagg_users
           ORDER BY role, telegram_id"""
    )


def update_user_profile(telegram_id: int, display_name: str = "", username: str = "", avatar_url: str = "") -> dict | None:
    return pg_exec(
        """UPDATE tgagg_users
           SET display_name=COALESCE(NULLIF(%s, ''), display_name),
               username=COALESCE(NULLIF(%s, ''), username),
               avatar_url=COALESCE(NULLIF(%s, ''), avatar_url),
               updated_at=now()
           WHERE telegram_id=%s
           RETURNING telegram_id, role, status, display_name, username, avatar_url, created_at, updated_at""",
        (display_name or "", username or "", avatar_url or "", int(telegram_id)),
    )


def upsert_user(telegram_id: int, role: str, status: str = "active", display_name: str = "", username: str = "", avatar_url: str = "") -> dict:
    return pg_exec(
        """INSERT INTO tgagg_users (telegram_id, role, status, display_name, username, avatar_url)
           VALUES (%s, %s, %s, %s, %s, %s)
           ON CONFLICT (telegram_id) DO UPDATE
             SET role=EXCLUDED.role,
                 status=EXCLUDED.status,
                 display_name=EXCLUDED.display_name,
                 username=EXCLUDED.username,
                 avatar_url=COALESCE(NULLIF(EXCLUDED.avatar_url, ''), tgagg_users.avatar_url),
                 updated_at=now()
           RETURNING telegram_id, role, status, display_name, username, avatar_url, created_at, updated_at""",
        (int(telegram_id), role, status, display_name or "", username or "", avatar_url or ""),
    )


def disable_user(telegram_id: int) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_users
           SET status='disabled', updated_at=now()
           WHERE telegram_id=%s
           RETURNING telegram_id, role, status, display_name, username, avatar_url, created_at, updated_at""",
        (int(telegram_id),),
    )


def list_accounts() -> list[dict]:
    return pg_fetch(
        """SELECT id, label, phone_mask, username, status, connected_at, last_sync_at, error, created_at, updated_at
           FROM tgagg_accounts
           ORDER BY created_at DESC"""
    )


def list_active_accounts() -> list[dict]:
    return pg_fetch(
        """SELECT *
           FROM tgagg_accounts
           WHERE status='active'
           ORDER BY created_at DESC"""
    )


def get_account(account_id: str) -> dict | None:
    return pg_one("SELECT * FROM tgagg_accounts WHERE id=%s", (account_id,))


def get_dialog_by_peer(account_id: str, peer_id: str) -> dict | None:
    return pg_one(
        """SELECT *
           FROM tgagg_dialogs
           WHERE account_id=%s AND peer_id=%s""",
        (account_id, peer_id),
    )


def get_first_account() -> dict | None:
    return pg_one("SELECT * FROM tgagg_accounts WHERE status='active' ORDER BY created_at LIMIT 1")


def create_account(admin_tg_id: str, label: str, phone_mask: str, session_name: str) -> dict:
    return pg_exec(
        """INSERT INTO tgagg_accounts (admin_tg_id, label, phone_mask, status, session_name)
           VALUES (%s, %s, %s, 'needs_login', %s)
           RETURNING *""",
        (int(admin_tg_id or 0), label, phone_mask, session_name),
    )


def update_account(account_id: str, **fields) -> dict | None:
    allowed = {"label", "phone_mask", "username", "status", "connected_at", "last_sync_at", "error"}
    values = {k: v for k, v in fields.items() if k in allowed}
    if not values:
        return get_account(account_id)
    sets = [f"{key}=%s" for key in values]
    params = list(values.values()) + [account_id]
    return pg_exec(
        f"""UPDATE tgagg_accounts
            SET {", ".join(sets)}, updated_at=now()
            WHERE id=%s
            RETURNING *""",
        params,
    )


def delete_account(account_id: str) -> None:
    pg_exec("DELETE FROM tgagg_accounts WHERE id=%s", (account_id,))


def soft_delete_account(account_id: str) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_accounts
           SET status='disconnected', updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (account_id,),
    )


def upsert_dialog(account_id: str, peer_id: str, title: str, username: str, last_message: str, last_message_at, unread_count: int, avatar_url: str = "") -> dict:
    return pg_exec(
        """INSERT INTO tgagg_dialogs (account_id, peer_id, title, username, avatar_url, last_message, last_message_at, unread_count)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (account_id, peer_id) DO UPDATE SET
             title=EXCLUDED.title,
             username=EXCLUDED.username,
             avatar_url=COALESCE(NULLIF(EXCLUDED.avatar_url, ''), tgagg_dialogs.avatar_url),
             last_message=EXCLUDED.last_message,
             last_message_at=EXCLUDED.last_message_at,
             unread_count=EXCLUDED.unread_count,
             updated_at=now()
           RETURNING *""",
        (account_id, peer_id, title or "", username or "", avatar_url or "", last_message or "", last_message_at, int(unread_count or 0)),
    )


def list_dialogs(filter_name: str = "all", account_id: str | None = None, q: str = "") -> list[dict]:
    where = ["a.status='active'", "d.last_message_at >= COALESCE(a.connected_at, a.created_at)"]
    params = []
    if account_id:
        where.append("d.account_id=%s")
        params.append(account_id)
    if filter_name == "unread":
        where.append("d.unread_count > 0")
    if q:
        like = f"%{q.lower()}%"
        where.append("(lower(d.title) LIKE %s OR lower(d.username) LIKE %s OR lower(d.last_message) LIKE %s)")
        params.extend([like, like, like])
    clause = "WHERE " + " AND ".join(where) if where else ""
    return pg_fetch(
        f"""SELECT d.*, a.label AS account_label, a.username AS account_username, a.status AS account_status, a.connected_at AS account_connected_at
            FROM tgagg_dialogs d
            JOIN tgagg_accounts a ON a.id=d.account_id
            {clause}
            ORDER BY COALESCE(d.last_message_at, d.updated_at) DESC
            LIMIT 100""",
        params,
    )


def get_dialog(dialog_id: str) -> dict | None:
    return pg_one(
        """SELECT d.*, a.session_name, a.status AS account_status, a.label AS account_label
           FROM tgagg_dialogs d
           JOIN tgagg_accounts a ON a.id=d.account_id
           WHERE d.id=%s""",
        (dialog_id,),
    )


def upsert_message(
    dialog_id: str,
    account_id: str,
    tg_message_id: int,
    direction: str,
    text: str,
    sender_name: str,
    status: str,
    created_at,
    media: dict | None = None,
) -> dict | None:
    media = media or {}
    return pg_exec(
        """INSERT INTO tgagg_messages (
             dialog_id, account_id, tg_message_id, direction, text, sender_name, status,
             media_type, media_url, media_mime, media_size, media_name, media_meta_json, media_expires_at,
             created_at
           )
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s)
           ON CONFLICT (account_id, tg_message_id) DO UPDATE SET
             text=EXCLUDED.text,
             sender_name=EXCLUDED.sender_name,
             status=EXCLUDED.status,
             media_type=EXCLUDED.media_type,
             media_url=EXCLUDED.media_url,
             media_mime=EXCLUDED.media_mime,
             media_size=EXCLUDED.media_size,
             media_name=EXCLUDED.media_name,
             media_meta_json=EXCLUDED.media_meta_json,
             media_expires_at=EXCLUDED.media_expires_at,
             created_at=EXCLUDED.created_at
           RETURNING *""",
        (
            dialog_id,
            account_id,
            int(tg_message_id),
            direction,
            text or "",
            sender_name or "",
            status,
            media.get("type") or "",
            media.get("url") or "",
            media.get("mime") or "",
            int(media.get("size") or 0),
            media.get("name") or "",
            json.dumps(media.get("meta") or {}, ensure_ascii=False),
            media.get("expires_at"),
            created_at,
        ),
    )


def list_messages(dialog_id: str) -> list[dict]:
    return pg_fetch(
        """SELECT *
           FROM tgagg_messages
           WHERE dialog_id=%s
           ORDER BY created_at ASC NULLS LAST, inserted_at ASC
           LIMIT 200""",
        (dialog_id,),
    )


def mark_dialog_read(dialog_id: str) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_dialogs
           SET unread_count=0, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (dialog_id,),
    )


def increment_dialog_unread(dialog_id: str) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_dialogs
           SET unread_count=unread_count+1, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (dialog_id,),
    )


def assign_dialog(dialog_id: str, operator_id: str | None) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_dialogs
           SET assigned_operator_tg_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (int(operator_id or 0) or None, dialog_id),
    )


def save_internal_note(dialog_id: str, text: str) -> dict | None:
    return pg_exec(
        """UPDATE tgagg_dialogs
           SET internal_note=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (text or "", dialog_id),
    )


def audit(user_id: str | None, action: str, account_id: str | None = None, dialog_id: str | None = None, payload: dict | None = None) -> None:
    pg_exec(
        """INSERT INTO tgagg_audit_log (id, user_tg_id, account_id, dialog_id, action, payload_json)
           VALUES (%s, %s, %s, %s, %s, %s::jsonb)""",
        (_str(uuid4()), int(user_id or 0) or None, account_id, dialog_id, action, json.dumps(payload or {}, ensure_ascii=False)),
    )


def create_login_flow(login_token: str, account_id: str, session_name: str, phone: str, phone_code_hash: str) -> dict:
    return pg_exec(
        """INSERT INTO tgagg_login_flows (login_token, account_id, session_name, phone, phone_code_hash, expires_at)
           VALUES (%s, %s, %s, %s, %s, now() + interval '15 minutes')
           RETURNING *""",
        (login_token, account_id, session_name, phone, phone_code_hash),
    )


def get_login_flow(login_token: str) -> dict | None:
    return pg_one(
        """SELECT *
           FROM tgagg_login_flows
           WHERE login_token=%s AND expires_at > now()""",
        (login_token,),
    )


def delete_login_flow(login_token: str) -> None:
    pg_exec("DELETE FROM tgagg_login_flows WHERE login_token=%s", (login_token,))


def cleanup_login_flows() -> None:
    pg_exec("DELETE FROM tgagg_login_flows WHERE expires_at <= now()")


def list_expired_media(limit: int = 200) -> list[dict]:
    return pg_fetch(
        """SELECT id, media_url
           FROM tgagg_messages
           WHERE media_expires_at IS NOT NULL
             AND media_expires_at <= now()
             AND media_url <> ''
           ORDER BY media_expires_at
           LIMIT %s""",
        (int(limit),),
    )


def clear_message_media(message_id: str) -> None:
    pg_exec(
        """UPDATE tgagg_messages
           SET media_url='', media_size=0, media_expires_at=NULL,
               media_meta_json=jsonb_set(COALESCE(media_meta_json, '{}'::jsonb), '{expired}', 'true'::jsonb, true)
           WHERE id=%s""",
        (message_id,),
    )
