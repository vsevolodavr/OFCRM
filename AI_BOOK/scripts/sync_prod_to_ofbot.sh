#!/usr/bin/env bash
# One-shot sync: production ofbot_db → staging ofbot_clone_db (+ storage).
# Production is read-only (pg_dump, rsync). Only staging services are stopped.
set -euo pipefail

ROOT="${ROOT:-/opt/OFBOT}"
PROD_ROOT="${PROD_ROOT:-/opt/of_bot_main}"
STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="${ROOT}/.codex_db_backups"
FILE_BACKUP_DIR="${ROOT}/.codex_file_backups"
DUMP_PATH="/tmp/ofbot_prod_snapshot_${STAMP}.dump"

PROD_DB_URL="${PROD_DATABASE_URL:-postgresql://ofbot:REMOVED_DB_PASSWORD@localhost:5432/ofbot_db}"
CLONE_DB_URL="${CLONE_DATABASE_URL:-$(awk -F= '$1=="DATABASE_URL"{print $2}' "${ROOT}/.env")}"
DB_USER="${DB_USER:-ofbot}"
CLONE_DB_NAME="${CLONE_DB_NAME:-ofbot_clone_db}"

SKIP_BACKUP="${SKIP_BACKUP:-0}"
SKIP_STORAGE="${SKIP_STORAGE:-0}"
RSYNC_DELETE="${RSYNC_DELETE:-1}"
SKIP_SMOKE="${SKIP_SMOKE:-0}"
DRY_RUN="${DRY_RUN:-0}"

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || { echo "missing command: $1" >&2; exit 2; }
}

run() {
  if [[ "$DRY_RUN" == "1" ]]; then
    echo "[dry-run] $*"
  else
    echo "+ $*"
    "$@"
  fi
}

db_name_from_url() {
  python3 - <<'PY' "$1"
import sys
from urllib.parse import urlsplit
print(urlsplit(sys.argv[1]).path.lstrip("/"))
PY
}

snapshot_metrics() {
  local label="$1"
  local url="$2"
  local out="$3"
  echo "== metrics snapshot: ${label} =="
  PGPASSWORD="${PGPASSWORD:-}" psql "$url" -At -F'|' -c "
    SELECT 'app_users', count(*) FROM app_users
    UNION ALL SELECT 'operators', count(*) FROM operators
    UNION ALL SELECT 'models', count(*) FROM models
    UNION ALL SELECT 'income_entries', count(*) FROM income_entries
    UNION ALL SELECT 'admin_notifications', count(*) FROM admin_notifications
    UNION ALL SELECT 'miniapp_operator_payouts', count(*) FROM miniapp_operator_payouts
    UNION ALL SELECT 'miniapp_expenses', count(*) FROM miniapp_expenses
  " | tee "$out"
}

export PGPASSWORD="${PGPASSWORD:-REMOVED_DB_PASSWORD}"

need_cmd psql
need_cmd pg_dump
need_cmd pg_restore
need_cmd dropdb
need_cmd createdb
need_cmd rsync
need_cmd systemctl
need_cmd python3

[ -d "$ROOT" ] || { echo "OFBOT root not found: $ROOT" >&2; exit 2; }
[ -n "$CLONE_DB_URL" ] || { echo "CLONE DATABASE_URL missing" >&2; exit 2; }
[ "$(id -u)" = "0" ] || { echo "run as root (systemctl, dropdb)" >&2; exit 2; }

mkdir -p "$BACKUP_DIR" "$FILE_BACKUP_DIR"

TEAMS_EXPORT="${BACKUP_DIR}/teams_export_${STAMP}.sql"
JOURNAL_JSON="${BACKUP_DIR}/team_journal_${STAMP}.json"
CLONE_BACKUP="${BACKUP_DIR}/pre_prod_sync_${STAMP}.dump"
STORAGE_BACKUP="${FILE_BACKUP_DIR}/pre_prod_sync_storage_${STAMP}.tgz"
METRICS_BEFORE="${BACKUP_DIR}/metrics_before_${STAMP}.txt"
METRICS_AFTER="${BACKUP_DIR}/metrics_after_${STAMP}.txt"

echo "== prod DB sync to OFBOT staging (${STAMP}) =="
echo "prod:  ${PROD_DB_URL}"
echo "clone: ${CLONE_DB_URL}"

if [[ "$SKIP_BACKUP" != "1" ]]; then
  echo "== phase 0: backup staging =="
  snapshot_metrics "clone before" "$CLONE_DB_URL" "$METRICS_BEFORE"

  run pg_dump -Fc "$CLONE_DB_URL" -f "$CLONE_BACKUP"
  echo "clone backup: $CLONE_BACKUP"

  if psql "$CLONE_DB_URL" -Atc "SELECT to_regclass('public.miniapp_teams')" | grep -q miniapp_teams; then
    run pg_dump "$CLONE_DB_URL" \
      -t miniapp_teams \
      -t miniapp_team_journal \
      -t miniapp_team_goal_settings \
      -t miniapp_agency_goal_settings \
      -t miniapp_kpi_goals \
      -f "$TEAMS_EXPORT"
    echo "teams export: $TEAMS_EXPORT"

    psql "$CLONE_DB_URL" -At -F',' -c "
      SELECT row_to_json(t)
      FROM (
        SELECT *
        FROM miniapp_team_journal
        ORDER BY closed_at
      ) t
    " | sed '/^$/d' | python3 -c "
