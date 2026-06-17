# TASK A + L — Architecture & Module Dependencies

> Источник: reverse-engineering subagent `d8dd69e2-9509-465e-9e72-1766afacebdd`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

# Phase 1 Discovery — `/opt/of_bot_main`

Code-confirmed facts only. Paths are absolute.

---

## A. Architecture

### A1. Folder tree (top-level + key subdirs)

| Path | Purpose (code-confirmed) |
|------|--------------------------|
| `/opt/of_bot_main/` | Project root |
| `app/` | Main Python package — docstring: `"OF Bot application package."` (`app/__init__.py`) |
| `app/bot/` | Telegram bot assembly (`app/bot/app.py`: `build_app()`, `main()`) |
| `app/bot/handlers/` | Bot command/message handlers (6 files: `start`, `app_open`, `web_login`, `view_as`, `broadcast`, `misc`) |
| `app/web/` | Flask web + Mini App API |
| `app/web/routes/` | Blueprint route modules (23 `.py` files); registered from `app/web/api_miniapp.py` |
| `app/web/common/` | Shared web helpers: `decorators.py`, `responses.py`, `timing.py` |
| `app/web/static/miniapp/` | Mini App frontend JS/CSS (64 files; `main.js`, `router.js`, `api/*`, `views/*`, `state/*`) |
| `app/services/` | Business logic layer (32 `.py` files) |
| `app/repositories/` | DB access layer (18 `.py` files); docstring: `"Repository layer for Mini App refactor slices."` |
| `app/db/` | PostgreSQL connection + migrations (`pg.py`, `miniapp_migrations.py`, `date_range.py`) |
| `app/config.py` | Central env loading (docstring states all env should live here) |
| `app/integrations/` | Placeholder for external service clients; README describes pattern; **no client modules present** (only `__init__.py`, `README.md`) |
| `app/plugins/` | Placeholder — docstring: `"Optional OFBOT plugin modules."` (only `__init__.py`) |
| `app/i18n/` | Localization — docstring: `"i18n: одна функция s(uid|lang, key, **kw). Используется и ботом, и вебом."` |
| `app/utils/` | `periods.py`, `fmt.py` |
| `templates/` | Flask HTML: `miniapp.html`, `telegram_login.html` |
| `main_web.py` | Web entry point (docstring: `"Flask web server entry point for the Telegram Mini App."`) |
| `main_bot.py` | Bot entry point (docstring: `"Точка входа — Telegram-бот."`) |
| `scripts/` | Runtime ops scripts (OCR, miniapp asset guard, notifications) |
| `systemd/` | Unit files: `of_web.service`, `of_bot.service` |
| `tests/` | 7 test modules + `test_architecture_invariants.py` |
| `AI_BOOK/` | AI/ops documentation + manual scripts (README: **not auto-run**) |
| `AI_BOOK/scripts/` | Manual ops: migrations, smoke, prod sync (16 files) |
| `storage/` | Runtime data (miniapp snapshots, logs) — present on disk |
| `venv/`, `ocr_venv/` | Python virtualenvs (present on disk) |
| `docs/` | `remaining_legacy_vm_migration.md` |
| `static/` (root) | **Empty** (0 files). Test invariant requires no duplicate `static/miniapp/` at root |

**STATUS: NOT FOUND** — root `README.md` (only `AI_BOOK/README.md`, `app/integrations/README.md`, `app/web/static/miniapp/views/README.md` exist).

---

### A2. Entry points

