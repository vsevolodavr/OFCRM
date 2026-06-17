# TASK B — Database Map

> Источник: reverse-engineering subagent `2cd690db-38a6-4388-9b15-459d5a3488e1`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

## 3. DATABASE MAP

**Sources searched (code only):**
| Source | Status |
|--------|--------|
| `/opt/of_bot_main/migrations/` | **NOT FOUND** |
| `/opt/of_bot_main/schema/` | **NOT FOUND** |
| `*.sql` files in repo | **NOT FOUND** |
| Primary DDL | `/opt/of_bot_main/app/db/miniapp_migrations.py` — `run_migrations()` |
| Runtime DDL duplicates | `teams_repo.ensure_team_roster_events_table()`, `ensure_team_journal_table()`; `goal_service.ensure_agency_goal_row()`; `api_miniapp_legacy._agency_goal_row()` |
| Repository SQL | `/opt/of_bot_main/app/repositories/*.py` |
| DB access layer | `/opt/of_bot_main/app/db/pg.py` |

**PostgreSQL extensions/types in code:**
- `CREATE EXTENSION IF NOT EXISTS pgcrypto` (`miniapp_migrations.py`)
- `shift_submission_status`, `shift_assignment_status`, `shift_session_status` ENUMs (`miniapp_migrations.py`)

---

### A. Core / legacy tables (no `CREATE TABLE` in repo)

These tables are referenced via FK in migrations and used extensively in repos/services. **Full column types: NOT FOUND** (no DDL in codebase).

#### `app_users`
**Columns seen in SQL (types NOT FOUND):** `id`, `telegram_id`, `role`, `display_name`, `username`, `photo_url`, `status`, `avatar_color`, `other_contact`, `note`, `created_at`, `updated_at`  
**Constraints in code:** none stated  
**Referenced by:** `operators_repo`, `miniapp_auth`, `admin_user_service`, `runtime_support_service`, `api_miniapp_legacy`, `access`, `notification_rules_repo`, `browser_login_service`, `view_as_service`, FK targets in `miniapp_migrations.py`

#### `operators`
**Columns seen in SQL:** `id`, `user_id`, `telegram_username`, `display_name`, `joined_at`, `goal_amount_month`, `salary_percent`, `bonus_percent`, `avatar_color`, `other_contact`, `note`, `is_active`, `updated_at`  
**Constraints in code:** `ON CONFLICT (telegram_username)` on insert (`operators_repo.insert_operator`)  
**Referenced by:** nearly all repos/services (income, teams, payroll, shifts, goals, risk, leaderboard, stage4, notifications, access, etc.)

#### `models`
**Columns seen in SQL:** `id`, `name`, `joined_at`, `telegram_contact`, `other_contact`, `note`, `is_active`, `updated_at`  
**Constraints in code:** `ON CONFLICT (name)` (`models_repo.insert_model`)  
**Referenced by:** `models_repo`, `income_repo`, `payroll_repo`, `payroll_service`, `api_miniapp_legacy`, tests/scripts

#### `income_entries`
**Columns seen in SQL:** `id`, `operator_id`, `model_id`, `entry_type`, `entry_subtype`, `amount`, `meta_json`, `status`, `source`, `occurred_at`, `created_at`, `updated_at`, `approved_at`, `rejected_at`  
**Status values used in code:** `'approved'`, `'pending_admin'`, `'rejected'`, `'cancel_requested'`  
**Entry types used in code:** `'standard'`, `'alt'`, `'kpi'`  
**Indexes in migrations (on existing table):** `idx_income_entries_meta_proof_token`, `idx_income_entries_status_occurred`, `idx_income_entries_operator_status_occurred`, `idx_income_entries_model_status_occurred`, `idx_income_entries_created_at_desc`, `idx_income_entries_approved_occurred` (partial `WHERE status='approved'`)  
**Referenced by:** `income_repo`, `notifications_repo`, `teams_repo`, `goals_repo`, `payroll_repo`, `payroll_service`, `leaderboard_repo`, `stage4_analytics_repo`, `risk_repo`, `insight_best_check_repo`, `shift_repo`, `activity_repo` (FK), `notification_service`, `api_miniapp_legacy`, `miniapp_summary_service`, `goal_service`

