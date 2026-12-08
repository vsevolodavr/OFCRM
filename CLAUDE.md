# OFCRM (OF Bot) — how to work on this project

Telegram bot + Mini App / browser web app for an agency (owner, admin/teamlead, operator).
Python 3.12, Flask + gunicorn, python-telegram-bot, PostgreSQL, vanilla JS without a build.
Layers: `app/web/routes` (HTTP) → `app/services` (logic, money) → `app/repositories` (SQL) → `app/db/pg.py`.
`app/web/api_miniapp_legacy.py` is not mounted but income create/cancel still goes through it
(`app/services/income_legacy_bridge.py`). `AI_BOOK/` is older background (June 2026), check it against the code.

## Where things run

| What | Code | Database | Address | Services |
|---|---|---|---|---|
| Production | `/opt/of_bot_main` (branch `main`) | `ofbot_db` | onlycashsyndicate.duckdns.org | `of_web_main`, `of_bot_main` |
| Test copy | `/opt/ofcrm-dev` (branch `dev`) | `ofbot_test` | test.onlycashsyndicate.duckdns.org | `ofcrm-test-web`, `ofcrm-test-bot` |
| Client projects | `/opt/ofbot-release` (not git) | own PostgreSQL each | p*.onlycashsyndicate.duckdns.org | `ofbot-project-*@` |

- GitHub: `vsevolodavr/OFCRM` (private), remote `origin` via deploy key `github-ofcrm` in `/root/.ssh/config`.
- Test env: `/etc/ofbot/test.env` (outside git). Production env: `/opt/of_bot_main/.env` (do not edit without the owner).
- Caddy serves `/static/miniapp*` straight from disk: in production a saved JS/CSS file is live instantly.
  For the test copy it serves `/opt/ofcrm-dev/app/web`.

## Rules

1. **Never edit files in `/opt/of_bot_main`.** Work in `/opt/ofcrm-dev` (or another worktree outside
   `/opt/of_bot_main`: `load_dotenv()` searches parent folders and would pick up the production `.env`).
2. Production only changes through `scripts/deploy.sh`, from committed code.
3. Schema changes go into `app/db/miniapp_migrations.py`, additive only (`IF NOT EXISTS`, new tables/columns;
   no drops/renames), safe to run again. Data backfills must run once (guard with `miniapp_schema_meta`).
4. Never put the production `BOT_TOKEN` or `ofbot_db` into the test env; tests refuse non-`*_test` databases.
5. No database backups/dumps are made (owner's decision); using live data for the test DB is fine.
6. Closed/paid payroll periods must not be recalculated (spec rule).
7. Commit messages in English, one change per commit. Ask the owner before deploying to production.

## Workflow for a change

```bash
cd /opt/ofcrm-dev
# edit code; JS/CSS is live on the test address at once, Python needs:
systemctl restart ofcrm-test-web          # (ofcrm-test-bot only when a test BOT_TOKEN is set)
scripts/ofcrm_test.sh                     # tests on ofbot_test
scripts/ofcrm_compare.sh                  # API answers of main vs this tree, every user/role
git commit ...                            # on branch dev
scripts/deploy.sh --dry-run               # what goes out, what restarts
scripts/deploy.sh                         # ff main to dev, migrate, restart, health check, push
```

- `scripts/ofcrm_test_db_refresh.sh` — recreate `ofbot_test` from live data (integration tests write to it).
- `scripts/ofcrm_compare.sh [ref]` — any difference you did not intend is a regression. Same DB, private /tmp.
- `scripts/deploy.sh --rollback` — back to the commit before the last deploy. Log: `/var/log/ofcrm-deploy.log`.
- Restarts: `app/web/static/*` none; `app/web/*`, `templates/*` → web; `app/bot/*`, `app/plugins/*` → bot;
  `app/services|repositories|db|config` → both. The deploy script decides this from the changed files.
- Logs: `journalctl -u of_web_main -u of_bot_main` (prod), `journalctl -u ofcrm-test-web` (test).

## Known state (2026-12-08)

- Tests: 148 pass, 12 fail and are outdated (expect Moscow timezone, old team rules; test_team_service mocks
  miss queries). Fix or update them when touching those modules; don't add new failures.
- Payroll file cache lives in `/tmp/ofbot_payroll_cache` in production (no PrivateTmp there); the test copy
  uses `PAYROLL_CACHE_DIR` + PrivateTmp. Never run app code against another DB without isolating /tmp.
- Owner Telegram IDs are hardcoded in `app/services/access.py` (env-based in `/opt/ofbot-release`).
- `/opt/ofbot-release` does not get changes from git automatically.
- The certificate for `217-156-65-112.sslip.io` has expired (certbot files, not Caddy-managed).
- Spec of planned work: https://tzonlycash.netlify.app/ (27 items, DOC-OP-012).
