# Team Refactor Plan

## Purpose

Refactor the Mini App on staging first, while production keeps working unchanged.

Production remains the working customer system. Staging is a parallel working copy where real operators can duplicate income entries for testing. After the refactor is ready, production receives only reviewed code and database migrations; production data must not be replaced by staging data.

## Current Staging Decision

Production:

```text
path: /opt/of_bot_main
bot: @FinanceArturAgency_bot
DB: ofbot_db
web port: 5001
Mini App: https://45-130-127-118.sslip.io:8443/miniapp
services: of_web_main, of_bot_main
```

Staging/refactor:

```text
path: /opt/OFBOT
bot: @topofbot_bot
DB: ofbot_clone_db
web port: 5002
Mini App: https://45-130-127-118.sslip.io:8444/miniapp
services: ofbot_web, ofbot_bot
```

Shared OCR:

```text
service: of_ocr_paddle
URL: http://127.0.0.1:5017/ocr
```

Staging must keep a separate storage directory:

```text
MINIAPP_STORAGE_DIR=/opt/OFBOT/storage/miniapp
```

## Staging Access Rules

- Staging must keep the same Telegram IDs, user IDs, operator IDs and factual roles from production.
- Operators enter staging with the same Telegram accounts.
- Operators can add duplicate income entries in staging for testing.
- Staging writes only to `ofbot_clone_db`.
- Production writes only to `ofbot_db`.
- Existing admins can initially be treated as `owner/admin` on staging to avoid losing access.
- Production `/opt/of_bot_main` must not be edited during staging refactor work except for explicit production deploys after approval.

Verified manually on staging:

- Admin could enter staging.
- Unknown second account was denied.
- After adding that account as operator in staging, it could enter staging.
- New staging operator did not appear in production.
- Operator added income in staging.
- Admin approved it in staging.
- Staging metrics and notifications changed.
- Production metrics and data did not change.

Stage 1.2 completed on staging:

- Added `miniapp_teams`.
- Added `miniapp_team_members`.
- Created default team `Основная команда`.
- Assigned all current active staging operators to default team.
- Added `app/services/access.py` with additive `AccessScope`.
- Added `g.scope` in Mini App auth wrapper.
- Added read-only `GET /api/miniapp/teams`.
- Production database does not have the new team tables; changes were applied only to `ofbot_clone_db`.

## Target Product Hierarchy

Most motivational and operational features should work inside team context:

```text
agency / owner
  -> teams
      -> teamleads
          -> operators
```

Team context:

- team leaderboard;
- top-3 inside team;
- distance to top-3 inside team;
- distance to next place inside team;
- operator risk badges;
- team achievements;
- team motivation notifications;
- team KPI progress;
- team goal progress.

Agency/global context:

- agency goal;
- owner/admin analytics;
- global service settings;
- agency highlights feed with selected achievements from all teams.

Operators should see:

- themselves;
- their team leaderboard;
- their team achievements;
- agency goal;
- agency highlights feed.

Operators should not see full agency finance, all salaries or full detailed sales of every team unless a specific future rule allows it.

## Target Roles

`owner`

- full access;
- manage teams;
- manage roles;
- finance/payroll;
- global settings;
- all analytics.

`admin`

- operational administration;
- approve/reject payments, KPI and shifts;
- may not need full architecture/settings access.

`teamlead`

- full detail for own team;
- optional read-only access to other teams;
- team motivation and performance view.

`operator`

- own data;
- own team;
- own team leaderboard;
- agency goal;
- agency highlights.

## Core Architecture Rules

- PostgreSQL only.
- Access and roles must come from PostgreSQL `app_users` and `operators`.
- Do not reintroduce SQLite, `DB_PATH`, `of_bot.db`, `app.db.conn`, or SQLite-backed old modules.
- Backend calculates exact facts.
- Frontend displays ready data.
- Team-scoped calculations must accept or resolve `team_id`.
- Access checks must go through a single `scope` model.
- Achievements should be stored as events.
- Notifications should go through rules and anti-spam logs.
- AI can generate text only from prepared facts; AI must not calculate money, KPI, rankings or payroll.

## Target Backend Tree (Agreed)

This is the agreed target structure for the refactor. It is additive and can be reached in batches without rewriting everything at once.

```text
app/web/
  miniapp_api.py              # only blueprint registration + route module wiring

app/web/routes/
  auth_routes.py
  operator_routes.py
  team_routes.py
  income_routes.py
  goal_routes.py
  leaderboard_routes.py
  analytics_routes.py
  payroll_routes.py
  shift_routes.py
  notification_routes.py
  ai_routes.py
  admin_routes.py

app/services/
  access_service.py           # who can view/edit what
  team_service.py             # teams, members, teamleads
  metrics_service.py          # exact metrics and facts
  leaderboard_service.py      # team-scoped rankings
  goal_service.py             # team goal + agency goal
  risk_service.py             # risk labels/conditions
  activity_service.py         # events and achievements
  notification_service.py     # rules, anti-spam, delivery
  payroll_service.py          # payroll calculations
  shift_service.py
  ai_context_service.py       # prepares facts for AI
  ai_text_service.py          # AI writes text only

app/repositories/
  operators_repo.py
  teams_repo.py
  income_repo.py
  goals_repo.py
  events_repo.py
  notifications_repo.py
  payroll_repo.py
```

### Stage Mapping For This Tree

1. Stage 2 (current): split `api_miniapp.py` into `app/web/routes/*` with no behavior changes first.
2. Stage 2.5: move SQL-heavy logic into `app/repositories/*` in small vertical slices.
3. Stage 2.6: move business rules/calculations into `app/services/*`; routes call services only.
4. Stage 3: align frontend API calls with stable route/service contracts.
5. Stage 4: add new product features (events/feed/risk/notifications/AI) on top of this structure.

### Non-Negotiable Boundaries

- Routes do request parsing, access checks, response formatting.
- Services do business logic and orchestration.
- Repositories do SQL only.
- AI modules do not calculate money/KPI/rankings/payroll.
- Team-scoped logic always resolves `team_id` via access scope.

### Stage 2.5 Progress

Completed and deployed to staging `/opt/OFBOT`, pending manual tests:

- `team-goal/progress` read moved to `goal_service` + repositories.
- `agency-goal` read/history moved to `goal_service` + `goals_repo`.
- operators read/write moved to `operator_service` + `operators_repo`.
- models read/write moved to `model_service` + `models_repo`.
- payment requisites read/write moved to `requisite_service` + `requisites_repo`.
- GPT-5.5 risk review found and fixed one transferred operator/admin conflict message.
- Staging deploy completed; `ofbot_web` restarted and is active.
- Server-side compile passed; unauthenticated smoke checks returned expected `401`.

Completed locally, pending deployment in next staging window:

- `team-goal` GET/POST/history moved to `goal_service` + `goals_repo`.
- `kpi-goals` GET/POST moved to `goal_service` + `goals_repo`.
- `agency-goal` POST/fix moved to `goal_service` + `goals_repo`.
- `team-goal/fix` moved to `goal_service` orchestration with repository-assisted clearing.

Next execution model: `GPT-5.3 Codex` for smoke-test support and small staging-only fixes if manual testing finds simple regressions. Use `GPT-5.5` again for access/security/money-related regressions.

## Model Routing Policy

Goal: save model tokens/cost where possible without risking architecture, production data, access control or money logic.

Use this policy before each new task. If the upcoming task changes scope, recommend the model again before starting.

### Available Model Roles

`GPT-5.5`

- Primary architect and final reviewer.
- Use for critical decisions, risky migrations, access/security, payroll, production deploy planning and final reviews.
- Use when a mistake can affect production, money, roles, database integrity or operator access.

`GPT-5.4`

