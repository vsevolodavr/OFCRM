# TASK C — API Map

> Источник: reverse-engineering subagent `d1b68885-00fa-43da-8792-f747e32b017e`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

## 10. API MAP

**Source of truth (mounted):** `app/web/api_miniapp.py` registers Blueprint `api_miniapp` at prefix `/api/miniapp` (`app/web/web.py` line 27). All routes below are from `app/web/routes/*.py` `register_*_routes` functions.

**Not mounted:** `app/web/api_miniapp_legacy.py` defines duplicate inline routes but is **not** registered. It is used only as an implementation library via `app/services/income_legacy_bridge.py` for income screen/create/cancel handlers.

**Auth decorators (from `app/web/miniapp_auth.py` + `app/web/common/decorators.py`):**
| Decorator | Behavior |
|-----------|----------|
| *(none)* | Public |
| `@require_auth` | Session/`X-Telegram-Init-Data`; active `admin` or `operator` with `operator_id`; sets `g.tg_id`, `g.is_admin`, `g.operator_id`, `g.user_id`, `g.scope`, `g.admin_permissions` |
| `@require_admin` | `@require_auth` + `g.is_admin` |
| `@require_admin_permission(name)` | `@require_auth` + admin + `has_admin_permission(g.admin_permissions, name, is_owner=scope.is_owner)` → 403 `{error: "<name>_disabled"}` |

**Other inline checks:** `scope.is_owner` (agency goals), `admin_can_approve(g.user_id)` (shift/notification approve), `has_admin_permission(..., "can_manage_payroll")` inside `/payroll/summary` for admins.

---

### AUTH & SESSION

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| POST | `/api/miniapp/auth` | none | `auth_payload` → `validate_init_data`, `resolve_miniapp_access`, `resolve_scope`, `get_admin_permissions`, `consume_token` (view-as) | JSON: `init_data`/`initData`, optional `as_token`/`as` | `{ok, role, scope_role, scope, tg_id, user_id, display_name, photo_url, operator_id, admin_permissions, can_manage_admins, can_manage_payroll, can_view_other_teams, can_view_analytics, can_approve, can_delete_income}` |
| GET | `/api/miniapp/me` | `@require_auth` | inline session/`g.scope` | — | `{ok, tg_id, is_admin, display_name, operator_id, scope}` |
| GET | `/api/miniapp/bootstrap` | `@require_auth` | `bootstrap_payload` → `teams_overview_payload`, `get_scoped_operators_payload`, `get_models_payload`, `get_agency_goal_payload`, `get_team_goal_progress_payload`, `notifications_repo` | — | `{ok, role, scope, people:{operators,models}, teams, goals:{agency_goal,team_progress,team_goal}, notifications:{pending,require_action}, meta}` |

**Non-API web routes (`app/web/web.py`):**

| METHOD | PATH | AUTH | HANDLER | REQUEST | RESPONSE |
|--------|------|------|---------|---------|----------|
| GET | `/`, `/miniapp` | none | `render_template("miniapp.html")` | — | HTML |
| GET | `/auth/telegram` | none | `telegram_login` | query: `next`, `error`, `logged_out` | HTML |
| GET | `/auth/telegram/callback` | none | `establish_browser_session_from_telegram_login` | query: Telegram login fields, `next` | redirect |
| GET | `/auth/bot-login` | none | `establish_browser_session_from_bot_token` | query: `token`, `next` | redirect |
| GET/POST | `/auth/logout` | none | `clear_miniapp_session` | — | redirect |

---