#### `income_entry_events`
**Columns seen in SQL:** `income_entry_id`, `actor_user_id`, `event_type`, `comment` (+ implied `id` from DELETE by FK)  
**Referenced by:** `income_repo`, `notifications_repo`, tests, reset scripts

#### `admin_notifications`
**Columns seen in SQL:** `id`, `type`, `related_entity_type`, `related_entity_id`, `operator_id`, `status`, `title`, `body`, `payload_json`, `created_at`, `resolved_at`, `dismissed_at`  
**Types used in code:** `type='payment_confirmation'`; `related_entity_type` values include `'income_entry'`, `'shift_submission'`, `'team_roster'`, `'operator_payout'`  
**Indexes in migrations:** `idx_admin_notifications_operator_status` on `(operator_id, status, created_at DESC)`  
**Referenced by:** `notifications_repo`, `income_repo`, `shift_repo`, `notification_service`, `runtime_support_service`, `api_miniapp_legacy`, `payroll_service`, `team_service`, `shift_service`

#### `file_assets`
**DDL in repo:** **NOT FOUND**  
**Reference:** table name listed in `/opt/of_bot_main/AI_BOOK/scripts/sync_operational_from_prod.py` (`PROD_TABLES_DATA`) only  
**Repo/service SQL:** **NOT FOUND**

---

### B. Tables defined in `miniapp_migrations.py`

#### `miniapp_schema_meta`
| Column | Type |
|--------|------|
| key | text PRIMARY KEY |
| value | text |
| updated_at | timestamptz NOT NULL DEFAULT now() |

**Repos/services:** `miniapp_meta_repo`, `api_miniapp_legacy`

---

#### `miniapp_teams`
| Column | Type |
|--------|------|
| id | uuid PK DEFAULT gen_random_uuid() |
| name | text NOT NULL |
| color | text NOT NULL DEFAULT '#2563eb' |
| is_active | boolean NOT NULL DEFAULT true |
| sort_order | integer NOT NULL DEFAULT 100 |
| created_at | timestamptz NOT NULL DEFAULT now() |
| updated_at | timestamptz NOT NULL DEFAULT now() |
| payload_json | jsonb NOT NULL DEFAULT '{}' |
| avatar | text NOT NULL DEFAULT '' (ALTER) |
| owner_user_id | uuid REFERENCES app_users(id) (ALTER) |

**Indexes:** `idx_miniapp_teams_active_name` UNIQUE on `lower(name) WHERE is_active=true`  
**Repos/services:** `teams_repo`, `access`, `activity_repo`, `leaderboard_repo`, `risk_repo`, `insight_best_check_repo`, `notification_rules_repo`, `team_service`

---

#### `miniapp_team_members`
| Column | Type |
|--------|------|
| team_id | uuid NOT NULL REFERENCES miniapp_teams(id) ON DELETE CASCADE |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| role | text NOT NULL DEFAULT 'operator' CHECK IN ('operator','teamlead') |
| is_primary | boolean NOT NULL DEFAULT true |
| joined_at | timestamptz NOT NULL DEFAULT now() |
| left_at | timestamptz |
| is_active | boolean NOT NULL DEFAULT true |
| created_at | timestamptz NOT NULL DEFAULT now() |
| updated_at | timestamptz NOT NULL DEFAULT now() |
| payload_json | jsonb NOT NULL DEFAULT '{}' |

**PK:** `(team_id, operator_id)`  
**Indexes:** `idx_team_members_one_primary_active` UNIQUE `(operator_id) WHERE is_active AND is_primary`; `idx_team_members_team_active` `(team_id, is_active, role)`  
**Repos/services:** `teams_repo`, `access`, `leaderboard_repo`, `risk_repo`, `insight_best_check_repo`, `activity_repo`, `goal_service`, `api_miniapp_legacy`

---

#### `miniapp_team_goals`
| Column | Type |
|--------|------|
| id | uuid PK DEFAULT gen_random_uuid() |
| team_id | uuid NOT NULL REFERENCES miniapp_teams(id) ON DELETE CASCADE |
| goal_amount | numeric(12,2) NOT NULL DEFAULT 0 |
| kpi_goal | integer NOT NULL DEFAULT 0 |
| date_from | date NOT NULL |
| date_to | date NOT NULL |
| status | text NOT NULL DEFAULT 'active' |
| created_by_user_id | uuid REFERENCES app_users(id) |
| updated_by_user_id | uuid REFERENCES app_users(id) |
| created_at / updated_at | timestamptz |
| payload_json | jsonb NOT NULL DEFAULT '{}' |