- Strong analysis/planning model.
- Use for large read-only analysis, decomposition, test plans, documentation, endpoint inventory and architecture drafts.
- Good for reducing `GPT-5.5` usage before final review.

`GPT-5.3 Codex`

- Coding worker for staging implementation.
- Use for bounded code changes, file splitting, migrations, tests and refactor patches after architecture is clear.
- Best when the write scope is explicit and production is not touched.

`GPT-5.3 Mini`

- Cheap helper for low-risk support work.
- Use for checklists, inventories, simple documentation, grouping functions, finding duplicates, summarizing logs and drafting non-critical text.
- Do not use for database migrations, access/security, payroll, production deploy or final architecture decisions.

### Default Rule

- If task is architectural/risky: start with `GPT-5.5`.
- If task is read-only analysis: prefer `GPT-5.4`; use `GPT-5.3 Mini` only for simple inventories.
- If task is implementation on staging with clear boundaries: use `GPT-5.3 Codex`.
- If task touches production: use `GPT-5.5` for plan/review, even if coding is done by `GPT-5.3 Codex`.
- Always return to `GPT-5.5` for final review before production migration/deploy.

## Four-Stage Plan

### Stage 1 - Staging And Team Model

Goal: create a safe parallel working copy and add the minimum team foundation without breaking existing flows.

1. Create/update staging project copy.  
   Recommended model: `GPT-5.3 Codex` for execution, `GPT-5.5` for server safety review.

2. Create/update staging database copy.  
   Recommended model: `GPT-5.5` for plan, `GPT-5.3 Codex` for execution.

3. Configure separate `.env`:  
   - staging DB;
   - staging port;
   - staging bot;
   - staging Mini App URL;
   - staging storage path.
   
   Recommended model: `GPT-5.3 Codex`, with `GPT-5.5` review if production env is nearby.

4. Confirm current working scenarios:
   - income;
   - KPI;
   - goals;
   - shifts;
   - payroll;
   - requisites;
   - notifications.
   
   Recommended model: `GPT-5.3 Mini` for checklist, `GPT-5.4` for test-plan detail.

5. Design hierarchy:

   ```text
   agency/owner -> teams -> teamleads -> operators
   ```
   
   Recommended model: `GPT-5.5`.

6. Add team tables:
   - `miniapp_teams`;
   - `miniapp_team_members`;
   - role inside `team_members`, or a separate `miniapp_team_roles` table if needed.
   
   Recommended model: `GPT-5.5` for schema review, `GPT-5.3 Codex` for migration implementation.

7. Create default team.  
   Recommended model: `GPT-5.3 Codex`.

8. Assign all current active operators to default team.  
   Recommended model: `GPT-5.3 Codex`.

9. Add initial `scope` foundation:
   - current user;
   - current role;
   - operator ID;
   - visible team IDs;
   - editable team IDs;
   - owner/admin fallback for current admins.
   
   Recommended model: `GPT-5.5` for design, `GPT-5.3 Codex` for implementation.

10. Add basic checks that old income/KPI/shifts/payroll data is still available.  
    Recommended model: `GPT-5.4` for coverage design, `GPT-5.3 Codex` for tests.

11. Update `SESSION.md` and this plan if server/staging facts changed.  
    Recommended model: `GPT-5.3 Mini` or `GPT-5.3 Codex`.

Stage 1 exit criteria:

- `/opt/OFBOT` staging remains isolated from production.
- Existing users can still access staging with preserved Telegram IDs.
- Existing operators belong to default team.
- `scope` can answer who can view/edit which team.
- Existing flows still work.

### Stage 2 - Backend Refactor And Metrics

Goal: reduce backend monolith risk, move exact calculations to backend and make `team_id` the default context for team features.

1. Inventory current `api_miniapp.py` routes and group by domain.  
   Recommended model: `GPT-5.4`; `GPT-5.3 Mini` acceptable for first rough inventory.

2. Split `api_miniapp.py` into route modules:
   - auth;
   - operators/users;
   - models;
   - income;
   - goals;
   - shifts;
   - payroll;
   - notifications;
   - analytics.
   
   Recommended model: `GPT-5.3 Codex`, with small batches and tests after each batch.

3. Add service layer:
   - `team_service`;
   - `access_service`;
   - `metrics_service`;
   - `goal_service`;
   - `leaderboard_service`;
   - `payroll_service`;
   - `shift_service`.
   
   Recommended model: `GPT-5.5` for boundaries, `GPT-5.3 Codex` for implementation.

4. Add repository layer for SQL queries.  
   Recommended model: `GPT-5.3 Codex`.

5. Introduce a single `scope` object:
   - who the user is;
   - which teams the user can view;
   - what the user can edit.
   
   Recommended model: `GPT-5.5`.

6. Move auth/access from simple `is_admin` checks to `scope`.  
   Recommended model: `GPT-5.5` for review, `GPT-5.3 Codex` for implementation.

7. Move key calculations from frontend to backend:
   - period totals;
   - KPI progress;
   - team goal progress;
   - agency goal progress;
   - operator summary;
   - leaderboard positions;
   - payroll summary.
   
   Recommended model: `GPT-5.3 Codex` for bounded migrations, `GPT-5.5` for payroll/finance review.

8. Add backend endpoints for:
   - team summary;
   - operator summary;
   - agency goal;
   - team goal;
   - payroll;
   - shifts;
   - analytics.
   
   Recommended model: `GPT-5.3 Codex`.

9. Bind all team calculations to `team_id`.  
   Recommended model: `GPT-5.5` for logic review, `GPT-5.3 Codex` for implementation.

10. Keep only agency goal, owner/admin analytics and service settings global.  
    Recommended model: `GPT-5.5`.

11. Re-run old business scenarios and confirm behavior is not broken.  
    Recommended model: `GPT-5.4` for test plan, `GPT-5.3 Codex` for running/fixing tests.

Stage 2 exit criteria:

- Routes are split enough that new domains do not require editing one huge file.
- Key calculations are backend-owned.
- Team-scoped endpoints accept or resolve `team_id`.
- Existing flows still work on staging.
- Payroll/access logic has `GPT-5.5` review before moving on.

### Stage 2.1 Inventory Completed

Current `app/web/api_miniapp.py` inventory after Stage 1.2:

```text
lines: 4311
route decorators: 62
function definitions: 131
```

Route groups:

```text
auth/session:
- POST /auth
- GET /me

teams:
- GET /teams

operators/users:
- GET /operators
- POST /operators
- PUT /operators/<op_id>
- DELETE /operators/<op_id>
- GET /admin/users
- POST /admin/users
- PUT /admin/users/<user_id>
- DELETE /admin/users/<user_id>

models:
- GET /models
- POST /models
- PUT /models/<model_id>
- DELETE /models/<model_id>

payment requisites:
- GET /payment-requisites
- POST /payment-requisites
- PUT /payment-requisites/<req_id>
- DELETE /payment-requisites/<req_id>

screens/OCR:
- POST /income/screens/upload
- GET /income/screens/<token>
- GET /admin/screens

income/expenses:
- GET /income
- POST /income
- POST /income/<entry_id>/cancel
- GET /expenses
- POST /expenses

goals/KPI:
- GET /team-goal
- POST /team-goal
- GET /team-goal/progress
- POST /team-goal/fix
- GET /team-goal/history
- GET /agency-goal
- POST /agency-goal
- POST /agency-goal/fix
- GET /agency-goal/history
- GET /kpi-goals
- POST /kpi-goals

payroll:
- GET /payroll/me
- GET /payroll/operators
- GET /payroll/operators/<operator_id>/history
- POST /payroll/operators/<operator_id>/pay
- GET /payroll/models
- PUT /payroll/models/<model_id>
- GET /payroll/models/<model_id>/history
- POST /payroll/models/<model_id>/pay

shifts:
- GET /shifts
- POST /shifts/submissions
- POST /shifts/submissions/<submission_id>/approve
- POST /shifts/submissions/<submission_id>/reject
- GET /shifts/session
- POST /shifts/session/open
- POST /shifts/session/close

notifications/journals:
- GET /admin/notifications
- GET /admin/notifications/history
- POST /admin/notifications/<notif_id>/approve
- POST /admin/notifications/<notif_id>/reject
- POST /admin/notifications/<notif_id>/dismiss
- GET /operator/notifications
- GET /operator/notifications/history
- POST /operator/notifications/<notif_id>/read
- POST /operator/notifications/read-all
```