### OPERATORS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/operators` | `@require_auth` | `get_operators_payload` → `operators_repo.get_active_operators_with_user` | — | `{ok, operators[]}` |
| POST | `/api/miniapp/operators` | `@require_admin` | `create_operator_payload` → `operators_repo`, `fetch_telegram_user_profile`, `seed_operator_payroll_defaults` | JSON: `telegram_id`, `display_name`, `avatar_color`, `note`, `other_contact`, `joined_at` | `{ok, operator}` |
| GET | `/api/miniapp/operators/deactivated` | `@require_admin` | `get_deactivated_operators_payload` → `list_deactivated_operators_summary`, `payroll_repo` (snapshot) | — | `{ok, operators[]}` (+ `paid_total`, `pending_total`, `pending_count`) |
| PUT | `/api/miniapp/operators/<op_id>` | `@require_admin` | `update_operator_payload` → `update_operator_dynamic` | JSON: operator fields | `{ok, operator}` |
| DELETE | `/api/miniapp/operators/<op_id>` | `@require_admin` | `deactivate_operator_payload` → `deactivate_operator_by_id` | — | `{ok}` |

---

### MODELS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/models` | `@require_auth` | `get_models_payload` → `models_repo.get_models_sorted` | — | `{ok, models[]}` |
| POST | `/api/miniapp/models` | `@require_admin` | `create_model_payload` → `insert_model`, `seed_model_payroll_defaults` | JSON: `name`, `joined_at`, `telegram_contact`, `other_contact`, `note` | `{ok, model}` |
| PUT | `/api/miniapp/models/<model_id>` | `@require_admin` | `update_model_payload` → `update_model_dynamic` | JSON: `name`, `telegram_contact`, `other_contact`, `note`, `is_active` | `{ok, model}` |
| DELETE | `/api/miniapp/models/<model_id>` | `@require_admin` | `delete_model_payload` → `deactivate_model` | — | `{ok, model}` |

---