| Entry | File | What it does |
|-------|------|--------------|
| **Web (primary)** | `main_web.py:17-20` | `load_dotenv`, `run_migrations()`, imports `app` from `app.web.web`, runs `app.run(host="0.0.0.0", port=WEB_PORT)` |
| **Flask app factory** | `app/web/web.py:22-27` | Creates `Flask(__name__)`, sets `secret_key`, `ProxyFix`, registers blueprint `api_miniapp`, defines `/`, `/miniapp`, `/auth/*` routes |
| **Flask `__main__` alt** | `app/web/web.py:112-117` | Also runs migrations + `app.run` when executed directly |
| **WSGI object** | `app/web/web.py:22` | Flask instance named `app`; `app.wsgi_app = ProxyFix(...)` at line 24. **No separate `wsgi.py` file — STATUS: NOT FOUND** |
| **Bot** | `main_bot.py:4-5` | Calls `app.bot.app.main()` |
| **Bot assembly** | `app/bot/app.py:34-54` | `build_app()` → `Application.builder().token(BOT_TOKEN).post_init(...).build()`; `main()` → `app.run_polling(drop_pending_updates=True)` |
| **DB migrations (startup)** | `main_web.py:12-18` | `from app.db.miniapp_migrations import run_migrations` |
| **DB migrations (standalone)** | `AI_BOOK/scripts/run_miniapp_migrations.py:15-18` | `run_migrations()` + `close_pool()` |
| **OCR scripts** | `scripts/ocr_wake_proxy.py`, `scripts/ocr_paddle_service.py`, `scripts/ocr_paddle_runner.py` | Each has `if __name__ == "__main__"` |
| **Asset guard** | `scripts/check_miniapp_assets.py:283` | `if __name__ == "__main__"` |
| **systemd (in repo)** | `systemd/of_web.service:10` | `ExecStart=/opt/of_bot/venv/bin/python main_web.py` |
| | `systemd/of_bot.service:10` | `ExecStart=/opt/of_bot/venv/bin/python main_bot.py` |

**Note:** systemd unit files reference `WorkingDirectory=/opt/of_bot` and `EnvironmentFile=/opt/of_bot/.env`, not `/opt/of_bot_main` — confirmed in `systemd/of_web.service:8-10`, `systemd/of_bot.service:8-10`.

**Cron:** **STATUS: NOT FOUND** — no cron definitions in repo. `scripts/install_miniapp_guard.sh` generates systemd **timers** (15min asset watchdog, hourly snapshot, daily drift report) when executed; those unit files are not committed to the repo.

---

### A3. Config files and environment variables

#### Config files (present in repo)

| File | Role |
|------|------|
| `app/config.py` | Central env loader via `load_dotenv()` + `os.getenv()` |
| `.env.example` | Template (documents `BOT_TOKEN`, `SUPER_ADMIN_IDS`, `MINI_APP_URL`, `WEB_APP_URL`, `WEB_SECRET`, `WEB_PORT`, `DB_PATH`, integration tokens) |
| `.env` | Present on disk (not summarized here — secrets) |
| `systemd/of_web.service`, `systemd/of_bot.service` | `EnvironmentFile=/opt/of_bot/.env` |

#### Env vars referenced in Python application code (`os.getenv` / `os.environ`)