Shared helper clusters:

```text
core/http:
- _str
- _jsonify
- date/money formatting helpers

auth/session:
- _clear_miniapp_session
- _resolve_miniapp_access
- _apply_miniapp_session
- _restore_session_from_init_data
- _validate_init_data
- _fetch_telegram_user_profile
- require_auth
- require_admin

runtime/storage/OCR:
- _ensure_runtime_dirs
- screen token/meta/file helpers
- cleanup helpers
- OCR helpers

telegram/notifications:
- _miniapp_url
- _telegram_send_message
- _admin_telegram_ids
- _admin_settings_for_user
- _notify_admins_bot
- _notify_operator_bot
- _insert_operator_notification

payroll:
- payroll period helpers
- operator/model payout calculations
- materialization helpers

goals:
- agency goal helpers
- team goal snapshot/history helpers
- milestone template/send helpers

shifts:
- shift submission payload
- resolve shift submission

normalizers:
- clean name/username
- requisite type/network/serializer
- income note parser
```

### Stage 2.2 Backend Split Decision

Do not split by copying random functions into route files. Split in layers and keep behavior stable.

Target staged module layout:

```text
app/web/miniapp_api.py
- creates/registers Blueprint
- imports/registers route modules

app/web/routes/
- auth_routes.py
- team_routes.py
- operator_routes.py
- model_routes.py
- requisite_routes.py
- screen_routes.py
- income_routes.py
- expense_routes.py
- goal_routes.py
- kpi_routes.py
- payroll_routes.py
- shift_routes.py
- notification_routes.py
- admin_user_routes.py

app/web/common/
- responses.py          # _jsonify, serialization
- decorators.py         # require_auth, require_admin

app/services/
- access.py             # already started
- auth_service.py
- telegram_service.py
- screen_service.py
- ocr_service.py
- notification_service.py
- operator_service.py
- model_service.py
- requisite_service.py
- income_service.py
- goal_service.py
- kpi_service.py
- payroll_service.py
- shift_service.py

app/repositories/
- users_repo.py
- operators_repo.py
- teams_repo.py
- models_repo.py
- requisites_repo.py
- income_repo.py
- goals_repo.py
- payroll_repo.py
- shifts_repo.py
- notifications_repo.py
```

Recommended safe split order:

1. `web/common/responses.py` and `web/common/decorators.py`  
   Move only `_jsonify`, `require_auth`, `require_admin` and direct dependencies after making imports explicit. Keep behavior identical.

2. `services/telegram_service.py` and `services/notification_service.py`  
   Move Telegram send/admin IDs/admin settings/operator notification insertion. Many domains use this, so it should become stable early.

3. `services/screen_service.py` and `services/ocr_service.py` plus `routes/screen_routes.py`  
   Move upload/view/list screens and OCR helpers. This is mostly isolated by storage paths and is easy to test with screenshot upload/OCR.

4. `routes/team_routes.py` and `services/team_service.py`  
   Move `GET /teams` and team membership helpers. Low risk and reinforces Stage 1.2.

5. `routes/operator_routes.py`, `routes/admin_user_routes.py`, `services/operator_service.py`, `repositories/operators_repo.py`, `repositories/users_repo.py`  
   Move user/operator CRUD together because role conflicts and `app_users`/`operators` links are coupled.

6. `routes/model_routes.py` and `routes/requisite_routes.py`  
   These are relatively isolated CRUD domains.

7. `services/goal_service.py` and `routes/goal_routes.py`, then `routes/kpi_routes.py`  
   Move team goal, agency goal, KPI goals and milestone helpers together. Must keep agency goal editor behavior and team goal history intact.

8. `services/shift_service.py` and `routes/shift_routes.py`  
   Move shift list/submission/session logic. It depends on notifications and operators.

9. `services/payroll_service.py` and `routes/payroll_routes.py`  
   Move payroll only after goal/operator services are stable because payroll uses goal state and operator/model calculations. Requires `GPT-5.5` review.

10. `services/income_service.py`, `routes/income_routes.py`, `routes/expense_routes.py`  
    Move income late because it is the most coupled domain: screens/OCR, requisites, shifts, goals, notifications, journals and idempotency.

11. `services/notification_service.py` final cleanup and `routes/notification_routes.py`  
    Move admin/operator inbox/history/approve/reject after income and shifts are stable, because approvals mutate income/shift state.

Rules for each split batch:

- Work only on staging until production deploy is explicitly approved.
- Move one domain per batch.
- Keep endpoint paths and JSON contracts unchanged.
- Run Python compile after each batch.
- Restart only `ofbot_web` during staging backend route work unless bot code changed.
- Smoke test affected endpoint(s) and one unrelated endpoint after each batch.
- Update `SESSION.md` after each meaningful batch.
- Any batch touching access, income approval, payroll or notification approve/reject requires `GPT-5.5` review before proceeding.

### Stage 3 - Frontend V2

Goal: turn `miniapp.html` from a large inline app into a maintainable frontend with modules, state, API client and role-based views.

1. Inventory current `miniapp.html` functions and group by domain:
   - API;
   - state;
   - navigation;
   - income;
   - profile;
   - analytics;
   - payroll;
   - shifts;
   - project/admin;
   - modals/sheets;
   - format/date helpers.
   
   Recommended model: `GPT-5.4`; `GPT-5.3 Mini` acceptable for rough grouping.

2. Keep `miniapp.html` as a shell: containers plus CSS/JS includes.  
   Recommended model: `GPT-5.3 Codex`.

3. Move CSS into separate files.  
   Recommended model: `GPT-5.3 Codex`.

4. Create frontend structure:
   - `main.js`;
   - `router.js`;
   - `state/store.js`;
   - `api/client.js`;
   - `services/telegram.js`;
   - `services/format.js`;
   - `components/*`;
   - `views/*`.
   
   Recommended model: `GPT-5.3 Codex`.

5. Move API calls out of UI code into `api/*`.  
   Recommended model: `GPT-5.3 Codex`.

6. Move global state out of `S` into a clear store.  
   Recommended model: `GPT-5.3 Codex`, with `GPT-5.5` review if behavior changes.

7. Remove inline `onclick`; replace with event listeners/actions.  
   Recommended model: `GPT-5.3 Codex`.

8. Split screens by role:
   - operator;
   - teamlead;
   - owner/admin.
   
   Recommended model: `GPT-5.5` for role UX decisions, `GPT-5.3 Codex` for implementation.

9. Connect new backend endpoints.  
   Recommended model: `GPT-5.3 Codex`.

10. Keep current visual behavior where still needed, without final metric cleanup yet.  
    Recommended model: `GPT-5.3 Codex`.

11. Verify Mini App in Telegram/WebApp:
    - auth;
    - navigation;
    - forms;
    - modals;
    - screenshot upload;
    - shifts.
    
    Recommended model: `GPT-5.4` for test checklist, `GPT-5.3 Codex` for fixes.

Stage 3 exit criteria:

- `miniapp.html` is mostly shell.
- API/state/routing/view code is modular.
- Existing staging workflows still work.
- No final product-metric cleanup yet unless needed for role split.

### Stage 4 - Product Features, Events, Notifications, AI

Goal: add the new motivational product layer after backend/frontend structure is ready.