**Index:** `idx_team_goals_one_active` UNIQUE `(team_id) WHERE status='active'`  
**Repos/services:** `teams_repo`, `leaderboard_repo`, `risk_repo`, `api_miniapp_legacy`

---

#### `miniapp_team_goal_targets`
| Column | Type |
|--------|------|
| goal_id | uuid NOT NULL REFERENCES miniapp_team_goals(id) ON DELETE CASCADE |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| target_amount | numeric(12,2) NOT NULL DEFAULT 0 |
| target_kpi | integer NOT NULL DEFAULT 0 |
| updated_by_user_id | uuid REFERENCES app_users(id) |
| updated_at | timestamptz NOT NULL DEFAULT now() |

**PK:** `(goal_id, operator_id)`  
**Repos/services:** `teams_repo`, `api_miniapp_legacy`, `risk_repo`

---

#### `miniapp_team_goal_kpi_targets`
| Column | Type |
|--------|------|
| goal_id | uuid NOT NULL REFERENCES miniapp_team_goals(id) ON DELETE CASCADE |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| subtype | text NOT NULL |
| target_count | integer NOT NULL DEFAULT 0 CHECK >= 0 |
| updated_by_user_id | uuid REFERENCES app_users(id) ON DELETE SET NULL |
| updated_at / created_at | timestamptz |

**PK:** `(goal_id, operator_id, subtype)`  
**Indexes:** `idx_team_goal_kpi_targets_goal`, `idx_team_goal_kpi_targets_operator`  
**Repos/services:** `teams_repo`

---

#### `miniapp_team_journal`
(Same DDL in `miniapp_migrations.py` and `teams_repo.ensure_team_journal_table()`)

| Column | Type |
|--------|------|
| id | uuid PK |
| source_team_id | uuid NOT NULL |
| team_name | text NOT NULL |
| team_color | text DEFAULT '#2563eb' |
| team_avatar | text DEFAULT '' |
| created_at | timestamptz |
| closed_at | timestamptz NOT NULL DEFAULT now() |
| lifetime_days | integer DEFAULT 0 |
| standard_amount / alt_amount / total_amount | numeric(12,2) |
| kpi_count | integer |
| goals_on_time / goals_expired | integer |
| payload_json | jsonb DEFAULT '{}' |

**Indexes:** `idx_team_journal_closed_at`, `idx_team_journal_source_team`  
**Repos/services:** `teams_repo`

---

#### `miniapp_expenses`
**DDL columns:** `id uuid PK`, `amount numeric(12,2) CHECK > 0`, `expense_type text`, `comment text`, `occurred_at timestamptz`, `created_by_user_id uuid REFERENCES app_users`, `created_at`, `updated_at`, `payload_json jsonb`  
**Index:** `idx_miniapp_expenses_occurred_at`  
**Additional columns used in repo SQL (not in migration DDL):** `social_source`, `model_name` — **types NOT FOUND in CREATE TABLE**  
**Repos/services:** `income_repo`, `expense_routes`

---

#### `miniapp_admin_settings`
| Column | Type |
|--------|------|
| user_id | uuid PK REFERENCES app_users(id) ON DELETE CASCADE |
| notifications_enabled | boolean DEFAULT true |
| can_approve | boolean DEFAULT true |
| can_manage_admins | boolean (ALTER) |
| can_manage_payroll | boolean (ALTER) |
| can_view_other_teams | boolean (ALTER) |
| can_view_analytics | boolean (ALTER) |
| can_delete_income | boolean DEFAULT false (ALTER) |
| updated_at | timestamptz |
| updated_by_user_id | uuid REFERENCES app_users |

**Repos/services:** `admin_permissions`, `admin_user_service`, `runtime_support_service`, `api_miniapp_legacy`, `miniapp_auth` (via joins), tests

---

