"""Idempotent PostgreSQL migrations for Mini App runtime tables.

Run explicitly on deploy/startup, not from request handlers.
"""
import os
from uuid import uuid4

from app.db.pg import pg_exec, pg_fetch, pg_one


def _exec(sql: str, params=None):
    return pg_exec(sql, params)


def _migrate_requisite_groups_to_tree():
    """Assign existing payment requisites to Crypto bucket groups (idempotent)."""
    if not pg_one("SELECT to_regclass('public.miniapp_requisite_groups') AS t"):
        return

    def _ensure_group(bucket: str, name: str, match_kind: str, match_value: str, sort_order: int) -> str:
        row = pg_one(
            """SELECT id FROM miniapp_requisite_groups
               WHERE bucket=%s AND parent_id IS NULL AND name=%s
                 AND COALESCE(match_kind,'')=%s AND match_value=%s
               LIMIT 1""",
            (bucket, name, match_kind or "", match_value or ""),
        )
        if row:
            return str(row["id"])
        created = pg_exec(
            """INSERT INTO miniapp_requisite_groups
               (id, bucket, parent_id, name, sort_order, is_active, match_kind, match_value)
               VALUES (%s,%s,NULL,%s,%s,true,%s,%s)
               RETURNING id""",
            (str(uuid4()), bucket, name, sort_order, match_kind, match_value or ""),
        )
        return str(created["id"])

    group_specs = [
        ("crypto", "PayPal", "paypal", "PayPal", 10),
        ("crypto", "Карта", "card", "Карта", 20),
        ("crypto", "USDT TRC 20", "crypto_network", "USDT TRC 20", 30),
        ("crypto", "USDC Ethereum erc 20", "crypto_network", "USDC Ethereum erc 20", 40),
        ("crypto", "Bitcoin", "crypto_network", "Bitcoin", 50),
        ("crypto", "Ethereum", "crypto_network", "Ethereum", 60),
        ("crypto", "Solana", "crypto_network", "Solana", 70),
    ]
    group_by_key: dict[tuple[str, str], str] = {}
    for bucket, name, match_kind, match_value, sort_order in group_specs:
        gid = _ensure_group(bucket, name, match_kind, match_value, sort_order)
        if match_kind == "paypal":
            group_by_key[("paypal", "")] = gid
        elif match_kind == "card":
            group_by_key[("card", "")] = gid
        elif match_kind == "crypto_network":
            group_by_key[("crypto", match_value)] = gid

    rows = pg_fetch("SELECT id, payment_type, network FROM miniapp_payment_requisites WHERE group_id IS NULL")
    for row in rows:
        pt = (row.get("payment_type") or "").strip()
        net = (row.get("network") or "").strip()
        gid = group_by_key.get((pt, net if pt == "crypto" else ""))
        if gid:
            pg_exec(
                "UPDATE miniapp_payment_requisites SET group_id=%s WHERE id=%s",
                (gid, str(row["id"])),
            )


def _migrate_kpi_subtypes_seed():
    if not pg_one("SELECT to_regclass('public.miniapp_kpi_subtypes') AS t"):
        return
    seeds = [
        ("custom100", "Кастом $100+", "🎨", 10),
        ("story150", "История $150+", "📚", 20),
        ("rn", "RN", "💬", 30),
        ("ppv40", "PPV $40+", "🔒", 40),
        ("ladder", "Лестница", "📈", 50),
        ("game", "Игра/Лотерея", "🎲", 60),
    ]
    for external_id, label, icon, sort_order in seeds:
        row = pg_one(
            "SELECT id FROM miniapp_kpi_subtypes WHERE external_id=%s LIMIT 1",
            (external_id,),
        )
        if row:
            continue
        pg_exec(
            """INSERT INTO miniapp_kpi_subtypes (id, external_id, label, icon, sort_order, is_active)
               VALUES (%s,%s,%s,%s,%s,true)""",
            (str(uuid4()), external_id, label, icon, sort_order),
        )


def _migrate_crypto_flatten_groups():
    """Move network groups out from optional 'Крипта' wrapper folder to crypto bucket root."""
    if not pg_one("SELECT to_regclass('public.miniapp_requisite_groups') AS t"):
        return
    wrappers = pg_fetch(
        """SELECT id FROM miniapp_requisite_groups
           WHERE bucket='crypto' AND is_active=true AND parent_id IS NULL
             AND lower(name) IN ('крипта', 'crypto', 'криптовалюта')
             AND COALESCE(match_kind,'')=''"""
    )
    for wrap in wrappers:
        wid = str(wrap["id"])
        children = pg_fetch(
            "SELECT id, sort_order FROM miniapp_requisite_groups WHERE parent_id=%s AND is_active=true",
            (wid,),
        )
        for ch in children:
            pg_exec(
                "UPDATE miniapp_requisite_groups SET parent_id=NULL WHERE id=%s",
                (str(ch["id"]),),
            )
        pg_exec(
            "UPDATE miniapp_requisite_groups SET is_active=false WHERE id=%s",
            (wid,),
        )


def _try_exec(sql: str, params=None):
    try:
        return pg_exec(sql, params)
    except Exception as exc:
        if os.getenv("MINIAPP_MIGRATION_VERBOSE", "") == "1":
            print(f"[miniapp_migrations] skipped optional DDL: {exc}")
        return None