1. Review UI metrics:
   - remove useless metrics;
   - keep role-relevant metrics.
   
   Recommended model: `GPT-5.5` for product judgment, `GPT-5.4` for inventory.

2. Add team sections:
   - team leaderboard;
   - distance to top-3;
   - distance to next place;
   - team progress;
   - operator cards.
   
   Recommended model: `GPT-5.3 Codex` for implementation, `GPT-5.5` for metric/ranking logic review.

3. Add `activity_events` as the source of achievements.  
   Recommended model: `GPT-5.5` for event model, `GPT-5.3 Codex` for implementation.

4. Add agency highlights feed with selected achievements from all teams.  
   Recommended model: `GPT-5.3 Codex`.

5. Add risk badges on operator cards.  
   Recommended model: `GPT-5.5` for risk rules, `GPT-5.3 Codex` for implementation.

6. Add `notification_rules`.  
   Recommended model: `GPT-5.5` for rule semantics, `GPT-5.3 Codex` for implementation.

7. Add `notification_log` for anti-spam and idempotency.  
   Recommended model: `GPT-5.5` for idempotency review, `GPT-5.3 Codex` for implementation.

8. Connect Telegram notifications to events.  
   Recommended model: `GPT-5.3 Codex`, with `GPT-5.5` review before enabling broad sends.

9. Add AI context:
   - backend prepares facts;
   - AI writes text.
   
   Recommended model: `GPT-5.5`.

10. Use AI for:
    - motivational messages;
    - summaries;
    - teamlead/owner recommendations.
    
    Recommended model: `GPT-5.5` for prompts/context, `GPT-5.3 Mini` for drafting message variants.

11. Verify AI never calculates:
    - money;
    - KPI;
    - rankings;
    - payroll.
    
    Recommended model: `GPT-5.5`.

12. Prepare migration/deploy package for production without replacing production DB.  
    Recommended model: `GPT-5.5` for plan and review, `GPT-5.3 Codex` for mechanical packaging.

Stage 4 exit criteria:

- Team product features work on staging.
- Notifications are rule-based and idempotent.
- AI only writes text from backend facts.
- Production deploy package is reviewed and does not replace production DB.

## Backend Target Structure

```text
app/web/
  miniapp_api.py

app/web/routes/
  auth_routes.py
  operator_routes.py
  team_routes.py
  income_routes.py
  goal_routes.py
  leaderboard_routes.py
  analytics_routes.py
  payroll_routes.py
  shift_routes.py
  notification_routes.py
  ai_routes.py
  admin_routes.py

app/services/
  access_service.py
  team_service.py
  metrics_service.py
  leaderboard_service.py
  goal_service.py
  risk_service.py
  activity_service.py
  notification_service.py
  payroll_service.py
  shift_service.py
  ai_context_service.py
  ai_text_service.py

app/repositories/
  operators_repo.py
  teams_repo.py
  income_repo.py
  goals_repo.py
  events_repo.py
  notifications_repo.py
  payroll_repo.py
```

Routes should only:

1. authenticate;
2. build/resolve `scope`;
3. call service;
4. return JSON.

## Suggested Database Additions

```text
miniapp_teams
- id
- name
- color
- is_active
- sort_order
- created_at

miniapp_team_members
- team_id
- operator_id
- role
- is_primary
- joined_at
- left_at
- is_active

miniapp_team_goals
- id
- team_id
- goal_amount
- goal_kpi
- date_from
- date_to
- status

miniapp_agency_goals
- id
- goal_amount
- goal_kpi
- date_from
- date_to
- status

miniapp_activity_events
- id
- scope_type
- team_id
- operator_id
- event_type
- visibility
- payload_json
- occurred_at
- created_at

miniapp_notification_rules
- id
- rule_key
- scope_type
- enabled
- cooldown_minutes
- payload_json

miniapp_notification_log
- id
- rule_key
- team_id
- operator_id
- user_id
- payload_hash
- sent_at
```

Possible later additions:

```text
miniapp_operator_model_percents
miniapp_knowledge_articles
miniapp_ai_generation_log
```

## Production Migration Rule

When staging is ready, do not copy staging DB over production.

Production receives:

- code;
- database migrations;
- static assets;
- templates;
- service files if needed;
- new env variables if needed.

Production keeps:

- production DB data;
- production storage unless explicitly migrated;
- production bot token;
- production port;
- production Mini App URL.

## Customer Request Coverage

This plan is intended to cover the approved customer request list. Items that are technically weak or not useful are explicitly removed from scope below.

### Covered By Current Plan

1. KPI approve/reject  
   Covered by Stage 2 backend refactor and Stage 4 product features. KPI must become approval-based before KPI metrics are trusted.

2. Leaderboard / chatter ranking  
   Covered by `leaderboard_service`, team-scoped metrics and Stage 4 team sections.

3. Team-based ranking separation  
   Covered by Stage 1 team model and Stage 2 `team_id`-scoped calculations.

4. Morning leader of the day  
   Covered by Stage 4 events/notifications/AI. Backend calculates facts; AI may write the message text.

5. Live activity feed  
   Covered by `activity_events` and agency/team highlights in Stage 4.

6. "Remaining to plan" block  
   Covered by Stage 2 backend metrics and Stage 4 team/operator UI. Must be calculated inside team context where relevant.

7. Risk zone / red zone  
   Covered by Stage 4 risk badges. Metrics that exist can be implemented; metrics requiring new source data need instrumentation first.

8. Push notifications by activity  
   Covered by `notification_rules`, `notification_log` and Telegram notifications in Stage 4.

9. Dynamic model percent per chatter  
   Covered by later DB addition `miniapp_operator_model_percents` and payroll-service refactor. This is high-risk because it changes salary calculations.

10. Separate requisites section  
    Covered by Frontend V2 and product cleanup. Existing requisites backend should be reused.

11. Filtering and sorting  
    Covered by Frontend V2 and backend endpoint parameters where list size or correctness requires backend sorting.

12. Screenshot paste via Ctrl+V  
    Covered by Frontend V2 income/upload improvements.

14. Swipe back  
    Covered by Frontend V2 router/navigation improvements.

15. Close buttons improvements  
    Covered by Frontend V2 UI cleanup.

16. Editable knowledge base  
    Covered by possible later `miniapp_knowledge_articles` and Stage 4 product features.

17. Heatmap / best hours  
    Covered by Stage 2 metrics and Stage 4 analytics UI for sales/KPI by hour and shift effectiveness.

18. Efficiency coefficient  
    Covered by Stage 2 metrics using income, shifts and KPI. Accuracy depends on reliable online/shift session data.

19. Employee growth history  
    Covered by Stage 2 period metrics and Stage 4 operator profile/product UI.

20. Streaks / series  
    Covered by Stage 2 metrics and Stage 4 product features.

21. Momentum / employee dynamics  
    Covered by Stage 2 period comparisons and Stage 4 product features.

22. MVP of the day  
    Covered by leaderboard/day summary and Stage 4 activity/highlights.

### Removed From Scope

13. Resizable window  
    Remove literal "resizable window" as a product feature because Telegram controls Mini App window size. Keep the useful replacement: responsive layout for desktop, Mac and Telegram Web.

7. Low online during shift  
    Removed. Do not implement "low online" until there is a real activity/online data source and a separate decision to track it.

17. Conversion  
    Removed. Do not show conversion unless leads/dialogs/offers source data is added later. Heatmap should focus on sales/KPI by hour.

### Important Product Interpretation

- Leaderboards, top-3 distance, next-place distance, team motivation, risk badges and most notifications are team-scoped.
- Agency-wide scope is reserved for agency goal, owner/admin analytics and selected agency highlights.
- Operators can see agency highlights, but not full agency finance/payroll/detail unless a future explicit permission allows it.
- AI is useful for wording motivational summaries, but exact money/KPI/ranking/payroll facts must be calculated by backend code.