#### `miniapp_payment_requisites`
| Column | Type |
|--------|------|
| id | uuid PK |
| payment_type | text CHECK IN ('paypal','crypto','card') |
| network | text DEFAULT '' |
| title / value / note | text |
| is_active | boolean DEFAULT true |
| sort_order | integer DEFAULT 100 |
| created_by_user_id / updated_by_user_id | uuid REFERENCES app_users |
| created_at / updated_at | timestamptz |
| limit_amount | numeric(12,2) (ALTER) |
| limit_note | text (ALTER) |
| group_id | uuid REFERENCES miniapp_requisite_groups(id) ON DELETE SET NULL (ALTER) |

**Indexes:** `idx_payment_requisites_type_active`, `idx_payment_requisites_group_active`  
**Repos/services:** `requisites_repo`, `income_repo`, `requisite_service`, `api_miniapp_legacy`

---

#### `miniapp_requisite_groups`
| Column | Type |
|--------|------|
| id | uuid PK DEFAULT gen_random_uuid() |
| bucket | text CHECK IN ('onlyfans','kpi','crypto') |
| parent_id | uuid REFERENCES miniapp_requisite_groups(id) ON DELETE CASCADE |
| name | text NOT NULL |
| sort_order | integer DEFAULT 100 |
| is_active | boolean DEFAULT true |
| match_kind | text |
| match_value | text DEFAULT '' |
| created_at / updated_at | timestamptz |

**Index:** `idx_requisite_groups_bucket_parent`  
**Repos/services:** `requisites_repo`, `requisite_service`, `miniapp_migrations` seed helpers

---

#### `miniapp_kpi_subtypes`
| Column | Type |
|--------|------|
| id | uuid PK |
| external_id | text DEFAULT '' |
| label | text NOT NULL |
| icon | text DEFAULT '🎯' |
| sort_order | integer DEFAULT 100 |
| is_active | boolean DEFAULT true |
| created_at / updated_at | timestamptz |

**Index:** `idx_kpi_subtypes_external_active` UNIQUE `(external_id) WHERE external_id <> '' AND is_active`  
**Repos/services:** `kpi_subtypes_repo`

---

#### `miniapp_operator_payouts`
| Column | Type |
|--------|------|
| id | uuid PK |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| period_from / period_to | timestamptz |
| revenue_amount | numeric(12,2) DEFAULT 0 |
| base_percent / bonus_percent | numeric(6,4) DEFAULT 0 |
| base_amount / bonus_amount / total_amount | numeric(12,2) DEFAULT 0 |
| goal_amount | numeric(12,2) DEFAULT 0 |
| created_by_user_id | uuid REFERENCES app_users |
| created_at | timestamptz DEFAULT now() |
| payload_json | jsonb DEFAULT '{}' |

**Indexes:** `idx_operator_payouts_operator_created`; partial unique `idx_operator_payouts_semimonth_period`; expression index on `payload_json->>'status'`  
**Repos/services:** `payroll_repo`, `payroll_service`, `operators_repo`, `api_miniapp_legacy`

---

#### `miniapp_model_payout_settings`
| Column | Type |
|--------|------|
| model_id | uuid PK REFERENCES models(id) ON DELETE CASCADE |
| payout_percent | numeric(6,4) DEFAULT 0 |
| updated_by_user_id | uuid REFERENCES app_users |
| updated_at / created_at | timestamptz |

**Repos/services:** `payroll_repo`, `payroll_service`, `api_miniapp_legacy`

---

#### `miniapp_operator_model_payout_settings`
| Column | Type |
|--------|------|
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| model_id | uuid NOT NULL REFERENCES models(id) ON DELETE CASCADE |
| payout_percent | numeric(6,4) CHECK 0..1 |
| updated_by_user_id | uuid REFERENCES app_users |
| updated_at / created_at | timestamptz |

**PK:** `(operator_id, model_id)`  
**Repos/services:** `payroll_repo`, `payroll_service`, tests

---

#### `miniapp_model_payouts`
Same shape as operator payouts minus `base_percent/bonus_percent/base_amount/bonus_amount/goal_amount`; adds `payout_percent`.  
**Repos/services:** `payroll_repo`, `payroll_service`, `api_miniapp_legacy`

---

#### `miniapp_team_goal_settings` (legacy singleton)
| Column | Type |
|--------|------|
| id | smallint PK CHECK (id = 1) |
| goal_amount | numeric(12,2) CHECK > 0 |
| date_from / date_to | date |
| updated_by_user_id | uuid REFERENCES app_users |
| updated_at / created_at | timestamptz |