| Variable | File(s) |
|----------|---------|
| `BOT_TOKEN` | `app/config.py:16`, `app/web/miniapp_auth.py:33`, `app/web/web.py:50`, `app/web/api_miniapp_legacy.py:87`, `app/services/runtime_support_service.py:21`, `app/services/notification_rules_service.py:88` |
| `SUPER_ADMIN_IDS` | `app/config.py:17`, `app/web/api_miniapp_legacy.py:89` |
| `DATABASE_URL` | `app/config.py:20`, `app/db/pg.py:12`, `app/bot/handlers/broadcast.py:25` |
| `PG_POOL_MIN`, `PG_POOL_MAX` | `app/config.py:21-22` |
| `WEB_HOST`, `WEB_PORT`, `WEB_SECRET` | `app/config.py:25-27`, `main_web.py:19`, `app/web/web.py:23,116`, `app/web/snapshot_cache.py:175` |
| `CRYPTOBOT_TOKEN`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | `app/config.py:32-34` |
| `MINI_APP_URL`, `MINI_APP_VERSION` | `app/bot/keyboards.py:9-10`, `app/web/web.py:31`, `app/web/api_miniapp_legacy.py:88,765`, `app/services/runtime_support_service.py:22,133` |
| `PAYROLL_TIMEZONE` | `app/web/api_miniapp_legacy.py:90`, `app/services/payroll_service.py:17` |
| `MINIAPP_STORAGE_DIR` | `app/web/api_miniapp_legacy.py:93`, `app/services/runtime_support_service.py:24` |
| `MINIAPP_SCREEN_RETENTION_DAYS` | `app/web/api_miniapp_legacy.py:96` |
| `PADDLE_OCR_PYTHON`, `PADDLE_OCR_RUNNER`, `PADDLE_OCR_URL` | `app/web/api_miniapp_legacy.py:106-108` |
| `TELEGRAM_LOGIN_MAX_AGE_SECONDS` | `app/web/miniapp_auth.py:23` |
| `TELEGRAM_LOGIN_BOT_USERNAME`, `BOT_USERNAME` | `app/web/miniapp_auth.py:25-26` |
| `MINIAPP_SNAPSHOT_CACHE_DIR`, `PAYROLL_CACHE_DIR`, `MINIAPP_SNAPSHOT_FRESH_SECONDS`, `MINIAPP_SNAPSHOT_STALE_SECONDS`, `MINIAPP_SNAPSHOT_WARM_DEBOUNCE`, `MINIAPP_SNAPSHOT_CACHE`, `MINIAPP_STARTUP_WARM_COOKIE` | `app/web/snapshot_cache.py:18-26,358` |
| `PAYROLL_WARM_CACHE`, `PAYROLL_WARM_CACHE_DELAY`, `MINIAPP_SNAPSHOT_WARM_DELAY` | `app/web/web.py:43-46` |
| `PAYROLL_CACHE_TTL_SECONDS` | `app/web/routes/payroll_routes.py:45` |
| `MINIAPP_MIGRATION_VERBOSE` | `app/db/miniapp_migrations.py:126` |
| `OCR_PROXY_HOST`, `OCR_PROXY_PORT`, `OCR_BACKEND_PORT`, `OCR_WAKE_UNTIL_FILE`, `OCR_WAKE_SECONDS`, `OCR_START_TIMEOUT`, `OCR_SYSTEMD_UNIT`, `OCR_ALLOWED_IPS` | `scripts/ocr_wake_proxy.py:15-26` |
| `OCR_LISTEN_PORT` | `scripts/ocr_paddle_service.py:125` |
| `TG_AGG_DISABLE_BACKGROUND_WORKER` | `tests/test_business_flows.py:9`, `AI_BOOK/scripts/staging_smoke.py:20`, `AI_BOOK/scripts/smoke_teams_payroll_goals.py:28` |

#### Env vars in `.env.example` but **not referenced in app Python code**

| Variable | Status |
|----------|--------|
| `DB_PATH` | Only in `.env.example:15` and `AI_BOOK/scripts/clone_customer.sh:114` — **not used by runtime Python modules** |
| `WEB_APP_URL` | Only in `.env.example:10` and `AI_BOOK/scripts/clone_customer.sh` — **not used by runtime Python modules** |

#### Env vars in ops scripts only (not `app/`)

`PROD_DATABASE_URL`, `CLONE_DATABASE_URL`, `PGPASSWORD`, `PROD_ROOT`, `CLONE_DB_NAME`, etc. — in `AI_BOOK/scripts/*`.

#### Config drift (code-confirmed)

`app/config.py:3` states: *"Больше нигде os.getenv() быть не должно."* — **violated** by at least: `app/web/web.py`, `app/web/miniapp_auth.py`, `app/web/snapshot_cache.py`, `app/bot/keyboards.py`, `app/services/payroll_service.py`, `app/services/runtime_support_service.py`, `app/services/notification_rules_service.py`, `app/web/api_miniapp_legacy.py`, `app/web/routes/payroll_routes.py`, `app/db/miniapp_migrations.py`, `app/bot/handlers/broadcast.py`.

---

### A4. Build / deploy

