# Sync production database into OFBOT staging

One-shot procedure to refresh `/opt/OFBOT` staging (`ofbot_clone_db`) from production
(`/opt/of_bot_main`, `ofbot_db`). Production is **read-only** — only `pg_dump` and `rsync`.

## When to use

- Staging data is stale vs production (income, payouts, notifications).
- Operators dual-enter in prod and staging during parallel testing.
- After major prod activity, before QA on `:8444`.

## Prerequisites

- Run as **root** on the server (systemctl, dropdb).
- Staging services: `ofbot_web`, `ofbot_bot` (will be stopped briefly).
- Production services **must not** be stopped or modified.
- Scripts live in `/opt/OFBOT/AI_BOOK/scripts/`.

## Quick run (full sync)

```bash
cd /opt/OFBOT
chmod +x AI_BOOK/scripts/sync_prod_to_ofbot.sh
AI_BOOK/scripts/sync_prod_to_ofbot.sh
```

Typical downtime for staging miniapp (`:8444`): **5–10 minutes**.

## What the orchestrator does

| Phase | Action |
|-------|--------|
| 0 | Backup `ofbot_clone_db`, export teams/journal, backup staging storage, snapshot row counts |
| 1 | Stop `ofbot_web` / `ofbot_bot`; `pg_dump` prod → restore `ofbot_clone_db` |
| 2 | `run_miniapp_migrations.py` (add OFBOT-only tables/columns) |
| 3 | `bootstrap_teams_after_prod_sync.py` (emoji → Изподподвыподверта, archive teams, journal) |
| 4 | `rsync` `/opt/of_bot_main/storage/miniapp/` → `/opt/OFBOT/storage/miniapp/` |
| 5 | `verify_prod_sync.py`, restart staging, smoke tests |

## Team assignment rules (post-sync)

| Team | Status | Rule |
|------|--------|------|
| Изподподвыподверта | active | Operators with `⭕` or `🔘` in `display_name` |
| Румпельштильцхин | active | Other active operators |
| VSL, Новая команда, вап, Рот | archived | Journal cards only; no live metrics |

## Individual scripts

```bash
# Migrations only (on clone DB via .env DATABASE_URL)
./venv/bin/python AI_BOOK/scripts/run_miniapp_migrations.py

# Teams bootstrap after prod restore + migrations
./venv/bin/python AI_BOOK/scripts/bootstrap_teams_after_prod_sync.py \
  --journal-export .codex_db_backups/team_journal_YYYYMMDD_HHMMSS.json

# Compare prod vs clone row counts
./venv/bin/python AI_BOOK/scripts/verify_prod_sync.py

# Smoke tests (staging only)
AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh
```

## Environment overrides

| Variable | Default | Purpose |
|----------|---------|---------|
| `PROD_DATABASE_URL` | `postgresql://ofbot:***@localhost:5432/ofbot_db` | Prod read source |
| `CLONE_DATABASE_URL` | from `/opt/OFBOT/.env` | Staging target |
| `SKIP_BACKUP=1` | off | Skip pre-sync backup (not recommended) |
| `SKIP_STORAGE=1` | off | Skip storage rsync |
| `RSYNC_DELETE=0` | `1` | Keep staging-only storage files |
| `SKIP_SMOKE=1` | off | Skip smoke tests after sync |
| `DRY_RUN=1` | off | Print commands without executing |

## Rollback

If sync fails or QA finds problems:

```bash
systemctl stop ofbot_web ofbot_bot

# Restore DB from latest pre_prod_sync_*.dump in .codex_db_backups/
sudo -u postgres dropdb --if-exists ofbot_clone_db
sudo -u postgres createdb -O ofbot ofbot_clone_db
pg_restore -d postgresql://ofbot:***@localhost:5432/ofbot_clone_db \
  .codex_db_backups/pre_prod_sync_YYYYMMDD_HHMMSS.dump

# Restore storage
tar -xzf .codex_file_backups/pre_prod_sync_storage_YYYYMMDD_HHMMSS.tgz -C /opt/OFBOT/storage

systemctl start ofbot_web ofbot_bot
```

Production is never touched.

## Manual QA checklist (:8444)

- [ ] Analytics: ~425 income entries, revenue matches prod ballpark
- [ ] Payroll: payouts and pending align with prod
- [ ] Agency: 2 active teams; emoji operators in Изподподвыподверта
- [ ] Team journal: archived VSL / Rot / вап / Новая команда visible
- [ ] Operator income: proof screen opens (storage sync)
- [ ] Risk / leaderboard / achievements: no errors on empty `activity_events`

## Dual-entry period

While staging is tested alongside prod:

- **Prod** (`ofbot_db`, `:8443`) remains the live system.
- **Staging** (`ofbot_clone_db`, `:8444`) is a point-in-time copy.
- New prod data does **not** flow to staging automatically — re-run this sync or accept drift.

See also: `AI_BOOK/AI_OPERATIONS_GUIDE.md` § «Refresh staging from production».