**Repos/services:** `goals_repo`, `shift_repo`, `income_repo`, `goal_service`, `api_miniapp_legacy`

---

#### `miniapp_team_goal_operator_targets`
| Column | Type |
|--------|------|
| goal_id | smallint DEFAULT 1 REFERENCES miniapp_team_goal_settings(id) ON DELETE CASCADE |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| target_amount | numeric(12,2) CHECK >= 0 |
| updated_by_user_id | uuid REFERENCES app_users |
| updated_at / created_at | timestamptz |

**PK:** `(goal_id, operator_id)`  
**Index:** `idx_team_goal_operator_targets_operator`  
**Repos/services:** `goals_repo`, `income_repo`, `shift_repo`, `goal_service`, `api_miniapp_legacy`

---

#### `miniapp_agency_goal_settings`
| Column | Type |
|--------|------|
| id | smallint PK CHECK (id = 1) |
| goal_amount | numeric(12,2) CHECK >= 0 |
| date_from / date_to | date |
| updated_by_user_id | uuid REFERENCES app_users |
| photo_url | text DEFAULT '' (ALTER) |
| updated_at / created_at | timestamptz |

**Repos/services:** `goals_repo`, `goal_service`, `api_miniapp_legacy`

---

#### `miniapp_agency_goal_history`
| Column | Type |
|--------|------|
| id | serial PK |
| goal_amount, date_from, date_to | |
| agency_total | numeric(12,2) |
| agency_pct | integer |
| standard_amount / alt_amount | numeric(12,2) (ALTER) |
| kpi_count | integer (ALTER) |
| fixed_by_user_id | uuid REFERENCES app_users |
| fixed_at | timestamptz |

**Index:** `idx_agency_goal_history_fixed_at`  
**Repos/services:** `goals_repo`, `goal_service`

---

#### `miniapp_team_goal_history`
| Column | Type |
|--------|------|
| id | serial PK |
| goal_amount, date_from, date_to | |
| team_total | numeric(12,2) |
| team_pct | integer |
| days_total / days_used / days_ahead | integer |
| operators_json | jsonb DEFAULT '[]' |
| fixed_by_user_id | uuid REFERENCES app_users |
| fixed_at / created_at | timestamptz |

**Index:** `idx_team_goal_history_fixed_at`  
**Repos/services:** `goals_repo`, `goal_service`, `api_miniapp_legacy`

---

#### `miniapp_kpi_goals`
| Column | Type |
|--------|------|
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| subtype | text NOT NULL |
| target_count | integer CHECK >= 0 |
| updated_by_user_id | uuid REFERENCES app_users |
| updated_at / created_at | timestamptz |

**PK:** `(operator_id, subtype)`  
**Repos/services:** `goals_repo`

---

#### `miniapp_goal_milestone_sent`
| Column | Type |
|--------|------|
| id | uuid PK |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| goal_date_from / goal_date_to | date |
| target_amount | numeric(12,2) |
| milestone | smallint CHECK IN (25,50,75,100) |
| template_index | smallint CHECK >= 0 |
| income_entry_id | uuid REFERENCES income_entries(id) ON DELETE SET NULL |
| sent_at | timestamptz |

**UNIQUE:** `(operator_id, goal_date_from, goal_date_to, target_amount, milestone)`  
**Repos/services:** `api_miniapp_legacy`, sync script

---

#### `miniapp_goal_milestone_template_usage`
**PK:** `(operator_id, milestone, template_index)`; FK `operator_id → operators`  
**Repos/services:** `api_miniapp_legacy`

---

#### `miniapp_goal_milestone_templates`
**PK:** `milestone smallint`; columns: `messages_json jsonb`, `updated_by_tg bigint`, `updated_at`  
**Repos/services:** `api_miniapp_legacy`, `app/bot/handlers/broadcast.py`

---

#### `shift_submissions`
| Column | Type |
|--------|------|
| id | uuid PK |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| period_start / period_end | date |
| status | shift_submission_status ENUM DEFAULT 'submitted' |
| payload_json | jsonb |
| submitted_at / approved_at | timestamptz |
| approved_by | uuid REFERENCES app_users |
| created_at / updated_at | timestamptz |

**Index:** `idx_shift_submissions_operator_period`  
**Repos/services:** `shift_repo`, `miniapp_view_models`