| Artifact | Status |
|----------|--------|
| `requirements.txt` | **Present** — `python-telegram-bot==20.7`, `flask>=3.0.0`, `python-dotenv>=1.0.0`, `telethon>=1.36.0`, `psycopg2-binary>=2.9.9` |
| `Dockerfile` | **NOT FOUND** |
| `docker-compose*` | **NOT FOUND** |
| `.github/` CI | **NOT FOUND** (directory absent) |
| `Makefile` | **NOT FOUND** |
| `systemd/of_web.service`, `systemd/of_bot.service` | **Present** — Type=simple, Restart=always |
| `scripts/install_miniapp_guard.sh` | Installs systemd drop-in + timers for miniapp asset guard (not committed as unit files) |
| `pyproject.toml` / `setup.py` | **NOT FOUND** |

---

### A5. Backend layering: routes → services → repositories

#### Blueprint wiring

`app/web/api_miniapp.py:27-49` — Blueprint `api_miniapp` at `/api/miniapp`, registers 20 route modules.

#### Route modules (23 files in `app/web/routes/`)

`auth_routes`, `bootstrap_routes`, `screen_routes`, `operator_routes`, `model_routes`, `requisite_routes`, `income_routes`, `expense_routes`, `goal_routes`, `leaderboard_routes`, `activity_routes`, `insight_best_check_routes`, `risk_routes`, `stage4_analytics_routes`, `payroll_routes`, `profile_routes`, `shift_routes`, `team_routes`, `notification_routes`, `notification_rule_routes`, `admin_user_routes`, `miniapp_read`, `miniapp_goal_read`

#### Service modules (32 files in `app/services/`)

`access`, `activity_service`, `admin_bot_message_service`, `admin_permissions`, `admin_user_service`, `auth`, `bootstrap_service`, `browser_login_service`, `goal_service`, `income_delete_service`, `income_legacy_bridge`, `income_service`, `income_split_service`, `insight_best_check_service`, `kpi_subtype_service`, `leaderboard_service`, `miniapp_summary_service`, `miniapp_view_models`, `model_service`, `notification_rules_service`, `notification_service`, `operator_service`, `payroll_service`, `requisite_service`, `risk_service`, `runtime_support_service`, `screen_view_cache`, `shift_service`, `stage4_analytics_service`, `team_service`, `view_as_service`

#### Repository modules (17 repos in `app/repositories/`)

`activity_repo`, `goals_repo`, `income_repo`, `insight_best_check_repo`, `kpi_subtypes_repo`, `leaderboard_repo`, `miniapp_meta_repo`, `models_repo`, `notification_rules_repo`, `notifications_repo`, `operators_repo`, `payroll_repo`, `requisites_repo`, `risk_repo`, `shift_repo`, `stage4_analytics_repo`, `teams_repo`

All repositories import only `app.db.pg` and/or `app.db.date_range` (confirmed via grep on `app/repositories/*.py`).

#### DB layer

`app/db/pg.py` — `ThreadedConnectionPool`, `pg_conn`, `pg_fetch`, `pg_exec`, `pg_one`; reads `DATABASE_URL`, `PG_POOL_MIN`, `PG_POOL_MAX` from `app.config`.

`app/db/miniapp_migrations.py` — idempotent PostgreSQL migrations; docstring: *"Run explicitly on deploy/startup, not from request handlers."*

#### Route → service mapping (standard pattern)

| Route module | Service(s) imported |
|--------------|---------------------|
| `bootstrap_routes.py` | `bootstrap_service.bootstrap_payload` |
| `team_routes.py` | `team_service.*` |
| `payroll_routes.py` | `payroll_service.*`, `miniapp_summary_service.*` |
| `income_routes.py` | `income_service`, `income_delete_service`, `income_legacy_bridge`, `miniapp_summary_service`, `payroll_service`, `runtime_support_service` |
| `goal_routes.py` | `goal_service.*` |
| `shift_routes.py` | `shift_service.*`, `runtime_support_service.*` |
| `notification_routes.py` | `notification_service.*`, `runtime_support_service.*`, `shift_service.*` |
| `screen_routes.py` | `miniapp_view_models.*` |
| `auth_routes.py` | `goal_service.maybe_auto_fix_expired_goal`, `miniapp_auth.auth_payload` |
| `admin_user_routes.py` | `admin_user_service.*` |
| *(others follow same pattern — services only)* | |