def run_migrations():
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_schema_meta (
               key text PRIMARY KEY,
               value text,
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE EXTENSION IF NOT EXISTS pgcrypto")
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_teams (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               name text NOT NULL,
               color text NOT NULL DEFAULT '#2563eb',
               is_active boolean NOT NULL DEFAULT true,
               sort_order integer NOT NULL DEFAULT 100,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_miniapp_teams_active_name
           ON miniapp_teams (lower(name))
           WHERE is_active = true"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_members (
               team_id uuid NOT NULL REFERENCES miniapp_teams(id) ON DELETE CASCADE,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               role text NOT NULL DEFAULT 'operator' CHECK (role IN ('operator','teamlead')),
               is_primary boolean NOT NULL DEFAULT true,
               joined_at timestamptz NOT NULL DEFAULT now(),
               left_at timestamptz,
               is_active boolean NOT NULL DEFAULT true,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               PRIMARY KEY (team_id, operator_id)
           )"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_team_members_one_primary_active
           ON miniapp_team_members (operator_id)
           WHERE is_active = true AND is_primary = true"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_members_team_active
           ON miniapp_team_members (team_id, is_active, role)"""
    )
    _try_exec("ALTER TABLE miniapp_teams ADD COLUMN IF NOT EXISTS avatar text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE miniapp_teams ADD COLUMN IF NOT EXISTS owner_user_id uuid REFERENCES app_users(id)")
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goals (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               team_id uuid NOT NULL REFERENCES miniapp_teams(id) ON DELETE CASCADE,
               goal_amount numeric(12,2) NOT NULL DEFAULT 0,
               kpi_goal integer NOT NULL DEFAULT 0,
               date_from date NOT NULL DEFAULT date_trunc('month', now())::date,
               date_to date NOT NULL DEFAULT (date_trunc('month', now()) + interval '1 month - 1 day')::date,
               status text NOT NULL DEFAULT 'active',
               created_by_user_id uuid REFERENCES app_users(id),
               updated_by_user_id uuid REFERENCES app_users(id),
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_team_goals_one_active
           ON miniapp_team_goals (team_id)
           WHERE status='active'"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goal_targets (
               goal_id uuid NOT NULL REFERENCES miniapp_team_goals(id) ON DELETE CASCADE,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               target_amount numeric(12,2) NOT NULL DEFAULT 0,
               target_kpi integer NOT NULL DEFAULT 0,
               updated_by_user_id uuid REFERENCES app_users(id),
               updated_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (goal_id, operator_id)
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goal_kpi_targets (
               goal_id uuid NOT NULL REFERENCES miniapp_team_goals(id) ON DELETE CASCADE,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               subtype text NOT NULL,
               target_count integer NOT NULL DEFAULT 0 CHECK (target_count >= 0),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (goal_id, operator_id, subtype)
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_goal_kpi_targets_goal
           ON miniapp_team_goal_kpi_targets (goal_id)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_goal_kpi_targets_operator
           ON miniapp_team_goal_kpi_targets (operator_id)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_goals_closed_history
           ON miniapp_team_goals (team_id, updated_at DESC)
           WHERE status='closed'"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_journal (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               source_team_id uuid NOT NULL,
               team_name text NOT NULL,
               team_color text NOT NULL DEFAULT '#2563eb',
               team_avatar text NOT NULL DEFAULT '',
               created_at timestamptz,
               closed_at timestamptz NOT NULL DEFAULT now(),
               lifetime_days integer NOT NULL DEFAULT 0,
               standard_amount numeric(12,2) NOT NULL DEFAULT 0,
               alt_amount numeric(12,2) NOT NULL DEFAULT 0,
               kpi_count integer NOT NULL DEFAULT 0,
               total_amount numeric(12,2) NOT NULL DEFAULT 0,
               goals_on_time integer NOT NULL DEFAULT 0,
               goals_expired integer NOT NULL DEFAULT 0,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_journal_closed_at
           ON miniapp_team_journal (closed_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_journal_source_team
           ON miniapp_team_journal (source_team_id)"""
    )
    _exec(
        """WITH default_team AS (
             INSERT INTO miniapp_teams (id, name, color, sort_order, payload_json)
             SELECT gen_random_uuid(), 'Основная команда', '#2563eb', 10, '{"system_key":"default"}'::jsonb
             WHERE NOT EXISTS (
               SELECT 1 FROM miniapp_teams WHERE payload_json->>'system_key' = 'default'
             )
             RETURNING id
           ),
           existing_team AS (
             SELECT id FROM default_team
             UNION ALL
             SELECT id FROM miniapp_teams WHERE payload_json->>'system_key' = 'default'
             LIMIT 1
           )
           INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary)
           SELECT existing_team.id, o.id, 'operator', true
           FROM existing_team
           JOIN operators o ON o.is_active = true
           WHERE NOT EXISTS (
             SELECT 1
             FROM miniapp_team_members tm
             WHERE tm.operator_id = o.id
               AND tm.is_active = true
               AND tm.is_primary = true
           )
           ON CONFLICT (team_id, operator_id) DO UPDATE
             SET is_active = true,
                 is_primary = true,
                 left_at = NULL,
                 updated_at = now()"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_meta_proof_token
           ON income_entries ((meta_json->'proof'->>'screen_token'))"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_status_occurred
           ON income_entries (status, occurred_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_operator_status_occurred
           ON income_entries (operator_id, status, occurred_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_model_status_occurred
           ON income_entries (model_id, status, occurred_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_created_at_desc
           ON income_entries (created_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_income_entries_approved_occurred
           ON income_entries (occurred_at DESC)
           WHERE status='approved'"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_admin_notifications_operator_status
           ON admin_notifications (operator_id, status, created_at DESC)"""
    )
    _try_exec(
        """UPDATE income_entries
           SET entry_subtype = CASE
             WHEN entry_subtype IN ('USDT TRC20', 'USDT TRC-20') THEN 'USDT TRC 20'
             WHEN entry_subtype IN ('BTC', 'Bitcoin BTC') THEN 'Bitcoin'
             WHEN entry_subtype IN ('ETH', 'Ethereum ERC20', 'Ethereum ERC-20') THEN 'Ethereum'
             WHEN entry_subtype IN ('TON', 'TONCOIN') THEN 'Ethereum'
             ELSE entry_subtype
           END,
           updated_at = now()
           WHERE entry_type='alt'
             AND entry_subtype IN ('USDT TRC20','USDT TRC-20','BTC','Bitcoin BTC','ETH','Ethereum ERC20','Ethereum ERC-20','TON','TONCOIN')"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_expenses (
               id uuid PRIMARY KEY,
               amount numeric(12,2) NOT NULL CHECK (amount > 0),
               expense_type text NOT NULL DEFAULT 'Прочее',
               comment text,
               occurred_at timestamptz NOT NULL DEFAULT now(),
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _exec(
        """CREATE INDEX IF NOT EXISTS idx_miniapp_expenses_occurred_at
           ON miniapp_expenses (occurred_at DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_admin_settings (
               user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
               notifications_enabled boolean NOT NULL DEFAULT true,
               can_approve boolean NOT NULL DEFAULT true,
               can_manage_admins boolean NOT NULL DEFAULT true,
               can_manage_payroll boolean NOT NULL DEFAULT true,
               can_view_other_teams boolean NOT NULL DEFAULT true,
               can_view_analytics boolean NOT NULL DEFAULT true,
               updated_at timestamptz NOT NULL DEFAULT now(),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL
           )"""
    )
    _try_exec("ALTER TABLE miniapp_admin_settings ADD COLUMN IF NOT EXISTS can_manage_admins boolean NOT NULL DEFAULT true")
    _try_exec("ALTER TABLE miniapp_admin_settings ADD COLUMN IF NOT EXISTS can_manage_payroll boolean NOT NULL DEFAULT true")
    _try_exec("ALTER TABLE miniapp_admin_settings ADD COLUMN IF NOT EXISTS can_view_other_teams boolean NOT NULL DEFAULT true")
    _try_exec("ALTER TABLE miniapp_admin_settings ADD COLUMN IF NOT EXISTS can_view_analytics boolean NOT NULL DEFAULT true")
    _try_exec("ALTER TABLE miniapp_admin_settings ADD COLUMN IF NOT EXISTS can_delete_income boolean NOT NULL DEFAULT false")
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_payment_requisites (
               id uuid PRIMARY KEY,
               payment_type text NOT NULL CHECK (payment_type IN ('paypal','crypto','card')),
               network text NOT NULL DEFAULT '',
               title text NOT NULL DEFAULT '',
               value text NOT NULL,
               note text NOT NULL DEFAULT '',
               is_active boolean NOT NULL DEFAULT true,
               sort_order integer NOT NULL DEFAULT 100,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_payment_requisites_type_active
           ON miniapp_payment_requisites (payment_type, network, is_active, sort_order, created_at)"""
    )
    _try_exec("ALTER TABLE miniapp_payment_requisites ADD COLUMN IF NOT EXISTS limit_amount numeric(12,2)")
    _try_exec("ALTER TABLE miniapp_payment_requisites ADD COLUMN IF NOT EXISTS limit_note text NOT NULL DEFAULT ''")
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_requisite_groups (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               bucket text NOT NULL CHECK (bucket IN ('onlyfans','kpi','crypto')),
               parent_id uuid REFERENCES miniapp_requisite_groups(id) ON DELETE CASCADE,
               name text NOT NULL,
               sort_order integer NOT NULL DEFAULT 100,
               is_active boolean NOT NULL DEFAULT true,
               match_kind text,
               match_value text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_requisite_groups_bucket_parent
           ON miniapp_requisite_groups (bucket, parent_id, is_active, sort_order)"""
    )
    _try_exec(
        "ALTER TABLE miniapp_payment_requisites ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES miniapp_requisite_groups(id) ON DELETE SET NULL"
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_payment_requisites_group_active
           ON miniapp_payment_requisites (group_id, is_active, sort_order)"""
    )
    _migrate_requisite_groups_to_tree()
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_kpi_subtypes (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               external_id text NOT NULL DEFAULT '',
               label text NOT NULL,
               icon text NOT NULL DEFAULT '🎯',
               sort_order integer NOT NULL DEFAULT 100,
               is_active boolean NOT NULL DEFAULT true,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_kpi_subtypes_external_active
           ON miniapp_kpi_subtypes (external_id)
           WHERE external_id <> '' AND is_active = true"""
    )
    _migrate_kpi_subtypes_seed()
    _migrate_crypto_flatten_groups()
    for payment_type, network, title, value, sort_order in [
        ("paypal", "", "PayPal", "filinavaleriia7@gmail.com", 10),
        ("crypto", "USDT TRC 20", "USDT TRC 20", "TQfpkZkofRQhQzRQKQQEDKtyvi3RGUG1en", 20),
        ("crypto", "Bitcoin", "Bitcoin", "bc1q89nd3f27lww3xzcesrcvf3l4aa7ysdgcaleptv", 30),
        ("crypto", "Ethereum", "Ethereum", "0x4Ce7D7024FDf13cb65e145dcF47211e8B2D1F465", 40),
        ("crypto", "Solana", "Solana", "7N9pUUCf8Wun8YCLcGgWNk9wegkhnJDe3CAs3fJnzLCL", 50),
    ]:
        _exec(
            """INSERT INTO miniapp_payment_requisites
               (id, payment_type, network, title, value, sort_order)
               SELECT %s, %s, %s, %s, %s, %s
               WHERE NOT EXISTS (
                 SELECT 1 FROM miniapp_payment_requisites
                 WHERE payment_type=%s AND network=%s AND value=%s
               )""",
            (str(uuid4()), payment_type, network, title, value, sort_order, payment_type, network, value),
        )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_operator_payouts (
               id uuid PRIMARY KEY,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               period_from timestamptz,
               period_to timestamptz NOT NULL,
               revenue_amount numeric(12,2) NOT NULL DEFAULT 0,
               base_percent numeric(6,4) NOT NULL DEFAULT 0,
               bonus_percent numeric(6,4) NOT NULL DEFAULT 0,
               base_amount numeric(12,2) NOT NULL DEFAULT 0,
               bonus_amount numeric(12,2) NOT NULL DEFAULT 0,
               total_amount numeric(12,2) NOT NULL DEFAULT 0,
               goal_amount numeric(12,2) NOT NULL DEFAULT 0,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_operator_payouts_operator_created
           ON miniapp_operator_payouts (operator_id, created_at DESC)"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_operator_payouts_semimonth_period
           ON miniapp_operator_payouts (operator_id, period_from, period_to)
           WHERE payload_json->>'period_kind' = 'semimonthly'"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_operator_payouts_payload_status
           ON miniapp_operator_payouts ((payload_json->>'status'), operator_id, period_to DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_model_payout_settings (
               model_id uuid PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
               payout_percent numeric(6,4) NOT NULL DEFAULT 0,
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_operator_model_payout_settings (
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               model_id uuid NOT NULL REFERENCES models(id) ON DELETE CASCADE,
               payout_percent numeric(6,4) NOT NULL DEFAULT 0 CHECK (payout_percent >= 0 AND payout_percent <= 1),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (operator_id, model_id)
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_model_payouts (
               id uuid PRIMARY KEY,
               model_id uuid NOT NULL REFERENCES models(id) ON DELETE CASCADE,
               period_from timestamptz,
               period_to timestamptz NOT NULL,
               revenue_amount numeric(12,2) NOT NULL DEFAULT 0,
               payout_percent numeric(6,4) NOT NULL DEFAULT 0,
               total_amount numeric(12,2) NOT NULL DEFAULT 0,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_model_payouts_model_created
           ON miniapp_model_payouts (model_id, created_at DESC)"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_model_payouts_semimonth_period
           ON miniapp_model_payouts (model_id, period_from, period_to)
           WHERE payload_json->>'period_kind' = 'semimonthly'"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_model_payouts_payload_status
           ON miniapp_model_payouts ((payload_json->>'status'), model_id, period_to DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goal_settings (
               id smallint PRIMARY KEY CHECK (id = 1),
               goal_amount numeric(12,2) NOT NULL CHECK (goal_amount > 0),
               date_from date NOT NULL,
               date_to date NOT NULL,
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """INSERT INTO miniapp_team_goal_settings
           (id, goal_amount, date_from, date_to)
           VALUES (
             1,
             50000,
             date_trunc('month', now())::date,
             (date_trunc('month', now()) + interval '1 month - 1 day')::date
           )
           ON CONFLICT (id) DO NOTHING"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goal_operator_targets (
               goal_id smallint NOT NULL DEFAULT 1 REFERENCES miniapp_team_goal_settings(id) ON DELETE CASCADE,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               target_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (target_amount >= 0),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (goal_id, operator_id)
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_goal_operator_targets_operator
           ON miniapp_team_goal_operator_targets (operator_id)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_agency_goal_settings (
               id smallint PRIMARY KEY CHECK (id = 1),
               goal_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (goal_amount >= 0),
               date_from date NOT NULL DEFAULT date_trunc('month', now())::date,
               date_to date NOT NULL DEFAULT (date_trunc('month', now()) + interval '1 month - 1 day')::date,
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """INSERT INTO miniapp_agency_goal_settings (id, goal_amount, date_from, date_to)
           VALUES (
             1,
             0,
             date_trunc('month', now())::date,
             (date_trunc('month', now()) + interval '1 month - 1 day')::date
           )
           ON CONFLICT (id) DO NOTHING"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_agency_goal_history (
               id serial PRIMARY KEY,
               goal_amount numeric(12,2) NOT NULL,
               date_from date NOT NULL,
               date_to date NOT NULL,
               agency_total numeric(12,2) NOT NULL DEFAULT 0,
               agency_pct integer NOT NULL DEFAULT 0,
               standard_amount numeric(12,2) NOT NULL DEFAULT 0,
               alt_amount numeric(12,2) NOT NULL DEFAULT 0,
               kpi_count integer NOT NULL DEFAULT 0,
               fixed_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               fixed_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("ALTER TABLE miniapp_agency_goal_settings ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT ''")
    _try_exec("ALTER TABLE miniapp_agency_goal_settings ADD COLUMN IF NOT EXISTS first_half_goal_amount numeric(12,2) NOT NULL DEFAULT 0")
    _try_exec("ALTER TABLE miniapp_agency_goal_history ADD COLUMN IF NOT EXISTS standard_amount numeric(12,2) NOT NULL DEFAULT 0")
    _try_exec("ALTER TABLE miniapp_agency_goal_history ADD COLUMN IF NOT EXISTS alt_amount numeric(12,2) NOT NULL DEFAULT 0")
    _try_exec("ALTER TABLE miniapp_agency_goal_history ADD COLUMN IF NOT EXISTS kpi_count integer NOT NULL DEFAULT 0")
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_agency_goal_history_fixed_at
           ON miniapp_agency_goal_history (fixed_at DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_goal_milestone_sent (
               id uuid PRIMARY KEY,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               goal_date_from date NOT NULL,
               goal_date_to date NOT NULL,
               target_amount numeric(12,2) NOT NULL,
               milestone smallint NOT NULL CHECK (milestone IN (25,50,75,100)),
               template_index smallint NOT NULL CHECK (template_index >= 0),
               income_entry_id uuid REFERENCES income_entries(id) ON DELETE SET NULL,
               sent_at timestamptz NOT NULL DEFAULT now(),
               UNIQUE (operator_id, goal_date_from, goal_date_to, target_amount, milestone)
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_goal_milestone_sent_operator_sent
           ON miniapp_goal_milestone_sent (operator_id, sent_at DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_goal_milestone_template_usage (
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               milestone smallint NOT NULL CHECK (milestone IN (25,50,75,100)),
               template_index smallint NOT NULL CHECK (template_index >= 0),
               used_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (operator_id, milestone, template_index)
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_goal_milestone_templates (
               milestone smallint PRIMARY KEY CHECK (milestone IN (25,50,75,100)),
               messages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
               updated_by_tg bigint,
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_goal_history (
               id serial PRIMARY KEY,
               goal_amount numeric(12,2) NOT NULL,
               date_from date NOT NULL,
               date_to date NOT NULL,
               team_total numeric(12,2) NOT NULL DEFAULT 0,
               team_pct integer NOT NULL DEFAULT 0,
               days_total integer NOT NULL DEFAULT 0,
               days_used integer NOT NULL DEFAULT 0,
               days_ahead integer NOT NULL DEFAULT 0,
               operators_json jsonb NOT NULL DEFAULT '[]'::jsonb,
               fixed_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               fixed_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_goal_history_fixed_at
           ON miniapp_team_goal_history (fixed_at DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_kpi_goals (
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               subtype text NOT NULL,
               target_count integer NOT NULL DEFAULT 0 CHECK (target_count >= 0),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now(),
               created_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (operator_id, subtype)
           )"""
    )
    # One-time backfill: copy operator KPI goals into active team goals only when the
    # team KPI targets table is introduced (its schema_meta key is not set yet).
    # Re-running it on every start would silently re-add targets on live goals.
    kpi_targets_seeded = pg_one(
        "SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_team_goal_kpi_targets_v1'"
    )
    if not kpi_targets_seeded:
        _backfill_team_goal_kpi_targets()
    for ddl in [
        "CREATE TYPE shift_submission_status AS ENUM ('draft','submitted','approved','rework')",
        "CREATE TYPE shift_assignment_status AS ENUM ('planned','approved','cancelled')",
        "CREATE TYPE shift_session_status AS ENUM ('opened','closed','rejected')",
    ]:
        _try_exec(ddl)
    _run_migrations_tail()


def _backfill_team_goal_kpi_targets():
    _exec(
        """INSERT INTO miniapp_team_goal_kpi_targets (goal_id, operator_id, subtype, target_count, updated_at, created_at)
           SELECT g.id,
                  kg.operator_id,
                  kg.subtype,
                  kg.target_count,
                  now(),
                  now()
           FROM miniapp_team_goals g
           JOIN miniapp_team_members tm
             ON tm.team_id=g.team_id
            AND tm.is_active=true
            AND tm.left_at IS NULL
           JOIN miniapp_kpi_goals kg
             ON kg.operator_id=tm.operator_id
           WHERE g.status='active'
             AND kg.target_count > 0
           ON CONFLICT (goal_id, operator_id, subtype) DO NOTHING"""
    )


def _run_migrations_tail():
    _exec(
        """CREATE TABLE IF NOT EXISTS shift_submissions (
               id uuid PRIMARY KEY,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               period_start date NOT NULL,
               period_end date NOT NULL,
               status shift_submission_status NOT NULL DEFAULT 'submitted',
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               submitted_at timestamptz,
               approved_at timestamptz,
               approved_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS shift_assignments (
               id uuid PRIMARY KEY,
               submission_id uuid REFERENCES shift_submissions(id) ON DELETE SET NULL,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               model_id uuid REFERENCES models(id) ON DELETE SET NULL,
               shift_date date NOT NULL,
               shift_type text,
               status shift_assignment_status NOT NULL DEFAULT 'planned',
               created_by uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS shift_sessions (
               id uuid PRIMARY KEY,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               shift_assignment_id uuid REFERENCES shift_assignments(id) ON DELETE SET NULL,
               started_at timestamptz NOT NULL DEFAULT now(),
               ended_at timestamptz,
               proof_file_id uuid,
               status shift_session_status NOT NULL DEFAULT 'opened',
               duration_minutes integer GENERATED ALWAYS AS (
                   CASE
                     WHEN ended_at IS NULL THEN NULL
                     ELSE GREATEST(0, floor(EXTRACT(EPOCH FROM (ended_at - started_at)) / 60)::integer)
                   END
               ) STORED,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("ALTER TABLE shift_sessions ADD COLUMN IF NOT EXISTS proof_screen_token text")
    _try_exec("ALTER TABLE shift_sessions ADD COLUMN IF NOT EXISTS close_review_status text NOT NULL DEFAULT 'none'")
    _try_exec("ALTER TABLE shift_sessions ADD COLUMN IF NOT EXISTS close_review_payload_json jsonb NOT NULL DEFAULT '{}'::jsonb")
    _try_exec("ALTER TABLE shift_sessions ADD COLUMN IF NOT EXISTS close_review_requested_at timestamptz")
    _try_exec("ALTER TABLE shift_sessions ADD COLUMN IF NOT EXISTS close_review_resolved_at timestamptz")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_shift_assignments_operator_date ON shift_assignments (operator_id, shift_date)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_shift_submissions_operator_period ON shift_submissions (operator_id, period_start, period_end)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_shift_sessions_operator_status ON shift_sessions (operator_id, status, started_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_shift_sessions_close_review ON shift_sessions (operator_id, close_review_status, updated_at DESC)")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_accounts (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               owner_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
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
    _try_exec("ALTER TABLE tgagg_accounts ADD COLUMN IF NOT EXISTS connected_at timestamptz")
    _try_exec("UPDATE tgagg_accounts SET connected_at=now() WHERE connected_at IS NULL AND status='active'")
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
               assigned_operator_id uuid REFERENCES operators(id) ON DELETE SET NULL,
               internal_note text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               UNIQUE(account_id, peer_id)
           )"""
    )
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
               created_at timestamptz,
               inserted_at timestamptz NOT NULL DEFAULT now(),
               UNIQUE(account_id, tg_message_id)
           )"""
    )
    _try_exec("ALTER TABLE tgagg_dialogs ADD COLUMN IF NOT EXISTS avatar_url text NOT NULL DEFAULT ''")
    _try_exec(
        """DELETE FROM tgagg_dialogs d
           USING tgagg_accounts a
           WHERE d.account_id=a.id
             AND a.status='active'
             AND a.connected_at IS NOT NULL
             AND (d.last_message_at IS NULL OR d.last_message_at < a.connected_at)"""
    )
    _try_exec("DELETE FROM tgagg_dialogs WHERE left(peer_id, 1)='-' OR peer_id='777000'")
    _try_exec("UPDATE tgagg_accounts SET status='active' WHERE status='error' AND error='' AND connected_at IS NOT NULL")
    _exec(
        """CREATE TABLE IF NOT EXISTS tgagg_audit_log (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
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
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_accounts_status ON tgagg_accounts (status, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_dialogs_account_updated ON tgagg_dialogs (account_id, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_dialogs_unread ON tgagg_dialogs (unread_count, updated_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_messages_dialog_created ON tgagg_messages (dialog_id, created_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_tgagg_login_flows_expires ON tgagg_login_flows (expires_at)")
    _exec(
        """CREATE TABLE IF NOT EXISTS activity_events (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               event_type text NOT NULL,
               team_id uuid REFERENCES miniapp_teams(id) ON DELETE SET NULL,
               operator_id uuid REFERENCES operators(id) ON DELETE SET NULL,
               income_entry_id uuid REFERENCES income_entries(id) ON DELETE SET NULL,
               amount numeric(12,2),
               kpi_count integer,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               dedupe_key text,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE UNIQUE INDEX IF NOT EXISTS idx_activity_events_dedupe
           ON activity_events (dedupe_key)
           WHERE dedupe_key IS NOT NULL"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_activity_events_created ON activity_events (created_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_activity_events_team_created ON activity_events (team_id, created_at DESC)")
    _exec(
        """CREATE TABLE IF NOT EXISTS notification_rules (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               rule_type text NOT NULL,
               enabled boolean NOT NULL DEFAULT true,
               scope_type text NOT NULL DEFAULT 'agency',
               scope_id text,
               config_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_notification_rules_scope ON notification_rules (scope_type, scope_id, enabled)")
    _exec(
        """INSERT INTO notification_rules (rule_type, enabled, scope_type, config_json)
           SELECT rule_type, enabled, scope_type, config_json
           FROM (VALUES
             ('big_sale', true, 'agency', '{"min_amount":500,"cooldown_minutes":20,"targets":["owners"],"template":"{operator} из {team} внес {amount}"}'::jsonb),
             ('kpi_day_3_plus', true, 'agency', '{"cooldown_minutes":120,"targets":["owners","teamleads"],"template":"{operator} из {team} сделал 3+ KPI за день"}'::jsonb),
             ('close_to_goal', true, 'agency', '{"threshold_pct":85,"cooldown_minutes":180,"targets":["owners","teamleads"],"template":"{operator} близок к плану: {pct}%%"}'::jsonb)
           ) AS defaults(rule_type, enabled, scope_type, config_json)
           WHERE NOT EXISTS (
             SELECT 1 FROM notification_rules nr
             WHERE nr.rule_type=defaults.rule_type AND nr.scope_type=defaults.scope_type
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS notification_log (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               rule_id uuid REFERENCES notification_rules(id) ON DELETE SET NULL,
               event_id uuid REFERENCES activity_events(id) ON DELETE SET NULL,
               target_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               target_chat_id bigint,
               message_hash text NOT NULL,
               sent_at timestamptz NOT NULL DEFAULT now(),
               status text NOT NULL DEFAULT 'sent',
               error text NOT NULL DEFAULT ''
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_notification_log_sent_at ON notification_log (sent_at DESC)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_notification_log_rule_target ON notification_log (rule_id, target_user_id, sent_at DESC)")
    _exec(
        """CREATE TABLE IF NOT EXISTS operator_daily_stats (
               stat_date date NOT NULL,
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               team_id uuid REFERENCES miniapp_teams(id) ON DELETE SET NULL,
               amount_total numeric(12,2) NOT NULL DEFAULT 0,
               standard_amount numeric(12,2) NOT NULL DEFAULT 0,
               alt_amount numeric(12,2) NOT NULL DEFAULT 0,
               kpi_count integer NOT NULL DEFAULT 0,
               best_check numeric(12,2) NOT NULL DEFAULT 0,
               shift_minutes integer,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (stat_date, operator_id)
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_operator_daily_stats_team_date ON operator_daily_stats (team_id, stat_date DESC)")
    _exec(
        """CREATE TABLE IF NOT EXISTS operator_streaks (
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               streak_type text NOT NULL,
               current_count integer NOT NULL DEFAULT 0,
               best_count integer NOT NULL DEFAULT 0,
               last_qualified_date date,
               updated_at timestamptz NOT NULL DEFAULT now(),
               PRIMARY KEY (operator_id, streak_type)
           )"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_roster_events (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               event_type text NOT NULL,
               team_id uuid NOT NULL,
               operator_id uuid NOT NULL,
               actor_user_id uuid,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_roster_events_created
           ON miniapp_team_roster_events (created_at DESC)"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_team_roster_events_team
           ON miniapp_team_roster_events (team_id, created_at DESC)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_view_as_tokens (
               token text PRIMARY KEY,
               owner_tg bigint NOT NULL,
               target_user_id uuid NOT NULL REFERENCES app_users(id),
               expires_at timestamptz NOT NULL,
               used_at timestamptz,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_miniapp_view_as_tokens_expires
           ON miniapp_view_as_tokens (expires_at)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS miniapp_browser_login_tokens (
               token text PRIMARY KEY,
               owner_tg bigint NOT NULL,
               user_id uuid NOT NULL REFERENCES app_users(id),
               expires_at timestamptz NOT NULL,
               used_at timestamptz,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_miniapp_browser_login_tokens_expires
           ON miniapp_browser_login_tokens (expires_at)"""
    )
    _exec(
        """CREATE TABLE IF NOT EXISTS web_login_challenges (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               token_hash text NOT NULL UNIQUE,
               status text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','approved','denied','expired','claimed')),
               expires_at timestamptz NOT NULL,
               telegram_id bigint,
               username text,
               display_name text,
               approved_at timestamptz,
               denied_at timestamptz,
               claimed_at timestamptz,
               created_at timestamptz NOT NULL DEFAULT now(),
               user_agent text,
               ip_address inet
           )"""
    )
    _try_exec(
        """CREATE INDEX IF NOT EXISTS idx_web_login_challenges_expiry
           ON web_login_challenges (expires_at, status)"""
    )
    # Spec item 18: design/theme choice stored per account (not per device).
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_user_ui_prefs (
               user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
               design text NOT NULL DEFAULT 'current',
               theme text NOT NULL DEFAULT 'auto',
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Spec item 6: expense categories managed in settings. Expenses keep their category as text
    # (miniapp_expenses.expense_type), so old code works unchanged on this schema.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_expense_categories (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               name text NOT NULL,
               sort_order integer NOT NULL DEFAULT 0,
               archived_at timestamptz,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_miniapp_expense_categories_name ON miniapp_expense_categories(name)")
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_expense_categories_v1'"):
        # One-time seed from the categories already used in expenses, most used first.
        _try_exec(
            """INSERT INTO miniapp_expense_categories (name, sort_order)
               SELECT expense_type, (row_number() OVER (ORDER BY count(*) DESC, expense_type))::int
               FROM miniapp_expenses
               WHERE btrim(coalesce(expense_type, '')) <> ''
               GROUP BY expense_type
               ON CONFLICT (name) DO NOTHING"""
        )
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('miniapp_expense_categories_v1', '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()"""
        )
    # Spec items 2 + 17: a model (person) groups pages; each page (row in `models`) has a platform.
    # Separate tables so `models` and the old code stay untouched (rollback = code only).
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_platforms (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               name text NOT NULL,
               sort_order integer NOT NULL DEFAULT 0,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_miniapp_platforms_name ON miniapp_platforms(name)")
    # Platform is chosen per income entry (entry_subtype of a 'standard' entry; empty = OnlyFans), like a
    # requisite. A deleted platform that has entries is only archived, so old entries keep their name.
    _try_exec("ALTER TABLE miniapp_platforms ADD COLUMN IF NOT EXISTS archived_at timestamptz")
    # miniapp_model_page_settings.platform_id: the platform of a page (owner, 2026-12-11), set in
    # Управление → Реквизиты → Площадки; NULL = OnlyFans. Income form: platform first, then its pages.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_model_groups (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               name text NOT NULL,
               created_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE UNIQUE INDEX IF NOT EXISTS ux_miniapp_model_groups_name ON miniapp_model_groups(name)")
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_model_page_settings (
               model_id uuid PRIMARY KEY REFERENCES models(id) ON DELETE CASCADE,
               platform_id uuid REFERENCES miniapp_platforms(id) ON DELETE SET NULL,
               group_id uuid REFERENCES miniapp_model_groups(id) ON DELETE SET NULL,
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Item 17, owner's rework: a group is the model (person). One payout % per group (copied to its pages,
    # which stay the payroll units), expenses can be put on the group as a whole.
    _try_exec("ALTER TABLE miniapp_model_groups ADD COLUMN IF NOT EXISTS payout_percent numeric(6,4)")
    _try_exec(
        "ALTER TABLE miniapp_expenses ADD COLUMN IF NOT EXISTS model_group_id uuid "
        "REFERENCES miniapp_model_groups(id) ON DELETE SET NULL"
    )
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_model_group_percent_v1'"):
        # One-time: groups made before this get the % their pages already share (nothing changes).
        _try_exec(
            """UPDATE miniapp_model_groups g SET payout_percent = x.pct, updated_at = now()
               FROM (SELECT s.group_id, min(ps.payout_percent) AS pct
                     FROM miniapp_model_page_settings s
                     LEFT JOIN miniapp_model_payout_settings ps ON ps.model_id = s.model_id
                     WHERE s.group_id IS NOT NULL
                     GROUP BY s.group_id
                     HAVING count(*) = count(ps.payout_percent) AND count(DISTINCT ps.payout_percent) = 1) x
               WHERE g.id = x.group_id AND g.payout_percent IS NULL"""
        )
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('miniapp_model_group_percent_v1', '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()"""
        )
    if pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_platforms_v1'") and not pg_one(
        "SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_page_platform_v1'"
    ):
        # One-time (owner, 2026-12-11): pages named "ФАНСЛИ ..."/"Fansly ..." go to Fansly, all others to OnlyFans.
        _try_exec(
            """INSERT INTO miniapp_model_page_settings (model_id, platform_id, updated_at)
               SELECT m.id,
                      CASE WHEN m.name ~* '(фансли|fansly)' THEN f.id ELSE o.id END,
                      now()
               FROM models m
               CROSS JOIN (SELECT id FROM miniapp_platforms WHERE lower(name)='onlyfans') o
               LEFT JOIN (SELECT id FROM miniapp_platforms WHERE lower(name)='fansly') f ON true
               WHERE m.is_active = true
               ON CONFLICT (model_id) DO UPDATE SET platform_id = EXCLUDED.platform_id, updated_at = now()
               WHERE miniapp_model_page_settings.platform_id IS NULL"""
        )
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('miniapp_page_platform_v1', '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()"""
        )
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_platforms_v1'"):
        # One-time seed: default platforms (Управление → Реквизиты → Площадки).
        _try_exec(
            """INSERT INTO miniapp_platforms (name, sort_order) VALUES ('OnlyFans', 1), ('Fansly', 2)
               ON CONFLICT (name) DO NOTHING"""
        )
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('miniapp_platforms_v1', '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()"""
        )
    # Spec item 26: log of money settings changes (who, when, before, after).
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_settings_log (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               setting text NOT NULL,
               subject text NOT NULL DEFAULT '',
               before_value text NOT NULL DEFAULT '',
               after_value text NOT NULL DEFAULT '',
               user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               created_at timestamptz NOT NULL DEFAULT clock_timestamp()
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_miniapp_settings_log_created ON miniapp_settings_log(created_at DESC)")
    _try_exec("ALTER TABLE miniapp_settings_log ALTER COLUMN created_at SET DEFAULT clock_timestamp()")
    # Spec item 27: roles (position + pay), people holding them (with or without app access), role payouts.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_roles (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               name text NOT NULL,
               pay_type text NOT NULL DEFAULT 'none',
               rate numeric(12,2) NOT NULL DEFAULT 0,
               percent numeric(6,4) NOT NULL DEFAULT 0,
               percent_base text NOT NULL DEFAULT 'agency',
               percent_base_id text NOT NULL DEFAULT '',
               app_access boolean NOT NULL DEFAULT false,
               permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
               sort_order integer NOT NULL DEFAULT 0,
               is_active boolean NOT NULL DEFAULT true,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_miniapp_roles_name ON miniapp_roles(lower(name)) WHERE is_active")
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_role_people (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               role_id uuid REFERENCES miniapp_roles(id) ON DELETE SET NULL,
               user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               name text NOT NULL DEFAULT '',
               telegram_username text NOT NULL DEFAULT '',
               requisites text NOT NULL DEFAULT '',
               note text NOT NULL DEFAULT '',
               is_active boolean NOT NULL DEFAULT true,
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Roles audit (2026-12-16): when a role card ends; its earlier periods stay in role payroll.
    _try_exec("ALTER TABLE miniapp_role_people ADD COLUMN IF NOT EXISTS ended_at timestamptz")
    _try_exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_miniapp_role_people_user ON miniapp_role_people(user_id) "
        "WHERE is_active AND user_id IS NOT NULL"
    )
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_role_payouts (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               person_id uuid NOT NULL REFERENCES miniapp_role_people(id) ON DELETE CASCADE,
               role_id uuid REFERENCES miniapp_roles(id) ON DELETE SET NULL,
               period_from timestamptz NOT NULL,
               period_to timestamptz NOT NULL,
               period_label text NOT NULL DEFAULT '',
               rate_amount numeric(12,2) NOT NULL DEFAULT 0,
               percent_amount numeric(12,2) NOT NULL DEFAULT 0,
               base_amount numeric(14,2) NOT NULL DEFAULT 0,
               amount numeric(12,2) NOT NULL DEFAULT 0,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               paid_at timestamptz NOT NULL DEFAULT now(),
               paid_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL
           )"""
    )
    _try_exec("CREATE UNIQUE INDEX IF NOT EXISTS uq_miniapp_role_payouts_period ON miniapp_role_payouts(person_id, period_from)")
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_role_settings (
               key text PRIMARY KEY,
               value text NOT NULL DEFAULT '',
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Spec items 4, 11, 24: agency payroll settings (commission %, split across teams) and per-operator
    # payroll flags ("Без комиссии", payout requisites for "Отправить расчёт"). Defaults change nothing.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_payroll_settings (
               key text PRIMARY KEY,
               value text NOT NULL DEFAULT '',
               updated_at timestamptz NOT NULL DEFAULT now(),
               updated_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL
           )"""
    )
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_operator_payroll_settings (
               operator_id uuid PRIMARY KEY REFERENCES operators(id) ON DELETE CASCADE,
               no_commission boolean NOT NULL DEFAULT false,
               payout_requisites text NOT NULL DEFAULT '',
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Spec item 9: fixations (закрепы) with a 7-day timer, and a once-only log for bonus reminders.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_fixations (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
               model_id uuid REFERENCES models(id) ON DELETE SET NULL,
               fan text NOT NULL,
               reached80_on date NOT NULL,
               deadline_at timestamptz NOT NULL,
               status text NOT NULL DEFAULT 'pending_new',
               new_entry_id uuid,
               confirm_entry_id uuid,
               confirm_submitted_at timestamptz,
               confirmed_at timestamptz,
               confirmed_by_decision boolean NOT NULL DEFAULT false,
               released_at timestamptz,
               decided_by_user_id uuid REFERENCES app_users(id) ON DELETE SET NULL,
               decision_comment text NOT NULL DEFAULT '',
               created_at timestamptz NOT NULL DEFAULT now(),
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_miniapp_fixations_fan ON miniapp_fixations(fan)")
    _try_exec("CREATE INDEX IF NOT EXISTS idx_miniapp_fixations_operator ON miniapp_fixations(operator_id, status)")
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_bonus_reminders (
               key text PRIMARY KEY,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    # Spec item 9: results of a closed period (basis for the payout; reopened only by the owner).
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_bonus_snapshots (
               id bigserial PRIMARY KEY,
               operator_id uuid NOT NULL,
               period_from timestamptz NOT NULL,
               period_to timestamptz NOT NULL,
               scheme text NOT NULL,
               tigers integer NOT NULL DEFAULT 0,
               confirmed integer NOT NULL DEFAULT 0,
               tiger_bonus numeric(12,2) NOT NULL DEFAULT 0,
               fix_bonus numeric(12,2) NOT NULL DEFAULT 0,
               total numeric(12,2) NOT NULL DEFAULT 0,
               data jsonb NOT NULL DEFAULT '{}'::jsonb,
               created_by_user_id uuid,
               created_at timestamptz NOT NULL DEFAULT now(),
               reopened_at timestamptz,
               reopen_reason text,
               reopened_by_user_id uuid
           )"""
    )
    _try_exec("CREATE INDEX IF NOT EXISTS idx_bonus_snapshots_period ON miniapp_bonus_snapshots (period_from, operator_id)")
    # Spec item 9 (Vlad, 2026-12-12): per-chatter choice «Считать тигриков» / «Считать закрепы»;
    # no row = the scheme of the chatter's team.
    _try_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_operator_bonus_scheme (
               operator_id uuid PRIMARY KEY,
               count_tigers boolean NOT NULL,
               count_fixes boolean NOT NULL,
               updated_by_user_id uuid,
               updated_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_late_shift_autofix_v1'"):
        # Owner, 2026-12-12: late payments count everywhere once approved. Shifts since the bonus release that
        # reached 100+/250+ only with them get their shift KPI once (the code does it by itself from now on).
        try:
            from app.services.bonus_service import autofix_late_shifts_once

            print(f"late shift autofix: {autofix_late_shifts_once()} shift(s)")
        except Exception as exc:
            print(f"late shift autofix failed: {exc}")
        _try_exec(
            """INSERT INTO miniapp_schema_meta(key, value) VALUES ('miniapp_late_shift_autofix_v1', '1')
               ON CONFLICT (key) DO NOTHING"""
        )
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_bonus_system_v1'"):
        # Bonuses go into payroll from the NEXT payroll period (the running one stays as it was agreed);
        # teams get their scheme by name once.
        from datetime import timedelta as _td

        from app.services.payroll_service import payroll_period_for

        start = payroll_period_for(payroll_period_for()["to"] + _td(seconds=2))["from"].isoformat()
        _try_exec(
            """INSERT INTO miniapp_payroll_settings(key, value) VALUES ('bonus_from', %s)
               ON CONFLICT (key) DO NOTHING""",
            (start,),
        )
        _try_exec(
            """INSERT INTO miniapp_payroll_settings(key, value) VALUES ('bonus_released_at', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"+00:00"'))
               ON CONFLICT (key) DO NOTHING"""
        )
        _try_exec(
            """UPDATE miniapp_teams SET payload_json = COALESCE(payload_json,'{}'::jsonb) ||
                   jsonb_build_object('bonus_scheme', CASE WHEN name ILIKE '%%king%%' THEN 'king' ELSE 'tiger' END)
               WHERE is_active AND (name ILIKE '%%king%%' OR name ILIKE '%%tiger%%')
                 AND COALESCE(payload_json->>'bonus_scheme','') = ''"""
        )
        try:
            from app.services.bonus_service import backfill_fixations

            backfill_fixations()
        except Exception as exc:
            print(f"[miniapp_migrations] fixation backfill skipped: {exc}")
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES ('miniapp_bonus_system_v1', '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()"""
        )
    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_role_team_leads_v1'"):
        # Roles audit (2026-12-16): a teamlead holding a role that pays a % of a team leads that team.
        try:
            from app.services.role_service import sync_all_role_team_leads

            print(f"role team leads: {sync_all_role_team_leads()} holder(s) checked")
        except Exception as exc:
            print(f"role team leads sync failed: {exc}")
        _try_exec(
            """INSERT INTO miniapp_schema_meta(key, value) VALUES ('miniapp_role_team_leads_v1', '1')
               ON CONFLICT (key) DO NOTHING"""
        )
    for key in [
        "income_screens_v1",
        "miniapp_alt_subtypes_20260429",
        "miniapp_expenses_v1",
        "miniapp_admin_settings_v1",
        "miniapp_team_goal_v1",
        "miniapp_team_goal_kpi_targets_v1",
        "miniapp_team_journal_v1",
        "miniapp_team_roster_events_v1",
        "miniapp_teams_v1",
        "miniapp_kpi_goals_v1",
        "miniapp_shifts_v1",
        "miniapp_migrations_20260429_runtime_split",
        "tgagg_mvp_v1",
        "miniapp_stage4_foundation_v1",
        "miniapp_stage4_features_v1",
        "miniapp_requisite_groups_v1",
        "miniapp_kpi_subtypes_v1",
        "miniapp_view_as_tokens_v1",
        "miniapp_browser_login_tokens_v1",
        "web_login_challenges_v1",
    ]:
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES (%s, '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()""",
            (key,),
        )

    if not pg_one("SELECT 1 AS ok FROM miniapp_schema_meta WHERE key='miniapp_shift_day_kpi_v1'"):
        # Owner, 2026-12-26: shift 100+/250+ counts by the money of the date, also without «Начать смену». Dates of
        # tiger chatters since the bonus start that were missed get their shift KPI once.
        try:
            from app.services.bonus_service import _first_shift_day, count_missed_shift_days

            first = _first_shift_day()
            print(f"missed shift days: {count_missed_shift_days(first) if first else 0} counted")
        except Exception as exc:
            print(f"missed shift days failed: {exc}")
        _try_exec(
            """INSERT INTO miniapp_schema_meta(key, value) VALUES ('miniapp_shift_day_kpi_v1', '1')
               ON CONFLICT (key) DO NOTHING"""
        )


def schema_ready() -> bool:
    row = pg_one("SELECT to_regclass('public.miniapp_admin_settings') AS admin_settings")
    return bool(row and row.get("admin_settings"))
