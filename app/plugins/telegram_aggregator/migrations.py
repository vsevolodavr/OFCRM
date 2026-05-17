"""Dedicated Telegram Aggregator schema migrations."""
from __future__ import annotations

import os

from app.plugins.telegram_aggregator.db import tgagg_exec


def _exec(sql: str, params=None):
    return tgagg_exec(sql, params)


def _try_exec(sql: str, params=None):
    try:
        return tgagg_exec(sql, params)
    except Exception:
        return None


def _seed_users() -> None:
    admin_ids = {
        int(x)
        for x in os.getenv("TGAGG_ADMIN_IDS", "8325953717").split(",")
        if x.strip().isdigit()
    }
    for telegram_id in admin_ids:
        _exec(
            """INSERT INTO tgagg_users (telegram_id, role, status, display_name)
               VALUES (%s, 'admin', 'active', %s)
               ON CONFLICT (telegram_id) DO UPDATE
                 SET role='admin', status='active', updated_at=now()""",
            (telegram_id, f"Admin {telegram_id}"),
        )


def run_migrations() -> None:
    _try_exec("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_users (
               telegram_id bigint PRIMARY KEY,
               role text NOT NULL CHECK (role IN ('admin','operator')),
               status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
               display_name text NOT NULL DEFAULT '',
               username text NOT NULL DEFAULT '',
               avatar_url text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("ALTER TABLE tgagg_users ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT ''")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_accounts (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               admin_tg_id bigint,
               label text NOT NULL,
               phone_mask text NOT NULL DEFAULT '',
               username text NOT NULL DEFAULT '',
               status text NOT NULL DEFAULT 'needs_login',
               session_name text NOT NULL UNIQUE,
               connected_at timestamptz,
               last_sync_at timestamptz,
               error text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_dialogs (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               account_id uuid NOT NULL REFERENCES tgagg_accounts(id) ON DELETE CASCADE,
               peer_id text NOT NULL,
               title text NOT NULL DEFAULT '',
               username text NOT NULL DEFAULT '',
               avatar_url text NOT NULL DEFAULT '',
               last_message text NOT NULL DEFAULT '',
               last_message_at timestamptz,
               unread_count integer NOT NULL DEFAULT 0,
               assigned_operator_tg_id bigint,
               internal_note text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               UNIQUE(account_id, peer_id)
           )"""
    )
    _try_exec("ALTER TABLE tgagg_accounts RENAME COLUMN owner_tg_id TO admin_tg_id")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_messages (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               dialog_id uuid NOT NULL REFERENCES tgagg_dialogs(id) ON DELETE CASCADE,
               account_id uuid NOT NULL REFERENCES tgagg_accounts(id) ON DELETE CASCADE,
               tg_message_id bigint NOT NULL,
               direction text NOT NULL,
               text text NOT NULL DEFAULT '',
               sender_name text NOT NULL DEFAULT '',
               status text NOT NULL DEFAULT 'sent',
               media_type text NOT NULL DEFAULT '',
               media_url text NOT NULL DEFAULT '',
               media_mime text NOT NULL DEFAULT '',
               media_size bigint NOT NULL DEFAULT 0,
               media_name text NOT NULL DEFAULT '',
               media_meta_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               media_expires_at timestamptz,
               created_at timestamptz,
               inserted_at timestamptz NOT NULL DEFAULT now(),
               UNIQUE(account_id, tg_message_id)
           )"""
    )
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_type text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_url text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_mime text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_size bigint NOT NULL DEFAULT 0")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_name text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_meta_json jsonb NOT NULL DEFAULT '{}'::jsonb")
    _try_exec("ALTER TABLE tgagg_messages ADD COLUMN IF NOT EXISTS media_expires_at timestamptz")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_audit_log (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               user_tg_id bigint,
               account_id uuid REFERENCES tgagg_accounts(id) ON DELETE SET NULL,
               dialog_id uuid REFERENCES tgagg_dialogs(id) ON DELETE SET NULL,
               action text NOT NULL,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_login_flows (
               login_token text PRIMARY KEY,
               account_id uuid NOT NULL REFERENCES tgagg_accounts(id) ON DELETE CASCADE,
               session_name text NOT NULL,
               phone text NOT NULL,
               phone_code_hash text NOT NULL,
               expires_at timestamptz NOT NULL,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_users_role_status ON tgagg_users (role, status)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_accounts_status ON tgagg_accounts (status, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_dialogs_account_updated ON tgagg_dialogs (account_id, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_dialogs_unread ON tgagg_dialogs (unread_count, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_messages_dialog_created ON tgagg_messages (dialog_id, created_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_messages_media_expires ON tgagg_messages (media_expires_at) WHERE media_expires_at IS NOT NULL")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_login_flows_expires ON tgagg_login_flows (expires_at)")
    _seed_users()