#### Layer violations (routes bypassing services)

| Route module | Direct import |
|--------------|---------------|
| `payroll_routes.py:9` | `app.repositories.operators_repo.list_active_operators` |
| `operator_routes.py:12` | `app.repositories.payroll_repo` |
| `auth_routes.py:3` | `app.db.pg.pg_fetch` |
| `income_routes.py:3` | `app.db.pg.pg_one` |
| `expense_routes.py:5` | `app.db.pg.pg_one` |

#### Legacy bridge (income)

`app/services/income_legacy_bridge.py:7-12` imports from `app.web.api_miniapp_legacy` — used by `income_routes.py:5-10`.

`app/web/api_miniapp_legacy.py` is **not registered as a Flask blueprint** (confirmed: `app/web/web.py:9` imports only `api_miniapp`; `api_miniapp.py` has no legacy import).

`tests/test_architecture_invariants.py:18-33` asserts only these modules may import `api_miniapp_legacy`:
- `app/services/income_legacy_bridge.py`
- `app/services/runtime_support_service.py`
- `app/web/api_miniapp_legacy.py`

---

### A6. Auth: `miniapp_auth` + access scope

#### Auth module: `app/web/miniapp_auth.py`

| Function | Role |
|----------|------|
| `validate_init_data` (192-209) | HMAC validation of Telegram WebApp `initData` using `BOT_TOKEN` |
| `validate_telegram_login_data` (233-273) | HMAC validation of Telegram Login Widget data |
| `resolve_miniapp_access` (58-86) | DB lookup: `app_users` by `telegram_id`; roles `admin`/`operator`; checks `operators` table |
| `apply_miniapp_session` (89-103) | Writes Flask session keys: `ma_tg_id`, `ma_user_id`, `ma_is_admin`, etc. |
| `restore_session_from_init_data` (285-303) | Restores session from `X-Telegram-Init-Data` header |
| `establish_browser_session_from_telegram_login` (358-373) | Browser login via Telegram Login Widget |
| `establish_browser_session_from_bot_token` (376-389) | Browser login via one-time token from `browser_login_service` |
| `resolve_authenticated_user` (392-458) | Resolves user for request; supports view-as via `X-MiniApp-View-As-Token` |
| `auth_payload` (496-545) | POST `/auth` handler logic; builds response with scope + permissions |
| `require_auth` (560-569) | Built from `build_require_auth` in `decorators.py` |
| `require_admin` (571) | Built from `build_require_admin` |
| `require_admin_permission` (572) | Built from `build_require_admin_permission` |

#### Web auth routes (outside blueprint)

`app/web/web.py:71-109` — `/auth/telegram`, `/auth/telegram/callback`, `/auth/bot-login`, `/auth/logout`

#### Decorators: `app/web/common/decorators.py`

`build_require_auth` (11-85):
- Calls `resolve_user_fn()` → sets `g.tg_id`, `g.is_admin`, `g.operator_id`, `g.user_id`, `g.scope = resolve_scope(...)`, `g.admin_permissions`

`build_require_admin` (88-99): requires `g.is_admin`

`build_require_admin_permission` (102-123): checks `has_admin_permission(g.admin_permissions, permission_name, is_owner=g.scope.is_owner)`

#### Access scope: `app/services/access.py`

`AccessScope` dataclass (19-39): fields `user_id`, `telegram_id`, `role`, `operator_id`, `is_owner`, `is_admin`, `is_teamlead`, `own_team_ids`, `visible_team_ids`, `editable_team_ids`, `can_view_all_teams`, `can_edit_all_teams`