### REQUISITES & KPI SUBTYPES

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/payment-requisites` | `@require_auth` | `get_payment_requisites_payload` → requisite repos | query: `include_inactive` (`1` if admin) | `{ok, version, groups[], requisites[]}` |
| GET | `/api/miniapp/payment-requisites/tree` | `@require_auth` | `get_payment_requisites_tree_payload` | query: `include_inactive` | `{ok, version, groups[], requisites[], tree:{buckets[]}}` |
| POST | `/api/miniapp/payment-requisite-groups` | `@require_admin` | `create_requisite_group_payload` | JSON body | `{ok, group}` |
| PUT | `/api/miniapp/payment-requisite-groups/<group_id>` | `@require_admin` | `update_requisite_group_payload` | JSON body | `{ok, group}` |
| DELETE | `/api/miniapp/payment-requisite-groups/<group_id>` | `@require_admin` | `delete_requisite_group_payload` | query: `cascade=1` | `{ok, group}` |
| POST | `/api/miniapp/payment-requisite-groups/<group_id>/restore` | `@require_admin` | `restore_requisite_group_payload` | — | `{ok, group}` |
| POST | `/api/miniapp/payment-requisites` | `@require_admin` | `create_payment_requisite_payload` | JSON: `group_id`, `payment_type`, `network`, `title`, `value`, `note`, … | `{ok, requisite}` |
| PUT | `/api/miniapp/payment-requisites/<req_id>` | `@require_admin` | `update_payment_requisite_payload` | JSON body | `{ok, requisite}` |
| DELETE | `/api/miniapp/payment-requisites/<req_id>` | `@require_admin` | `delete_payment_requisite_payload` | — | `{ok, requisite}` |
| POST | `/api/miniapp/payment-requisites/<req_id>/restore` | `@require_admin` | `restore_payment_requisite_payload` | — | `{ok, requisite}` |
| GET | `/api/miniapp/kpi-subtypes` | `@require_auth` | `get_kpi_subtypes_payload` | query: `include_inactive` | `{ok, subtypes[]}` |
| POST | `/api/miniapp/kpi-subtypes` | `@require_admin` | `create_kpi_subtype_payload` | JSON body | `{ok, subtype}` |
| PUT | `/api/miniapp/kpi-subtypes/<subtype_id>` | `@require_admin` | `update_kpi_subtype_payload` | JSON body | `{ok, subtype}` |
| DELETE | `/api/miniapp/kpi-subtypes/<subtype_id>` | `@require_admin` | `delete_kpi_subtype_payload` | — | `{ok}` |

---

### INCOME & SCREENS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| POST | `/api/miniapp/income/screens/upload` | `@require_auth` | `upload_income_screen_handler` → **legacy** `upload_income_screen` | multipart: file `screen`; form: `operator_id` (admin), `entry_type`, `entry_subtype` | `{ok, screen_token, uploaded_at, view_url}` |
| GET | `/api/miniapp/income/screens/<token>` | `@require_auth` | `view_income_screen_handler` → legacy; owner or admin check | path: `token` | file stream or `{ok:false, error}` |
| GET | `/api/miniapp/admin/screens` | `@require_admin` | `list_admin_screens_handler` → legacy `pg_fetch` on `income_entries` | query: `status` (default `all`) | `{ok, screens[]}` |
| GET | `/api/miniapp/income/late-income-bounds` | `@require_auth` | `late_income_bounds_payload` | — | `{ok, min_date, max_date, max_time, month_label, timezone, now}` |
| GET | `/api/miniapp/income` | `@require_auth` | `list_income_payload` → `income_repo` | query: `from`, `to` (YYYY-MM-DD) | `{ok, entries[]}` |
| GET | `/api/miniapp/income/summary` | `@require_auth` | `income_summary_payload` | — | `{ok, entries[], totals, meta}` |
| POST | `/api/miniapp/income` | `@require_auth` | `create_income_handler` → **legacy** `create_income` → `income_repo`, `income_split_service` | JSON: `model_name`, `entry_type`, `entry_subtype`, `amount`, `screen_token`, `submit_for_review`, `late_income`, `late_income_occurred_at`/`occurred_at`, `operator_id` (admin), `note`, `requisite_id`, `split`, `split_with_operator_id` | `{ok, entry}` or `{ok, entries[], split_group_id}` |
| POST | `/api/miniapp/income/<entry_id>/cancel` | `@require_auth` | `cancel_income_handler` → legacy `income_repo` | JSON: `comment` | `{ok}` |
| POST/DELETE | `/api/miniapp/income/<entry_id>/delete` | `@require_admin` + `pg_one(app_users)` | `hard_delete_income_payload` → `income_delete_service`, `insert_operator_notification` | path: `entry_id` | `{ok, ...}` per delete service |

---

### EXPENSES

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/expenses` | `@require_admin` | `list_expenses_payload` → `income_repo.list_expenses` | query: `month` (YYYY-MM) | `{ok, expenses[]}` |
| POST | `/api/miniapp/expenses` | `@require_admin` | `create_expense_payload` → `income_repo.create_expense` | JSON: `amount`, `type`, `social`, `model`, `comment`, `occurred_at` | `{ok, expense}` |
| POST/DELETE | `/api/miniapp/expenses/<expense_id>/delete` | `@require_admin` | `delete_expense_payload` | path: `expense_id` | `{ok}` |

---