---

#### `shift_assignments`
| Column | Type |
|--------|------|
| id | uuid PK |
| submission_id | uuid REFERENCES shift_submissions(id) ON DELETE SET NULL |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| model_id | uuid REFERENCES models(id) ON DELETE SET NULL |
| shift_date | date |
| shift_type | text |
| status | shift_assignment_status DEFAULT 'planned' |
| created_by | uuid REFERENCES app_users |
| created_at / updated_at | timestamptz |

**Index:** `idx_shift_assignments_operator_date`  
**Repos/services:** `shift_repo`

---

#### `shift_sessions`
| Column | Type |
|--------|------|
| id | uuid PK |
| operator_id | uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE |
| shift_assignment_id | uuid REFERENCES shift_assignments(id) ON DELETE SET NULL |
| started_at / ended_at | timestamptz |
| proof_file_id | uuid |
| status | shift_session_status DEFAULT 'opened' |
| duration_minutes | integer GENERATED STORED |
| created_at / updated_at | timestamptz |
| proof_screen_token | text (ALTER) |
| close_review_status | text DEFAULT 'none' (ALTER) |
| close_review_payload_json | jsonb (ALTER) |
| close_review_requested_at / close_review_resolved_at | timestamptz (ALTER) |

**Indexes:** `idx_shift_sessions_operator_status`, `idx_shift_sessions_close_review`  
**Repos/services:** `shift_repo`, `income_repo`, `stage4_analytics_repo`, `leaderboard_repo`

---

#### `tgagg_accounts`, `tgagg_dialogs`, `tgagg_messages`, `tgagg_audit_log`, `tgagg_login_flows`
Full DDL in `miniapp_migrations.py` lines 764–851.  
**FK chain:** `tgagg_accounts` ← `tgagg_dialogs` ← `tgagg_messages`; `tgagg_audit_log` → accounts/dialogs/users; `tgagg_login_flows` → accounts  
**App-layer SQL beyond migrations:** **NOT FOUND** (DDL + data cleanup only in migrations)

---

#### `activity_events`
| Column | Type |
|--------|------|
| id | uuid PK |
| event_type | text |
| team_id | uuid REFERENCES miniapp_teams ON DELETE SET NULL |
| operator_id | uuid REFERENCES operators ON DELETE SET NULL |
| income_entry_id | uuid REFERENCES income_entries ON DELETE SET NULL |
| amount | numeric(12,2) |
| kpi_count | integer |
| payload_json | jsonb |
| dedupe_key | text |
| created_at | timestamptz |

**Indexes:** partial unique on `dedupe_key`; `idx_activity_events_created`, `idx_activity_events_team_created`  
**Repos/services:** `activity_repo`, `notification_rules_repo`

---

#### `notification_rules` / `notification_log`
Defined in migrations; used by `notification_rules_repo`, `notification_service`.  
**FK (notification_log):** `rule_id → notification_rules`, `event_id → activity_events`, `target_user_id → app_users`

---

#### `operator_daily_stats` / `operator_streaks`
Defined in migrations only.  
**Read/write SQL in app code:** **NOT FOUND**

---

#### `miniapp_team_roster_events`
Same DDL in migrations + `teams_repo.ensure_team_roster_events_table()`. No FK constraints in DDL (only uuid columns).  
**Repos/services:** `teams_repo`, `team_service` (via notifications with `related_entity_type='team_roster'`)

---

#### `miniapp_view_as_tokens` / `miniapp_browser_login_tokens`
Token tables with FK to `app_users`.  
**Repos/services:** `view_as_service`, `browser_login_service`

---

### C. Text ER (FK/JOIN visible in code only)