import json, sys
rows = [json.loads(line) for line in sys.stdin if line.strip()]
print(json.dumps(rows, ensure_ascii=False, indent=2))
" > "$JOURNAL_JSON"
    echo "journal json: $JOURNAL_JSON"
  else
    echo "miniapp_teams not in clone yet; skipping teams export"
    echo "[]" > "$JOURNAL_JSON"
  fi

  if [[ -d "${ROOT}/storage/miniapp" ]]; then
    run tar -czf "$STORAGE_BACKUP" -C "$ROOT/storage" miniapp
    echo "storage backup: $STORAGE_BACKUP"
  fi
else
  echo "SKIP_BACKUP=1: using latest journal export if present"
  JOURNAL_JSON="$(ls -t "${BACKUP_DIR}"/team_journal_*.json 2>/dev/null | head -1 || true)"
  if [[ -z "${JOURNAL_JSON:-}" ]]; then
    echo "[]" > "${BACKUP_DIR}/team_journal_fallback.json"
    JOURNAL_JSON="${BACKUP_DIR}/team_journal_fallback.json"
  fi
fi

echo "== phase 1: stop staging services =="
run systemctl stop ofbot_web ofbot_bot || true

echo "== phase 1: dump prod (read-only) =="
run pg_dump -Fc "$PROD_DB_URL" -f "$DUMP_PATH"
echo "prod dump: $DUMP_PATH ($(du -h "$DUMP_PATH" | awk '{print $1}'))"

echo "== phase 1: restore prod snapshot into clone =="
run sudo -u postgres dropdb --if-exists "$CLONE_DB_NAME"
run sudo -u postgres createdb -O "$DB_USER" "$CLONE_DB_NAME"
run pg_restore -d "$CLONE_DB_URL" --no-owner --no-acl "$DUMP_PATH"

echo "== phase 2: OFBOT schema migrations on clone =="
run bash -lc "cd '$ROOT' && ./venv/bin/python AI_BOOK/scripts/run_miniapp_migrations.py"

echo "== phase 3: bootstrap teams =="
run "$ROOT/venv/bin/python" "$ROOT/AI_BOOK/scripts/bootstrap_teams_after_prod_sync.py" \
  --journal-export "$JOURNAL_JSON"

if [[ "$SKIP_STORAGE" != "1" ]]; then
  echo "== phase 4: rsync prod storage → OFBOT =="
  PROD_STORAGE="${PROD_ROOT}/storage/miniapp"
  CLONE_STORAGE="${ROOT}/storage/miniapp"
  mkdir -p "$CLONE_STORAGE"
  RSYNC_FLAGS=(-a)
  if [[ "$RSYNC_DELETE" == "1" ]]; then
    RSYNC_FLAGS+=(--delete)
  fi
  run rsync "${RSYNC_FLAGS[@]}" "${PROD_STORAGE}/" "${CLONE_STORAGE}/"
else
  echo "SKIP_STORAGE=1: storage rsync skipped"
fi

echo "== phase 5: verify counts =="
snapshot_metrics "clone after" "$CLONE_DB_URL" "$METRICS_AFTER"
run "$ROOT/venv/bin/python" "$ROOT/AI_BOOK/scripts/verify_prod_sync.py"

echo "== phase 5: start staging services =="
run systemctl start ofbot_web ofbot_bot

if [[ "$SKIP_SMOKE" != "1" ]]; then
  echo "== phase 5: smoke tests =="
  sleep 2
  run "$ROOT/AI_BOOK/scripts/run_smoke_teams_payroll_goals.sh"
fi

echo ""
echo "sync complete."
echo "  clone backup:     ${CLONE_BACKUP:-skipped}"
echo "  teams export:     ${TEAMS_EXPORT:-skipped}"
echo "  journal export:   ${JOURNAL_JSON}"
echo "  storage backup:   ${STORAGE_BACKUP:-skipped}"
echo "  metrics before:   ${METRICS_BEFORE:-skipped}"
echo "  metrics after:    ${METRICS_AFTER:-skipped}"
echo ""
echo "Manual QA checklist (miniapp :8444):"
echo "  - Analytics revenue ~425 income entries"
echo "  - Payroll payouts match prod"
echo "  - Agency: 2 active teams, emoji operators in Изподподвыподверта"
echo "  - Team journal: archived VSL/Rot/вап/Новая команда visible"
echo "  - Income proof screens open (storage sync)"