### GOALS (agency / team / KPI)

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/agency-goal` | `@require_auth` | `get_agency_goal_payload` | — | `{ok, can_edit, agency_goal}` |
| GET | `/api/miniapp/agency-goal/history` | `@require_auth` | `get_agency_goal_history_payload` (403 if not `scope.is_owner`) | — | `{ok, items[]}` |
| POST | `/api/miniapp/agency-goal` | `@require_auth` + `scope.is_owner` | `upsert_agency_goal_payload` | JSON: `goal_amount`, `date_from`, `date_to`, optional `photo_url` | `{ok, agency_goal, can_edit}` |
| POST | `/api/miniapp/agency-goal/fix` | `@require_auth` + `scope.is_owner` | `fix_agency_goal_payload` | — | `{ok, history, snapshot, reached, expired, cleared}` |
| GET | `/api/miniapp/team-goal` | `@require_auth` | `get_team_goal_payload` | — | `{ok, team_goal, operator_targets[]}` |
| GET | `/api/miniapp/team-goal/progress` | `@require_auth` | `maybe_auto_fix_expired_goal`, `get_team_goal_progress_payload` | — | `{ok, progress, team_goal, ...}` |
| POST | `/api/miniapp/team-goal` | `@require_admin` | `upsert_team_goal_payload` | JSON: `date_from`, `date_to`, `goal_amount` or `operator_targets[]` | `{ok, team_goal, operator_targets[]}` |
| POST | `/api/miniapp/team-goal/fix` | `@require_admin` | `fix_team_goal_payload` | — | `{ok, history, snapshot, ...}` |
| GET | `/api/miniapp/team-goal/history` | `@require_admin` | `get_team_goal_history_payload` | — | `{ok, items[]}` |
| GET | `/api/miniapp/kpi-goals` | `@require_auth` | `get_kpi_goals_payload` | — | `{ok, goals[]}` |
| POST | `/api/miniapp/kpi-goals` | `@require_admin` | `save_kpi_goals_payload` | JSON: `operator_id` or `telegram_id`, `goals` map subtype→count | `{ok, goals[]}` |

---

### TEAMS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/teams` | `@require_auth` + scope | inline `pg_fetch` on `miniapp_teams` | — | `{ok, teams[]}` |
| GET | `/api/miniapp/team-dashboard` | `@require_auth` | `teams_overview_payload` → `teams_repo`, `miniapp_meta_repo` | — | `{ok, role, is_owner, agency_name, teams[], operators[], period, ...}` |
| POST | `/api/miniapp/teams` | `@require_auth` | `save_team_payload` → `teams_repo` | JSON: `id`, `name`, `color`, `avatar`, `photo_url`, `teamlead_user_id`, `operator_ids[]`, lead flags | teams overview payload + `saved_team_id`, `roster_changes` |
| PUT | `/api/miniapp/teams/reorder` | `@require_auth` | `reorder_teams_payload` | JSON: `team_ids[]` | `{ok, teams[]}` |
| PUT | `/api/miniapp/teams/<team_id>/goal` | `@require_auth` | `save_team_goal_payload` | JSON: `goal_amount`, `date_from`, `date_to`, `targets[]`, `kpi_targets` | teams overview payload |
| POST | `/api/miniapp/teams/<team_id>/goal/close` | `@require_auth` | `close_team_goal_payload` | — | overview or error |
| POST | `/api/miniapp/teams/<team_id>/disband` | `@require_auth` + owner | `disband_team_payload` | JSON: `confirm_token` | `{ok}` or `{error:"confirm_required", confirm_token}` |
| GET | `/api/miniapp/teams/archive` | `@require_auth` | `team_archive_payload` | — | `{ok, items[]}` |
| GET | `/api/miniapp/teams/roster-events` | `@require_auth` | `team_roster_events_payload` | — | `{ok, items[]}` |
| PUT | `/api/miniapp/agency-settings` | `@require_auth` + owner | `update_agency_settings_payload` | JSON: `agency_name` | `{ok, agency_name}` |

---

