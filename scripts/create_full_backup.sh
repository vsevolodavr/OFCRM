#!/usr/bin/env bash
set -euo pipefail

ROOT="/opt/of_bot_main"
OUT_DIR="/opt"
STAMP="$(date +%Y%m%d_%H%M%S)"
WORK="/tmp/of_bot_backup_${STAMP}"
BUNDLE="${WORK}/of_bot_full_backup_${STAMP}"
ARCHIVE="${OUT_DIR}/of_bot_full_backup_${STAMP}.tar.gz"

mkdir -p "${BUNDLE}/database" "${BUNDLE}/project" "${BUNDLE}/runtime/systemd"

if [[ ! -f "${ROOT}/.env" ]]; then
  echo "Missing ${ROOT}/.env" >&2
  exit 1
fi

# shellcheck disable=SC1091
source "${ROOT}/.env"

DB_URL="${DATABASE_URL:-}"
if [[ -z "${DB_URL}" ]]; then
  echo "DATABASE_URL is empty in .env" >&2
  exit 1
fi

parse_db_url() {
  python3 - <<'PY' "${DB_URL}"
import sys
from urllib.parse import urlparse
u = urlparse(sys.argv[1])
print(u.username or "")
print(u.password or "")
print(u.hostname or "localhost")
print(u.port or "5432")
print((u.path or "/").lstrip("/"))
PY
}

mapfile -t DB_PARTS < <(parse_db_url)
DB_USER="${DB_PARTS[0]}"
DB_PASS="${DB_PARTS[1]}"
DB_HOST="${DB_PARTS[2]}"
DB_PORT="${DB_PARTS[3]}"
DB_NAME="${DB_PARTS[4]}"

echo "[1/5] PostgreSQL dump: ${DB_NAME}"
export PGPASSWORD="${DB_PASS}"
pg_dump -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" -Fc --no-owner --no-acl "${DB_NAME}" \
  > "${BUNDLE}/database/${DB_NAME}.dump"
pg_dumpall -h "${DB_HOST}" -p "${DB_PORT}" -U "${DB_USER}" --globals-only \
  > "${BUNDLE}/database/postgres_globals.sql" || true
unset PGPASSWORD

echo "[2/5] Project files (without venv/cache junk)"
rsync -a \
  --exclude 'venv/' \
  --exclude 'ocr_venv/' \
  --exclude '__pycache__/' \
  --exclude '*.py[cod]' \
  --exclude '*$py.class' \
  --exclude '.pytest_cache/' \
  --exclude '.mypy_cache/' \
  --exclude '.ruff_cache/' \
  --exclude '.codex_file_backups/' \
  --exclude '.codex_db_backups/' \
  --exclude '.codex_project_backups/' \
  --exclude '*.bak' \
  --exclude '*.bak-*' \
  --exclude '*.bak_*' \
  --exclude 'storage/miniapp/income_screens/tmp/' \
  "${ROOT}/" "${BUNDLE}/project/of_bot_main/"

echo "[3/5] Runtime unit files"
cp -a "${ROOT}/systemd/"*.service "${BUNDLE}/runtime/systemd/" 2>/dev/null || true

echo "[4/5] Server snapshot + restore guide"
{
  echo "created_at=${STAMP}"
  echo "hostname=$(hostname)"
  echo "public_ip=$(curl -s --max-time 5 ifconfig.me 2>/dev/null || echo unknown)"
  echo "disk_root=$(df -h / | tail -1)"
  echo "memory=$(free -h | awk '/Mem:/ {print $2" total, "$7" available"}')"
  echo "uptime=$(uptime -p 2>/dev/null || uptime)"
  echo "bot_pid=$(pgrep -f 'python main_bot.py' | head -1 || echo none)"
  echo "web_pid=$(pgrep -f 'gunicorn.*main_web:app' | head -1 || echo none)"
  echo "postgres=$(psql --version 2>/dev/null | head -1 || echo unknown)"
  echo "python=$(/opt/of_bot_main/venv/bin/python --version 2>/dev/null || python3 --version)"
} > "${BUNDLE}/server_snapshot.txt"

cat > "${BUNDLE}/RESTORE.md" <<'MD'
# OF Bot — полное восстановление из архива

## 1. Зависимости на новом сервере

```bash
apt update
apt install -y python3 python3-venv python3-pip postgresql postgresql-contrib rsync curl
```

## 2. Распаковка

```bash
cd /opt
tar -xzf of_bot_full_backup_*.tar.gz
cd of_bot_full_backup_*/
```

## 3. PostgreSQL

```bash
source project/of_bot_main/.env
# Создайте пользователя/БД по DATABASE_URL (пример):
# sudo -u postgres createuser ofbot
# sudo -u postgres createdb -O ofbot ofbot_db
# sudo -u postgres psql -c "ALTER USER ofbot WITH PASSWORD '...';"

export PGPASSWORD='...'   # пароль из DATABASE_URL
pg_restore -h localhost -U ofbot -d ofbot_db --clean --if-exists --no-owner --no-acl database/ofbot_db.dump
unset PGPASSWORD
```

## 4. Проект

```bash
rsync -a project/of_bot_main/ /opt/of_bot_main/
cd /opt/of_bot_main
python3 -m venv venv
./venv/bin/pip install -U pip
./venv/bin/pip install -r requirements.txt
mkdir -p storage/miniapp/income_screens/tmp storage/miniapp/income_screens/final
```

## 5. Сервисы (systemd)

```bash
cp runtime/systemd/*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now of_web.service of_bot.service
```

## 6. Проверка

```bash
curl -I http://127.0.0.1:5001/
systemctl status of_bot.service of_web.service
```

После восстановления проверьте `.env`: `BOT_TOKEN`, `DATABASE_URL`, `MINI_APP_URL`, LLM-ключи.
MD

(
  cd "${WORK}"
  find "of_bot_full_backup_${STAMP}" -type f | sort > "of_bot_full_backup_${STAMP}/manifest.txt"
)

echo "[5/5] Archive: ${ARCHIVE}"
tar -C "${WORK}" -czf "${ARCHIVE}" "of_bot_full_backup_${STAMP}"
sha256sum "${ARCHIVE}" > "${ARCHIVE}.sha256"
ls -lh "${ARCHIVE}" "${ARCHIVE}.sha256"
rm -rf "${WORK}"
echo "DONE ${ARCHIVE}"
