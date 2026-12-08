#!/usr/bin/env bash
# Recreate the TEST database (ofbot_test) from the live data in ofbot_db, then apply
# migrations from the dev copy. The live database is only read (pg_dump), never written.
# Nothing is saved to disk: the dump is piped straight into the test database.
#
# Usage: sudo scripts/ofcrm_test_db_refresh.sh
set -euo pipefail

TEST_ENV=/etc/ofbot/test.env
DEV_ROOT=/opt/ofcrm-dev
SRC_DB=ofbot_db
TEST_DB=ofbot_test
PY=/opt/of_bot_main/venv/bin/python3

set -a; . "$TEST_ENV"; set +a
case "$DATABASE_URL" in
  */"$TEST_DB") ;;
  *) echo "refusing: DATABASE_URL in $TEST_ENV does not point to $TEST_DB" >&2; exit 1 ;;
esac

systemctl stop ofcrm-test-web.service ofcrm-test-bot.service 2>/dev/null || true

sudo -u postgres dropdb --if-exists "$TEST_DB"
sudo -u postgres createdb -O ofbot "$TEST_DB"
sudo -u postgres psql -d "$SRC_DB" -Atc "select extname from pg_extension where extname<>'plpgsql'" |
  while read -r ext; do sudo -u postgres psql -d "$TEST_DB" -qc "create extension if not exists \"$ext\""; done
sudo -u postgres pg_dump --no-owner --no-acl "$SRC_DB" |
  grep -v -E '^(CREATE EXTENSION|COMMENT ON EXTENSION)' |
  psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" >/dev/null

"$PY" "$DEV_ROOT/scripts/ofcrm_migrate.py"
systemctl start ofcrm-test-web.service
echo "test db refreshed: $(psql "$DATABASE_URL" -Atc 'select count(*) from income_entries') income entries"