### PAYROLL

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/payroll/me` | `@require_auth` | `my_operator_payroll_payload` → `payroll_repo`, `operator_period_calc` | — | `{ok, payroll, payouts[]}` |
| GET | `/api/miniapp/payroll/summary` | `@require_auth` | admin: `has_admin_permission(can_manage_payroll)` + cached payroll; operator: `operator_payroll_summary_payload` | — | admin: `{ok, operators[], models[], totals, meta}`; operator: `{ok, payroll, payouts[]}` |
| GET | `/api/miniapp/payroll/operators` | `@require_admin_permission(can_manage_payroll)` | `_cached_operator_payroll_payload` → `list_operator_payroll_payload` | query: `refresh` | `{ok, operators[]}` |
| GET | `/api/miniapp/payroll/operators/<operator_id>/history` | `@require_admin_permission(can_manage_payroll)` | `operator_payout_history_payload` | — | `{ok, payouts[]}` |
| PUT | `/api/miniapp/payroll/operators/<operator_id>/payouts/<payout_id>/bonus` | `@require_admin_permission(can_manage_payroll)` | `assign_operator_payout_bonus_payload` | JSON: `bonus_mode` (`percent`/`fixed`), `bonus_value` | `{ok, payout}` |
| POST | `/api/miniapp/payroll/operators/<operator_id>/pay` | `@require_admin_permission(can_manage_payroll)` | `create_operator_payout_payload` | JSON: optional `payout_id` | `{ok, payout}` |
| GET | `/api/miniapp/payroll/operator-model-settings` | `@require_admin_permission(can_manage_payroll)` | `list_operator_model_settings_payload` | query: `operator_id` | `{ok, settings[]}` |
| PUT | `/api/miniapp/payroll/operators/<operator_id>/models/<model_id>` | `@require_admin_permission(can_manage_payroll)` | `update_operator_model_setting_payload` | JSON: `payout_percent` | `{ok, setting}` |
| GET | `/api/miniapp/payroll/models` | `@require_admin_permission(can_manage_payroll)` | `_cached_model_payroll_payload` | query: `refresh` | `{ok, models[]}` |
| PUT | `/api/miniapp/payroll/models/<model_id>` | `@require_admin_permission(can_manage_payroll)` | `update_model_payroll_payload` | JSON: `payout_percent` | `{ok, setting}` |
| GET | `/api/miniapp/payroll/models/<model_id>/history` | `@require_admin_permission(can_manage_payroll)` | `model_payout_history_payload` | — | `{ok, payouts[]}` |
| POST | `/api/miniapp/payroll/models/<model_id>/pay` | `@require_admin_permission(can_manage_payroll)` | `create_model_payout_payload` | JSON: optional `payout_id` | `{ok, payout}` |
| GET | `/api/miniapp/payroll/bulk` | `@require_admin_permission(can_manage_payroll)` | `list_bulk_payroll_payload` | query: `kind` (`operators`/`models`), `lite` | bulk list payload |
| POST | `/api/miniapp/payroll/bulk/pay` | `@require_admin_permission(can_manage_payroll)` | `bulk_pay_payouts_payload` | JSON/args: `kind`, `payout_ids[]` | `{ok, paid[], errors[]}` |
| POST | `/api/miniapp/payroll/bulk/materialize-current` | `@require_admin_permission(can_manage_payroll)` | `materialize_current_period_payout_payload` | JSON: `kind`, `entity_id`/`operator_id`/`model_id` | `{ok, payout}` |
| POST | `/api/miniapp/payroll/bulk/materialize-early-batch` | `@require_admin_permission(can_manage_payroll)` | `materialize_early_batch_payload` | JSON: `kind`, entity ids | batch result |
| POST | `/api/miniapp/payroll/bulk/cancel-early-batch` | `@require_admin_permission(can_manage_payroll)` | `cancel_early_batch_payload` | JSON: `kind`, batch refs | cancel result |

---

### SHIFTS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/shifts` | `@require_auth` | `list_shifts_payload` → `shift_repo` | query: `from`, `to` | `{ok, range, submissions[], assignments[], active_sessions[], worked_dates[]}` |
| POST | `/api/miniapp/shifts/submissions` | `@require_auth` (operator only) | `submit_shift_schedule_payload` | JSON: `dates[]` | `{ok, submission}` |
| POST | `/api/miniapp/shifts/submissions/<submission_id>/approve` | `@require_admin` + `admin_can_approve` | `resolve_shift_submission_payload` | — | `{ok, submission}` |
| POST | `/api/miniapp/shifts/submissions/<submission_id>/reject` | `@require_admin` + `admin_can_approve` | `resolve_shift_submission_payload` | JSON: `comment` | `{ok, submission}` |
| GET | `/api/miniapp/shifts/session` | `@require_auth` | `get_shift_session_payload` | — | admin: `{ok, active_sessions[]}`; operator: `{ok, session, pending_close}` |
| POST | `/api/miniapp/shifts/session/open` | `@require_auth` (operator) | `open_shift_session_payload` | — | `{ok, session, already_open?}` |
| POST | `/api/miniapp/shifts/session/close` | `@require_auth` (operator) | `close_shift_session_payload` | JSON: `screen_token` | `{ok, session}` |

