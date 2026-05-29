# OFBOT AI Operations Guide

## 1) Purpose and Scope

This file is the single source of truth for AI agents working with OFBOT.

Primary target in this repo:

- project path: `/opt/OFBOT`
- role: staging/refactor line and architecture base for future changes

Related live production project (change only with explicit intent):

- project path: `/opt/of_bot_main`
- role: active customer runtime

Rule:

- by default, implement and validate new architecture/features in `/opt/OFBOT`
- do not mix production and staging changes in one batch

---

## 2) Project Topology (Server)

- Deployment root: `/opt`
- Staging/refactor:
  - path: `/opt/OFBOT`
  - database: `ofbot_clone_db` (PostgreSQL)
  - web port: `5002`
  - services: `ofbot_web`, `ofbot_bot`
- Production:
  - path: `/opt/of_bot_main`
  - database: `ofbot_db` (PostgreSQL)
  - web port: `5001`
  - services: `of_web_main`, `of_bot_main`
- Shared OCR endpoint (currently acceptable): `http://127.0.0.1:5017/ocr`

Never copy tokens/passwords into docs. Secrets live only in `.env` on server.

---

## 3) Architecture (OFBOT)

Current architectural direction:

- backend layering:
  - routes: `app/web/routes/*`
  - services: `app/services/*`
  - repositories: `app/repositories/*`
- legacy compatibility module:
  - `app/web/api_miniapp_legacy.py`
- frontend split:
  - `app/web/static/miniapp/*`

Important transition rule:

- route files must not import legacy monolith directly
- temporary legacy bridge may exist only in dedicated service modules

Main domain flows:

- auth/session and role scope
- operators/models/requisites CRUD
- income workflow (create/approve/reject/cancel/upload screen)
- shifts
- payroll
- goals (team/agency/KPI)
- notifications

---

## 4) Where Main Logic Lives

Start reading in this order before coding:

1. `AI_BOOK/AI_OPERATIONS_GUIDE.md` (this file)
2. `SESSION.md` (latest decisions, temporary handoff context)
3. target route in `app/web/routes/*`
4. matching domain service in `app/services/*`
5. matching repository in `app/repositories/*`
6. related tests in `tests/*`

Practical rule:

- if change is business logic -> service first
- if change is SQL/data query -> repository first
- if change is HTTP contract only -> route first
- if behavior looks "magical", inspect `api_miniapp_legacy.py` and existing service wrappers

High-risk hidden spots (check early):

- access/scope mismatches: role checks can silently filter data (owner/admin/teamlead/operator paths differ)
- legacy bridge behavior: some income paths still proxy through compatibility handlers and can bypass expected new-layer assumptions
- env-driven runtime branches: OCR, storage, bot URLs, and service endpoints change behavior without code changes
- side-effect services: notifications, payroll materialization, and goal milestones may run as chained effects after "simple" updates
- staging vs production drift: same feature may have different behavior depending on target project and DB state

---

## 5) Dependencies and Data Flow

Backend request flow:

- HTTP request -> route handler -> service layer -> repository/DB -> response JSON

Database:

- PostgreSQL only
- do not reintroduce SQLite paths/modules

Mini App and bot integration:

- Mini App frontend calls `/api/miniapp/*`
- backend validates session/access
- services enforce business rules
- bot notifications may be triggered from service/runtime support helpers

OCR flow:

- income screen uploaded to storage
- OCR provider selected by env (`MINIAPP_SHIFT_OCR_PROVIDER`)
- default shared OCR HTTP endpoint can be used
- fallback/runner path is environment-based

---

## 6) Update Strategy (How To Embed Changes Safely)

Use this sequence for any non-trivial update:

1. Scope

- confirm target project (`/opt/OFBOT` vs `/opt/of_bot_main`)
- define exact API/UI/business outcome

1. Impact map

- locate touched route/service/repo/test files
- identify side effects (notifications, payroll, goals, role checks)

1. Implement

- keep layers clean (no business rules in route parsing)
- reuse existing service helpers before adding new abstractions
- remove dead code from changed area

1. Verify

- run targeted tests first
- run smoke checks for affected flow
- compile/lint checks if available

1. Ship

- commit with clear message
- keep commits small and thematic

---

## 6.1) UTF-8 / Mojibake Prevention (Hard Rule)

Never deploy text changes unless UTF-8 safety is confirmed.

Mandatory rules:
- all source files and templates with Russian text must be UTF-8 (without BOM)
- never convert project files to `cp1251`/`windows-1251`/`latin1`
- for Python file IO with text, always use explicit `encoding="utf-8"`
- for JSON APIs/log payloads with Russian text, do not force ASCII escaping as a storage workaround
- keep server locale UTF-8 (`LANG`/`LC_ALL` should be UTF-8 compatible)

Before deploy (required):
- scan changed files for replacement character `�`
- scan changed UI text for suspicious mojibake fragments like `Ð`, `Ñ`, `Ã`
- if suspicious fragments exist, stop and re-save affected files in UTF-8 before restart/release