`OWNER_TELEGRAM_IDS` (16): `{8325953717, 8308807528, 5521486242}`

`resolve_scope(user, operator_id)` (72-134):
- Reads `miniapp_team_members`, `miniapp_teams`, `operators`
- Uses `teams_repo.list_team_ids_for_teamlead_user` for admin teamlead mapping
- Admin role → `scope.role` = `"owner"` if `is_owner` else `"teamlead"`
- Operator role → `scope.role` = `"operator"`; `visible_team_ids` = `own_team_ids`

#### Admin permissions: `app/services/admin_permissions.py`

Fields (5-13): `notifications_enabled`, `can_approve`, `can_manage_admins`, `can_manage_payroll`, `can_view_other_teams`, `can_view_analytics`, `can_delete_income`

`has_admin_permission` (95-107): owners (`is_owner=True`) always return `True`

#### View-as (impersonation)

`app/services/view_as_service.py:12` — `VIEW_AS_ALLOWED_TG = {8325953717}`

`can_use_view_as` (16-20): checks owner tg in `VIEW_AS_ALLOWED_TG`

Used by `miniapp_auth.auth_payload` (500-516, 529-540) and bot handler `app/bot/handlers/view_as.py`

#### Bot-side auth (separate from miniapp_auth)

`app/services/auth.py:11-31` — `is_admin(uid)`, `is_auth(uid)` query `app_users` + `operators`

Used by bot handlers (`start.py`, `app_open.py`, `broadcast.py`, etc.)

#### Route auth decorators usage (sample)

| Decorator | Route files using it |
|-----------|---------------------|
| `require_auth` | All route modules except `expense_routes` (admin-only) and `notification_rule_routes` |
| `require_admin` | `income_routes`, `notification_routes`, `operator_routes`, `model_routes`, `requisite_routes`, `shift_routes`, `goal_routes`, `expense_routes`, `notification_rule_routes` |
| `require_admin_permission(...)` | `payroll_routes`, `stage4_analytics_routes`, `admin_user_routes` |

---

## L. Module dependencies (key import chains)

### L1. Web startup chain

```
main_web.py
  → app.db.miniapp_migrations.run_migrations
  → app.web.web.app (Flask instance)
      → app.web.api_miniapp.api_miniapp (Blueprint)
          → app.web.routes.*.register_*_routes
      → app.web.snapshot_cache (before_request/after_request)
      → app.web.miniapp_auth (session routes)
      → app.web.routes.payroll_routes.warm_payroll_cache_background
```

Citations: `main_web.py:12-13`, `app/web/web.py:9-27`, `app/web/api_miniapp.py:5-49`

### L2. Request auth chain

```
route handler
  → @require_auth (miniapp_auth.py:560)
    → build_require_auth (decorators.py:21)
      → resolve_authenticated_user (miniapp_auth.py:392)
        → app.db.pg.pg_one
        → app.services.view_as_service.resolve_session_token
        → app.services.browser_login_service.consume_browser_login_token
      → resolve_scope (access.py:72)
        → app.repositories.teams_repo
        → app.services.admin_permissions.get_admin_permissions
```

### L3. Standard API chain (example: teams)

```
app/web/routes/team_routes.py:register_team_routes
  → @require_auth → g.scope
  → app.services.team_service.teams_overview_payload(g.scope)
    → app.repositories.teams_repo.*
    → app.repositories.miniapp_meta_repo.*
    → app.services.access.primary_team_id / OWNER_TELEGRAM_IDS
```

Citation: `team_routes.py:3-13,18-23`, `team_service.py:7-9`

### L4. Bootstrap chain

```
bootstrap_routes.py:12 → bootstrap_service.bootstrap_payload(g.scope)
  → team_service.teams_overview_payload
  → operator_service.get_scoped_operators_payload
  → model_service.get_models_payload
  → goal_service.get_agency_goal_payload / get_team_goal_progress_payload
  → notifications_repo.count_new_* 
```

Citation: `bootstrap_routes.py:3-12`, `bootstrap_service.py:5-10,26-35`