```
app_users ──< operators (operators.user_id = app_users.id)
app_users ──< miniapp_admin_settings (user_id PK/FK)
app_users ──< miniapp_teams (owner_user_id)

operators ──< income_entries (operator_id)
models    ──< income_entries (model_id)
income_entries ──< income_entry_events (income_entry_id)
income_entries ──< admin_notifications (related_entity_id when related_entity_type='income_entry')
income_entries ──< activity_events (income_entry_id)
income_entries ──< miniapp_goal_milestone_sent (income_entry_id)

miniapp_teams ──< miniapp_team_members (team_id)
operators     ──< miniapp_team_members (operator_id)
miniapp_teams ──< miniapp_team_goals (team_id)
miniapp_team_goals ──< miniapp_team_goal_targets (goal_id)
miniapp_team_goals ──< miniapp_team_goal_kpi_targets (goal_id)

miniapp_team_goal_settings ──< miniapp_team_goal_operator_targets (goal_id=1)

operators ──< miniapp_operator_payouts
models    ──< miniapp_model_payouts
operators + models ──< miniapp_operator_model_payout_settings (composite PK)
models    ──< miniapp_model_payout_settings

operators ──< shift_submissions ──< shift_assignments ──< shift_sessions
models    ──< shift_assignments (optional model_id)

miniapp_requisite_groups ──< miniapp_payment_requisites (group_id)
miniapp_requisite_groups ──< miniapp_requisite_groups (parent_id self-FK)

tgagg_accounts ──< tgagg_dialogs ──< tgagg_messages
tgagg_accounts ──< tgagg_login_flows

activity_events ──< notification_log (event_id)
notification_rules ──< notification_log (rule_id)
```

**JOIN-only (no FK in DDL):**
- `income_entries` JOIN `miniapp_team_goal_operator_targets` ON `operator_id` AND `goal_id=1` (`income_repo`, `goals_repo`, `shift_repo`, `goal_service`)
- `miniapp_team_roster_events.team_id` JOIN `miniapp_teams.id` (no FK in CREATE TABLE)
- `miniapp_team_journal.source_team_id` — no FK in DDL

---

## PHASE 3 — Domain entities → DB fields

