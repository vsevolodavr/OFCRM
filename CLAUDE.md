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

## Releasing the spec (27 items) without breaking production

Spec: https://tzonlycash.netlify.app/ (local copy of text/images may be gone; re-fetch if needed).
Order agreed with the owner (2026-12-08), simple → complex, items with money calculations LAST:
- Stage 1, look only: 10, 13, 20, 14, 18.
- Stage 2, existing data shown in more detail: 15, 12, 22, 16, 21, 3, 19, 7, 23.
- Stage 3, new functions with small DB changes: 5, 6, 25.
- Stage 4, model structure: 2 + 17 together, then 26 (log).
- Last, money calculations: 1, 11, 4, 24, 27. Item 9 is postponed to the very end by the owner (2026-12-11): do not start it until he says so.
- Item 8 (Leadlock auto-check via API/OCR) is dropped from the plan by the owner (2026-12-11). Do not build it.

Per item, in this order:
1. `scripts/ofcrm_test_db_refresh.sh`, then `scripts/ofcrm_compare.sh` must say `identical`
   (clean baseline; otherwise find out why before touching code).
2. Read the item text + mockups again. Note which screens/endpoints/roles it changes.
3. Write tests first for every money rule (amount, %, commission, bonus, period, rounding to cents).
4. Implement on `dev`. Keep one item = one commit (or a few small ones) with the item number in the message.
5. `scripts/ofcrm_test.sh` — no new failures. `scripts/ofcrm_compare.sh` — every difference must be one the
   item intends; write the list of expected differences in the commit message.
6. Check on the test address yourself in all three roles (operator/"чатер", admin/teamlead, owner) and on
   a phone width. The owner does NOT review in the test copy: he reviews on production after deploy.
7. Visual / display-only items (show existing data differently, filters, colors, labels): deploy after your
   checks pass and tell the owner what to look at. Items that change money or statuses (1, 4, 9, 11, 24,
   27, parts of 25): warn the owner explicitly before such a deploy. Do NOT add on/off switches for a
   feature unless the spec or the owner asks for one (owner, 2026-12-11); a setting the spec asks for
   (e.g. commission %) keeps the spec's default. No explanatory hint texts under settings unless asked.
   Screenshots of the test copy as any user (no Telegram needed; isolated tool in `/opt/ofcrm-tools`,
   own venv/browser/libs, nothing installed system-wide):
   `/opt/ofcrm-tools/shot.sh <telegram_id> /opt/ofcrm-dev/.shots/x.png "goPage('profile');;js2" [wait_ms] [width]`
   (steps split by `;;`; prints page/console errors). Switch design with
   `localStorage.setItem('ofbot.ui.design','clean');localStorage.setItem('ofbot.ui.theme','light');OfUiDesign.apply()`.
   Run `scripts/ofcrm_compare.sh` after pytest has finished: rows the integration tests create
   (`AUTO_TEST_…`) can otherwise show up in one snapshot only.
8. After deploy: open the changed screens in production, watch `journalctl -u of_web_main -f` ~10 min.
   Problem → `scripts/deploy.sh --rollback` first, investigate after.

Hard rules for these changes:
- Closed/paid payroll periods are never recalculated; new rules apply from the moment they are enabled.
  New money settings default to "no change" for existing data (e.g. commission default 0%).
- KPI/bonus/commission numbers are settings per agency, never constants in code.
- DB: only new tables/columns, nullable or with defaults; backfills once, guarded by `miniapp_schema_meta`.
  Old code must keep working on the new schema (rollback = code only, the DB is not rolled back).
- Every money change that a person makes (commission, platforms, page binding, categories, rates) should
  leave a trace (item 26 builds the log; until then don't destroy previous values).
- Income create/approve still runs through `api_miniapp_legacy.py` via `income_legacy_bridge.py`:
  items 1, 11, 25 touch it. Move the logic into services when you change it; don't fork it in two.
- Payroll answers are cached in files (`/tmp/ofbot_payroll_cache` in prod, TTL 15 min);
  `deploy.sh` clears them when it restarts web, so new payroll rules show at once.
- Front-end: no build step; production JS is live the moment `deploy.sh` merges. Keep old API fields
  until the new JS is out (add fields, don't rename/remove in the same release).
- External calls (Leadlock CRM, OpenAI): key in env, timeout, and a defined state when the service is down
  (spec: save as "не сверено"). Never call them from tests.
- Notifications to people (bot messages) only from production; test copy uses the test bot.
- `/opt/ofbot-release` (client projects) does not get these changes; ask the owner before touching it.
- Spec inconsistencies to confirm with Vlad before coding: item 9 rate 20%/23% vs 25% in items 24/27
  examples; item 9 says shifts 100+/250+ need no confirmation but its mockup shows them in a queue.
  The Tiger Points PDF (DOC-OP-003) is not in the spec page.

## Known state (2026-12-08)

- All tables and enum types in `ofbot_db` are owned by `ofbot` (16 core tables + 12 enums were moved from
  `postgres` on 2026-12-08 with the owner's OK). Before that, migrations on income/models/operators/payroll
  tables were silently skipped. `_try_exec` hides failures: check the deploy log for "skipped optional DDL"
  other than "already exists".

- Agency goal: closing a month resets the goal amount to 0 by design; the card shows $0 until an admin
  sets the next month's goal. Not a bug.

- Tests: 148 pass, 12 fail and are outdated (expect Moscow timezone, old team rules; test_team_service mocks
  miss queries). Fix or update them when touching those modules; don't add new failures.
- Payroll file cache lives in `/tmp/ofbot_payroll_cache` in production (no PrivateTmp there); the test copy
  uses `PAYROLL_CACHE_DIR` + PrivateTmp. Never run app code against another DB without isolating /tmp.
- Owner Telegram IDs are hardcoded in `app/services/access.py` (env-based in `/opt/ofbot-release`).
- `/opt/ofbot-release` does not get changes from git automatically.
- The certificate for `217-156-65-112.sslip.io` has expired (certbot files, not Caddy-managed).
- Spec of planned work: https://tzonlycash.netlify.app/ (27 items, DOC-OP-012).