---

### NOTIFICATIONS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/admin/notifications` | `@require_admin` | `admin_notifications_payload` → `notifications_repo`, `admin_settings_for_user` | query: `status` (default `new`) | `{ok, notifications[], count_new, can_approve, can_delete_income, notifications_enabled}` |
| GET | `/api/miniapp/admin/notifications/history` | `@require_admin` | `fetch_notification_history_rows` | query: `date_from`, `date_to`, `kind`, `operator_id` | `{ok, notifications[]}` |
| POST | `/api/miniapp/admin/notifications/<notif_id>/approve` | `@require_admin` + `admin_can_approve` | `approve_notification_payload` | — | action result per notification kind |
| POST | `/api/miniapp/admin/notifications/<notif_id>/reject` | `@require_admin` + `admin_can_approve` | `reject_notification_payload` | JSON: `comment` | reject result |
| POST | `/api/miniapp/admin/notifications/<notif_id>/dismiss` | `@require_admin` | `dismiss_admin_notification_payload` | — | `{ok}` |
| GET | `/api/miniapp/operator/notifications` | `@require_auth` (non-admin operator) | `operator_notifications_payload` | query: `status` (default `all`) | `{ok, notifications[], count_new}` |
| GET | `/api/miniapp/operator/notifications/history` | `@require_auth` (operator only) | `fetch_notification_history_rows` | query: `date_from`, `date_to`, `kind` | `{ok, notifications[]}` |
| POST | `/api/miniapp/operator/notifications/<notif_id>/read` | `@require_auth` | `read_operator_notification_payload` | — | `{ok}` |
| POST | `/api/miniapp/operator/notifications/read-all` | `@require_auth` | `read_all_operator_notifications_payload` | — | `{ok}` |

---

### NOTIFICATION RULES

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/notification-rules` | `@require_admin` | `list_rules_payload` → `notification_rules_repo` | — | `{ok, rules[]}` |
| POST | `/api/miniapp/notification-rules` | `@require_admin` | `save_rule_payload` | JSON: `id`, `rule_type`, `enabled`, `scope_type`, `scope_id`, `config` | `{ok, rule}` |
| DELETE | `/api/miniapp/notification-rules/<rule_id>` | `@require_admin` | `delete_rule_payload` | — | `{ok}` |
| POST | `/api/miniapp/notification-rules/dispatch/<event_id>` | `@require_admin` | `dispatch_event` | — | dispatch result |

---

### ADMIN USERS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/admin/users` | `@require_admin_permission(can_manage_admins)` | `list_admin_users_payload` → `pg_fetch` | — | `{ok, users[]}` |
| POST | `/api/miniapp/admin/users` | `@require_admin_permission(can_manage_admins)` | `create_admin_user_payload` | JSON: `telegram_id`, `role`, `display_name`, permissions fields | `{ok, user}` |
| DELETE | `/api/miniapp/admin/users/<user_id>` | `@require_admin_permission(can_manage_admins)` | `delete_admin_user_payload` | — | `{ok}` |
| PUT | `/api/miniapp/admin/users/<user_id>` | `@require_admin_permission(can_manage_admins)` | `update_admin_user_payload` | JSON: user/settings fields | `{ok, user}` |

---