## Stage 2.5 Update (2026-05-09): Payroll Route Slice Completed (Local)

Completed in local copy:
- operator payroll routes moved to `payroll_service` payload methods;
- model payroll routes moved to `payroll_service` payload methods:
  - `GET /payroll/models`
  - `PUT /payroll/models/<model_id>`
  - `GET /payroll/models/<model_id>/history`
  - `POST /payroll/models/<model_id>/pay`

Result:
- `app/web/api_miniapp.py` payroll handlers are thin adapters;
- business flow preserved (no contract changes);
- SQL still mostly in service/helpers for now.

Next backend target (same stage):
1. Add `app/repositories/payroll_repo.py` and move SQL-heavy queries there in vertical slices.
2. Keep `payroll_service` as orchestration layer only.
3. After repository extraction, proceed to next heavy domain slice (shift/income-adjacent) with same pattern.

Status update 2026-05-09:
- пункт payroll repository extraction завершен локально:
  - добавлен `app/repositories/payroll_repo.py`;
  - `app/services/payroll_service.py` переведен на repo-слой;
  - payroll endpoints в `api_miniapp.py` остались тонкими адаптерами.
- поведение контрактов не менялось, менялась только внутренняя слоистость.

Status update 2026-05-09 (next large slice):
- вынесены в service/repository:
  - shift session endpoints (`/shifts/session`, `/shifts/session/open`, `/shifts/session/close`);
  - income list endpoint (`/income` GET);
  - expenses endpoints (`/expenses` GET/POST).
- добавлены:
  - `app/services/shift_service.py`
  - `app/services/income_service.py`
  - расширены `app/repositories/shift_repo.py` и `app/repositories/income_repo.py`
- тяжелый `POST /income` пока оставлен в `api_miniapp.py` как отдельный следующий вертикальный batch (из-за OCR/proof/notifications связности).

## Stage 1 Closure And Stage 2 Local Completion Gate (2026-05-09)

Stage 1 status: completed.

Stage 1 completion facts:
- staging `/opt/OFBOT` is isolated from production `/opt/of_bot_main`;
- staging uses a separate clone database;
- production DB was verified without `miniapp_teams`;
- default team exists in staging;
- active operators are assigned to default team;
- `AccessScope` exists and is connected as additive scope;
- manual checks confirmed staging operator/income/admin approval changes do not affect production.

Stage 2 local backend status: locally completed for the main operational domains, pending staging deploy/review.

Completed locally or already deployed:
- operators/models/requisites moved to service/repository;
- goals/KPI moved to service/repository;
- payroll moved to service/repository;
- shifts moved to service/repository:
  - list shifts;
  - submit schedule;
  - approve/reject submissions;
  - open/close/read session;
- income/expenses mostly moved to repository/service:
  - list income;
  - expenses read/write;
  - SQL-heavy parts of create/cancel income;
- simple notification inbox/read/dismiss moved to service/repository.
- admin approve/reject of payment and cancel notifications moved to `notification_service` + `notifications_repo`.

Known Stage 2 exceptions that remain route-local by design after GPT-5.5 review:
- admin/operator notification history builders because they synthesize mixed notification + income history;
- screen upload/OCR file orchestration because it is coupled to local filesystem and OCR helpers;
- admin user management because it touches roles/access.

Stage 2 staging status:
- local Stage 2 package was deployed to staging `/opt/OFBOT`;
- server compile passed;
- `ofbot_web` restarted and is active;
- unauthenticated API smoke checks returned expected `401`;
- production services remain active and production path was not edited.

Stage 2 should not be considered production-ready until:
1. manual smoke tests pass for income, OCR review, approvals, cancellations, shifts, payroll and notifications;
2. GPT-5.5 reviews smoke-test results and decides whether notification history/admin users need to move before Stage 3.

## Stage 3 Status Update (2026-05-09)

Stage 3 executed in one pass as structural frontend extraction.

Completed:
- `miniapp.html` converted to shell mode:
  - inline CSS removed;
  - inline JS removed;
  - external assets connected from `/static/miniapp/*`.
- Legacy UI behavior preserved by moving current script as-is to `static/miniapp/main.js`.
- CSS moved to `static/miniapp/styles/app.css`.
- Full Stage 3 folder skeleton created:
  - `api/*`, `state/*`, `services/*`, `views/*`, `components/*`, `styles/*`.
- Compatibility facades added:
  - `state/store.js`,
  - `services/telegram.js`,
  - `services/format.js`,
  - `services/errors.js`,
  - `api/client.js`,
  - `router.js`.

Interpretation:
- Stage 3 objective for maintainability is achieved: no more monolithic inline frontend in template.
- Future feature work can now be done by moving domain logic from `main.js` into `api/state/views/components` incrementally without risky template rewrites.
- Deployment nuance: Flask static root for this app is `app/web/static`, so Stage 3 assets were mirrored to `app/web/static/miniapp/*` and verified via `/static/miniapp/*` on staging.

Recommended next model:
- `GPT-5.5` for staging deploy/review gate and any approval/access/payroll fixes;
- `GPT-5.3 Codex` only after that for mechanical route-file extraction and frontend Stage 3 scaffolding.

## Stage 3 Update (2026-05-09): API Transport Split

Completed locally:
- `api/client.js` is now the single frontend transport facade for Mini App backend calls.
- Telegram `X-Telegram-Init-Data` header injection moved from legacy `main.js` into `MiniAppApi.request`.
- Direct `fetch(...)` calls in `main.js` were mechanically replaced with `MiniAppApi.request(...)`.
- The old `window.fetch` override was removed from `main.js`.
- Active Flask static tree `app/web/static/miniapp/*` and mirror tree `static/miniapp/*` were kept in sync.

Why this fits the plan:
- It advances Stage 3 without changing product behavior.
- It prepares the next split into domain API files:
  - `incomeApi.js`;
  - `shiftApi.js`;
  - `payrollApi.js`;
  - `goalApi.js`;
  - `notificationApi.js`;
  - `requisiteApi.js`;
  - `teamApi.js`.
- UI/views can now be split later without duplicating Telegram auth/header logic.

Validation:
- `node --check` passed for `api/client.js` and `main.js`.
- Staging deploy completed to `/opt/OFBOT` for the two changed static JS files.
- Staging HTTP checks passed through the real staging URL on port `8444`.

Recommended next model:
- `GPT-5.3 Codex` for the mechanical domain API extraction if the scope is limited to wrappers and simple replacements.
- `GPT-5.5` for deciding view/state boundaries, role UX, and any changes that affect access, approvals, payroll or income correctness.

## Stage 3 Update (2026-05-09): Domain API Extraction Batch A Completed

Completed:
- Implemented domain API facades and connected them in `miniapp.html`:
  - `incomeApi.js`
  - `shiftApi.js`
  - `payrollApi.js`
  - `goalApi.js`
  - `requisiteApi.js`
- Migrated these endpoint families out of URL literals in `main.js` and onto facades:
  - income;
  - shifts;
  - payroll;
  - team/agency/kpi goals;
  - payment requisites.
- Preserved behavior with parity fixes:
  - requisites `include_inactive` query support was retained.

Status impact:
- Stage 3 now has a working domain API layer for the highest-traffic business flows.
- `main.js` is still large, but URL/transport concerns for those domains are extracted.
- Remaining Stage 3 frontend split target:
  - move remaining domains (notifications, admin users/operators/models, expenses, auth helper calls) into facades;
  - then split state and role views/components.
- Batch A is deployed to staging `/opt/OFBOT` and verified over staging URL (`8444`).

Recommended model:
- Keep `GPT-5.3 Codex` for remaining mechanical extraction.
- Switch to `GPT-5.5` before role-view decomposition and state-boundary decisions.

## Stage 3 Update (2026-05-09): Domain API Extraction Batch B Completed

