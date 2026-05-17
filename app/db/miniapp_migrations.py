"""Idempotent PostgreSQL migrations for Mini App runtime tables.

Run explicitly on deploy/startup, not from request handlers.
"""
import os
from uuid import uuid4

from app.db.pg import pg_exec, pg_one


def _exec(sql: str, params=None):
    return pg_exec(sql, params)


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
    for ddl in [
        "CREATE TYPE shift_submission_status AS ENUM ('draft','submitted','approved','rework')",
        "CREATE TYPE shift_assignment_status AS ENUM ('planned','approved','cancelled')",
        "CREATE TYPE shift_session_status AS ENUM ('opened','closed','rejected')",
    ]:
        _try_exec(ddl)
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
    for key in [
        "income_screens_v1",
        "miniapp_alt_subtypes_20260429",
        "miniapp_expenses_v1",
        "miniapp_admin_settings_v1",
        "miniapp_team_goal_v1",
        "miniapp_teams_v1",
        "miniapp_kpi_goals_v1",
        "miniapp_shifts_v1",
        "miniapp_migrations_20260429_runtime_split",
        "tgagg_mvp_v1",
        "miniapp_stage4_foundation_v1",
        "miniapp_stage4_features_v1",
    ]:
        _exec(
            """INSERT INTO miniapp_schema_meta(key, value)
               VALUES (%s, '1')
               ON CONFLICT (key) DO UPDATE SET value='1', updated_at=now()""",
            (key,),
        )


def schema_ready() -> bool:
    row = pg_one("SELECT to_regclass('public.miniapp_admin_settings') AS admin_settings")
    return bool(row and row.get("admin_settings"))