### SCREENS (view models)

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/screens/stats` | `@require_auth` | `stats_screen_payload` → teams, goals, operator analytics | — | `{ok, screen:"stats", role, teams, team_progress, team_goal, operator?, meta}` + `Server-Timing` |
| GET | `/api/miniapp/screens/salary` | `@require_auth` | `salary_screen_payload` + payroll cache (admin) | query: `refresh` | `{ok, screen:"salary", payroll, operators?, models?, meta}` |
| GET | `/api/miniapp/screens/analytics` | `@require_auth` | `analytics_screen_payload` | query: `period`, `refresh` | `{ok, screen:"analytics", finance, meta}` |
| GET | `/api/miniapp/screens/income` | `@require_auth` | `income_screen_payload` | — | `{ok, screen:"income", entries, shift, requisites, kpi_subtypes, ...}` |
| GET | `/api/miniapp/screens/profile` | `@require_auth` | `profile_screen_payload` | — | `{ok, screen:"profile", ...}` |
| GET | `/api/miniapp/screens/project` | `@require_auth` | `project_screen_payload` | — | `{ok, screen:"project", ...}` |

---

### PROFILE

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/profile/summary` | `@require_auth` | `profile_summary_payload` | — | admin: `{ok, notifications, realtime, meta}`; operator: `{ok, operator, notifications, payroll, shift, calendar, ...}` |

---

### ACTIVITY / LEADERBOARD / INSIGHTS / RISK / ANALYTICS

| METHOD | PATH | AUTH | SERVICES / REPOS | REQUEST | RESPONSE |
|--------|------|------|------------------|---------|----------|
| GET | `/api/miniapp/activity/feed` | `@require_auth` | `list_activity_feed_payload` | query: `team_id`, `scope`, `limit`, `include_system`, `since` | `{ok, items[]}` |
| GET | `/api/miniapp/leaderboard` | `@require_auth` | `leaderboard_payload` → `leaderboard_repo` | query: `period`, `scope`, `team_id` | `{ok, period, scope, date_from, date_to, items[]}` |
| GET | `/api/miniapp/insights/best-checks` | `@require_auth` | `best_check_payload` → `insight_best_check_repo` | query: `team_id`, `scopes` (comma-separated) | `{ok, items[]}` |
| GET | `/api/miniapp/risk/summary` | `@require_auth` | `risk_summary_payload` → `risk_repo` | query: `team_id` | `{ok, items[]}` with risk flags |
| GET | `/api/miniapp/analytics/summary` | `@require_admin_permission(can_view_analytics)` | `analytics_summary_payload` | — | `{ok, period, entries[], totals, daily[], meta}` |
| GET | `/api/miniapp/stage4/analytics` | `@require_admin_permission(can_view_analytics)` | `analytics_payload` → `stage4_analytics_repo` | query: `period` (`day`/`week`/`month`) | `{ok, period, operators[], heatmap, ...}` |

---

### REGISTRATION WIRING (`api_miniapp.py`)

```
register_auth_routes          → auth + /me + /teams + agency/team goal reads
register_bootstrap_routes
register_screen_routes
register_operator_routes
register_model_routes
register_requisite_routes
register_income_routes
register_expense_routes
register_goal_routes
register_leaderboard_routes
register_activity_routes
register_insight_best_check_routes
register_risk_routes
register_stage4_analytics_routes
register_payroll_routes
register_profile_routes
register_shift_routes
register_team_routes
register_notification_routes
register_notification_rule_routes
register_admin_user_routes
```

**Endpoint count (mounted `/api/miniapp/*`):** **119** distinct route definitions across the modular route files above.

**Legacy note:** `api_miniapp_legacy.py` contains **52** inline `@api_miniapp.route` definitions that overlap the modular surface but omit newer endpoints (bootstrap, screens, teams CRUD, bulk payroll, notification-rules, etc.). Income upload/create/cancel still execute legacy handler code through `income_legacy_bridge.py` even though routes are declared in `income_routes.py`.

[REDACTED]