### L5. Income chain (with legacy bridge)

```
income_routes.py
  → income_legacy_bridge.upload_income_screen_handler (etc.)
    → app.web.api_miniapp_legacy.create_income / upload_income_screen / ...
  → income_service.list_income_payload
    → income_repo.*
    → access.resolve_scope
  → income_delete_service.hard_delete_income_payload
    → activity_repo, notifications_repo, teams_repo
```

Citation: `income_routes.py:3-17`, `income_legacy_bridge.py:7-33`

### L6. Payroll chain

```
payroll_routes.py
  → payroll_service.* (direct)
  → miniapp_summary_service.*
  → operators_repo.list_active_operators (route-level, bypasses service)
    → app.db.pg
```

Citation: `payroll_routes.py:9-39`, `payroll_service.py:13-14`

### L7. Screen/view-model chain

```
screen_routes.py
  → miniapp_view_models.* 
    → income_repo, teams_repo, goal_service, model_service, operator_service,
       shift_service, team_service, requisite_service, kpi_subtype_service,
       miniapp_summary_service, screen_view_cache, access.primary_team_id
```

Citation: `miniapp_view_models.py:8-29`

### L8. Notification chain

```
notification_routes.py
  → notification_service.*
    → activity_repo, notifications_repo, teams_repo
    → income_split_service, income_delete_service
    → notification_rules_service.dispatch_event
      → notification_rules_repo
    → payroll_service.reconcile_operator_payroll_after_income
  → runtime_support_service.*
  → shift_service.resolve_shift_submission_payload
    → shift_repo
```

Citation: `notification_service.py:6-20`, `shift_service.py:7`

### L9. Bot chain

```
main_bot.py → app.bot.app.main
  → build_app (app.py:34)
    → app.config.BOT_TOKEN
    → handlers: start, app_open, web_login, view_as, broadcast, misc
      → app.services.auth.is_auth / is_admin
      → app.services.browser_login_service (web_login)
      → app.services.view_as_service (view_as)
      → app.db.pg (broadcast)
      → app.i18n.s (start, app_open, keyboards)
```

Citation: `app/bot/app.py:5-13,34-47`

### L10. DB layer (all repos converge here)

```
app/repositories/*.py
  → app.db.pg (pg_fetch, pg_exec, pg_one, pg_conn)
    → app.config (DATABASE_URL, PG_POOL_MIN, PG_POOL_MAX)
```

Citation: `app/db/pg.py:11-24`, `app/repositories/income_repo.py:3-4` (representative)

### L11. Legacy quarantine (confirmed by test)

Modules allowed to import `api_miniapp_legacy`:
1. `app/web/api_miniapp_legacy.py` (self)
2. `app/services/income_legacy_bridge.py`
3. `app/services/runtime_support_service.py` (lazy import at line 346: `_maybe_send_goal_milestone_bot`)

**STATUS: TRACE INCOMPLETE** for full transitive dependency graph of all 32 services × 17 repos — only key chains above are traced from import statements.

### L12. Frontend → backend (Mini App JS)

`app/web/static/miniapp/api/client.js` + domain APIs (`authApi.js`, `bootstrapApi.js`, etc.) call `/api/miniapp/*` endpoints registered in `api_miniapp.py`.

**STATUS: UNVERIFIED** — exact JS→route endpoint mapping not fully traced in this phase (64 frontend files).

---

## Summary table

| Area | Finding |
|------|---------|
| Stack | Flask + python-telegram-bot + PostgreSQL (psycopg2 pool) |
| Pattern | Route → Service → Repository → `app.db.pg` |
| Legacy | `api_miniapp_legacy.py` used only via `income_legacy_bridge` + one runtime_support import |
| Deploy | systemd units in repo; no Docker/CI |
| Auth | Telegram initData / browser session / view-as tokens; scope via `access.resolve_scope` |
| Integrations | Slot exists; no implemented clients in `app/integrations/` |

[REDACTED]