Completed:
- Remaining requested API domains are extracted from `main.js`:
  - notifications;
  - expenses;
  - auth helper calls;
  - admin users/operators/models calls.
- Added and connected facades:
  - `authApi.js`
  - `teamApi.js`
  - `notificationApi.js`
  - `expenseApi.js`
- `main.js` now has no direct `MiniAppApi.request(...)` calls.

Status impact:
- Stage 3 API layer extraction is functionally complete for current Mini App flows.
- Next Stage 3 focus should move from transport/domain API extraction to:
  1) state decomposition (`S` split by domain),
  2) role view/component split.

Deployment:
- Batch B deployed to staging `/opt/OFBOT` and validated via staging URL (`8444`).

## Stage 3 Update (2026-05-09): State Split Batch A Completed

Completed:
- Added a compatibility state layer:
  - `state/store.js`;
  - `state/sessionStore.js`;
  - `state/uiStore.js`;
  - `state/domainStore.js`.
- `main.js` now creates legacy `S` through `MiniAppStore.createLegacyState(...)`.
- Session state is mirrored into `MiniAppSessionStore`.
- Navigation/UI state is mirrored into `MiniAppUiStore`.
- Domain collections are exposed through `MiniAppDomainStore`:
  - income;
  - shifts;
  - payroll;
  - goals;
  - notifications;
  - requisites;
  - people;
  - expenses.

Status impact:
- Stage 3 has moved past API extraction into state decomposition.
- Legacy UI remains compatible, but new state boundaries now exist for the next view/component split.
- Next recommended Stage 3 work:
  1. move income state/actions out of `S` first;
  2. then shifts;
  3. then payroll/goals;
  4. then role views (`operator`, `admin/owner`, `shared`).

Recommended model:
- Use `GPT-5.5` for deciding state ownership and role view boundaries.
- Use `GPT-5.3 Codex` only for mechanical follow-up moves after GPT-5.5 defines the exact write scope.

Deployment:
- State Split Batch A deployed to staging `/opt/OFBOT`.
- Staging validation passed for `/miniapp` and new state scripts on port `8444`.

## Stage 3 Update (2026-05-09): Stage 3 Structurally Completed

Completed:
- The remaining monolithic frontend runtime was split into:
  - `core/appData.js`;
  - `state/legacyState.js`;
  - `actions/dataActions.js`;
  - `components/NotificationsRuntime.js`;
  - `components/BottomNav.js`;
  - `views/shared/StatsView.js`;
  - `views/operator/OperatorIncomeView.js`;
  - `views/admin/AdminPayrollView.js`;
  - `views/admin/AdminProjectView.js`;
  - `views/admin/AdminAnalyticsView.js`;
  - `views/shared/ProfileView.js`;
  - `views/operator/OperatorProfileView.js`;
  - `views/shared/WikiView.js`;
  - `bootstrap/init.js`.
- `main.js` is now only a compatibility marker.
- `miniapp.html` loads frontend modules in dependency order.
- Stage 3 now satisfies the architectural target:
  - shell HTML;
  - external styles/scripts;
  - API layer;
  - state layer;
  - action/data layer;
  - role/shared view split;
  - component/runtime split.

Validation:
- Every split JS file passed `node --check`.
- A combined bundle check in template order passed `node --check`.

Status:
- Stage 3 is structurally complete.
- Next global phase is Stage 4: product features, events, activity feed, highlights, risk, notifications and AI wording.

Deployment:
- Stage 3 completion split deployed to staging `/opt/OFBOT`.
- Staging backup:
  - `/opt/OFBOT/.codex_file_backups/pre_stage3_completion_split_20260509_144419`
- Staging validation passed for `/miniapp` and representative split runtime files on port `8444`.

## Stage 3/Architecture Completion Update (2026-05-09): Route Split Finalization

Completed in local staging copy:
- pp/web/api_miniapp.py converted to thin blueprint/registration module.
- Legacy behavior retained in pp/web/api_miniapp_legacy.py.
- Domain route modules created and wired:
  - auth, operators, models, requisites, income, expenses, goals, payroll, shifts, notifications, admin users.
- API contracts and URLs preserved (route wrappers delegate to existing tested handler logic).

Frontend cleanup completed:
- all /* Stage 3 placeholder */ files removed from active static trees;
- template script references verified against existing files.

Verification:
- py_compile passed for new API composition files.
- 
ode --check passed for all frontend JS under pp/web/static/miniapp.

Interpretation:
- pi_miniapp.py is no longer a route monolith.
- Domain route files now hold endpoint mapping.
- Existing behavior stays stable through legacy delegation.
- This closes architecture-only Stage 3 completion gate before Stage 4 product features.

## Staging Deploy Verification (2026-05-09)

- Architecture-only split deployed to /opt/OFBOT.
- Backup: /opt/OFBOT/.codex_file_backups/pre_arch_complete_20260509_115323.
- One startup regression (route registration signature mismatch) was fixed in uth_routes.py.
- Final checks passed:
  - ofbot_web active
  - /miniapp 200
  - static JS 200
  - protected APIs without auth 401
- Review archive generated locally: rchitecture_review_package_stage4_ready.zip.


## Frontend Encoding Fix (2026-05-09)

After Stage 3 split, Telegram screenshots showed mojibake in Russian UI text. The issue was in split frontend JS files, not backend data. Repaired frontend encoding in active static trees, deployed only to staging /opt/OFBOT, and verified bad_files 0, node --check OK, /miniapp 200, protected API 401. Backup: /opt/OFBOT/.codex_file_backups/pre_frontend_encoding_fix_20260509_123625.



## Staging Smoke Test Completed (2026-05-12)

Technical smoke after architecture refactor passed on staging /opt/OFBOT: 7/7 cases. Covered auth/session, operators/models/requisites, alt income with requisite, income approve/reject/cancel, shifts, payroll, notifications permissions, goals/team scope. HTTP checks passed: /miniapp 200, static JS 200, protected API 401. Frontend mojibake scan: bad_files 0. Test cleanup verified: no SMOKE_STAGE_20260512 users/operators/models remain. Remaining manual checks: Telegram WebView login/cache, visual UI, real screenshot upload/OCR, real Telegram push UX.



## Stage 4 Product Feature Start: Owner Team Management (2026-05-12)

Scope: staging-only implementation in /opt/OFBOT after local validation. Production /opt/of_bot_main remains unchanged.

Implemented locally before deploy:
- Owner/teamlead/team/operator UI adapted from team_mock_preview (1).html.
- Team dashboard endpoint integration through TeamApi.
- Owner creates teams with name, color, avatar, teamlead, member selection, teamlead member-management flag, and initial distributed goal.
- Team cards use team color and show Standard, Req/Alt, KPI, progress ring, and status.
- Owner clicking a team opens the teamlead-style team detail view.
- Teamlead-style goal card updated with target, done, remaining, progress, KPI, and operator metrics.
- Team goal editing requires total member distribution to match the team goal before save.
- Backend ownership rule uses explicit owner Telegram ID 1918341417 for owner write actions.

Validation before deploy:
- frontend JS syntax OK;
- backend py_compile OK;
- no literal ???? in active admin team UI files.

Remaining after deploy/manual test:
- Real Telegram WebView owner login.
- Create team with real operators.
- Edit team goal distribution as owner/teamlead.
- Confirm production project remains unaffected.


## Stage 4 Owner Team Management Deployed (2026-05-12)

Staging deploy completed to /opt/OFBOT only. Backup: /opt/OFBOT/.codex_file_backups/pre_owner_team_ui_20260512_234644. Public staging checks passed: /miniapp 200, AdminProjectView.js 200, protected /api/miniapp/team-dashboard 401 without auth. Owner Telegram ID 1918341417 was ensured as admin/owner in staging DB. Manual Telegram checks remain for Команда tab, owner create-team flow, and team goal distribution validation.