Safe editing/deploy pattern:
- edit only with UTF-8 capable tools
- avoid copy/paste from unknown encodings into templates/static JS
- run quick smoke check in Mini App pages containing Russian labels/buttons after restart

---

## 7) Git Workflow (Required)

For this repository:

- keep local git history clean and frequent
- commit before and after major risky edits
- one logical change per commit
- no force-reset/dirty rewrites on shared branch without explicit approval

Recommended pattern:

- `git status`
- implement small cohesive batch
- run targeted tests
- `git add -A`
- commit with why-focused message

---

## 8) Anti-Spaghetti Checklist For AI Agent

Before writing code:

- did I read existing service/repository pattern for this domain?
- am I duplicating logic that already exists?
- am I placing SQL in routes by mistake?
- am I bypassing access scope/role checks?
- am I changing contracts used by frontend without updating clients?

Before finishing:

- legacy imports not leaked into route modules
- no duplicate static trees or dead modules introduced
- tests for touched domain updated/run
- no secrets added to git

---

## 9) Scripts and Operations

Operational scripts are stored in:

- `AI_BOOK/scripts/*`

If script paths are referenced in env or helper tooling, ensure they match the new location under `AI_BOOK/scripts`.

---

## 10) Personal Working Preferences (from AI rules, updated)

Agent style requirements:

- analyze first, then edit
- choose shortest correct path, not fastest hack
- update all affected dependencies (imports, calls, tests, docs) in same batch
- keep architecture consistent and scalable
- proactively remove dead code
- avoid hidden assumptions; state them when needed
- verify consequences after each meaningful change

Response style for future agents:

- briefly state plan
- implement directly when scope is clear
- report what changed, risks checked

---

## 11) SESSION.md Policy (Do We Still Need It With Git?)

Short answer: yes, but lightweight.

Why keep it:

- git tracks code changes, not operational context
- session captures temporary runtime notes: what was validated, what remains manual, staging/production caveats

How to use now:

- keep only recent and actionable context
- avoid long historical logs (git already stores history)
- refresh/trim regularly
- no secrets

---

## 12) Insight Banners (carousel blocks)

Location: `app/web/static/miniapp/insights/*`, `components/InsightCarousel.js`

Purpose: replace legacy Stage4 cards with three banner carousels (Leaderboard, Achievements, Risk zone).

### How to edit after implementation

- **New achievement event type in feed** → `insights/insightSlides.js` + `formatAchievementSlideText()`; add type to `ACHIEVEMENT_BANNER_TYPES` in `insightConfig.js` and `ACHIEVEMENT_EVENT_TYPES` in `app/services/activity_service.py` (do not add routine `income_approved` — payment confirmations use notification flow).
- **Change who sees a section (e.g. risk)** → one row in `insights/insightVisibility.js` (`resolveInsightContext`).
- **Colors, icons, slide limits, placeholder copy** → `insights/insightConfig.js`.
- **New page with banners** → add `<div id="...">` in the view, call `renderInsightBanners(el, { page, teamId, mountId })`, extend visibility matrix in `insightVisibility.js`.
- **Banner text per type** → `insightSlides.js` (slide builders) + backend payloads: `/leaderboard`, `/activity/feed`, `/risk/summary`.
- **Backend scope** → leaderboard uses `scope=agency|team`; activity feed uses `scope=agency|team` (operator agency toggle); risk returns `team_name` for agency-scope labels.

Mount points:

- Owner agency list: `#insight-banners-agency`
- Team page (after chart): `#insight-banners-team`
- Operator income: `#insight-banners-income`
- Admin stats: `#insight-banners-admin`

---

## 12) Refresh Staging from Production

When staging (`/opt/OFBOT`, `ofbot_clone_db`, miniapp `:8444`) must reflect current production data
while prod remains the live system (`/opt/of_bot_main`, `ofbot_db`, `:8443`):

- **Production is read-only** for this procedure: `pg_dump` and `rsync` only. Do not write to prod DB,
  restart prod services, or run migrations on prod.
- **Only staging** is stopped briefly (`ofbot_web`, `ofbot_bot`).

Full runbook: `AI_BOOK/scripts/SYNC_PROD_TO_OFBOT.md`

Orchestrator:

```bash
cd /opt/OFBOT
AI_BOOK/scripts/sync_prod_to_ofbot.sh
```

What gets synced:

- PostgreSQL: full prod snapshot → `ofbot_clone_db`, then OFBOT migrations + team bootstrap
- Storage: `/opt/of_bot_main/storage/miniapp/` → `/opt/OFBOT/storage/miniapp/`
- Teams: rebuilt by business rules (emoji markers → «Изподподвыподверта»; archived journal teams restored from pre-sync export)

Dual-entry period:

- Operators may work in both prod and staging during testing.
- Staging does **not** auto-sync new prod writes; re-run the sync script to refresh, or accept drift.
- Re-sync overwrites staging-only test data (expected).

Rollback uses backups in `.codex_db_backups/` and `.codex_file_backups/` (see runbook).