| Entity | DB table(s) | Key fields (from code) | Create | Update | Delete |
|--------|-------------|------------------------|--------|--------|--------|
| **User / Admin** | `app_users`, `miniapp_admin_settings` | `telegram_id`, `role`, `display_name`, permissions flags | `operators_repo.create_operator_app_user`, `admin_user_service.create_admin_user_payload`, `api_miniapp_legacy` | `admin_user_service`, `miniapp_auth`, `operators_repo.activate_operator_app_user` | soft: `status='disabled'` |
| **Operator** | `operators` (+ optional `app_users`) | `user_id`, `telegram_username`, `display_name`, `salary_percent`, `bonus_percent`, `goal_amount_month`, `is_active` | `operators_repo.insert_operator`, `operator_service.create_operator_payload` | `operators_repo.update_operator_dynamic`, `upsert_operator_by_user_id` | `deactivate_operator_by_id` (is_active=false) |
| **Model** | `models` | `name`, `joined_at`, `telegram_contact`, `is_active` | `models_repo.insert_model` | `models_repo.update_model_dynamic` | `deactivate_model` |
| **IncomeEntry** | `income_entries`, `income_entry_events` | `operator_id`, `model_id`, `entry_type`, `entry_subtype`, `amount`, `status`, `meta_json`, `occurred_at` | `income_repo.insert_income_entry` (+ event) | `set_income_status`, approve/reject in `notifications_repo` | `notifications_repo.delete_income_entry` (+ events) |
| **AdminNotification** | `admin_notifications` | `type`, `related_entity_type/id`, `operator_id`, `status`, `payload_json` | `income_repo`, `shift_repo`, `runtime_support_service`, `payroll_service` | approve/reject/dismiss in `notifications_repo`, `notification_service` | `delete_admin_notification`, cascade on income delete |
| **Team** | `miniapp_teams`, `miniapp_team_members` | `name`, `color`, `avatar`, `owner_user_id`, member `role/is_primary` | `teams_repo` INSERT team/members | `teams_repo` UPDATE team/members | soft-close team, journal insert |
| **TeamGoal (per-team)** | `miniapp_team_goals`, `miniapp_team_goal_targets`, `miniapp_team_goal_kpi_targets` | `goal_amount`, `kpi_goal`, `date_from/to`, per-operator targets | `teams_repo` | `teams_repo` upsert targets | status change / DELETE targets |
| **TeamGoal (legacy singleton)** | `miniapp_team_goal_settings`, `miniapp_team_goal_operator_targets` | singleton `id=1`, operator `target_amount` | `goals_repo.upsert_team_goal_settings` | same | `goals_repo.clear_*`, `goal_service` |
| **AgencyGoal** | `miniapp_agency_goal_settings`, `miniapp_agency_goal_history` | `goal_amount`, `date_from/to`, `photo_url` | migration seed + `ensure_agency_goal_row` | `goals_repo.upsert_agency_goal_settings` | history INSERT on close; reset via `reset_agency_goal_amount` |
| **KpiGoal** | `miniapp_kpi_goals`, `miniapp_kpi_subtypes` | `operator_id`, `subtype`, `target_count` | `goals_repo.upsert_kpi_goal`, subtype seed in migrations | `goals_repo`, `kpi_subtypes_repo` | `delete_kpi_goal`, deactivate subtype |
| **Expense** | `miniapp_expenses` | `amount`, `expense_type`, `social_source`, `model_name`, `occurred_at` | `income_repo.create_expense` | **NOT FOUND** | `income_repo.delete_expense` |
| **PaymentRequisite** | `miniapp_payment_requisites`, `miniapp_requisite_groups` | `payment_type`, `network`, `value`, `group_id`, tree `bucket/parent_id` | `requisites_repo.insert_*` | `requisites_repo.update_*`, cascade deactivate | deactivate (not hard delete) |
| **OperatorPayout** | `miniapp_operator_payouts` | `period_from/to`, amounts, `payload_json.status` | `payroll_service`, `api_miniapp_legacy` | mark paid, update amounts | delete pending by early_batch |
| **ModelPayout** | `miniapp_model_payouts`, settings tables | `payout_percent`, `revenue_amount`, `total_amount` | `payroll_service` | same pattern as operator | same |
| **ShiftSubmission** | `shift_submissions`, `shift_assignments`, `shift_sessions` | ENUM statuses, `shift_date`, session `duration_minutes` | `shift_repo` INSERT | approve/reject flows in `shift_repo`, `shift_service` | operational reset scripts |
| **ActivityEvent** | `activity_events` | `event_type`, `dedupe_key`, amounts | `activity_repo.add_event` | **NOT FOUND** | **NOT FOUND** |
| **NotificationRule** | `notification_rules`, `notification_log` | `rule_type`, `config_json`, anti-spam log | migration seed + `notification_rules_repo.upsert_rule` | update rule | `delete_rule` |
| **TeamRosterEvent** | `miniapp_team_roster_events` | `event_type`, `team_id`, `operator_id`, `payload_json` | `teams_repo.insert_team_roster_event` | **NOT FOUND** | **NOT FOUND** |
| **TeamJournal** | `miniapp_team_journal` | archived team metrics snapshot | `teams_repo` INSERT on team close | **NOT FOUND** | reset scripts |
| **ViewAsToken / BrowserLoginToken** | `miniapp_view_as_tokens`, `miniapp_browser_login_tokens` | `token`, `owner_tg`, `expires_at`, `used_at` | `view_as_service`, `browser_login_service` | mark used | expiry index only |
| **TgAgg** (accounts/dialogs/messages) | `tgagg_*` | per migration DDL | migrations only | migrations cleanup SQL | migrations DELETE |
| **FileAsset** | `file_assets` (name only) | **NOT FOUND** | **NOT FOUND** | **NOT FOUND** | sync script copies data |
| **OperatorDailyStats / Streaks** | `operator_daily_stats`, `operator_streaks` | DDL only | **NOT FOUND** | **NOT FOUND** | **NOT FOUND** |
| **SchemaMeta** | `miniapp_schema_meta` | `key`, `value` | migrations INSERT keys | `miniapp_meta_repo.upsert_meta_value` | **NOT FOUND** |

---

### Summary notes (code-confirmed)

1. **Two parallel goal systems:** per-team (`miniapp_team_goals/*`) and legacy singleton (`miniapp_team_goal_settings` with `goal_id=1`) both actively queried.
2. **`miniapp_expenses.social_source` / `model_name`:** used in `income_repo` but absent from migration `CREATE TABLE` — column types/constraints **NOT FOUND** in repo DDL.
3. **Core schema (`app_users`, `operators`, `models`, `income_entries`, etc.)** predates this repo's migrations; full DDL **NOT FOUND** in `/opt/of_bot_main`.
4. **`operator_daily_stats` / `operator_streaks` / `file_assets`:** tables exist by name (migrations or sync scripts) but application read/write paths are **NOT FOUND** (except sync/reset tooling for `file_assets`).

[REDACTED]