## Owner Access Update (2026-05-12)

Second owner Telegram ID added: 8325953717. Owner allow-list is now 1918341417 and 8325953717.


## Stage 4 Correction - Owner Team Page Placement (2026-05-13)

Scope: staging/local only. Production /opt/of_bot_main must remain untouched.

Correction after manual feedback:
- Owner/team UI belongs to the lower-nav `???????` page (`StatsView.js`), not to `??????`.
- `??????` team tab was removed and `projTab` now falls back to `shifts` if an old cached `teams` value exists.
- Existing agency goal card is preserved through `renderAgencyGoalCard()` at the top of owner `???????` page.
- Regular admins use the old admin stats page (`renderAdminStats`).
- Operators use the old operator goals page (`renderOpGoalPage`).
- Owner IDs are `1918341417` and `8325953717`.
- Old mock team block was removed from `StatsView.js`; only the corrected owner V2 layer remains.
- Owner team operator rows call the old operator detail flow via `openOpStats(tg); renderStats()`.

Local validation:
- `node --check` passed for active/mirror `StatsView.js` and `AdminProjectView.js`.
- No `setProjTab('teams')`, old `renderStatsTeams`, or `renderStatsForOperatorScope` references remain in active/mirror files.

Next: staging backup and deploy only to `/opt/OFBOT`, then verify `/miniapp`, static JS, protected API 401, and `ofbot_web` active.


## Stage 4 Owner Team Mock Visual Parity (2026-05-13)

Scope: staging/local only. Production `/opt/of_bot_main` remains untouched.

Change:
- Reworked owner `???????` page to use a scoped `owner-team-mock` visual layer copied from `team_mock_preview (1).html`.
- Added scoped CSS for mock classes: `goal-card-v3`, `team-card`, `ring`, `op-chip`, `td2-*`, form controls, color/icon pickers, permission toggle, operator rows.
- Replaced previous inline/hybrid owner UI with class-based mock markup.
- Agency goal now visually follows the mock card but keeps real functions: history, edit, finish goal.
- Owner team cards, team detail, operators, create/edit team sheet, and team goal sheet now follow the mock visual structure.
- Regular admin/operator routing remains unchanged.

Validation:
- `node --check` passed for active and mirror `StatsView.js` and `AdminProjectView.js`.
- Active owner block has no `????` mojibake strings.
- Removed stale route references remain absent: no `setProjTab('teams')`, `renderStatsTeams`, or `renderStatsForOperatorScope`.

Next:
- Backup staging and deploy only `/opt/OFBOT` files: active/mirror `StatsView.js`, active/mirror `app.css`.


## Stage 4 Execution Plan (No AI Scope) - Baseline Started (2026-05-14)

Implementation policy:
- Extend existing domain files when ownership already exists (`payroll`, `goals`, `requisites`, `shift`, `notifications`).
- Create new files only for stable new domains (`leaderboard`, `activity`, `risk`, later `streak/momentum/heatmap`).
- No SQL in route handlers; routes remain thin (`request -> service -> response`).
- Keep changes reversible with feature flags and additive schema migrations.

Batch S4.1 (completed locally):
- Added foundation schema in `miniapp_migrations.py`:
  - `activity_events`
  - `notification_rules`
  - `notification_log`
  - `operator_daily_stats`
  - `operator_streaks`
- Added backend domain skeletons:
  - repositories: `leaderboard_repo.py`, `activity_repo.py`, `risk_repo.py`
  - services: `leaderboard_service.py`, `activity_service.py`, `risk_service.py`
  - routes: `leaderboard_routes.py`, `activity_routes.py`, `risk_routes.py`
- Registered new routes in `app/web/api_miniapp.py`.

Available new API contracts (auth required):
- `GET /api/miniapp/leaderboard?period=day|week|month&scope=agency|team&team_id=...`
- `GET /api/miniapp/activity/feed?team_id=...&limit=...`
- `GET /api/miniapp/risk/summary?team_id=...`

Next batch:
- S4.2: KPI approve/reject UX hardening and activity event emission from income/KPI actions.
- S4.3: Frontend leaderboard + progress-to-next integration on team/owner screens.
- S4.4: Notification rules CRUD UI + backend anti-spam log usage.

Deployment status:
- S4.1 was deployed to staging `/opt/OFBOT`.
- Backup: `/opt/OFBOT/.codex_file_backups/pre_stage4_foundation_20260514_131246`.
- New endpoints are reachable and correctly protected (401 without auth):
  - `/api/miniapp/leaderboard`
  - `/api/miniapp/activity/feed`
  - `/api/miniapp/risk/summary`

## Stage 4.2 Progress (2026-05-14, local done / deploy pending)

Completed locally:
- `notification_service` now emits `activity_events` from all admin decision paths for income/KPI entries:
  - `income_approved`
  - `income_rejected`
  - `income_cancel_approved`
  - `income_cancel_rejected`
- Event payloads include notification id and core context fields; dedupe via `notif:<id>:<action>`.
- Team scope is resolved via primary team membership at event write time.
- Event writes now support the same DB transaction (`conn`) to avoid cross-transaction drift.

Safety:
- API routes/contracts unchanged.
- Existing notification/income status behavior preserved.

## Stage 4 Team Insights Batch (2026-05-14, local done / deploy pending)

Completed in one grouped pass (3 large batches):

1. Activity feed semantics aligned with product requirement
- Feed now serves achievements by default (operator achievements visible to all scopes with access).
- Non-achievement/system events remain available only with explicit `include_system=1`.

2. Frontend integration for owner/teamlead/team screens
- Added Team API clients for:
  - leaderboard (`day/week/month`)
  - activity feed
  - risk summary
- Added integrated insights panels in stats/team flows:
  - leaderboard with period switch
  - risk zone block
  - achievements text feed
- Wired into owner agency view, owner selected-team view, and teamlead/admin stats view.

3. Achievement event generation from existing approve flow
- Added achievements emitted on approved income:
  - big sale 500+/600+/1000+
  - KPI hit
  - KPI day 3+ (daily threshold)
- Kept approval/reject behavior and contracts unchanged.

## Stage 4 Frontend Visibility Fix (2026-05-14)

Important architecture note:
- Runtime Flask static root is `app/web/static`, not root `static`.
- Recent frontend changes were not visible because deploys updated root `static/miniapp`, while `/static/...` served stale `app/web/static/miniapp`.

Fix deployed to staging `/opt/OFBOT`:
- Active static files updated:
  - `app/web/static/miniapp/views/shared/StatsView.js`
  - `app/web/static/miniapp/api/teamApi.js`
- Root mirror files kept in sync:
  - `static/miniapp/views/shared/StatsView.js`
  - `static/miniapp/api/teamApi.js`
- Template cache-bust added for all local Mini App CSS/JS assets using `?v={{ mini_app_version }}`.
- `app/web/web.py` now passes `MINI_APP_VERSION` into `miniapp.html`.

Validation:
- Public `/miniapp` includes `StatsView.js?v=staging_20260514_staticfix`.
- Public `StatsView.js` includes Stage 4 owner/team insight markers.
- Public `teamApi.js` includes leaderboard/activity/risk API clients.

Deploy rule:
- Any future Mini App frontend patch must update `app/web/static/miniapp` first.
- Keep root `static/miniapp` synced only as a mirror/review copy.

## Stage 4 Features 1-5 Batch (2026-05-14)

Status:
- Implemented and deployed to staging `/opt/OFBOT`.
- This batch covers the requested feature groups 1-5, excluding AI features.

Implemented architecture:
- Notifications:
  - `notification_rules` + `notification_log` are now active through repository/service/routes.
  - Activity events dispatch push rules after transaction commit.
  - Anti-spam uses message hash + cooldown per target user.
- Advanced analytics:
  - New route `GET /api/miniapp/stage4/analytics`.
  - Backend calculates heatmap by hour, efficiency per online shift hour, growth vs previous period, KPI streaks, momentum, and MVP.
  - Frontend renders these as additional Stage 4 cards in team/owner analytics areas.
- Dynamic model percentages:
  - New table `miniapp_operator_model_payout_settings`.
  - New payroll API endpoints for list/update.
  - Existing operator payroll calculation remains compatible and only switches to per-model weighting when overrides exist.
- Requisites V2:
  - Existing requisites domain extended with `limit_amount` and `limit_note`.
  - Frontend edit/list UI includes limits without changing the old API contract shape.
- UX:
  - Ctrl+V screenshot upload on income page.
  - Responsive desktop/Mac/Telegram Web constraints.
  - Swipe-right back behavior.
  - More visible close/cancel buttons.

Integration rules:
- Keep routes thin and domain logic in services/repositories.
- Keep active static root `app/web/static/miniapp` and mirror `static/miniapp` synchronized.
- Deploy only to `/opt/OFBOT`.
- Before staging deploy: backup `/opt/OFBOT`.
- After deploy: run migrations, restart staging services, smoke-check `/miniapp`, static JS, and protected APIs.

Deploy result:
- Backup: `/opt/OFBOT/.codex_file_backups/pre_stage4_features_1_5_20260514_150741`.
- Migrations: passed.
- Services: `ofbot_web` active, `ofbot_bot` active.
- Smoke passed on actual staging web port `5002`:
  - `/miniapp` -> 200.
  - active static JS -> 200.
  - new protected APIs -> expected 401 without auth.

## 2026-05-16 - Deleted Operators Feature

Added as a scoped refactor-friendly feature without breaking existing delete semantics.

Architecture placement:
- `app/repositories/operators_repo.py`
  - deactivated operators summary SQL
- `app/services/operator_service.py`
  - archive payload assembly
- `app/web/routes/operator_routes.py`
  - thin admin route for archive read
- `app/web/static/miniapp/views/admin/AdminProjectView.js`
  - project/admin UI entrypoint and sheets

Behavior:
- Deleted operators are still soft-deleted only.
- Income, payouts and team history remain available.
- Team payload can now mark fired/inactive members with `status_label`.

## 2026-05-16 - Team Goal Progress Fix

Local refactor copy aligned with the production fix for new team-goal periods.

Updated layers:
- `app/services/goal_service.py`
- `app/repositories/goals_repo.py`
- `app/repositories/income_repo.py`
- `app/repositories/shift_repo.py`
- `app/web/api_miniapp_legacy.py`

Effect:
- team goal progress no longer filters operator/team totals by goal `created_at`;
- the active goal now counts approved income by goal date range only;
- new architecture and legacy compatibility layer now follow the same rule.


## 2026-05-17 - Team Domain Stabilization Batch

Scope:
- staging `/opt/OFBOT` and local refactor line only
- production `/opt/of_bot_main` remains unchanged

What was finalized:
- Backend role/scope is now the single source of truth for owner/teamlead/operator access.
- Owner allow-list is backend-only and now contains:
  - `8325953717`
  - `8308807528`
- `1918341417` is no longer treated as owner and resolves to `teamlead`.
- Teamlead assignment moved away from operator membership:
  - old pattern: operator inside `miniapp_team_members` with `role='teamlead'`
  - new pattern: admin/teamlead user stored in `miniapp_teams.payload_json.teamlead_user_id`
- Team dashboard payload now returns:
  - `teamlead_user_id`
  - `teamlead`
  - `teamleads` list for owner team editor
- Frontend owner team editor now selects teamlead from admin/teamlead users, not operators.
- Teamlead without assigned editable team no longer falls back to a random first visible team.
- Operator self goal view can reuse team-dashboard member target as fallback, so assigned operator goals remain visible in operator profile/stats flow.
- Agency goal finish/fix now stores a richer history snapshot:
  - `agency_total`
  - `agency_pct`
  - `standard_amount`
  - `alt_amount`
  - `kpi_count`
- Active agency goal display no longer keeps stale totals/breakdown after the goal is fixed and reset to zero.
- Bottom nav label `Команда` was changed to `Агентство` in staging Mini App.
- Telegram Aggregator button visibility is restricted to `8325953717`.

Data cleanup performed on staging DB:
- Old active `miniapp_team_members.role='teamlead'` rows were converted back to `operator`.
- After cleanup, active operator-teamlead rows count is `0`.
- Existing teams currently have no assigned `teamlead_user_id`; owner must assign real teamleads in the updated UI.

Validation:
- Local targeted tests passed:
  - `python -m unittest tests.test_team_service tests.test_goal_service`
- Local compile passed:
  - `python -m compileall app tests`
- Server targeted tests passed on `/opt/OFBOT`.
- Server compile passed on `/opt/OFBOT`.
- Staging smoke passed:
  - `python scripts/staging_smoke.py`
  - result: `7/7 OK`
- `ofbot_web` restarted successfully and remained active.

Effect on plan status:
- Team-domain owner/teamlead/operator architecture in the refactor line should now be treated as functionally implemented.
- Remaining work for this area is no longer architectural rewiring first.
- Remaining work is now:
  1. manual Telegram/WebView/UI validation and cleanup of small regressions;
  2. broader audit of other Mini App domains against the new scope/team architecture;
  3. later production migration decision and execution.

## 2026-05-17 - Cleanup / Payroll Source-Of-Truth / Operator Goal Boot Fix

Scope:
- local `C:\Users\urdal\Documents\OFBOT`
- staging `/opt/OFBOT`
- production `/opt/of_bot_main` unchanged

What changed:
- Active Mini App static text was repaired again in both static trees:
  - `app/web/static/miniapp`
  - `static/miniapp`
- Local workspace was cleaned:
  - removed architecture review packages and zip artifacts
  - removed `__pycache__`
  - removed temporary Codex backup folders
  - kept AI context files and folders
- Operator self "Цели" boot flow now loads `team-dashboard`.
  - This lets the operator screen use the same team goal and member target payload as owner/teamlead screens.
  - This fixes the class of bugs where owner/teamlead saw an operator target but the operator self-view showed `$0`.
- Payroll source of truth was moved away from old `salary_percent`/`bonus_percent` UI logic.
  - Operator payout calculation is based on per-model payout settings.
  - Old payout table columns `base_amount`, `bonus_amount`, `base_percent`, `bonus_percent` remain only as compatibility fields for the existing DB table shape.
  - Frontend base/bonus edit sheets were removed.
  - Analytics/profile/payroll views no longer calculate operator payroll as base + bonus.
- Old local fake frontend helpers for adding an operator to a team with salary percent were removed.
- Staging `/opt/OFBOT` was redeployed and restarted.

Validation:
- Local:
  - Mini App JS syntax check passed for both static trees.
  - Mojibake scan passed for active Mini App JS.
  - `python -m unittest tests.test_team_service tests.test_goal_service` passed.
  - `python -m compileall app tests` passed before local cleanup.
- Server:
  - `/opt/OFBOT` deployed only; `/opt/of_bot_main` untouched.
  - `./venv/bin/python -m compileall app tests` passed.
  - `./venv/bin/python -m unittest tests.test_team_service tests.test_goal_service` passed after syncing current tests.
  - `ofbot_web` and `ofbot_bot` active after restart.
  - staging `/miniapp` returned `200`.
  - protected `/api/miniapp/team-dashboard` returned `401` without auth.

Important remaining architecture note:
- There are still compatibility layers and old route imports from `api_miniapp_legacy.py`.
- They are not all product bugs by themselves, but they mean the legacy monolith has not been literally deleted yet.
- Next cleanup should continue extracting remaining income/shift/notification/requisite helpers into services/routes before calling legacy fully retired.
